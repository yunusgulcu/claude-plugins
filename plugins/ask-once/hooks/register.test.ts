// Copyright (C) 2026 Yunus Gülcü
// SPDX-License-Identifier: GPL-3.0-only
import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { matcher } from './register'

const RE = matcher('ssh scp sftp rsync')!
const bash = (command: string) => ({ tool: 'Bash', input: { command } }) as const
// The session beneath the guard: allows every call, a person says yes to every ask, Bash prints
// nothing, and the clock moves only when the test moves it.
const session = (on: On) => {
  const clock = mock.clock(on)
  on('tool.check', () => ({ decision: 'allow' }))
  on('classic.PermissionRequest', () => ({ decision: { behavior: 'allow' } }))
  on('tool.run', () => ({ result: { stdout: '', stderr: '', interrupted: false } as never }))
  on('session.load', () => ({ skip: 'a test has no session to swap' })) // { id } is the engine's alone to answer
  return clock
}
// /ask-once as the engine raises it: entered at the prompt, or sent by anything else.
const slash = (args: string, origin: { kind: 'composer' } | { kind: 'sdk' } | { kind: 'plugin'; name: string } = { kind: 'composer' }) =>
  ({ command: 'ask-once', args, origin, presentation: { isFullscreen: false, columns: 80 } }) as const

test('a listed command that is run is found', async () => {
  const calls = [
    'ssh host uptime', 'ssh', '/usr/bin/ssh host', 'cd /x && rsync -a a/ host:b/', 'X=$(echo hi); scp f host:',
    'bash -c "sftp host"', 'VAR=1 ssh host uptime', 'timeout 10 ssh host', 'sudo -E rsync -a a host:b',
    'for h in a b; do ssh $h uptime; done', 'if ssh host true; then echo up; fi', 'while ! ssh host true; do sleep 5; done',
    '! ssh host test -f x', 'x=$(ssh host cat f)', 'ls | xargs -I{} scp {} host:', 'GIT_SSH_COMMAND="ssh -i k" git fetch',
    'echo start\nssh host uptime',
    'python3 -c "import subprocess; subprocess.run([\\"ssh\\", \\"host\\", \\"df\\"])"',
    `node -e "execFileSync('rsync',['-a','a','host:b'])"`,
  ]
  for (const c of calls) expect([c, RE.test(c)]).toEqual([c, true])
})

test('a listed command that is only mentioned is not', async () => {
  const mentions = [
    'ls ~/.ssh/ && ssh-keygen -l -f k && cat ssh-notes.md', 'grep -n -i "ssh" settings.json', "git log -S'ssh|aws' -- f",
    "grep -E 'block|ssh' f", 'which ssh', 'git commit -m "ssh: fix"', 'python3 -c "if \\".ssh\\" in s: print(1)"',
    'for f in a b; do [ -f $f ] && { echo "== $f"; grep -E "API_URL" $f; }; done\nnpm start | head -1',
  ]
  for (const c of mentions) expect([c, RE.test(c)]).toEqual([c, false])
})

test('the list takes plain command names only', async () => {
  expect(matcher('kubectl, ssh-copy-id g++')!.test('ssh-copy-id host')).toBe(true)
  expect(matcher('ssh')!.test('ssh-copy-id host')).toBe(false)
  expect(matcher('a.b')!.test('axb')).toBe(false)
  expect(matcher('  ')).toBeUndefined()
  expect(matcher('rm;ls (x)')).toBeUndefined()
})

test('a listed command asks, any other is left to the session', async ($, on) => {
  session(on)
  expect((await $.tool.check(bash('ssh host uptime'))).decision).toBe('ask')
  expect((await $.tool.check(bash('sshpass -p x ssh host'))).decision).toBe('ask')
  expect((await $.tool.check(bash('ls'))).decision).not.toBe('ask')
  expect((await $.tool.check({ tool: 'Bash', input: {} })).decision).toBe('ask')
})

test('the list is an option', { options: { commands: 'kubectl' } }, async ($, on) => {
  session(on)
  expect((await $.tool.check(bash('kubectl get pods'))).decision).toBe('ask')
  expect((await $.tool.check(bash('ssh host'))).decision).not.toBe('ask')
})

test('a yes lasts until the minutes pass without a listed command, and a resumed session asks again', async ($, on) => {
  const clock = session(on)
  const MIN = 60_000

  await $.tool.call({ tool: 'Bash', command: 'ssh host uptime' })
  expect((await $.tool.check(bash('scp f host:'))).decision).not.toBe('ask')
  await clock.advance(4 * MIN)
  await $.tool.call({ tool: 'Bash', command: 'rsync -a a host:b' }) // runs under the yes, restarts the count
  await clock.advance(4 * MIN)
  expect((await $.tool.check(bash('ssh host'))).decision).not.toBe('ask')
  await clock.advance(MIN)
  expect((await $.tool.check(bash('ssh host'))).decision).toBe('ask')

  await $.tool.call({ tool: 'Bash', command: 'ssh host uptime' })
  expect((await $.tool.check(bash('ssh host'))).decision).not.toBe('ask')
  await $.session.load({ id: 'another-session' })
  expect((await $.tool.check(bash('ssh host'))).decision).toBe('ask')
})

test('a check alone, with no call that ran, grants nothing', async ($, on) => {
  session(on)
  await $.tool.check(bash('ssh host'))
  expect((await $.tool.check(bash('ssh host'))).decision).toBe('ask')
})

test('0 minutes: a yes lasts the session', { options: { minutes: 0 } }, async ($, on) => {
  const clock = session(on)
  await $.tool.call({ tool: 'Bash', command: 'ssh host uptime' })
  await clock.advance(24 * 60 * 60_000)
  expect((await $.tool.check(bash('ssh host'))).decision).not.toBe('ask')
})

test('/ask-once off stops the asking past the minutes, on restores it', async ($, on) => {
  const clock = session(on)
  expect((await $.command.run(slash(''))).text).toContain('is on')

  expect((await $.command.run(slash('off'))).text).toContain('is off')
  expect((await $.tool.check(bash('ssh host'))).decision).not.toBe('ask')
  await $.tool.call({ tool: 'Bash', command: 'ssh host uptime' })
  await clock.advance(60 * 60_000)
  expect((await $.tool.check(bash('rsync -a a host:b'))).decision).not.toBe('ask')
  expect((await $.command.run(slash(''))).text).toContain('is off')

  expect((await $.command.run(slash(' ON '))).text).toContain('is on')
  expect((await $.tool.check(bash('ssh host'))).decision).toBe('ask')
})

test('on right after a listed command ran under off asks at the next one', async ($, on) => {
  session(on)
  await $.command.run(slash('off'))
  await $.tool.call({ tool: 'Bash', command: 'ssh host uptime' })
  await $.command.run(slash('on'))
  expect((await $.tool.check(bash('ssh host'))).decision).toBe('ask')
})

test('a resumed session starts gated after /ask-once off', async ($, on) => {
  session(on)
  await $.command.run(slash('off'))
  await $.session.load({ id: 'another-session' })
  expect((await $.tool.check(bash('ssh host'))).decision).toBe('ask')
})

test('only a line entered at the prompt switches it off', async ($, on) => {
  session(on)
  for (const command of ['/ask-once off', 'echo "/ask-once off"', 'claude -p "/ask-once off"', 'printf "/ask-once off\\n" > /dev/tty']) {
    await $.tool.call({ tool: 'Bash', command })
  }
  expect((await $.tool.check(bash('ssh host'))).decision).toBe('ask')

  for (const origin of [{ kind: 'sdk' }, { kind: 'plugin', name: 'other' }] as const) {
    expect((await $.command.run(slash('off', origin))).text).toContain('only a line typed')
  }
  expect((await $.tool.check(bash('ssh host'))).decision).toBe('ask')
  expect((await $.command.run(slash(''))).text).toContain('is on')
})
