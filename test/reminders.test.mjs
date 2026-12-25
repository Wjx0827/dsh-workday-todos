import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { TodoError, TodoStore, normalizeTime, normalizeWeekday } from '../lib/store.js'
import { postponeTargetDate, overdueCarryTarget } from '../src/client/utils.js'

function tempStore(nowRef) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-rem-'))
  const file = path.join(dir, 'data.json')
  const open = () => new TodoStore(file, { now: () => nowRef.date })
  return { open, file, dir }
}

test('default reminder settings: morning 09:00, evening 18:00, weekly Friday 17:00', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  assert.deepEqual(store.getSettings(), {
    morning: { enabled: true, time: '09:00', days: [1, 2, 3, 4, 5] },
    evening: { enabled: true, time: '18:00', days: [1, 2, 3, 4, 5] },
    weekly: { enabled: true, weekday: 5, time: '17:00' },
    autoInject: true,
    sortMode: 'auto',
  })
})

test('morning reminder fires once at the configured time and keeps the day snapshot', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.addItems({ items: [{ title: '写周报', progress: 40 }] })

  assert.equal(store.tickReminders(nowRef.date).length, 0)

  nowRef.date = new Date(2026, 11, 18, 9, 0, 5)
  const created = store.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'morning')
  assert.equal(created[0].key, 'morning:2026-12-18')
  assert.equal(created[0].stats.total, 1)
  assert.equal(created[0].items[0].title, '写周报')
  assert.equal(created[0].items[0].progress, 40)
  assert.equal(store.pendingReminders().length, 1)

  // Same occurrence never fires twice.
  assert.equal(store.tickReminders(new Date(2026, 11, 18, 9, 1, 0)).length, 0)
  assert.equal(store.tickReminders(new Date(2026, 11, 18, 12, 0, 0)).length, 0)
  assert.equal(store.pendingReminders().length, 1)

  store.ackReminder(created[0].id)
  assert.equal(store.pendingReminders().length, 0)
})

test('catch-up: DSH was closed at 09:00 and opened at 09:30 still reminds for today', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { open } = tempStore(nowRef)
  const first = open()
  first.addItems({ items: [{ title: '接口联调', progress: 30 }] })
  first.tickReminders(nowRef.date) // arms/persists state while DSH is running

  // DSH was closed from 08:00 to 09:30 — a fresh instance loads the file.
  nowRef.date = new Date(2026, 11, 18, 9, 30, 0)
  const reopened = open()
  const created = reopened.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'morning')
  assert.equal(created[0].date, '2026-12-18')
  // Fired marker is persisted so another restart does not fire again.
  const third = open()
  assert.equal(third.tickReminders(new Date(2026, 11, 18, 10, 0, 0)).length, 0)
  assert.equal(third.pendingReminders().length, 1)
})

test('reminder snapshot includes unfinished items from earlier days (not done ones, not today count)', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.updateSettings({ weekly: { enabled: false } })
  store.addItems({ date: '2026-12-17', items: [{ title: '昨天没做完', progress: 40 }, { title: '昨天已完成', progress: 100 }] })
  store.addItems({ date: '2026-12-16', items: [{ title: '前天遗留', status: 'todo' }] })
  store.addItems({ date: '2026-12-18', items: [{ title: '今天的事', progress: 20 }] })
  store.tickReminders(nowRef.date)

  nowRef.date = new Date(2026, 11, 18, 9, 0, 0)
  const created = store.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  const reminder = created[0]
  // Today's stats stay today-only.
  assert.equal(reminder.stats.total, 1)
  assert.equal(reminder.items.length, 1)
  // Overdue = earlier unfinished items (snapshot keeps the store's ascending date order;
  // the client re-sorts for display).
  assert.deepEqual(reminder.overdue.map((it) => it.title), ['前天遗留', '昨天没做完'])
  assert.equal(reminder.overdue[1].date, '2026-12-17')
  assert.equal(reminder.overdue[1].progress, 40)
  assert.equal(reminder.overdue[0].date, '2026-12-16')

  // Carry one overdue item into today's list: it leaves overdue and joins today.
  const yesterday = reminder.overdue.find((it) => it.date === '2026-12-17')
  const moved = store.carryOver(reminder.date, { ids: [yesterday.id] })
  assert.equal(moved.moved.length, 1)
  assert.equal(moved.moved[0].date, '2026-12-18')
  const state = store.query({ date: '2026-12-18' })
  assert.ok(state.items.some((it) => it.title === '昨天没做完'))
  assert.equal(store.query({ date: '2026-12-17' }).items.length, 1)
})

test('catch-up only covers the same day: yesterday 09:00 is not fired tomorrow morning', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { open } = tempStore(nowRef)
  const first = open()
  first.updateSettings({ weekly: { enabled: false } })
  first.addItems({ items: [{ title: '任务' }] })
  first.tickReminders(nowRef.date)

  // Reopen next Monday at 08:30 — today's 09:00 has not arrived, Friday's is stale.
  nowRef.date = new Date(2026, 11, 21, 8, 30, 0)
  const nextDay = open()
  assert.equal(nextDay.tickReminders(nowRef.date).length, 0)
  assert.equal(nextDay.pendingReminders().length, 0)

  nowRef.date = new Date(2026, 11, 21, 9, 0, 0)
  const created = nextDay.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  assert.equal(created[0].date, '2026-12-21')
})

test('evening reminder fires at 18:00 with today progress snapshot', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 30, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.updateSettings({ weekly: { enabled: false } })
  store.addItems({ items: [{ title: '修复登录', progress: 80, note: '联调完成' }] })
  assert.equal(store.tickReminders(nowRef.date).length, 0)
  nowRef.date = new Date(2026, 11, 18, 18, 0, 0)
  const created = store.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'evening')
  assert.equal(created[0].items[0].progress, 80)
  assert.equal(created[0].stats.progress, 80)
})

test('fresh install at 18:30 does not fire retroactively; next day 09:00 works', () => {
  const nowRef = { date: new Date(2026, 11, 18, 18, 30, 0) } // Friday
  const { open } = tempStore(nowRef)
  const store = open()
  store.addItems({ items: [{ title: '任务' }] })
  assert.equal(store.tickReminders(nowRef.date).length, 0)
  assert.equal(store.pendingReminders().length, 0)

  nowRef.date = new Date(2026, 11, 21, 9, 0, 0)
  const created = store.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'morning')
})

test('changing settings validates input and only affects future occurrences', () => {
  const nowRef = { date: new Date(2026, 11, 18, 9, 30, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.tickReminders(nowRef.date) // 09:00 already passed & fired? (armed at 09:30 => not fired)

  // Re-arm morning at 10:30; 09:00 today must not fire after the change.
  const next = store.updateSettings({ morning: { time: '10:30' } })
  assert.equal(next.morning.time, '10:30')
  assert.equal(store.tickReminders(new Date(2026, 11, 18, 9, 31, 0)).length, 0)

  nowRef.date = new Date(2026, 11, 18, 10, 30, 0)
  const created = store.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'morning')

  assert.throws(() => store.updateSettings({ morning: { time: '25:00' } }), TodoError)
  assert.throws(() => store.updateSettings({ weekly: { weekday: '8' } }), TodoError)
  assert.equal(normalizeTime('8:5'), '08:05')
  assert.equal(normalizeWeekday('周五'), 5)
  assert.equal(normalizeWeekday(0), 7)
  assert.equal(normalizeTime('', '09:00'), '09:00')
  assert.throws(() => normalizeTime('24:00'), TodoError)
})

test('disabled reminders never fire; disabling removes the pending one', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.updateSettings({ morning: { enabled: false } })
  nowRef.date = new Date(2026, 11, 18, 9, 0, 0)
  assert.equal(store.tickReminders(nowRef.date).length, 0)

  // Re-enable at 09:05: today's 09:00 is before arming, so tomorrow 09:00 is next.
  nowRef.date = new Date(2026, 11, 18, 9, 5, 0)
  store.updateSettings({ morning: { enabled: true } })
  assert.equal(store.tickReminders(new Date(2026, 11, 18, 9, 6, 0)).length, 0)
  nowRef.date = new Date(2026, 11, 21, 9, 0, 0)
  const created = store.tickReminders(nowRef.date)
  const morning = created.find((r) => r.kind === 'morning')
  assert.ok(morning)
  assert.equal(morning.date, '2026-12-21')
  store.ackAllReminders()
  assert.equal(store.pendingReminders().length, 0)
})

test('weekly report is generated automatically on Friday 17:00 and saved', () => {
  const nowRef = { date: new Date(2026, 11, 16, 10, 0, 0) } // Wednesday
  const { open } = tempStore(nowRef)
  const store = open()
  store.addItems({ date: '2026-12-14', items: [{ title: '登录页重构', progress: 100, project: 'web', branch: 'feat/login' }] })
  store.addItems({ date: '2026-12-16', items: [{ title: '接口联调', progress: 50, project: 'web', branch: 'feat/login' }] })
  store.addItems({ date: '2026-12-18', items: [{ title: '发布准备', status: 'todo', project: 'ops' }] })

  // Morning reminder of Friday fires at 09:00 (and is acknowledged).
  nowRef.date = new Date(2026, 11, 18, 9, 0, 0)
  assert.equal(store.tickReminders(nowRef.date).length, 1)
  store.ackAllReminders()

  nowRef.date = new Date(2026, 11, 18, 16, 59, 0)
  assert.equal(store.tickReminders(nowRef.date).length, 0)

  nowRef.date = new Date(2026, 11, 18, 17, 0, 0)
  const created = store.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'weekly')
  assert.equal(created[0].weekStart, '2026-12-14')
  assert.equal(created[0].weekEnd, '2026-12-20')
  assert.equal(created[0].stats.total, 3)
  assert.equal(created[0].stats.done, 1)
  assert.ok(store.data.reports['2026-12-14'])
  const content = store.data.reports['2026-12-14'].content
  assert.match(content, /工作周报/)
  assert.match(content, /登录页重构/)
  assert.match(content, /接口联调/)
  assert.match(content, /feat\/login/)

  // No duplicate on the next tick.
  assert.equal(store.tickReminders(new Date(2026, 11, 18, 17, 1, 0)).length, 0)
  // Persisted across reload.
  const reopened = open()
  assert.equal(reopened.tickReminders(new Date(2026, 11, 18, 18, 0, 0)).length, 1) // evening only
  assert.ok(reopened.data.reports['2026-12-14'])
})

test('weekly catch-up: missed Friday 17:00 fires when DSH opens later (even next week)', () => {
  const nowRef = { date: new Date(2026, 11, 16, 10, 0, 0) }
  const { open } = tempStore(nowRef)
  const first = open()
  first.addItems({ date: '2026-12-15', items: [{ title: '需求评审', progress: 100 }] })
  first.tickReminders(nowRef.date)

  // Opened on Saturday 10:00 — Friday 17:00 was missed.
  nowRef.date = new Date(2026, 11, 19, 10, 0, 0)
  const saturday = open()
  const created = saturday.tickReminders(nowRef.date)
  const weekly = created.find((r) => r.kind === 'weekly')
  assert.ok(weekly)
  assert.equal(weekly.weekStart, '2026-12-14')
  assert.match(saturday.data.reports['2026-12-14'].content, /需求评审/)
  // Friday's evening reminder is stale (different day) and not fired.
  assert.equal(created.some((r) => r.kind === 'evening'), false)

  // Another store opened on Monday 09:30 must not fire the same Friday again.
  nowRef.date = new Date(2026, 11, 21, 9, 30, 0)
  const monday = open()
  const mondayCreated = monday.tickReminders(nowRef.date)
  assert.equal(mondayCreated.some((r) => r.kind === 'weekly'), false)
})

test('weekly report: manual generate / preview / last week / arbitrary date', () => {
  const nowRef = { date: new Date(2026, 11, 18, 15, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.addItems({ date: '2026-12-17', items: [{ title: '写文档', progress: 100, project: 'docs' }] })
  store.addItems({ date: '2026-12-10', items: [{ title: '上周事项', progress: 50 }] })

  const report = store.generateReport('this', { trigger: 'manual' })
  assert.equal(report.weekStart, '2026-12-14')
  assert.equal(report.weekEnd, '2026-12-20')
  assert.equal(report.stats.total, 1)
  assert.equal(report.stats.done, 1)
  assert.match(report.content, /写文档/)
  // The item still belongs to last week: this week's stats and item list do
  // not include it (its creation trace only shows under the day it was logged).
  assert.equal(report.items.length, 1)
  assert.equal(report.items[0].title, '写文档')
  assert.ok(store.data.reports['2026-12-14'])
  assert.equal(store.data.reports['2026-12-14'].trigger, 'manual')

  const last = store.generateReport('last', { trigger: 'manual' })
  assert.equal(last.weekStart, '2026-12-07')
  assert.equal(last.stats.total, 1)
  assert.match(last.content, /上周事项/)

  const view = store.getReport('2026-12-17')
  assert.equal(view.weekStart, '2026-12-14')
  assert.ok(view.stored)
  assert.equal('live' in view, false)
  assert.equal(view.stored.generatedAt, store.data.reports['2026-12-14'].generatedAt)

  // A week that has never been generated is empty by default — no implicit
  // rule-based preview content and no snapshot.
  const empty = store.getReport('2026-12-02')
  assert.equal(empty.weekStart, '2026-11-30')
  assert.equal(empty.stored, null)
  assert.equal(store.data.reports['2026-11-30'], undefined)
})

test('snoozeReminder postpones a pending reminder without re-firing the occurrence', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.addItems({ items: [{ title: '接口联调' }] })
  store.tickReminders(nowRef.date)
  nowRef.date = new Date(2026, 11, 18, 9, 0, 10)
  const created = store.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  const id = created[0].id
  const res = store.snoozeReminder(id, 10)
  assert.equal(res.snoozedUntil, new Date(2026, 11, 18, 9, 10, 10).toISOString())
  assert.equal(store.pendingReminders().length, 1)
  assert.equal(store.visibleReminders(new Date(2026, 11, 18, 9, 5, 0)).length, 0)
  assert.equal(store.visibleReminders(new Date(2026, 11, 18, 9, 10, 10)).length, 1)
  // no duplicate occurrence while snoozed
  assert.equal(store.tickReminders(new Date(2026, 11, 18, 9, 6, 0)).length, 0)
  assert.equal(store.pendingReminders()[0].snoozeCount, 1)
  assert.throws(() => store.snoozeReminder('missing', 10), TodoError)
  assert.throws(() => store.snoozeReminder(id, 0), TodoError)
  // snooze state persists across instances
  const again = open()
  assert.equal(again.pendingReminders()[0].snoozedUntil, res.snoozedUntil)
  again.ackReminder(id)
  assert.equal(again.pendingReminders().length, 0)
  // snoozing requires a pending reminder
  assert.throws(() => again.snoozeReminder(id, 10), TodoError)
})

test('repeat days: weekday default skips weekend; custom days and every-day fire on weekend', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) } // Friday
  const { open } = tempStore(nowRef)
  const store = open()
  store.updateSettings({ weekly: { enabled: false } })
  store.addItems({ items: [{ title: '周末任务' }] })
  store.tickReminders(nowRef.date)

  // Saturday: weekday-only default skips both morning and evening.
  nowRef.date = new Date(2026, 11, 19, 9, 0, 0)
  assert.equal(store.tickReminders(nowRef.date).length, 0)
  nowRef.date = new Date(2026, 11, 19, 18, 0, 0)
  assert.equal(store.tickReminders(nowRef.date).length, 0)

  // Morning on Saturdays only: fires next Saturday 09:00.
  store.updateSettings({ morning: { days: [6] } })
  nowRef.date = new Date(2026, 11, 26, 9, 0, 0)
  const created = store.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'morning')
  assert.equal(created[0].date, '2026-12-26')

  // Evening every day: fires on Sunday; morning stays Saturday-only.
  store.updateSettings({ evening: { days: [1, 2, 3, 4, 5, 6, 7] } })
  nowRef.date = new Date(2026, 11, 27, 18, 0, 0)
  const sunday = store.tickReminders(nowRef.date)
  const evening = sunday.find((r) => r.kind === 'evening')
  assert.ok(evening)
  assert.equal(evening.date, '2026-12-27')
  assert.equal(sunday.some((r) => r.kind === 'morning'), false)
})

test('repeat days validation and legacy settings normalization', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { open, file } = tempStore(nowRef)
  const store = open()
  assert.throws(() => store.updateSettings({ morning: { days: [] } }), TodoError)
  // 0 is accepted as Sunday, matching normalizeWeekday's lenient convention.
  assert.deepEqual(store.updateSettings({ morning: { days: [0] } }).morning.days, [7])
  assert.throws(() => store.updateSettings({ morning: { days: [1, 8] } }), TodoError)
  assert.throws(() => store.updateSettings({ morning: { days: '1,2' } }), TodoError)
  // Dedupe + sort + accept numeric strings.
  const next = store.updateSettings({ morning: { days: ['5', 1, 5, 3] } })
  assert.deepEqual(next.morning.days, [1, 3, 5])
  // A disabled reminder may have no days selected.
  const off = store.updateSettings({ morning: { enabled: false, days: [] } })
  assert.equal(off.morning.enabled, false)
  assert.deepEqual(off.morning.days, [])
  // Legacy data without days gets the weekday default on load.
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  raw.settings.morning.enabled = true
  delete raw.settings.morning.days
  delete raw.settings.evening.days
  fs.writeFileSync(file, JSON.stringify(raw))
  const reopened = open()
  assert.deepEqual(reopened.getSettings().morning.days, [1, 2, 3, 4, 5])
  assert.deepEqual(reopened.getSettings().evening.days, [1, 2, 3, 4, 5])
})

test('silenceReminder mutes only that reminder kind for today', () => {
  const nowRef = { date: new Date(2026, 11, 18, 8, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  store.updateSettings({ weekly: { enabled: false } })
  store.addItems({ items: [{ title: '任务' }] })
  store.tickReminders(nowRef.date)

  nowRef.date = new Date(2026, 11, 18, 9, 0, 0)
  const morning = store.tickReminders(nowRef.date)
  assert.equal(morning.length, 1)
  const res = store.silenceReminder(morning[0].id)
  assert.equal(res.kind, 'morning')
  assert.equal(res.silencedDate, '2026-12-18')
  assert.equal(store.pendingReminders().length, 0)
  assert.equal(store.visibleReminders(nowRef.date).length, 0)

  // Evening still fires on the same day.
  nowRef.date = new Date(2026, 11, 18, 18, 0, 0)
  const evening = store.tickReminders(nowRef.date)
  assert.equal(evening.length, 1)
  assert.equal(evening[0].kind, 'evening')
  store.ackReminder(evening[0].id)

  // Silence expires the next day: Monday morning fires normally.
  nowRef.date = new Date(2026, 11, 21, 9, 0, 0)
  const monday = store.tickReminders(nowRef.date)
  assert.equal(monday.length, 1)
  assert.equal(monday[0].kind, 'morning')
  assert.equal(monday[0].date, '2026-12-21')
  assert.throws(() => store.silenceReminder('missing'), TodoError)
})

test('listReports returns saved snapshots newest first', () => {
  const nowRef = { date: new Date(2026, 11, 18, 15, 0, 0) }
  const { open } = tempStore(nowRef)
  const store = open()
  assert.deepEqual(store.listReports(), [])
  store.generateReport('2026-12-07', { trigger: 'manual' })
  store.generateReport('2026-12-14', { trigger: 'manual' })
  const list = store.listReports()
  assert.equal(list.length, 2)
  assert.equal(list[0].weekStart, '2026-12-14')
  assert.equal(list[1].weekStart, '2026-12-07')
  assert.equal(list[0].weekEnd, '2026-12-20')
  assert.equal(list[0].trigger, 'manual')
  assert.ok(list[0].generatedAt)
})

test('evening quick-postpone target: tomorrow for today, today for a catch-up, empty for other kinds', () => {
  assert.equal(postponeTargetDate('evening', '2026-12-21', '2026-12-21'), '2026-12-22')
  assert.equal(postponeTargetDate('evening', '2026-12-20', '2026-12-21'), '2026-12-21')
  assert.equal(postponeTargetDate('morning', '2026-12-21', '2026-12-21'), '')
  assert.equal(postponeTargetDate('weekly', '2026-12-21', '2026-12-21'), '')
  assert.equal(postponeTargetDate('evening', '', '2026-12-21'), '')
})

test('overdue items shown in a reminder carry to the reminder day, never into the past', () => {
  assert.equal(overdueCarryTarget('2026-12-24', '2026-12-24'), '2026-12-24')
  assert.equal(overdueCarryTarget('2026-12-23', '2026-12-24'), '2026-12-24')
  assert.equal(overdueCarryTarget('', '2026-12-24'), '')
})
