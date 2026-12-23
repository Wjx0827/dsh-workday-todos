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

test('bug fix strategy and due date are stored, validated, searchable and cleared', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-fix-'))
  const now = () => new Date(2026, 11, 23, 10, 0, 0)
  const store = new TodoStore(path.join(dir, 'data.json'), { now })
  const { results } = store.addItems({
    items: [
      {
        title: '订单导出报错 500',
        tags: ['bug'],
        fixStrategy: '  先复现 → 改重试逻辑 → 补单测  ',
        fixDue: '2026-12-25',
      },
    ],
  })
  const item = results[0].item
  assert.equal(item.fixStrategy, '先复现 → 改重试逻辑 → 补单测')
  assert.equal(item.fixDue, '2026-12-25')

  const reloaded = new TodoStore(path.join(dir, 'data.json'), { now })
  assert.equal(reloaded.data.items[0].fixDue, '2026-12-25')
  assert.equal(reloaded.data.items[0].fixStrategy, '先复现 → 改重试逻辑 → 补单测')
  assert.equal(reloaded.query({ keyword: '重试' }).items.length, 1)
  assert.equal(reloaded.query({ keyword: '2026-12-25' }).items.length, 1)

  const updated = reloaded.updateItem(item.id, { fixDue: '2026/12/30', fixStrategy: '' })
  assert.equal(updated.fixDue, '2026-12-30')
  assert.equal(updated.fixStrategy, '')
  assert.throws(() => reloaded.updateItem(item.id, { fixDue: '2026-02-31' }), /无效日期/)
  assert.equal(reloaded.updateItem(item.id, { fixDue: '' }).fixDue, '')
  assert.equal(reloaded.updateItem(item.id, { fixDue: 'tomorrow' }).fixDue, '2026-12-24')

  // A plain todo may carry a planned date without any bug fields.
  const plain = reloaded.addItems({ items: [{ title: '写接口文档', fixDue: '2026-12-26' }] }).results[0].item
  assert.equal(plain.fixDue, '2026-12-26')
  assert.equal(plain.fixStrategy, '')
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
