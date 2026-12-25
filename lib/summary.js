// Model-generated daily work summary draft, with the deterministic
// rule-based draft (lib/journal.js draftDaySummary) as a safe fallback.
import { STATUS_LABEL, hhmmOf, traceLine } from './journal.js'

const PRIORITY_LABEL = { high: '高', medium: '中', low: '低' }
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export const SUMMARY_DRAFT_MAX_TOKENS = 1200
export const SUMMARY_DRAFT_TIMEOUT_MS = 90000
export const WEEKLY_REPORT_MAX_TOKENS = 2000
export const WEEKLY_REPORT_TIMEOUT_MS = 120000

/** 中文星期标签，例如 2026-12-25 → 周五。 */
export function weekdayLabel(date) {
  const parts = String(date || '').split('-').map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return ''
  const d = new Date(parts[0], parts[1] - 1, parts[2])
  if (Number.isNaN(d.getTime())) return ''
  return WEEKDAYS[d.getDay()]
}

export const SUMMARY_SYSTEM_PROMPT = [
  '你是一个工作日待办助手的「每日工作总结」撰写助手。请根据用户提供的当天待办事项、完成度、进度留痕和当日备注，写一份简洁、自然、像本人复盘口吻的工作总结初稿。',
  '要求：',
  '1. 只依据给定事实，不编造未出现的工作、数据或结论；',
  '2. 先用一两句话概括当天整体进展与完成情况，再分点提炼主要进展与成果；如有未完成事项或后续计划，最后简要说明；',
  '3. 可以适当归纳合并，但保留重要事项名称、关键数字和关键备注；',
  '4. 使用与待办内容相同的语言（中文待办用中文写）；',
  '5. 直接输出总结正文，不要输出「每日工作总结」标题、日期、Markdown 代码块或任何前后说明；',
  '6. 长度控制在约 100–300 字，避免空话套话，也不要逐条机械罗列所有记录。',
].join('\n')

export const WEEKLY_REPORT_SYSTEM_PROMPT = [
  '你是一个工作日待办助手的「工作周报」撰写助手。请根据用户提供的一周待办事项、完成度、进度留痕、每日总结与备注，写一份简洁、自然、像本人复盘口吻的 Markdown 周报初稿。',
  '要求：',
  '1. 只依据给定事实，不编造未出现的工作、数据或结论；',
  '2. 使用 Markdown 二级标题组织正文，建议包含：## 本周概览、## 主要进展（可按项目或事项归纳）、## 未完成与风险（没有可省略）、## 下周关注；',
  '3. 本周概览先用一两句话概括整体完成情况，并保留关键数字（事项数、完成数、平均完成度、完成率、Bug 修复情况等）；',
  '4. 主要进展要归纳合并，保留重要事项名称、关键进度、关键备注与产出，不要机械逐条罗列所有记录；',
  '5. 使用与待办内容相同的语言（中文待办用中文写）；',
  '6. 直接输出周报正文，不要输出 Markdown 代码块围栏，也不要重复输出「工作周报」一级标题或任何前后说明；',
  '7. 长度控制在约 300–700 字，避免空话套话。',
].join('\n')

/**
 * Build the user prompt that feeds the day's facts to the model.
 * @param {{ date: string, weekday?: string, stats?: object, items?: object[], traces?: object[], note?: string, existingSummary?: string }} input
 */
export function buildSummaryPrompt({ date, weekday = '', stats, items = [], traces = [], note = '', existingSummary = '' } = {}) {
  const lines = []
  lines.push(`日期：${date}${weekday ? `（${weekday}）` : ''}`)
  const s = stats || {}
  lines.push(
    `当日统计：共 ${s.total ?? items.length} 项待办（已完成 ${s.done ?? 0}，进行中 ${s.doing ?? 0}，待办 ${s.todo ?? 0}），平均完成度 ${s.progress ?? 0}%`,
  )
  if (note) lines.push(`当日备注：${note}`)
  if (existingSummary) lines.push(`此前已保存的总结（仅供参考，请重新生成一份初稿）：\n${existingSummary}`)
  lines.push('')
  if (items.length) {
    lines.push(`当天待办事项（${items.length} 项）：`)
    for (const it of items) {
      const parts = [`【${STATUS_LABEL[it.status] || it.status}】${it.title}（完成度 ${Number(it.progress) || 0}%）`]
      if (it.priority && PRIORITY_LABEL[it.priority]) parts.push(`优先级${PRIORITY_LABEL[it.priority]}`)
      if (it.project) parts.push(`项目：${it.project}`)
      if (it.branch) parts.push(`分支：${it.branch}`)
      if (it.fixDue) parts.push(`计划完成：${it.fixDue}`)
      if (it.carriedFrom) parts.push(`顺延自 ${it.carriedFrom}`)
      lines.push(`- ${parts.join(' ｜ ')}`)
      if (it.detail) lines.push(`  说明：${String(it.detail).replace(/\r?\n/g, ' ')}`)
    }
  } else {
    lines.push('当天没有待办事项。')
  }
  if (traces.length) {
    lines.push('', `当日进度留痕（${traces.length} 条，按时间顺序）：`)
    for (const e of traces.slice(0, 80)) {
      const label = STATUS_LABEL[e.status] || e.status || ''
      const delta =
        e.prevProgress !== null && e.prevProgress !== undefined && e.prevProgress !== e.progress
          ? `${e.prevProgress}%→${e.progress}%`
          : `${e.progress}%`
      const otherDay = e.date && e.date !== date ? `（${e.date} 的事项）` : ''
      lines.push(`- ${hhmmOf(e.at)} 「${e.title}」${otherDay} ${label} ${delta}${e.note ? `；备注：${e.note}` : ''}`)
    }
    if (traces.length > 80) lines.push(`- …另有 ${traces.length - 80} 条留痕未列出`)
  } else {
    lines.push('', '当日没有进度留痕。')
  }
  return { system: SUMMARY_SYSTEM_PROMPT, user: lines.join('\n') }
}

/** Tidy raw model output: strip wrapping code fences and a leading title line. */
export function cleanSummaryDraft(text) {
  let s = String(text ?? '').trim()
  s = s.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, '').replace(/\n?```\s*$/, '').trim()
  s = s.replace(/^(?:#{1,6}\s*)?(?:\*\*)?每日工作总结(?:\*\*)?\s*[:：]?\s*\n+/, '').trim()
  return s
}

/** Tidy raw weekly report output: strip wrapping code fences and a duplicated title line. */
export function cleanWeeklyReport(text) {
  let s = String(text ?? '').trim()
  s = s.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, '').replace(/\n?```\s*$/, '').trim()
  s = s.replace(/^#{1,6}\s*工作周报[^\n]*\n+/, '').trim()
  return s
}

/**
 * Build the user prompt that feeds a week's facts to the model.
 * @param {{ weekStart?: string, weekEnd?: string, stats?: object, bugStats?: object, projects?: object[], items?: object[], days?: object[] }} report
 */
export function buildWeeklyReportPrompt(report = {}) {
  const lines = []
  lines.push(`周期：${report.weekStart || ''} ~ ${report.weekEnd || ''}`)
  const s = report.stats || {}
  lines.push(
    `本周统计：共 ${s.total ?? 0} 项待办（已完成 ${s.done ?? 0}，进行中 ${s.doing ?? 0}，待办 ${s.todo ?? 0}），平均完成度 ${s.progress ?? 0}%，完成率 ${s.completionRate ?? 0}%`,
  )
  const bug = report.bugStats || {}
  if (bug.total) {
    const avg = bug.avgFixDays !== null && bug.avgFixDays !== undefined ? `，平均修复时长 ${bug.avgFixDays} 天` : ''
    lines.push(`Bug 修复：本周 ${bug.total} 个 Bug，已修复 ${bug.fixed ?? 0} 个${avg}`)
  }
  const projects = Array.isArray(report.projects) ? report.projects : []
  if (projects.length) {
    lines.push('按项目：')
    for (const p of projects) {
      lines.push(`- ${p.project}：${p.total} 项（已完成 ${p.done}，进行中 ${p.doing}，待办 ${p.todo}），平均进度 ${p.progress}%`)
    }
  }
  const items = Array.isArray(report.items) ? report.items : []
  if (items.length) {
    lines.push('', `本周待办事项（${items.length} 项）：`)
    for (const it of items) {
      const status = STATUS_LABEL[it.status] || it.status || ''
      const meta = [`${it.date} ${weekdayLabel(it.date)}`, `完成度 ${Number(it.progress) || 0}%`]
      if (it.priority && PRIORITY_LABEL[it.priority]) meta.push(`优先级${PRIORITY_LABEL[it.priority]}`)
      if (it.project) meta.push(`项目：${it.project}`)
      if (it.branch) meta.push(`分支：${it.branch}`)
      if (it.fixDue) meta.push(`计划完成：${it.fixDue}`)
      if (it.completedAt) meta.push(`完成于 ${localStamp(it.completedAt)}`)
      lines.push(`- 【${status}】${it.title}（${meta.join(' ｜ ')}）`)
      if (it.detail) lines.push(`  说明：${String(it.detail).replace(/\r?\n/g, ' ').slice(0, 300)}`)
      if (it.latestNote) lines.push(`  最新进展：${String(it.latestNote).replace(/\r?\n/g, ' ').slice(0, 300)}`)
      if (it.fixStrategy && String(it.fixStrategy).trim()) {
        const steps = String(it.fixStrategy).split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
        lines.push(`  修复策略：${steps.join('；')}`)
      }
      if (Array.isArray(it.links) && it.links.length) {
        lines.push(`  相关链接：${it.links.map((l) => `${l.label || l.url} ${l.url}`).join('；')}`)
      }
    }
  } else {
    lines.push('', '本周没有待办事项。')
  }
  const days = Array.isArray(report.days) ? report.days : []
  const dayLines = []
  for (const d of days) {
    if (!d.total && !d.note && !d.summary && !(d.trace && d.trace.length)) continue
    const parts = [`${d.date} ${weekdayLabel(d.date)}`]
    parts.push(d.total ? `${d.total} 项，完成 ${d.done}，平均进度 ${d.progress}%` : '无事项')
    if (d.note) parts.push(`备注：${String(d.note).replace(/\r?\n/g, ' ').slice(0, 200)}`)
    dayLines.push(`- ${parts.join(' · ')}`)
    if (d.summary) dayLines.push(`  当日总结：${String(d.summary).replace(/\r?\n/g, ' ').slice(0, 400)}`)
    for (const e of (d.trace || []).slice(0, 20)) dayLines.push(`  留痕：${traceLine(e)}`)
  }
  if (dayLines.length) lines.push('', '每日记录：', ...dayLines)
  return { system: WEEKLY_REPORT_SYSTEM_PROMPT, user: lines.join('\n') }
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function localStamp(iso) {
  const d = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** Stream plain text from the user's default model; resolves { text, failure }. */
async function streamModelText({ llm, selection, system, user, maxTokens, timeoutMs }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let text = ''
    let failure = ''
    const stream = llm.stream({
      provider: selection.provider,
      model: selection.model,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
      maxTokens,
      signal: controller.signal,
    })
    for await (const chunk of stream) {
      if (!chunk || typeof chunk !== 'object') continue
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        text += chunk.text
      } else if (chunk.type === 'finish' && chunk.reason) {
        if (chunk.reason.kind === 'error') failure = (chunk.reason.failure && chunk.reason.failure.message) || '模型调用失败'
        else if (chunk.reason.kind === 'aborted') failure = '模型调用超时或被中断'
      }
    }
    return { text, failure }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Generate an editable daily work summary draft with the user's default model.
 * Falls back to the rule-based draft when no model is available or the call fails.
 * @param {{ date: string, store: object, llm?: object, selection?: { provider?: string, model?: string }, timeoutMs?: number }} options
 * @returns {Promise<{ date: string, text: string, source: 'llm' | 'rule', model?: string, warning?: string }>}
 */
export async function generateSummaryDraft({ date, store, llm, selection, timeoutMs = SUMMARY_DRAFT_TIMEOUT_MS } = {}) {
  if (!store || !date) throw new Error('generateSummaryDraft requires date and store')
  const fallback = (warning) => ({ date, text: store.draftSummary(date), source: 'rule', ...(warning ? { warning } : {}) })

  const result = store.query({ date })
  const items = Array.isArray(result.items) ? result.items : []
  const traces = (result.traces && result.traces[date]) || []
  const note = (result.notes && result.notes[date]) || ''
  const existingSummary = (result.summaries && result.summaries[date]) || ''
  const stats = (result.stats && result.stats[date]) || null

  // Nothing recorded that day: the rule-based line is already the best answer.
  if (!items.length && !traces.length && !note) return fallback()

  if (!llm || typeof llm.stream !== 'function') return fallback('当前没有可用的模型服务，已使用规则初稿。')
  if (!selection || !selection.provider || !selection.model) return fallback('未找到可用的模型配置，已使用规则初稿。')

  const { system, user } = buildSummaryPrompt({ date, weekday: weekdayLabel(date), stats, items, traces, note, existingSummary })
  try {
    const { text, failure } = await streamModelText({
      llm,
      selection,
      system,
      user,
      maxTokens: SUMMARY_DRAFT_MAX_TOKENS,
      timeoutMs,
    })
    const cleaned = cleanSummaryDraft(text)
    if (!cleaned) {
      return fallback(`模型没有返回有效内容${failure ? `（${failure}）` : ''}，已使用规则初稿。`)
    }
    return { date, text: cleaned, source: 'llm', model: selection.model }
  } catch (err) {
    return fallback(`模型生成失败（${(err && err.message) || String(err)}），已使用规则初稿。`)
  }
}

/**
 * Generate a weekly report with the user's default model from the week's
 * todos, progress, daily traces and summaries. Falls back to the rule-based
 * weekly report when no model is available or the call fails.
 * @param {{ weekStart: string, store: object, llm?: object, selection?: { provider?: string, model?: string }, trigger?: 'auto'|'manual', now?: Date, timeoutMs?: number }} options
 * @returns {Promise<object>} report snapshot (same shape as store.buildReport) plus source/model/warning
 */
export async function generateWeeklyReport({ weekStart, store, llm, selection, trigger = 'manual', now, timeoutMs = WEEKLY_REPORT_TIMEOUT_MS } = {}) {
  if (!store || !weekStart) throw new Error('generateWeeklyReport requires weekStart and store')
  const at = now instanceof Date ? now : store.now()
  const base = store.buildReport(weekStart, { trigger, now: at })
  const fallback = (warning) => ({ ...base, source: 'rule', ...(warning ? { warning } : {}) })

  const hasContent = base.items.length > 0 || base.days.some((d) => d.note || d.summary || (d.trace && d.trace.length))
  if (!hasContent) return fallback()

  if (!llm || typeof llm.stream !== 'function') return fallback('当前没有可用的模型服务，已使用规则周报。')
  if (!selection || !selection.provider || !selection.model) return fallback('未找到可用的模型配置，已使用规则周报。')

  const { system, user } = buildWeeklyReportPrompt(base)
  try {
    const { text, failure } = await streamModelText({
      llm,
      selection,
      system,
      user,
      maxTokens: WEEKLY_REPORT_MAX_TOKENS,
      timeoutMs,
    })
    const body = cleanWeeklyReport(text)
    if (!body) return fallback(`模型没有返回有效内容${failure ? `（${failure}）` : ''}，已使用规则周报。`)
    const content = [
      `# 工作周报（${base.weekStart} ~ ${base.weekEnd}）`,
      '',
      body,
      '',
      '---',
      `> 生成时间：${localStamp(base.generatedAt)} · ${trigger === 'auto' ? '定时自动生成' : '手动生成'} · 由模型 ${selection.model} 生成`,
    ].join('\n')
    return { ...base, content, source: 'llm', model: selection.model }
  } catch (err) {
    return fallback(`模型生成失败（${(err && err.message) || String(err)}），已使用规则周报。`)
  }
}
