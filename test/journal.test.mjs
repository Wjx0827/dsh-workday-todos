import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { TodoError, TodoStore } from '../lib/store.js'
import { traceLine } from '../lib/journal.js'
import { buildWeeklyReport } from '../lib/report.js'
import { formatQuery } from '../lib/format.js'

function tempStore(nowRef) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-journal-'))
  fs.rmSync(dir, { recursive: true, force: true })
  const file = path.join(dir, 'data.json')
  const open = () => new TodoStore(file, { now: () => nowRef.date })
  return { open, file, dir }
}

test('dayTraces collects history by local calendar date and keeps it after the item is carried over', () => {
  const nowRef = { date: new Date(2026, 11, 23, 10, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  const { item } = store.addItems({ date: '2026-12-23', items: [{ title: '接口联调', progress: 30, project: 'app' }] }).results[0]

  nowRef.date = new Date(2026, 11, 23, 15, 20, 0)
  store.updateItem(item.id, { progress: 60, note: '联调通过' })

  const t23 = store.dayTraces('2026-12-23')
  assert.equal(t23.length, 2)
  assert.equal(t23[0].progress, 30)
  assert.equal(t23[0].status, 'doing')
  assert.equal(t23[0].itemId, item.id)
  assert.equal(t23[0].title, '接口联调')
  assert.equal(t23[1].progress, 60)
  assert.equal(t23[1].prevProgress, 30)
  assert.equal(t23[1].note, '联调通过')

  // Next day the unfinished item is carried over; the previous day's trace stays.
  nowRef.date = new Date(2026, 11, 24, 9, 0, 0)
  const carried = store.carryOver('2026-12-24')
  assert.equal(carried.moved.length, 1)
  nowRef.date = new Date(2026, 11, 24, 11, 0, 0)
  store.updateItem(item.id, { progress: 80 })
  store.updateItem(item.id, { fixStrategy: '先定位重试超时\n再补回归测试' })

  assert.equal(store.dayTraces('2026-12-23').length, 2)
  assert.equal(store.dayTraces('2026-12-23')[1].progress, 60)
  const t24 = store.dayTraces('2026-12-24')
  assert.ok(t24.some((e) => e.kind === 'item' && e.progress === 80))
  // A fix strategy is a plan, not a repair log: editing it never adds a day-trace entry.
  assert.ok(!t24.some((e) => e.kind === 'fix'))
  assert.ok(t24.every((e) => e.itemId === item.id))
  assert.equal(t24.length, 2)
  assert.match(traceLine(t24[0]), /接口联调/)
})

test('setSummary saves, trims, clears and persists a day work summary', () => {
  const nowRef = { date: new Date(2026, 11, 24, 18, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  const saved = store.setSummary('2026-12-24', '  上线前联调完成\n明天回归  ')
  assert.deepEqual(saved, { date: '2026-12-24', summary: '上线前联调完成\n明天回归' })
  assert.equal(store.data.summaries['2026-12-24'], '上线前联调完成\n明天回归')
  assert.equal(open().data.summaries['2026-12-24'], '上线前联调完成\n明天回归')

  store.setSummary('2026-12-24', '   ')
  assert.equal(store.data.summaries['2026-12-24'], undefined)
  assert.equal(open().data.summaries['2026-12-24'], undefined)
  assert.throws(() => store.setSummary('not-a-date', 'x'), TodoError)
  assert.equal(store.setSummary('', '当天总结').date, '2026-12-24')
})

test('query and assistant output expose summaries and traces for a date range', () => {
  const nowRef = { date: new Date(2026, 11, 23, 10, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  const { item } = store.addItems({ date: '2026-12-23', items: [{ title: '接口联调', progress: 40 }] }).results[0]
  nowRef.date = new Date(2026, 11, 24, 10, 0, 0)
  store.updateItem(item.id, { progress: 70, note: '完成主流程' })
  store.setSummary('2026-12-24', '完成主流程联调')

  const q = store.query({ from: '2026-12-23', to: '2026-12-24' })
  assert.equal(q.summaries['2026-12-24'], '完成主流程联调')
  assert.equal(q.traces['2026-12-23'].length, 1)
  assert.equal(q.traces['2026-12-24'].length, 1)
  assert.equal(q.traces['2026-12-24'][0].note, '完成主流程')

  const text = formatQuery(q)
  assert.match(text, /每日工作总结/)
  assert.match(text, /完成主流程联调/)
  assert.match(text, /当日留痕/)
  assert.match(text, /接口联调.*70%/)
})

test('draftSummary builds an editable draft from the day events, notes and items', () => {
  const nowRef = { date: new Date(2026, 11, 24, 10, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.addItems({ date: '2026-12-24', items: [{ title: '写文档', status: 'done' }] })
  store.addItems({ date: '2026-12-24', items: [{ title: '接口联调', progress: 50, note: '联调过半' }] })
  store.addItems({ date: '2026-12-24', items: [{ title: '评审', status: 'todo' }] })
  nowRef.date = new Date(2026, 11, 24, 16, 30, 0)
  const draft = store.draftSummary('2026-12-24')
  assert.match(draft, /本日共 3 项待办/)
  assert.match(draft, /已完成 1/)
  assert.match(draft, /写文档/)
  assert.match(draft, /接口联调/)
  assert.match(draft, /联调过半/)
  // Ready for an assistant edit: setSummary accepts the draft and stores it.
  store.setSummary('2026-12-24', draft + '\n补充：明日回归')
  assert.match(store.data.summaries['2026-12-24'], /明日回归/)
  // A day with nothing records a clear placeholder rather than an empty string.
  assert.match(store.draftSummary('2026-12-01'), /本日无待办/)
})

test('weekly report includes each day summary and trace, even when the item moved to another week', () => {
  const nowRef = { date: new Date(2026, 11, 17, 10, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  const { item } = store.addItems({ date: '2026-12-17', items: [{ title: '跨周任务', progress: 20 }] }).results[0]
  nowRef.date = new Date(2026, 11, 17, 18, 30, 0)
  store.updateItem(item.id, { progress: 40, note: '周内推进' })
  store.setSummary('2026-12-17', '本周重点：跨周任务推进到 40%')
  // carried into next week — this week's report must still show the trace
  nowRef.date = new Date(2026, 11, 21, 9, 0, 0)
  store.carryOver('2026-12-21')

  const report = buildWeeklyReport({ weekStart: '2026-12-14', items: store.data.items, notes: store.data.notes, summaries: store.data.summaries, now: nowRef.date })
  assert.equal(report.stats.total, 0)
  const day = report.days.find((d) => d.date === '2026-12-17')
  assert.equal(day.summary, '本周重点：跨周任务推进到 40%')
  assert.ok(day.trace.some((e) => e.progress === 40 && e.note === '周内推进'))
  assert.match(report.content, /当日总结/)
  assert.match(report.content, /本周重点：跨周任务推进到 40%/)
  assert.match(report.content, /当日留痕/)
  assert.match(report.content, /跨周任务.*40%/)
})

test('evening reminder snapshot carries today\'s work summary', () => {
  const nowRef = { date: new Date(2026, 11, 24, 8, 30, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.addItems({ date: '2026-12-24', items: [{ title: '写文档', progress: 80 }] })
  store.setSummary('2026-12-24', '写完接口文档初稿')
  nowRef.date = new Date(2026, 11, 24, 18, 1, 0)
  const created = store.tickReminders(nowRef.date)
  const evening = created.find((r) => r.kind === 'evening')
  assert.ok(evening)
  assert.equal(evening.summary, '写完接口文档初稿')
  assert.equal(store.data.reminders.pending.find((r) => r.kind === 'evening').summary, '写完接口文档初稿')
})
