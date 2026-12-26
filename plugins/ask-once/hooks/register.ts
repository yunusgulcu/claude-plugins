// Copyright (C) 2026 Yunus Gülcü
// SPDX-License-Identifier: GPL-3.0-only
import type { Register } from 'claude-code'

// Words a shell runs the next word after: `sudo ssh host`, `timeout 10 ssh host`, `if ssh host true`.
const BEFORE = 'do|then|else|if|elif|while|until|!|sudo|exec|command|nohup|time|nice|env|xargs|timeout|caffeinate|watch'

// A regex that finds one of `names` being run, not mentioned: in command position (after a
// line start, a separator, `$(` or a quote, as in `bash -c "ssh host"`), past any BEFORE word
// or VAR=x, and followed by a space or the end. Or as the first element of an argv list,
// `["ssh", ...]`, as inline Python or Node passes it.
// A quoted phrase that starts with a name, `grep "ssh host" f`, counts as a call too: telling
// them apart takes parsing the shell.
export function matcher(names: string): RegExp | undefined {
  const list = names.split(/[\s,]+/).filter(n => /^[\w.+-]+$/.test(n))
  if (!list.length) return undefined
  const any = `(?:${list.map(n => n.replace(/[.+]/g, '\\$&')).join('|')})`
  return new RegExp(
    '(?:^|[;&|({`"\']|\\$\\()[ \\t]*' +
      `(?:(?:(?:${BEFORE})(?:[ \\t]+-\\S+)*(?:[ \\t]+\\d\\S*)?|\\w+=\\S*)[ \\t]+)*` +
      '(?:[/~.][^\\s;&|()`"\']*/)?' +
      `${any}(?:\\s|$)` +
      `|["']${any}\\\\?["']\\s*,`,
    'm',
  )
}

export const register: Register = (on, options) => {
  const names = String(options.commands ?? '')
  const calls = matcher(names)
  const minutes = Number(options.minutes) || 0
  const lasts = minutes > 0 ? `until ${minutes} minute${minutes === 1 ? '' : 's'} pass without one` : 'for the rest of this session'

  const asked = new Set<string>() // calls this guard asked about, by tool_use_id
  let grantedAt: number | undefined // when a listed command last ran under a yes
  let isOff = false // set by /ask-once off alone: nothing asks until the conversation ends or is swapped
  const isGranted = (now: number) =>
    isOff || (grantedAt !== undefined && (minutes <= 0 || now - grantedAt < minutes * 60_000))
  const listed = names.trim().split(/[\s,]+/).join(', ')

  // An in-process resume, clear or rewind swaps the conversation and keeps this module loaded:
  // the new one starts gated.
  on('session.load', ($, e, next) => {
    asked.clear()
    grantedAt = undefined
    isOff = false
    return next(e)
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'ask-once',
      description: 'Says whether ask-once asks; off stops it asking for the rest of this conversation, on switches it back',
      argumentHint: '[off | on]',
      immediate: true, // a long turn is when it is wanted
    })
    return next(e)
  })

  // Off is the person's alone: the engine stamps `composer` on a line they entered at the prompt
  // and on nothing Claude, a plugin, a script or `claude -p` can send.
  on('command.run', { command: 'ask-once' }, ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'off' || arg === 'on') {
      if (e.origin.kind !== 'composer') return { text: 'ask-once: only a line typed at the prompt switches it.' }
      isOff = arg === 'off'
      grantedAt = undefined // after on, the next listed command asks
    } else if (arg) return { text: 'ask-once takes off, on, or nothing.' }
    return {
      text: isOff
        ? `ask-once is off until this conversation ends or is swapped: ${listed} run without its prompt. /ask-once on switches it back.`
        : `ask-once is on: ${listed} ask first, and a yes lasts ${lasts}. /ask-once off stops the asking for the rest of this conversation.`,
    }
  })

  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const verdict = await next(e)
    const command = (e.input as { command?: unknown } | null)?.command
    // A command that can't be read asks too.
    const isListed = !calls ? false : typeof command === 'string' ? calls.test(command) : true
    if (verdict.decision === 'deny' || !isListed || isGranted(await $.clock.now())) return verdict
    if (e.tool_use_id) asked.add(e.tool_use_id)
    return { decision: 'ask' as const, reason: `${$.plugin.name}: a yes covers ${listed} ${lasts}.` }
  }).catch(() => ({ decision: 'ask' as const, reason: 'ask-once: its guard failed.' }))

  // Reached only by a call that was allowed: one this guard asked about got a yes.
  on('tool.run', { tool: 'Bash' }, async ($, e, next) => {
    const isYes = e.tool_use_id !== undefined && asked.delete(e.tool_use_id)
    const isCovered = isYes || (!!calls?.test(e.command) && isGranted(await $.clock.now()))
    if (isCovered) grantedAt = await $.clock.now()
    const ran = await next(e)
    if (isCovered) grantedAt = await $.clock.now() // the pause counts from when the command ended
    return ran
  })
}
