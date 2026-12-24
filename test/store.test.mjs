import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { TodoError, TodoStore, computeStats, normalizeDate, shiftDate } from '../lib/store.js'
import { formatAdded, formatQuery, formatReordered, formatSettings, formatUpdated } from '../lib/format.js'

function tempStore(nowRef) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-test-'))
  const file = path.join(dir, 'data.json')
  const store = new TodoStore(file, { now: () => nowRef.date })
  return { store, file, dir }
}

test('addItems derives status/progress and fills defaults', () => {
  const nowRef = { date: new Date(2026, 11, 18, 10, 30, 0) }
  const { store } = tempStore(nowRef)
  const { date, results } = store.addItems({
    project: 'my-app',
    branch: 'feature/login',
    items: [
      { title: '修复登录页 bug。' },
      { title: '写接口文档', progress: 60 },
      { title: '发布 v1.2', status: 'done' },
      { title: '评审设计稿', status: 'doing' },
    ],
  })
  assert.equal(date, '2026-12-18')
  assert.equal(results.length, 4)
  const [a, b, c, d] = results.map((r) => r.item)
  assert.equal(a.title, '修复登录页 bug')
  assert.equal(a.status, 'todo')
  assert.equal(a.progress, 0)
  assert.equal(a.priority, 'medium')
  assert.equal(a.project, 'my-app')
  assert.equal(a.branch, 'feature/login')
  assert.equal(b.status, 'doing')
  assert.equal(b.progress, 60)
  assert.equal(c.status, 'done')
  assert.equal(c.progress, 100)
  assert.ok(c.completedAt)
  assert.equal(d.status, 'doing')
  assert.equal(d.progress, 50)
  assert.equal(a.history.length, 1)
})

test('addItems merges same-title item on the same date and appends history', () => {
  const nowRef = { date: new Date(2026, 11, 18, 10, 30, 0) }
  const { store } = tempStore(nowRef)
  const first = store.addItems({ items: [{ title: '修复登录页 bug', progress: 30 }] })
  const id = first.results[0].item.id
  nowRef.date = new Date(2026, 11, 18, 14, 0, 0)
  const second = store.addItems({ items: [{ title: '修复登录页 bug', progress: 80, note: '联调通过', links: [{ label: 'PR', url: 'https://example.com/pr/1' }], tags: ['bug'] }] })
  assert.equal(second.results[0].merged, true)
  assert.equal(second.results[0].item.id, id)
  assert.equal(store.data.items.length, 1)
  const item = store.data.items[0]
  assert.equal(item.progress, 80)
  assert.equal(item.status, 'doing')
  assert.equal(item.links.length, 1)
  assert.deepEqual(item.tags, ['bug'])
  assert.equal(item.history.length, 2)
  assert.equal(item.history[1].note, '联调通过')
  // a different date is a different item
  store.addItems({ date: '2026-12-17', items: [{ title: '修复登录页 bug' }] })
  assert.equal(store.data.items.length, 2)
})

test('updateItem transitions status/progress consistently and records history', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store } = tempStore(nowRef)
  const { item } = store.addItems({ items: [{ title: '任务 A', progress: 20 }] }).results[0]
  const id = item.id

  nowRef.date = new Date(2026, 11, 18, 10, 0, 0)
  store.updateItem(id, { progress: 100 })
  assert.equal(item.status, 'done')
  assert.equal(item.progress, 100)
  assert.ok(item.completedAt)
  assert.equal(item.history.length, 2)

  nowRef.date = new Date(2026, 11, 18, 11, 0, 0)
  store.updateItem(id, { status: 'doing', note: '发现回归，重新打开' })
  assert.equal(item.status, 'doing')
  assert.equal(item.progress, 50)
  assert.equal(item.completedAt, null)
  assert.equal(item.history.length, 3)

  store.updateItem(id, { status: 'todo' })
  assert.equal(item.progress, 0)

  store.updateItem(id, { progress: 45 })
  assert.equal(item.status, 'doing')
  store.updateItem(id, { progress: 0 })
  assert.equal(item.status, 'todo')

  // metadata-only change does not append history
  const hist = item.history.length
  store.updateItem(id, { detail: '补充说明', addTags: ['前端', '前端'], addLinks: [{ label: '文档', url: 'https://example.com/doc' }] })
  assert.equal(item.detail, '补充说明')
  assert.deepEqual(item.tags, ['前端'])
  assert.equal(item.links.length, 1)
  assert.equal(item.history.length, hist)

  // note without progress change still appends history
  store.updateItem(id, { note: '等待评审' })
  assert.equal(item.history.length, hist + 1)
  assert.equal(item.history[item.history.length - 1].note, '等待评审')
})

test('updateItem validates input and throws TodoError', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store } = tempStore(nowRef)
  const { item } = store.addItems({ items: [{ title: '任务 B' }] }).results[0]
  assert.throws(() => store.updateItem('t_missing', { progress: 10 }), TodoError)
  assert.throws(() => store.updateItem(item.id, { progress: 'abc' }), TodoError)
  assert.throws(() => store.updateItem(item.id, { status: 'unknown' }), TodoError)
  assert.throws(() => store.updateItem(item.id, { title: '  ' }), TodoError)
  assert.throws(() => store.addItems({ items: [{ title: '' }] }), TodoError)
  assert.throws(() => store.addItems({ items: [] }), TodoError)
})

test('query filters by date range, status, keyword and project', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store } = tempStore(nowRef)
  store.addItems({ date: '2026-12-17', project: 'app-a', branch: 'feat/x', items: [{ title: '接口联调', status: 'done', tags: ['后端'] }] })
  store.addItems({ date: '2026-12-18', project: 'app-a', items: [{ title: '写文档', progress: 40 }] })
  store.addItems({ date: '2026-12-18', project: 'app-b', items: [{ title: '设计评审', priority: 'high' }] })
  store.addItems({ date: '2026-12-19', project: 'app-b', items: [{ title: '发布', status: 'done' }] })

  const today = store.query({})
  assert.equal(today.from, '2026-12-18')
  assert.equal(today.to, '2026-12-18')
  assert.equal(today.items.length, 2)
  assert.deepEqual(today.stats['2026-12-18'], { total: 2, done: 0, doing: 1, todo: 1, progress: 20 })

  const week = store.query({ from: '2026-12-17', to: '2026-12-19' })
  assert.equal(week.items.length, 4)
  assert.equal(week.stats['2026-12-17'].done, 1)

  assert.equal(store.query({ from: '2026-12-19', to: '2026-12-17' }).items.length, 4)
  assert.equal(store.query({ status: 'done', from: '2026-12-17', to: '2026-12-19' }).items.length, 2)
  assert.equal(store.query({ keyword: 'feat/x', from: '2026-12-17', to: '2026-12-19' }).items.length, 1)
  assert.equal(store.query({ keyword: '后端', from: '2026-12-17', to: '2026-12-19' }).items.length, 1)
  assert.equal(store.query({ project: 'app-b', from: '2026-12-17', to: '2026-12-19' }).items.length, 2)
  assert.equal(store.query({ date: 'yesterday' }).items.length, 1)
  assert.equal(store.query({ date: '2026-12-20' }).items.length, 0)
})

test('notes set/clear and date helpers', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store } = tempStore(nowRef)
  store.setNote(undefined, ' 上午专注写文档 ')
  assert.equal(store.data.notes['2026-12-18'], '上午专注写文档')
  assert.equal(store.query({ date: '2026-12-18' }).notes['2026-12-18'], '上午专注写文档')
  store.setNote('2026-12-18', '')
  assert.equal(store.data.notes['2026-12-18'], undefined)

  assert.equal(shiftDate('2026-12-31', 1), '2027-01-01')
  assert.equal(normalizeDate('2026-12-18', '2026-01-01'), '2026-12-18')
  assert.equal(normalizeDate('today', '2026-12-18'), '2026-12-18')
  assert.equal(normalizeDate('昨天', '2026-12-18'), '2026-12-17')
  assert.equal(normalizeDate('明天', '2026-12-18'), '2026-12-19')
  assert.throws(() => normalizeDate('2026-02-30', '2026-12-18'), TodoError)
  assert.throws(() => normalizeDate('下周三', '2026-12-18'), TodoError)
})

test('data persists to disk and a fresh store reloads it', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store, file } = tempStore(nowRef)
  store.addItems({ items: [{ title: '持久化测试', links: [{ label: '文档', url: 'https://example.com/a' }] }] })
  store.setNote('2026-12-18', '备注')
  assert.ok(fs.existsSync(file))
  const again = new TodoStore(file, { now: () => nowRef.date })
  assert.equal(again.data.items.length, 1)
  assert.equal(again.data.items[0].title, '持久化测试')
  assert.equal(again.data.items[0].links[0].url, 'https://example.com/a')
  assert.equal(again.data.notes['2026-12-18'], '备注')
  const json = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(json.version, 1)
})

test('refresh picks up writes from another store instance', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store, file } = tempStore(nowRef)
  const other = new TodoStore(file, { now: () => nowRef.date })
  store.addItems({ items: [{ title: '来自 A' }] })
  other.refresh()
  assert.equal(other.data.items.length, 1)
  other.addItems({ items: [{ title: '来自 B' }] })
  store.refresh()
  assert.equal(store.data.items.length, 2)
})

test('removeItem deletes and formatting renders key fields', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store } = tempStore(nowRef)
  const added = store.addItems({ items: [{ title: '格式化测试', progress: 30, project: 'p', branch: 'b', links: [{ label: '设计稿', url: 'https://example.com/d' }], tags: ['x'], note: '开始' }] })
  const text = formatAdded(added.date, added.results, '2026-12-18')
  assert.match(text, /格式化测试/)
  assert.match(text, /分支: b/)
  assert.match(text, /设计稿 → https:\/\/example\.com\/d/)
  assert.match(text, /30%/)
  const query = store.query({ date: '2026-12-18' })
  const qtext = formatQuery(query)
  assert.match(qtext, /工作日待办/)
  assert.match(qtext, /已完成 0 · 进行中 1 · 待办 0/)
  const updated = store.updateItem(added.results[0].item.id, { progress: 100, note: '完成' })
  assert.match(formatUpdated(updated, '2026-12-18'), /已完成 100%/)
  store.removeItem(added.results[0].item.id)
  assert.equal(store.data.items.length, 0)
  assert.deepEqual(computeStats([]), { total: 0, done: 0, doing: 0, todo: 0, progress: 0 })
})

test('removeItem soft-deletes into the recycle bin; restore and purge work', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store, file } = tempStore(nowRef)
  const added = store.addItems({ items: [{ title: '误删的待办', progress: 40, branch: 'feat/x' }] })
  const id = added.results[0].item.id
  store.removeItem(id)
  assert.equal(store.data.items.length, 0)
  const entries = store.trashEntries()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].item.id, id)
  assert.equal(entries[0].item.title, '误删的待办')
  assert.ok(entries[0].deletedAt)
  // persisted across a fresh instance
  const again = new TodoStore(file, { now: () => nowRef.date })
  assert.equal(again.trashEntries().length, 1)
  const restored = again.restoreItem(id)
  assert.equal(restored.id, id)
  assert.equal(restored.title, '误删的待办')
  assert.equal(restored.progress, 40)
  assert.equal(restored.branch, 'feat/x')
  assert.equal(again.data.items.length, 1)
  assert.equal(again.data.trash.length, 0)
  assert.throws(() => again.restoreItem(id), TodoError)
  again.removeItem(id)
  assert.deepEqual(again.purgeFromTrash(id), { removed: 1 })
  assert.equal(again.data.trash.length, 0)
  assert.throws(() => again.purgeFromTrash(id), TodoError)
  const second = again.addItems({ items: [{ title: '再删一次' }] })
  again.removeItem(second.results[0].item.id)
  assert.deepEqual(again.emptyTrash(), { removed: 1 })
  assert.equal(again.data.trash.length, 0)
  assert.throws(() => again.restoreItem(second.results[0].item.id), TodoError)
})

test('trash entries older than 30 days are pruned automatically', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store, file } = tempStore(nowRef)
  const added = store.addItems({ items: [{ title: '过期回收' }] })
  store.removeItem(added.results[0].item.id)
  nowRef.date = new Date(2027, 0, 16, 9, 0, 0) // 29 days later
  assert.equal(store.trashEntries().length, 1)
  nowRef.date = new Date(2027, 0, 17, 9, 0, 1) // 30 days + 1s later
  assert.equal(store.trashEntries().length, 0)
  const persisted = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.deepEqual(persisted.trash, [])
})

test('carryOver moves overdue unfinished items, records carriedFrom and skips duplicates', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store } = tempStore(nowRef)
  const a = store.addItems({ date: '2026-12-17', items: [{ title: '任务 A', progress: 40, note: '初步完成' }] }).results[0].item
  store.addItems({ date: '2026-12-17', items: [{ title: '任务 B', status: 'done' }] })
  const dup = store.addItems({ date: '2026-12-17', items: [{ title: '重复任务' }] }).results[0].item
  store.addItems({ date: '2026-12-18', items: [{ title: '重复任务' }] })
  store.addItems({ date: '2026-12-19', items: [{ title: '未来任务' }] })

  const result = store.carryOver('today')
  assert.equal(result.toDate, '2026-12-18')
  assert.deepEqual(result.moved.map((it) => it.title), ['任务 A'])
  assert.deepEqual(result.skipped.map((s) => s.item.title), ['重复任务'])
  assert.equal(result.skipped[0].item.id, dup.id)
  const moved = store.data.items.find((it) => it.id === a.id)
  assert.equal(moved.date, '2026-12-18')
  assert.equal(moved.carriedFrom, '2026-12-17')
  assert.equal(moved.progress, 40)
  assert.equal(moved.history.length, 2)
  assert.match(moved.history[1].note, /顺延/)
  // done and future items stay where they are
  assert.equal(store.data.items.find((it) => it.title === '任务 B').date, '2026-12-17')
  assert.equal(store.data.items.find((it) => it.title === '未来任务').date, '2026-12-19')

  // carriedFrom keeps the earliest origin when carried over again
  nowRef.date = new Date(2026, 11, 19, 9, 0, 0)
  const second = store.carryOver('2026-12-19')
  assert.ok(second.moved.some((it) => it.id === a.id))
  assert.equal(store.data.items.find((it) => it.id === a.id).carriedFrom, '2026-12-17')

  // ids restricts which items are carried
  const d = store.addItems({ date: '2026-12-16', items: [{ title: '任务 D' }] }).results[0].item
  const e = store.addItems({ date: '2026-12-16', items: [{ title: '任务 E' }] }).results[0].item
  const third = store.carryOver('2026-12-19', { ids: [d.id] })
  assert.deepEqual(third.moved.map((it) => it.id), [d.id])
  assert.equal(store.data.items.find((it) => it.id === e.id).date, '2026-12-16')
})

test('postponing a single item from today to tomorrow keeps sibling items and skips done/duplicates', () => {
  const nowRef = { date: new Date(2026, 11, 18, 18, 30, 0) }
  const { store } = tempStore(nowRef)
  const a = store.addItems({ date: '2026-12-18', items: [{ title: '任务 A', progress: 30 }] }).results[0].item
  const b = store.addItems({ date: '2026-12-18', items: [{ title: '任务 B', progress: 60 }] }).results[0].item
  const c = store.addItems({ date: '2026-12-18', items: [{ title: '已完成的', status: 'done' }] }).results[0].item
  const dup = store.addItems({ date: '2026-12-18', items: [{ title: '重复任务' }] }).results[0].item
  store.addItems({ date: '2026-12-19', items: [{ title: '重复任务' }] })

  const res = store.carryOver('2026-12-19', { ids: [a.id, c.id] })
  assert.equal(res.toDate, '2026-12-19')
  assert.deepEqual(res.moved.map((it) => it.id), [a.id])
  const moved = store.data.items.find((it) => it.id === a.id)
  assert.equal(moved.date, '2026-12-19')
  assert.equal(moved.carriedFrom, '2026-12-18')
  assert.equal(moved.progress, 30)
  assert.match(moved.history[moved.history.length - 1].note, /顺延/)
  assert.equal(store.data.items.find((it) => it.id === b.id).date, '2026-12-18')
  assert.equal(store.data.items.find((it) => it.id === c.id).date, '2026-12-18')

  const blocked = store.carryOver('2026-12-19', { ids: [dup.id] })
  assert.equal(blocked.moved.length, 0)
  assert.equal(blocked.skipped[0].reason, 'duplicate')
  assert.equal(blocked.skipped[0].item.id, dup.id)
})

test('autoInject defaults on, can be toggled, persists and rejects invalid values', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store } = tempStore(nowRef)
  assert.equal(store.getSettings().autoInject, true)
  const next = store.updateSettings({ autoInject: false })
  assert.equal(next.autoInject, false)
  const reloaded = new TodoStore(store.file, { now: () => nowRef.date })
  assert.equal(reloaded.getSettings().autoInject, false)
  assert.throws(() => store.updateSettings({ autoInject: 'no' }), TodoError)
  // partial patches keep the flag
  const after = store.updateSettings({ morning: { time: '08:30' } })
  assert.equal(after.autoInject, false)
  assert.equal(after.morning.time, '08:30')
  assert.equal(after.morning.enabled, true)
  // back on
  assert.equal(store.updateSettings({ autoInject: true }).autoInject, true)
})

test('pinning lifts an item to the top of its day and unpinning restores the automatic order', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store, file } = tempStore(nowRef)
  const a = store.addItems({ items: [{ title: '任务 A' }] }).results[0].item
  store.addItems({ items: [{ title: '任务 B' }] })
  const c = store.addItems({ items: [{ title: '任务 C' }] }).results[0].item
  assert.deepEqual(store.query({ date: '2026-12-18' }).items.map((it) => it.title), ['任务 A', '任务 B', '任务 C'])
  const pinned = store.updateItem(c.id, { pinned: true })
  assert.equal(pinned.pinned, true)
  assert.deepEqual(store.query({ date: '2026-12-18' }).items.map((it) => it.title), ['任务 C', '任务 A', '任务 B'])
  assert.match(formatQuery(store.query({ date: '2026-12-18' })), /📌 t_\w+.*「任务 C」/)
  // persisted across a fresh instance
  const reloaded = new TodoStore(file, { now: () => nowRef.date })
  assert.equal(reloaded.query({ date: '2026-12-18' }).items[0].id, c.id)
  // unpin returns the item to the normal group without a manual order
  reloaded.updateItem(c.id, { pinned: false })
  const after = reloaded.query({ date: '2026-12-18' }).items
  assert.equal(after.find((it) => it.id === c.id).pinned, false)
  assert.deepEqual(after.map((it) => it.title), ['任务 A', '任务 B', '任务 C'])
  assert.throws(() => reloaded.updateItem(a.id, { pinned: 'yes' }), TodoError)
  // merged add keeps an existing pin
  reloaded.updateItem(a.id, { pinned: true })
  reloaded.addItems({ items: [{ title: '任务 A', progress: 30 }] })
  assert.equal(reloaded.data.items.find((it) => it.id === a.id).pinned, true)
  assert.throws(() => reloaded.addItems({ items: [{ title: '任务 X', pinned: 'yes' }] }), TodoError)
})

test('reorderItems applies a manual order, keeps pinned items first and validates ids', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 0, 0) }
  const { store, file } = tempStore(nowRef)
  const items = ['A', 'B', 'C', 'D'].map((title) => store.addItems({ items: [{ title }] }).results[0].item)
  store.updateItem(items[0].id, { pinned: true })
  store.updateItem(items[3].id, { pinned: true })
  const ids = [items[3].id, items[0].id, items[2].id, items[1].id]
  const res = store.reorderItems('2026-12-18', ids)
  assert.deepEqual(res.items.map((it) => it.title), ['D', 'A', 'C', 'B'])
  assert.deepEqual(res.items.map((it) => it.order), [0, 1, 2, 3])
  // mixed input still yields pinned first
  const res2 = store.reorderItems('2026-12-18', [items[1].id, items[0].id, items[2].id, items[3].id])
  assert.deepEqual(res2.items.map((it) => it.title), ['A', 'D', 'B', 'C'])
  const formatted = formatReordered(res2, '2026-12-18')
  assert.match(formatted, /📌 A/)
  assert.match(formatted, /B/)
  // persisted
  const reloaded = new TodoStore(file, { now: () => nowRef.date })
  assert.deepEqual(reloaded.query({ date: '2026-12-18' }).items.map((it) => it.title), ['A', 'D', 'B', 'C'])
  // a newly added item goes after manually ordered ones
  reloaded.addItems({ items: [{ title: 'E' }] })
  assert.deepEqual(reloaded.query({ date: '2026-12-18' }).items.map((it) => it.title), ['A', 'D', 'B', 'C', 'E'])
  // validation
  assert.throws(() => store.reorderItems('2026-12-18', [items[0].id, items[1].id]), TodoError)
  assert.throws(() => store.reorderItems('2026-12-18', [items[0].id, items[0].id, items[1].id, items[2].id]), TodoError)
  assert.throws(() => store.reorderItems('2026-12-18', [items[0].id, items[1].id, items[2].id, 't_missing']), TodoError)
  assert.throws(() => store.reorderItems('2026-12-18', 'not-an-array'), TodoError)
  assert.throws(() => store.reorderItems('2026-12-25', [items[0].id]), TodoError)
  // deleting and restoring keeps the stored order contiguous
  reloaded.removeItem(items[1].id)
  reloaded.restoreItem(items[1].id)
  const restored = reloaded.query({ date: '2026-12-18' }).items
  assert.equal(restored.length, 5)
  assert.equal(new Set(restored.map((it) => it.order)).size, 5)
  // carry-over moves an item to another day without keeping a stale order
  nowRef.date = new Date(2026, 11, 19, 9, 0, 0)
  const carried = reloaded.carryOver('2026-12-19', { ids: [items[2].id] })
  assert.equal(carried.moved.length, 1)
  assert.equal(carried.moved[0].order, undefined)
  assert.equal(reloaded.data.items.find((it) => it.id === items[2].id).date, '2026-12-19')
})

test('auto sort orders by priority then planned completion date; manual mode keeps the drag order', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { store, file } = tempStore(nowRef)
  const add = (title, extra = {}) => store.addItems({ items: [{ title, ...extra }] }).results[0].item
  const lowEarly = add('低-早', { priority: 'low', fixDue: '2026-12-20' })
  const highNoDue = add('高-无日期', { priority: 'high' })
  add('高-晚', { priority: 'high', fixDue: '2026-12-28' })
  add('高-早', { priority: 'high', fixDue: '2026-12-25' })
  add('中', { priority: 'medium', fixDue: '2026-12-22' })
  assert.equal(store.getSettings().sortMode, 'auto')
  const order = () => store.query({ date: '2026-12-18' }).items.map((it) => it.title)
  assert.deepEqual(order(), ['高-早', '高-晚', '高-无日期', '中', '低-早'])
  assert.match(formatSettings(store.getSettings()), /待办排序：优先级高→低/)
  // pinned items stay first regardless of priority
  store.updateItem(lowEarly.id, { pinned: true })
  assert.deepEqual(order(), ['低-早', '高-早', '高-晚', '高-无日期', '中'])
  store.updateItem(lowEarly.id, { pinned: false })
  // changing a priority or a planned date re-sorts automatically
  store.updateItem(highNoDue.id, { fixDue: '2026-12-21' })
  assert.deepEqual(order(), ['高-无日期', '高-早', '高-晚', '中', '低-早'])
  // an explicit manual order switches the list to manual mode
  const ids = store.query({ date: '2026-12-18' }).items.map((it) => it.id)
  const manualIds = [...ids].reverse()
  const res = store.reorderItems('2026-12-18', manualIds)
  assert.equal(res.sortMode, 'manual')
  assert.equal(res.switched, true)
  assert.equal(store.getSettings().sortMode, 'manual')
  assert.deepEqual(order(), ['低-早', '中', '高-晚', '高-早', '高-无日期'])
  assert.match(formatSettings(store.getSettings()), /待办排序：手动排序/)
  // back to auto: the saved drag order is ignored but kept for later
  store.updateSettings({ sortMode: 'auto' })
  assert.deepEqual(order(), ['高-无日期', '高-早', '高-晚', '中', '低-早'])
  store.updateSettings({ sortMode: 'manual' })
  assert.deepEqual(order(), ['低-早', '中', '高-晚', '高-早', '高-无日期'])
  assert.throws(() => store.updateSettings({ sortMode: 'random' }), TodoError)
  const reloaded = new TodoStore(file, { now: () => nowRef.date })
  assert.equal(reloaded.getSettings().sortMode, 'manual')
  // reminders snapshot uses the active ordering too
  const snap = reloaded.tickReminders(new Date(2026, 11, 18, 9, 0, 5))
  assert.equal(snap.length, 1)
  assert.deepEqual(snap[0].items.map((it) => it.title), ['低-早', '中', '高-晚', '高-早', '高-无日期'])
})
