// Copyright (C) 2026 Yunus Gülcü
// SPDX-License-Identifier: GPL-3.0-only
import { expect, test } from 'claude-code/testing'

import { isOpen, loops, parseWhen, remindersDue, render, takeAfter, without } from './register'

// 2026-12-10 is a Thursday.
const NOW = new Date('2026-12-10T15:00:00')
const TODAY = '2026-12-10'
const AT = { added: '2026-12-01', cwd: '/home/me/project', session: 's1' }
const LIST = {
  nextId: 4,
  items: [
    { id: 1, text: 'undated', ...AT },
    { id: 2, text: 'due today', due: TODAY, ...AT },
    { id: 3, text: 'next week', due: '2026-12-17', ...AT },
  ],
}

test('a when-phrase is pulled out of the item and dated', async () => {
  const cases: [string, string, string | undefined][] = [
    ['follow up one week from now', 'follow up', '2026-12-17'],
    ['in 3 days check on it', 'check on it', '2026-12-13'],
    ['look at it again in a week', 'look at it again', '2026-12-17'],
    ['2w task A', 'task A', '2026-12-24'],
    ['task B next month', 'task B', '2027-01-10'],
    ['task C tomorrow', 'task C', '2026-12-11'],
    ['task D on friday', 'task D', '2026-12-11'],
    ['task E next thursday', 'task E', '2026-12-17'],
    ['task F by 2027-01-05', 'task F', '2027-01-05'],
    ['fix a day-one bug', 'fix a day-one bug', undefined],
    ['tweak the 3d view', 'tweak the 3d view', undefined],
    ['plain item', 'plain item', undefined],
  ]
  for (const [input, text, due] of cases) {
    expect(parseWhen(input, NOW)).toEqual(due ? { text, due } : { text })
  }
})

test('only dated items whose day has come remind', async () => {
  expect(remindersDue(LIST, TODAY).map(i => i.id)).toEqual([2])
  expect(remindersDue(LIST, '2026-12-17').map(i => i.id)).toEqual([2, 3])
})

test('the list shows what is open and counts what waits', async () => {
  const short = render(LIST, TODAY, false)
  expect(short).toContain('2 open')
  expect(short).toContain('#1  undated')
  expect(short).toContain(`due ${TODAY}`)
  expect(short).not.toContain('#3')
  expect(short).toContain('1 waiting, next shows 2026-12-17')

  expect(render(LIST, TODAY, true)).toContain('#3  next week')
  expect(render({ nextId: 1, items: [] }, TODAY, false)).toBe('Nothing open')
})

test('"after #N" is pulled out; "after 3 days" stays a date', async () => {
  expect(takeAfter('task X after #3')).toEqual({ rest: 'task X', after: 3 })
  expect(takeAfter('after 3 days check on it')).toEqual({ rest: 'after 3 days check on it' })
})

test('an item waits until the item it follows is done, then opens', async () => {
  const linked = {
    nextId: 6,
    items: [
      { id: 1, text: 'build Y', ...AT },
      { id: 4, text: 'ship X', after: 1, ...AT },
      { id: 5, text: 'announce X', after: 4, due: '2026-12-17', ...AT },
    ],
  }
  const y = linked.items[0]!
  const x = linked.items[1]!
  expect(isOpen(linked, x, TODAY)).toBe(false)
  expect(render(linked, TODAY, false)).toContain('2 waiting, next shows 2026-12-17')
  expect(render(linked, TODAY, true)).toContain('#4  ship X   · project, added 2026-12-01, after #1')

  const done = without(linked, y.id)
  expect(done.items.find(i => i.id === 4)).toEqual({ id: 4, text: 'ship X', ...AT })
  expect(isOpen(done, x, TODAY)).toBe(true)
  // A dated reminder that still waits on another item stays quiet.
  expect(remindersDue(without(done, 4), '2026-12-17').map(i => i.id)).toEqual([5])
  expect(remindersDue(done, '2026-12-17')).toEqual([])
})

test('a link that would loop back is caught', async () => {
  const chain = { nextId: 4, items: [{ id: 1, text: 'a', ...AT }, { id: 2, text: 'b', after: 1, ...AT }] }
  expect(loops(chain, 1, 2)).toBe(true)
  expect(loops(chain, 2, 1)).toBe(false)
  expect(loops(chain, 1, 1)).toBe(true)
})
