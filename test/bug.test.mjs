import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  isBugItem,
  isBugLinkLabel,
  findBugLink,
  withBugTag,
  withoutBugTag,
  normalizeLinkUrl,
  mergeBugLink,
  isValidDateStr,
  nextWeekday,
  addDays,
} from '../src/client/utils.js'
import { TodoStore } from '../lib/store.js'

test('isBugItem recognizes the bug tag regardless of case or whitespace', () => {
  assert.equal(isBugItem({ tags: ['bug'] }), true)
  assert.equal(isBugItem({ tags: ['前端', ' BUG '] }), true)
  assert.equal(isBugItem({ tags: ['BugFix', '前端'] }), false)
  assert.equal(isBugItem({ tags: [] }), false)
  assert.equal(isBugItem({}), false)
  assert.equal(isBugItem(null), false)
})

test('bug link labels are recognized and other labels are not', () => {
  assert.equal(isBugLinkLabel('Bug 链接'), true)
  assert.equal(isBugLinkLabel('Bug link'), true)
  assert.equal(isBugLinkLabel('bug'), true)
  assert.equal(isBugLinkLabel('  bug   LINK '), true)
  assert.equal(isBugLinkLabel('BUG链接'), true)
  assert.equal(isBugLinkLabel('设计稿'), false)
  assert.equal(isBugLinkLabel(''), false)

  const links = [
    { label: '设计稿', url: 'https://a.example/design' },
    { label: 'Bug 链接', url: 'https://bug.example/1' },
  ]
  assert.deepEqual(findBugLink(links), { label: 'Bug 链接', url: 'https://bug.example/1' })
  assert.equal(findBugLink([{ label: 'PR', url: 'https://a.example/pr' }]), null)
  assert.equal(findBugLink(undefined), null)
})

test('withBugTag / withoutBugTag keep other tags and stay idempotent', () => {
  assert.deepEqual(withBugTag(['前端']), ['前端', 'bug'])
  assert.deepEqual(withBugTag(['bug', '前端']), ['bug', '前端'])
  assert.deepEqual(withBugTag([' BUG ']), [' BUG '])
  assert.deepEqual(withBugTag(undefined), ['bug'])
  assert.deepEqual(withoutBugTag(['bug', '前端', ' BUG ']), ['前端'])
  assert.deepEqual(withoutBugTag(undefined), [])
})

test('normalizeLinkUrl trims input and upgrades www links', () => {
  assert.equal(normalizeLinkUrl('  https://bug.example/1  '), 'https://bug.example/1')
  assert.equal(normalizeLinkUrl('www.bug.example/2'), 'https://www.bug.example/2')
  assert.equal(normalizeLinkUrl(''), '')
  assert.equal(normalizeLinkUrl(null), '')
})

test('mergeBugLink replaces the bug link and keeps every other link', () => {
  const links = [
    { label: '设计稿', url: 'https://a.example/design' },
    { label: 'Bug 链接', url: 'https://bug.example/old' },
  ]
  assert.deepEqual(mergeBugLink(links, 'https://bug.example/new', 'Bug 链接'), [
    { label: '设计稿', url: 'https://a.example/design' },
    { label: 'Bug 链接', url: 'https://bug.example/new' },
  ])
  assert.deepEqual(mergeBugLink(links, 'www.bug.example/new', 'Bug link'), [
    { label: '设计稿', url: 'https://a.example/design' },
    { label: 'Bug link', url: 'https://www.bug.example/new' },
  ])
  // Empty link removes the bug link but never touches the others.
  assert.deepEqual(mergeBugLink(links, '   ', 'Bug 链接'), [{ label: '设计稿', url: 'https://a.example/design' }])
  // Adding a bug link to an item that had none.
  assert.deepEqual(mergeBugLink([{ label: 'PR', url: 'https://a.example/pr' }], 'https://bug.example/9', 'Bug 链接'), [
    { label: 'PR', url: 'https://a.example/pr' },
    { label: 'Bug 链接', url: 'https://bug.example/9' },
  ])
})

test('a bug is stored like any other todo: summary title, bug tag, link, default progress', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-bug-'))
  const store = new TodoStore(path.join(dir, 'data.json'), { now: () => new Date(2026, 11, 21, 10, 0, 0) })
  const { results } = store.addItems({
    items: [{ title: '订单导出报错 500', tags: ['bug'], links: [{ label: 'Bug 链接', url: 'https://bug.example/1' }] }],
  })
  const item = results[0].item
  assert.equal(item.title, '订单导出报错 500')
  assert.deepEqual(item.tags, ['bug'])
  assert.deepEqual(item.links, [{ label: 'Bug 链接', url: 'https://bug.example/1' }])
  assert.equal(item.status, 'todo')
  assert.equal(item.progress, 0)
  assert.equal(item.priority, 'medium')
  assert.equal(isBugItem(item), true)
  assert.equal(findBugLink(item.links).url, 'https://bug.example/1')

  const fixed = store.updateItem(item.id, { status: 'done', note: '已修复' })
  assert.equal(fixed.status, 'done')
  assert.equal(fixed.progress, 100)
  assert.deepEqual(fixed.links, [{ label: 'Bug 链接', url: 'https://bug.example/1' }])
})

test('bug fix strategy stores planned steps, is editable, searchable and clearable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-fix-'))
  const clock = new Date(2026, 11, 23, 10, 0, 0)
  const store = new TodoStore(path.join(dir, 'data.json'), { now: () => clock })
  const { results } = store.addItems({
    items: [
      {
        title: '订单导出报错 500',
        tags: ['bug'],
        fixStrategy: '1. 先调研\n2. 在 unknown 落地代码\n3. 再分别改对应提示词',
        fixDue: '2026-12-25',
      },
    ],
  })
  const item = results[0].item
  assert.equal(item.fixStrategy, '先调研\n在 unknown 落地代码\n再分别改对应提示词')
  assert.equal(item.fixDue, '2026-12-25')
  assert.equal(item.fixNodes, undefined)

  // Whole-field replace: a single line with inline numbering is split into steps.
  const inline = store.updateItem(item.id, { fixStrategy: '1. 先调研，2. 在unknown落地代码 3. 再分别改对应提示词' })
  assert.equal(inline.fixStrategy, '先调研\n在unknown落地代码\n再分别改对应提示词')
  const edited = store.updateItem(item.id, { fixStrategy: '先调研\n补单测\n回归验证' })
  assert.equal(edited.fixStrategy, '先调研\n补单测\n回归验证')

  // Other updates never drop the strategy.
  const due = store.updateItem(item.id, { fixDue: '2026/12/30' })
  assert.equal(due.fixDue, '2026-12-30')
  assert.equal(due.fixStrategy, '先调研\n补单测\n回归验证')
  assert.throws(() => store.updateItem(item.id, { fixDue: '2026-02-31' }), /无效日期/)

  // Reload from disk and search by strategy step text.
  const reloaded = new TodoStore(path.join(dir, 'data.json'), { now: () => clock })
  assert.equal(reloaded.data.items[0].fixDue, '2026-12-30')
  assert.equal(reloaded.data.items[0].fixStrategy, '先调研\n补单测\n回归验证')
  assert.equal(reloaded.query({ keyword: '回归验证' }).items.length, 1)
  assert.equal(reloaded.query({ keyword: '2026-12-30' }).items.length, 1)

  // Clearing empties the strategy; fixDue helpers unchanged.
  const cleared = reloaded.updateItem(item.id, { fixStrategy: '   ' })
  assert.equal(cleared.fixStrategy, '')
  assert.equal(reloaded.updateItem(item.id, { fixDue: '' }).fixDue, '')
  assert.equal(reloaded.updateItem(item.id, { fixDue: 'tomorrow' }).fixDue, '2026-12-24')

  // A plain todo may carry a planned date without any bug fields.
  const plain = reloaded.addItems({ items: [{ title: '写接口文档', fixDue: '2026-12-26' }] }).results[0].item
  assert.equal(plain.fixDue, '2026-12-26')
  assert.equal(plain.fixStrategy, '')
})

test('legacy repair-process nodes and old fixStrategy text migrate into fix strategy steps', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-legacy-'))
  const file = path.join(dir, 'data.json')
  fs.writeFileSync(file, JSON.stringify({
    items: [
      {
        id: 't_legacy1', date: '2026-12-21', title: '老 Bug', detail: '',
        fixNodes: [
          { id: 'n1', at: '2026-12-22T02:00:00.000Z', text: '先调研' },
          { id: 'n2', at: '2026-12-22T03:00:00.000Z', text: '在 unknown 落地代码' },
        ],
        fixDue: '2026-12-25',
        status: 'doing', progress: 30, priority: 'medium', tags: ['bug'], links: [], createdAt: '2026-12-21T01:00:00.000Z', updatedAt: '2026-12-22T02:00:00.000Z', history: [],
      },
      {
        id: 't_legacy2', date: '2026-12-21', title: '更老的 Bug', detail: '', fixStrategy: '1. 复现问题\n2. 定位原因', fixDue: '2026-12-25',
        status: 'todo', progress: 0, priority: 'medium', tags: ['bug'], links: [], createdAt: '2026-12-21T01:00:00.000Z', updatedAt: '2026-12-22T02:00:00.000Z', history: [],
      },
    ],
  }))
  const store = new TodoStore(file, { now: () => new Date(2026, 11, 23, 10, 0, 0) })
  const [a, b] = store.data.items
  assert.equal(a.fixStrategy, '先调研\n在 unknown 落地代码')
  assert.equal(a.fixNodes, undefined)
  assert.equal(b.fixStrategy, '复现问题\n定位原因')
  assert.equal(store.query({ date: '2026-12-21', keyword: '落地代码' }).items.length, 1)
  // Next write persists the migrated shape.
  store.updateItem(a.id, { fixStrategy: '先调研\n在 unknown 落地代码\n补单测' })
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(raw.items[0].fixNodes, undefined)
  assert.equal(raw.items[0].fixStrategy, '先调研\n在 unknown 落地代码\n补单测')
  assert.equal(raw.items[1].fixStrategy, '复现问题\n定位原因')
})

test('date picker helpers validate dates and find next weekday', () => {
  assert.equal(isValidDateStr('2026-12-25'), true)
  assert.equal(isValidDateStr('2026-02-31'), false)
  assert.equal(isValidDateStr('2026/12/25'), false)
  assert.equal(isValidDateStr(''), false)
  // 2026-12-23 is a Wednesday, 2026-12-21 is a Monday.
  assert.equal(nextWeekday('2026-12-23', 1), '2026-12-28')
  assert.equal(nextWeekday('2026-12-21', 1), '2026-12-28')
  assert.equal(addDays('2026-12-23', 1), '2026-12-24')
})
