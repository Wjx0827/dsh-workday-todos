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

test('bug repair-process nodes are append-only, timestamped, searchable and editable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-fix-'))
  let clock = new Date(2026, 11, 23, 10, 0, 0)
  const now = () => clock
  const store = new TodoStore(path.join(dir, 'data.json'), { now })
  const { results } = store.addItems({
    items: [
      {
        title: '订单导出报错 500',
        tags: ['bug'],
        fixNodes: ['先复现问题'],
        fixDue: '2026-12-25',
      },
    ],
  })
  const item = results[0].item
  assert.equal(item.fixNodes.length, 1)
  assert.equal(item.fixNodes[0].text, '先复现问题')
  assert.equal(item.fixNodes[0].at, clock.toISOString())
  assert.ok(item.fixNodes[0].id)
  assert.equal(item.fixDue, '2026-12-25')
  assert.equal(item.fixStrategy, undefined)

  // Appending: one node per non-empty line, stamped with the current time, earlier nodes untouched.
  clock = new Date(2026, 11, 23, 11, 30, 0)
  const appended = store.updateItem(item.id, { addFixNode: '  调试了重试提示词\n\n增加了重试次数上限  ' })
  assert.deepEqual(appended.fixNodes.map((n) => n.text), ['先复现问题', '调试了重试提示词', '增加了重试次数上限'])
  assert.equal(appended.fixNodes[1].at, clock.toISOString())
  assert.equal(appended.fixNodes[2].at, clock.toISOString())
  assert.notEqual(appended.fixNodes[1].id, appended.fixNodes[2].id)
  assert.equal(appended.fixNodes[0].at, new Date(2026, 11, 23, 10, 0, 0).toISOString())
  assert.equal(appended.fixNodes[0].text, '先复现问题')

  // Other updates never drop the nodes.
  const due = store.updateItem(item.id, { fixDue: '2026/12/30' })
  assert.equal(due.fixDue, '2026-12-30')
  assert.equal(due.fixNodes.length, 3)
  assert.throws(() => store.updateItem(item.id, { fixDue: '2026-02-31' }), /无效日期/)
  assert.throws(() => store.updateItem(item.id, { addFixNode: '   ' }), /不能为空/)

  // Full edit from the UI: keep ids/timestamps of existing nodes, stamp new ones, drop blanks, allow removal.
  clock = new Date(2026, 11, 23, 14, 0, 0)
  const first = appended.fixNodes[0]
  const edited = store.updateItem(item.id, {
    fixNodes: [
      { id: first.id, text: '先复现问题（已确认）' },
      { text: '补了单测' },
      { id: appended.fixNodes[2].id, text: '   ' },
    ],
  })
  assert.equal(edited.fixNodes.length, 2)
  assert.equal(edited.fixNodes[0].id, first.id)
  assert.equal(edited.fixNodes[0].at, first.at)
  assert.equal(edited.fixNodes[0].text, '先复现问题（已确认）')
  assert.equal(edited.fixNodes[1].text, '补了单测')
  assert.equal(edited.fixNodes[1].at, clock.toISOString())
  assert.notEqual(edited.fixNodes[1].id, first.id)

  // Reload from disk and search by node text.
  const reloaded = new TodoStore(path.join(dir, 'data.json'), { now })
  assert.equal(reloaded.data.items[0].fixDue, '2026-12-30')
  assert.deepEqual(reloaded.data.items[0].fixNodes.map((n) => n.text), ['先复现问题（已确认）', '补了单测'])
  assert.equal(reloaded.query({ keyword: '单测' }).items.length, 1)
  assert.equal(reloaded.query({ keyword: '2026-12-30' }).items.length, 1)

  // Clearing removes all nodes; fixDue helpers unchanged.
  const cleared = reloaded.updateItem(item.id, { fixNodes: [] })
  assert.deepEqual(cleared.fixNodes, [])
  assert.equal(reloaded.updateItem(item.id, { fixDue: '' }).fixDue, '')
  assert.equal(reloaded.updateItem(item.id, { fixDue: 'tomorrow' }).fixDue, '2026-12-24')

  // A plain todo may carry a planned date without any bug fields.
  const plain = reloaded.addItems({ items: [{ title: '写接口文档', fixDue: '2026-12-26' }] }).results[0].item
  assert.equal(plain.fixDue, '2026-12-26')
  assert.deepEqual(plain.fixNodes, [])
})

test('legacy fixStrategy data is migrated into repair-process nodes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-legacy-'))
  const file = path.join(dir, 'data.json')
  fs.writeFileSync(file, JSON.stringify({
    items: [{
      id: 't_legacy1', date: '2026-12-21', title: '老 Bug', detail: '', fixStrategy: '1. 复现问题\n2. 定位原因', fixDue: '2026-12-25',
      status: 'doing', progress: 30, priority: 'medium', tags: ['bug'], links: [], createdAt: '2026-12-21T01:00:00.000Z', updatedAt: '2026-12-22T02:00:00.000Z', history: [],
    }],
  }))
  const store = new TodoStore(file, { now: () => new Date(2026, 11, 23, 10, 0, 0) })
  const item = store.data.items[0]
  assert.equal(item.fixStrategy, undefined)
  assert.deepEqual(item.fixNodes.map((n) => n.text), ['1. 复现问题', '2. 定位原因'])
  assert.equal(item.fixNodes[0].at, '2026-12-22T02:00:00.000Z')
  assert.equal(store.query({ date: '2026-12-21', keyword: '定位原因' }).items.length, 1)
  // Next write persists the migrated shape.
  store.updateItem(item.id, { addFixNode: '补了单测' })
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(raw.items[0].fixStrategy, undefined)
  assert.deepEqual(raw.items[0].fixNodes.map((n) => n.text), ['1. 复现问题', '2. 定位原因', '补了单测'])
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
