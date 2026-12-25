import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { TodoStore } from '../lib/store.js'
import {
  SUMMARY_SYSTEM_PROMPT,
  WEEKLY_REPORT_SYSTEM_PROMPT,
  buildSummaryPrompt,
  buildWeeklyReportPrompt,
  cleanSummaryDraft,
  cleanWeeklyReport,
  generateSummaryDraft,
  generateWeeklyReport,
  weekdayLabel,
} from '../lib/summary.js'

function tempStore(nowRef) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workday-todos-summary-'))
  fs.rmSync(dir, { recursive: true, force: true })
  const file = path.join(dir, 'data.json')
  return { open: () => new TodoStore(file, { now: () => nowRef.date }), dir }
}

function seed(nowRef) {
  const { open, dir } = tempStore(nowRef)
  const store = open()
  const { item } = store.addItems({
    date: '2026-12-25',
    items: [{ title: '接口联调', progress: 40, priority: 'high', project: 'app', fixDue: '2026-12-26', detail: '完成鉴权与分页' }],
  }).results[0]
  nowRef.date = new Date(2026, 11, 25, 16, 10, 0)
  store.updateItem(item.id, { progress: 80, note: '联调通过' })
  store.setNote('2026-12-25', '下午被会议打断')
  return { store, dir, item }
}

function fakeLlm(chunks) {
  const calls = []
  return {
    calls,
    stream(options) {
      calls.push(options)
      return (async function* () {
        for (const chunk of chunks) yield chunk
      })()
    },
  }
}

test('weekdayLabel returns the Chinese weekday of a date', () => {
  assert.equal(weekdayLabel('2026-12-25'), '周五')
  assert.equal(weekdayLabel('2026-12-28'), '周一')
  assert.equal(weekdayLabel(''), '')
})

test('buildSummaryPrompt feeds the day facts and the anti-fabrication instruction to the model', () => {
  const { system, user } = buildSummaryPrompt({
    date: '2026-12-25',
    weekday: '周五',
    stats: { total: 2, done: 1, doing: 1, todo: 0, progress: 75 },
    items: [
      { status: 'done', title: '接口联调', progress: 100, priority: 'high', project: 'app', branch: 'feat/api', fixDue: '2026-12-25', detail: '完成鉴权与分页', carriedFrom: '2026-12-24' },
      { status: 'doing', title: '写周报', progress: 50, priority: 'medium' },
    ],
    traces: [
      { at: '2026-12-25T09:30:00', title: '接口联调', status: 'doing', progress: 60, prevProgress: 40, note: '联调通过', date: '2026-12-24' },
    ],
    note: '下午被会议打断',
    existingSummary: '旧的总结内容',
  })
  assert.equal(system, SUMMARY_SYSTEM_PROMPT)
  assert.match(system, /不编造/)
  assert.match(user, /日期：2026-12-25（周五）/)
  assert.match(user, /共 2 项待办（已完成 1，进行中 1，待办 0），平均完成度 75%/)
  assert.match(user, /【已完成】接口联调（完成度 100%）/)
  assert.match(user, /优先级高 ｜ 项目：app ｜ 分支：feat\/api ｜ 计划完成：2026-12-25 ｜ 顺延自 2026-12-24/)
  assert.match(user, /说明：完成鉴权与分页/)
  assert.match(user, /当日备注：下午被会议打断/)
  assert.match(user, /此前已保存的总结（仅供参考，请重新生成一份初稿）：\n旧的总结内容/)
  assert.match(user, /09:30 「接口联调」（2026-12-24 的事项） 进行中 40%→60%；备注：联调通过/)
})

test('cleanSummaryDraft strips wrapping code fences and a leading title line', () => {
  assert.equal(cleanSummaryDraft('```markdown\n# 每日工作总结\n\n今天完成了接口联调。\n```'), '今天完成了接口联调。')
  assert.equal(cleanSummaryDraft('**每日工作总结**\n今天完成了接口联调。'), '今天完成了接口联调。')
  assert.equal(cleanSummaryDraft('  今天完成了接口联调。  '), '今天完成了接口联调。')
})

test('generateSummaryDraft streams a draft from the default model with the day data', async () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) }
  const { store } = seed(nowRef)
  const llm = fakeLlm([
    { type: 'reasoning-delta', index: 0, text: '先看数据' },
    { type: 'text-delta', index: 0, text: '今天主要完成了接口联调，' },
    { type: 'text-delta', index: 0, text: '进度推进到 80%。' },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  const result = await generateSummaryDraft({
    date: '2026-12-25',
    store,
    llm,
    selection: { provider: 'deepseek', model: 'deepseek-chat' },
  })
  assert.equal(result.source, 'llm')
  assert.equal(result.text, '今天主要完成了接口联调，进度推进到 80%。')
  assert.equal(result.model, 'deepseek-chat')
  assert.equal(result.warning, undefined)
  assert.equal(llm.calls.length, 1)
  const call = llm.calls[0]
  assert.equal(call.provider, 'deepseek')
  assert.equal(call.model, 'deepseek-chat')
  assert.equal(call.system, SUMMARY_SYSTEM_PROMPT)
  assert.ok(call.maxTokens > 0)
  assert.ok(call.signal instanceof AbortSignal)
  assert.equal(call.messages.length, 1)
  assert.equal(call.messages[0].role, 'user')
  const prompt = call.messages[0].content.map((b) => b.text).join('')
  assert.match(prompt, /接口联调/)
  assert.match(prompt, /联调通过/)
  assert.match(prompt, /下午被会议打断/)
  assert.match(prompt, /完成度 80%/)
})

test('generateSummaryDraft falls back to the rule draft when no model is available', async () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) }
  const { store } = seed(nowRef)
  const noLlm = await generateSummaryDraft({ date: '2026-12-25', store, llm: null, selection: null })
  assert.equal(noLlm.source, 'rule')
  assert.match(noLlm.warning, /没有可用的模型服务/)
  assert.equal(noLlm.text, store.draftSummary('2026-12-25'))
  assert.match(noLlm.text, /本日共 1 项待办/)
  const noSelection = await generateSummaryDraft({ date: '2026-12-25', store, llm: fakeLlm([]), selection: null })
  assert.equal(noSelection.source, 'rule')
  assert.match(noSelection.warning, /未找到可用的模型配置/)
})

test('generateSummaryDraft falls back when the model call fails, throws or returns no text', async () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) }
  const { store } = seed(nowRef)
  const selection = { provider: 'deepseek', model: 'deepseek-chat' }
  const failed = await generateSummaryDraft({
    date: '2026-12-25',
    store,
    llm: fakeLlm([{ type: 'finish', reason: { kind: 'error', failure: { message: 'rate limited' } } }]),
    selection,
  })
  assert.equal(failed.source, 'rule')
  assert.match(failed.warning, /rate limited/)
  assert.match(failed.warning, /规则初稿/)
  assert.equal(failed.text, store.draftSummary('2026-12-25'))

  const empty = await generateSummaryDraft({
    date: '2026-12-25',
    store,
    llm: fakeLlm([
      { type: 'reasoning-delta', index: 0, text: '只有思考没有正文' },
      { type: 'finish', reason: { kind: 'stop' } },
    ]),
    selection,
  })
  assert.equal(empty.source, 'rule')
  assert.match(empty.warning, /没有返回有效内容/)

  const throwing = { stream() { throw new Error('boom') } }
  const thrown = await generateSummaryDraft({ date: '2026-12-25', store, llm: throwing, selection })
  assert.equal(thrown.source, 'rule')
  assert.match(thrown.warning, /boom/)
})

test('generateSummaryDraft skips the model on an empty day', async () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) }
  const { store } = seed(nowRef)
  const llm = fakeLlm([{ type: 'text-delta', index: 0, text: '不应被调用' }])
  const result = await generateSummaryDraft({
    date: '2026-12-01',
    store,
    llm,
    selection: { provider: 'deepseek', model: 'deepseek-chat' },
  })
  assert.equal(result.source, 'rule')
  assert.equal(result.warning, undefined)
  assert.equal(llm.calls.length, 0)
  assert.equal(result.text, '本日无待办事项与进度记录。')
})

test('cleanWeeklyReport strips wrapping code fences and a duplicated report title', () => {
  assert.equal(
    cleanWeeklyReport('```markdown\n# 工作周报（2026-12-21 ~ 2026-12-27）\n\n## 本周概览\n完成了接口联调。\n```'),
    '## 本周概览\n完成了接口联调。',
  )
  assert.equal(cleanWeeklyReport('  ## 本周概览\n正文  '), '## 本周概览\n正文')
})

test('buildWeeklyReportPrompt feeds the week facts and the anti-fabrication instruction to the model', () => {
  const prompt = buildWeeklyReportPrompt({
    weekStart: '2026-12-21',
    weekEnd: '2026-12-27',
    stats: { total: 2, done: 1, doing: 1, todo: 0, progress: 75, completionRate: 50 },
    bugStats: { total: 1, fixed: 1, avgFixDays: 1.5 },
    projects: [{ project: 'app', total: 2, done: 1, doing: 1, todo: 0, progress: 75 }],
    items: [
      {
        date: '2026-12-22',
        title: '接口联调',
        status: 'done',
        progress: 100,
        priority: 'high',
        project: 'app',
        branch: 'feat/api',
        fixDue: '2026-12-22',
        detail: '完成鉴权',
        latestNote: '联调通过',
        fixStrategy: '先调研\n在 unknown 落地代码',
        links: [{ label: 'PR', url: 'https://example.com/pr/1' }],
        completedAt: '2026-12-22T10:00:00',
      },
    ],
    days: [
      {
        date: '2026-12-22',
        total: 1,
        done: 1,
        progress: 100,
        note: '下午被会议打断',
        summary: '完成接口联调',
        trace: [
          { at: '2026-12-22T09:30:00', title: '接口联调', status: 'doing', progress: 60, prevProgress: 40, note: '联调通过' },
        ],
      },
    ],
  })
  assert.equal(prompt.system, WEEKLY_REPORT_SYSTEM_PROMPT)
  assert.match(prompt.system, /不编造/)
  assert.match(prompt.user, /周期：2026-12-21 ~ 2026-12-27/)
  assert.match(prompt.user, /本周统计：共 2 项待办（已完成 1，进行中 1，待办 0），平均完成度 75%，完成率 50%/)
  assert.match(prompt.user, /Bug 修复：本周 1 个 Bug，已修复 1 个，平均修复时长 1.5 天/)
  assert.match(prompt.user, /- app：2 项（已完成 1，进行中 1，待办 0），平均进度 75%/)
  assert.match(prompt.user, /【已完成】接口联调（2026-12-22 周二 ｜ 完成度 100% ｜ 优先级高 ｜ 项目：app ｜ 分支：feat\/api ｜ 计划完成：2026-12-22 ｜ 完成于 2026-12-22 10:00）/)
  assert.match(prompt.user, /说明：完成鉴权/)
  assert.match(prompt.user, /最新进展：联调通过/)
  assert.match(prompt.user, /修复策略：先调研；在 unknown 落地代码/)
  assert.match(prompt.user, /相关链接：PR https:\/\/example\.com\/pr\/1/)
  assert.match(prompt.user, /备注：下午被会议打断/)
  assert.match(prompt.user, /当日总结：完成接口联调/)
  assert.match(prompt.user, /留痕：09:30 「接口联调」 进行中 40%→60% — 联调通过/)
})

test('generateWeeklyReport writes the weekly report with the default model from the week facts', async () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) }
  const { store } = seed(nowRef)
  const llm = fakeLlm([
    { type: 'text-delta', index: 0, text: '```markdown\n# 工作周报（2026-12-21 ~ 2026-12-27）\n\n## 本周概览\n本周完成了接口联调。\n' },
    { type: 'text-delta', index: 0, text: '## 下周关注\n继续推进联调。\n```' },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  const result = await generateWeeklyReport({
    weekStart: '2026-12-21',
    store,
    llm,
    selection: { provider: 'deepseek', model: 'deepseek-chat' },
    now: new Date(2026, 11, 25, 9, 0, 0),
  })
  assert.equal(result.source, 'llm')
  assert.equal(result.model, 'deepseek-chat')
  assert.equal(result.warning, undefined)
  assert.match(result.content, /^# 工作周报（2026-12-21 ~ 2026-12-27）\n\n## 本周概览\n本周完成了接口联调。\n## 下周关注\n继续推进联调。\n\n---\n> 生成时间：/)
  assert.match(result.content, /由模型 deepseek-chat 生成/)
  assert.equal(llm.calls.length, 1)
  const call = llm.calls[0]
  assert.equal(call.provider, 'deepseek')
  assert.equal(call.model, 'deepseek-chat')
  assert.equal(call.system, WEEKLY_REPORT_SYSTEM_PROMPT)
  assert.ok(call.maxTokens > 0)
  assert.ok(call.signal instanceof AbortSignal)
  assert.equal(call.messages.length, 1)
  const prompt = call.messages[0].content.map((b) => b.text).join('')
  assert.match(prompt, /接口联调/)
  assert.match(prompt, /联调通过/)
  assert.match(prompt, /下午被会议打断/)
  assert.match(prompt, /完成度 80%/)
})

test('generateWeeklyReport falls back to the rule report when no model is available or the call fails', async () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) }
  const { store } = seed(nowRef)
  const rule = store.buildReport('2026-12-21', { trigger: 'manual', now: nowRef.date })
  const noLlm = await generateWeeklyReport({ weekStart: '2026-12-21', store, llm: null, selection: null, now: nowRef.date })
  assert.equal(noLlm.source, 'rule')
  assert.match(noLlm.warning, /没有可用的模型服务/)
  assert.equal(noLlm.content, rule.content)

  const noSelection = await generateWeeklyReport({ weekStart: '2026-12-21', store, llm: fakeLlm([]), selection: null, now: nowRef.date })
  assert.equal(noSelection.source, 'rule')
  assert.match(noSelection.warning, /未找到可用的模型配置/)

  const failed = await generateWeeklyReport({
    weekStart: '2026-12-21',
    store,
    llm: fakeLlm([{ type: 'finish', reason: { kind: 'error', failure: { message: 'rate limited' } } }]),
    selection: { provider: 'deepseek', model: 'deepseek-chat' },
    now: nowRef.date,
  })
  assert.equal(failed.source, 'rule')
  assert.match(failed.warning, /rate limited/)
  assert.match(failed.warning, /规则周报/)
  assert.equal(failed.content, rule.content)
})

test('generateWeeklyReport skips the model on an empty week', async () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) }
  const { store } = seed(nowRef)
  const llm = fakeLlm([{ type: 'text-delta', index: 0, text: '不应被调用' }])
  const result = await generateWeeklyReport({
    weekStart: '2026-12-07',
    store,
    llm,
    selection: { provider: 'deepseek', model: 'deepseek-chat' },
    now: nowRef.date,
  })
  assert.equal(result.source, 'rule')
  assert.equal(result.warning, undefined)
  assert.equal(llm.calls.length, 0)
  assert.match(result.content, /本周暂无记录/)
})

test('saveReport persists a model report and tickReminders fires a prepared weekly report', async () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) } // Friday
  const { store } = seed(nowRef)
  store.updateSettings({ morning: { enabled: false }, evening: { enabled: false } })
  const llm = fakeLlm([{ type: 'text-delta', index: 0, text: '## 本周概览\n本周完成接口联调。' }])
  const report = await generateWeeklyReport({
    weekStart: '2026-12-21',
    store,
    llm,
    selection: { provider: 'deepseek', model: 'deepseek-chat' },
    now: nowRef.date,
  })
  const saved = store.saveReport('2026-12-21', report, { now: nowRef.date })
  assert.equal(saved.source, 'llm')
  assert.equal(store.getReport('2026-12-21', nowRef.date).stored.source, 'llm')
  nowRef.date = new Date(2026, 11, 25, 17, 0, 0)
  const created = store.tickReminders(nowRef.date, { preparedReports: { '2026-12-21': report } })
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'weekly')
  assert.equal(store.data.reports['2026-12-21'].source, 'llm')
  assert.match(store.data.reports['2026-12-21'].content, /本周完成接口联调/)
})

test('editReport saves a manually edited weekly report body and keeps its origin', () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) } // Friday
  const { store, dir } = seed(nowRef)
  // A week without a saved report can be written manually from scratch: the
  // text becomes the first snapshot (source "manual", flagged as edited).
  const manual = store.editReport('2026-12-21', '  手动编写的周报  ', { now: nowRef.date })
  assert.equal(manual.content, '手动编写的周报')
  assert.equal(manual.source, 'manual')
  assert.equal(manual.edited, true)
  assert.equal(manual.weekStart, '2026-12-21')
  assert.equal(manual.weekEnd, '2026-12-27')
  assert.equal(store.data.reports['2026-12-21'].content, '手动编写的周报')
  assert.equal(store.data.reports['2026-12-21'].stats.total, 1)
  const report = store.buildReport('2026-12-21', { trigger: 'manual', now: nowRef.date })
  store.saveReport(
    '2026-12-21',
    { ...report, source: 'llm', model: 'deepseek-chat', content: '## 模型原文\n内容' },
    { now: nowRef.date },
  )
  const editedAt = new Date(2026, 11, 25, 10, 0, 0)
  const edited = store.editReport('2026-12-21', '  第一段\r\n\r\n第二段  ', { now: editedAt })
  assert.equal(edited.content, '第一段\n\n第二段')
  assert.equal(edited.edited, true)
  assert.equal(edited.editedAt, editedAt.toISOString())
  assert.equal(edited.source, 'llm')
  assert.equal(edited.model, 'deepseek-chat')
  assert.equal(edited.generatedAt, report.generatedAt)
  assert.equal(edited.weekStart, '2026-12-21')
  assert.equal(edited.weekEnd, '2026-12-27')
  // The edited body is persisted and survives a reload.
  const reloaded = new TodoStore(path.join(dir, 'data.json'), { now: () => nowRef.date })
  assert.equal(reloaded.getReport('2026-12-21', nowRef.date).stored.content, '第一段\n\n第二段')
  assert.equal(reloaded.getReport('2026-12-21', nowRef.date).stored.edited, true)
  assert.throws(() => store.editReport('2026-12-21', '   '), /不能为空/)
  assert.throws(() => store.editReport('2026-12-21', 123), /必须是文本/)
  assert.throws(() => store.editReport('2026-12-21', 'x'.repeat(60001)), /过长/)
  // Saving a freshly generated report replaces the edited flag.
  const regenerated = store.saveReport('2026-12-21', report, { now: nowRef.date })
  assert.equal(regenerated.edited, undefined)
  assert.equal(store.getReport('2026-12-21', nowRef.date).stored.edited, undefined)
})

test('scheduled weekly reminder never regenerates a report that already has content', () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) } // Friday
  const { store } = seed(nowRef)
  store.updateSettings({ morning: { enabled: false }, evening: { enabled: false } })
  const original = store.buildReport('2026-12-21', { trigger: 'manual', now: nowRef.date })
  store.saveReport('2026-12-21', { ...original, source: 'llm', model: 'deepseek-chat', content: '## 已保存的周报\n保留我' }, { now: nowRef.date })
  nowRef.date = new Date(2026, 11, 25, 17, 0, 0)
  // Even when a freshly generated report is offered, an existing report with
  // content is kept untouched by the reminder tick.
  const offered = { ...original, source: 'llm', model: 'other-model', content: '## 新生成的周报\n不应覆盖' }
  const created = store.tickReminders(nowRef.date, { preparedReports: { '2026-12-21': offered } })
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'weekly')
  assert.equal(store.data.reports['2026-12-21'].content, '## 已保存的周报\n保留我')
  assert.equal(store.data.reports['2026-12-21'].model, 'deepseek-chat')
  assert.equal(store.data.reports['2026-12-21'].edited, undefined)
})

test('scheduled weekly reminder generates a report only when the week has no content yet', () => {
  const nowRef = { date: new Date(2026, 11, 25, 9, 0, 0) } // Friday
  const { store } = seed(nowRef)
  store.updateSettings({ morning: { enabled: false }, evening: { enabled: false } })
  nowRef.date = new Date(2026, 11, 25, 17, 0, 0)
  assert.equal(store.data.reports['2026-12-21'], undefined)
  const created = store.tickReminders(nowRef.date)
  assert.equal(created.length, 1)
  assert.ok(store.data.reports['2026-12-21'])
  assert.match(store.data.reports['2026-12-21'].content, /本周/)
})
