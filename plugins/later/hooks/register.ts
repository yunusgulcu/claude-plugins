// Copyright (C) 2026 Yunus Gülcü
// SPDX-License-Identifier: GPL-3.0-only
import type { EngineInterface, Register } from 'claude-code'

// Nothing here puts the list in a session's context by itself: /later prints for
// the person alone, the reminder is a toast, and the model's `later` tool waits
// behind ToolSearch until the person asks for the list.

export type Item = { id: number; text: string; due?: string; after?: number; added: string; cwd: string; session: string }
export type List = { nextId: number; items: Item[] }

const KEY = 'list'
const TOOL = 'mcp__later__later'
const EMPTY: List = { nextId: 1, items: [] }
const WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
}
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const ISO = /^\d{4}-\d{2}-\d{2}$/

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const toNum = (s: string) => WORDS[s.toLowerCase()] ?? Number(s)
const where = (cwd: string) => cwd.split('/').filter(Boolean).pop() ?? cwd

function shift(from: Date, n: number, unit: string): Date {
  const d = new Date(from)
  const u = unit.toLowerCase()
  if (u.startsWith('mo')) d.setMonth(d.getMonth() + n)
  else d.setDate(d.getDate() + (u.startsWith('w') ? 7 * n : n))
  return d
}

// Pulls one "when" phrase out of a typed item. A number in words needs "in"/"after"
// before it or "from now"/"later" after it, so "fix a day-one bug" stays text.
export function parseWhen(input: string, now: Date): { text: string; due?: string } {
  const num = `(\\d+|${Object.keys(WORDS).join('|')})`
  const unit = '(days?|weeks?|months?)'
  // Each rule gets its first two capture groups.
  const rules: [RegExp, (a: string, b: string) => Date][] = [
    [/\b(?:on |by |until )?(\d{4}-\d{2}-\d{2})\b/i, a => new Date(`${a}T00:00:00`)],
    [new RegExp(`\\b(?:in|after) ${num} ${unit}\\b(?: from now| later)?`, 'i'), (a, b) => shift(now, toNum(a), b)],
    [new RegExp(`\\b${num} ${unit} (?:from now|later)\\b`, 'i'), (a, b) => shift(now, toNum(a), b)],
    [/^(\d+)(d|w|mo)\b/i, (a, b) => shift(now, Number(a), b === 'd' ? 'day' : b)],
    [/\btomorrow\b/i, () => shift(now, 1, 'day')],
    [/\bnext (week|month)\b/i, a => shift(now, 1, a)],
    [new RegExp(`\\b(?:on|next|by|until) (${WEEKDAYS.join('|')})\\b`, 'i'), a => {
      const ahead = (WEEKDAYS.indexOf(a.toLowerCase()) - now.getDay() + 7) % 7 || 7
      return shift(now, ahead, 'day')
    }],
  ]
  for (const [re, when] of rules) {
    const m = input.match(re)
    if (!m) continue
    const due = when(m[1] ?? '', m[2] ?? '')
    if (Number.isNaN(due.getTime())) continue
    const text = input.replace(m[0], ' ').replace(/\s+/g, ' ').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '')
    return { text, due: ymd(due) }
  }
  return { text: input.trim() }
}

// "after #3" links an item to item 3: it stays hidden until 3 is done.
export function takeAfter(input: string): { rest: string; after?: number } {
  const m = input.match(/\bafter #(\d+)\b/i)
  if (!m) return { rest: input }
  return { rest: input.replace(m[0], ' ').replace(/\s+/g, ' ').trim(), after: Number(m[1]) }
}

const has = (list: List, id: number) => list.items.some(i => i.id === id)

// Open: its day has come and the item it waits on is done (gone from the list).
export const isOpen = (list: List, i: Item, today: string) =>
  (!i.due || i.due <= today) && !(i.after && has(list, i.after))

// Whether making `id` wait on `target` would close a loop, leaving both hidden for good.
export function loops(list: List, id: number, target: number): boolean {
  let at: number | undefined = target
  for (let hops = 0; at !== undefined && hops <= list.items.length; hops++) {
    if (at === id) return true
    at = list.items.find(i => i.id === at)?.after
  }
  return false
}

// Removing an item releases the items that waited on it.
export function without(list: List, id: number): List {
  return {
    ...list,
    items: list.items
      .filter(i => i.id !== id)
      .map(i => {
        if (i.after !== id) return i
        const { after: _done, ...rest } = i
        return rest
      }),
  }
}

// Reminders are dated items whose day has come; undated items never remind.
export const remindersDue = (list: List, today: string) =>
  list.items.filter(i => i.due && isOpen(list, i, today))

export function render(list: List, today: string, all: boolean): string {
  const open = list.items.filter(i => isOpen(list, i, today))
  const waiting = list.items
    .filter(i => !isOpen(list, i, today))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'))
  const line = (i: Item) => {
    const when = !i.due ? '' : i.due > today ? `, shows ${i.due}` : `, due ${i.due}`
    const after = i.after ? `, after #${i.after}` : ''
    return `  #${i.id}  ${i.text}   · ${where(i.cwd)}, added ${i.added}${when}${after}`
  }
  const out = open.length ? [`${open.length} open`, ...open.map(line)] : ['Nothing open']
  const nextDate = waiting.find(i => i.due && i.due > today)?.due
  if (waiting.length && all) out.push('Waiting:', ...waiting.map(line))
  else if (waiting.length) out.push(`${waiting.length} waiting${nextDate ? `, next shows ${nextDate}` : ''} (/later all)`)
  if (list.items.length) out.push('/later do N sends one to Claude · /later done N removes it')
  return out.join('\n')
}

async function load($: EngineInterface) {
  const held = await $.store.get(KEY, { isVersioned: true })
  return { list: (held.value as List | undefined) ?? EMPTY, version: held.version }
}

// Versioned write: two sessions changing the list at once never lose an item.
async function change($: EngineInterface, fn: (list: List) => List): Promise<List> {
  for (let tries = 0; tries < 5; tries++) {
    const { list, version } = await load($)
    const next = fn(list)
    if ((await $.store.set(KEY, next, { ifVersion: version })).isSet) return next
  }
  throw new Error('later: the list kept changing underneath, try again')
}

async function add(
  $: EngineInterface,
  text: string,
  due: string | undefined,
  after: number | undefined,
  today: string,
): Promise<Item> {
  const cwd = await $.session.cwd()
  const session = await $.session.id()
  const shows = due && due > today ? due : undefined
  const saved = await change($, l => ({
    nextId: l.nextId + 1,
    items: [
      ...l.items,
      { id: l.nextId, text, added: today, cwd, session, ...(shows && { due: shows }), ...(after && { after }) },
    ],
  }))
  return saved.items[saved.items.length - 1] as Item
}

// Removes item `id` and answers the items that removal opened.
async function remove($: EngineInterface, id: number, today: string): Promise<Item[]> {
  let freed: Item[] = []
  await change($, l => {
    freed = l.items.filter(i => i.after === id)
    return without(l, id)
  })
  return freed.filter(i => !i.due || i.due <= today)
}

const todayOf = async ($: EngineInterface) => ymd(new Date(await $.clock.now()))
const show = (text: string) => ({ text, isTextDisplayOnly: true as const })
// A plugin tool's result must be a string: an object fails the call after the hook ran.
const answer = (text: string) => ({ result: text })

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'later',
      description: 'Later list: add an item (optionally "in 1 week", "after #3"), list it, do N, done N',
      argumentHint: '[item [when] [after #N]] | all | do N | done N',
    })
    await $.tool.register({
      name: 'later',
      description:
        "The user's later list: things put off to a later day or session, with dated reminders, shared by every session. " +
        'Not every todo belongs here, but "add it to later" always does. ' +
        'list: every item with its id, date, link, folder, session and whether it is open. ' +
        'add: save `text`, worded so a session weeks from now, without this conversation, knows what to do and where ' +
        '(repo, file, PR, ticket, link); `due` (YYYY-MM-DD) is the day it starts showing and reminding, left out for no date; ' +
        '`after` (an item id) keeps it hidden until that item is removed, for work that waits on other work: add the ' +
        'awaited work first when it is not on the list. update: change `text`, `due` ("" clears it) and/or `after` ' +
        '(0 clears it) of item `id`. remove: delete item `id` once done; items waiting on it open.',
      whenToUse: 'The user asks to add something to later, to read or triage their later list, or for a reminder on a later day.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { enum: ['list', 'add', 'update', 'remove'] },
          id: { type: 'integer' },
          text: { type: 'string' },
          due: { type: 'string' },
          after: { type: 'integer' },
        },
        required: ['action'],
      },
    })
    const started = await next(e)
    if (e.isInteractive) {
      const due = remindersDue((await load($)).list, await todayOf($))
      const [first] = due
      if (due.length === 1 && first) $.ui.toast(`Reminder: #${first.id} ${first.text}`)
      else if (due.length > 1) $.ui.toast(`${due.length} reminders due · /later`)
    }
    return started
  })

  on('command.run', { command: 'later' }, async ($, e) => {
    const args = e.args.trim()
    const now = new Date(await $.clock.now())
    const today = ymd(now)

    if (!args || args.toLowerCase() === 'all') {
      return show(render((await load($)).list, today, args !== ''))
    }

    const picked = args.match(/^(do|done)\s+#?(\d+)$/i)
    if (picked) {
      const id = Number(picked[2])
      const item = (await load($)).list.items.find(i => i.id === id)
      if (!item) return show(`No item #${id}`)
      if (picked[1]?.toLowerCase() === 'done') {
        const opened = await remove($, id, today)
        return show([`Removed #${id} ${item.text}`, ...opened.map(i => `Now open: #${i.id} ${i.text}`)].join('\n'))
      }
      await $.prompt.submit({
        text: `From my later list (#${id}, added ${item.added} in ${item.cwd}, session ${item.session}): ${item.text}`,
        asUser: true,
        consent: `Typed /later do ${id}`,
      })
      return show(`Sent #${id} to Claude. /later done ${id} once it's finished.`)
    }

    const { rest, after } = takeAfter(args)
    const { text, due } = parseWhen(rest, now)
    if (!text) return show('Nothing to add.')
    if (after && !has((await load($)).list, after)) return show(`No item #${after} to wait on`)
    const item = await add($, text, due, after, today)
    const when = [item.due && `shows ${item.due}`, item.after && `opens when #${item.after} is done`].filter(Boolean)
    // Typed words are saved as they are: "after I finish X" links nothing.
    const hint = !item.after && /\bafter\b/i.test(item.text)
      ? '\nNot linked to anything. To wait on another item, write "after #N", or ask Claude to add it.'
      : ''
    return show(`Added #${item.id} ${item.text} (${when.length ? when.join(', ') : 'no date, so no reminder'})${hint}`)
  })

  on('tool.run', { tool: TOOL }, async ($, e) => {
    const { action, id, text, due, after } = e as unknown as {
      action?: string; id?: number; text?: string; due?: string; after?: number
    }
    const today = await todayOf($)
    if (due && !ISO.test(due)) return { deny: `due must be YYYY-MM-DD, got "${due}"` }
    const { list } = await load($)
    if (after && !has(list, after)) return { deny: `No item #${after} to wait on.` }

    if (action === 'list') {
      if (!list.items.length) return answer('The later list is empty.')
      const rows = list.items.map(i => JSON.stringify({ ...i, open: isOpen(list, i, today) }))
      return answer(`Today is ${today}.\n` + rows.join('\n'))
    }
    if (action === 'add') {
      if (!text?.trim()) return { deny: 'add needs text' }
      const item = await add($, text.trim(), due, after, today)
      return answer(`Added #${item.id}${item.due ? `, shows ${item.due}` : ', no date'}${item.after ? `, after #${item.after}` : ''}.`)
    }
    if (id === undefined || !has(list, id)) return { deny: `No item #${id} on the later list.` }
    if (action === 'remove') {
      const opened = await remove($, id, today)
      return answer(`Removed #${id}.${opened.length ? ` Now open: ${opened.map(i => `#${i.id}`).join(', ')}.` : ''}`)
    }
    if (action === 'update') {
      if (after && loops(list, id, after)) return { deny: `#${id} after #${after} would leave both waiting on each other.` }
      await change($, l => ({
        ...l,
        items: l.items.map(i => {
          if (i.id !== id) return i
          const { due: _due, after: _after, ...rest } = i
          const nextDue = due === undefined ? i.due : due > today ? due : undefined
          const nextAfter = after === undefined ? i.after : after || undefined
          return {
            ...rest,
            ...(text?.trim() && { text: text.trim() }),
            ...(nextDue && { due: nextDue }),
            ...(nextAfter && { after: nextAfter }),
          }
        }),
      }))
      return answer(`Updated #${id}.`)
    }
    return { deny: 'action must be list, add, update or remove' }
  })
}
