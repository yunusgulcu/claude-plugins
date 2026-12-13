// Copyright (C) 2026 Yunus Gülcü
// SPDX-License-Identifier: GPL-3.0-only
import type { Register } from 'claude-code'

// /tts runs tts.sh itself, at once, even mid-turn: a skill would wait for the turn
// to end and then for Claude to echo the script's line back.
export const register: Register = on => {
  // Mid-turn the transcript shows /tts's line only once the turn ends, so then it is also a toast.
  let turning = false
  on('turn.start', async ($, e, next) => { if (!e.agentId) turning = true; return next(e) })
  on('turn.complete', async ($, e, next) => { if (!e.agentId) turning = false; return next(e) })

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'tts',
      description: 'Stops what is being read and shows the speech level; all, important or off sets the level',
      argumentHint: '[all | important | off | again | volume 1-100 | speed 0.5-2]',
      immediate: true,
    })
    return next(e)
  })

  on('command.run', { command: 'tts' }, async ($, e) => {
    const env = await $.process.hookEnv()
    const data = env.CLAUDE_PLUGIN_DATA ?? ''
    const { stdout } = await $.process.run(
      ['bash', `${env.CLAUDE_PLUGIN_ROOT}/scripts/tts.sh`, 'command', data, env.CLAUDE_CODE_SESSION_ID ?? 'none',
        ...e.args.trim().split(/\s+/).filter(Boolean)],
      { env, cwd: data }, // never the project folder: see tts.sh
    )
    const text = stdout.trim()
    if (turning) $.ui.toast(text)
    return { text, isTextDisplayOnly: true as const }
  })
}
