import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { TodoStore } from '../lib/store.js'
import {
  SUMMARY_SYSTEM_PROMPT,
  buildSummaryPrompt,
  cleanSummaryDraft,
  generateSummaryDraft,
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
