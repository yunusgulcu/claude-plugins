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
  const isGranted = (now: number) =>
    grantedAt !== undefined && (minutes <= 0 || now - grantedAt < minutes * 60_000)

  // An in-process resume, clear or rewind swaps the conversation and keeps this module loaded:
  // the new one starts gated.
  on('session.load', ($, e, next) => {
    asked.clear()
    grantedAt = undefined
    return next(e)
  })

  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const verdict = await next(e)
    const command = (e.input as { command?: unknown } | null)?.command
    // A command that can't be read asks too.
    const isListed = !calls ? false : typeof command === 'string' ? calls.test(command) : true
    if (verdict.decision === 'deny' || !isListed || isGranted(await $.clock.now())) return verdict
    if (e.tool_use_id) asked.add(e.tool_use_id)
    return { decision: 'ask' as const, reason: `${$.plugin.name}: a yes covers ${names.trim().split(/[\s,]+/).join(', ')} ${lasts}.` }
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
