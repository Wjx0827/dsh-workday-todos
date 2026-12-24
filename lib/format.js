// Human-readable text rendering of workday todo data (used for agent tool output).
import { traceLine } from './journal.js'

export const STATUS_LABEL = { todo: '待办', doing: '进行中', done: '已完成' }
export const PRIORITY_LABEL = { high: '高', medium: '中', low: '低' }
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function pad(n) {
  return String(n).padStart(2, '0')
}

export function weekdayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return WEEKDAYS[new Date(y, m - 1, d).getDay()]
}

export function formatDateTime(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function dayTitle(date, today) {
  const suffix = date === today ? '（今天）' : ''
  return `${date} ${weekdayOf(date)}${suffix}`
}

export function formatStats(stats) {
  return `已完成 ${stats.done} · 进行中 ${stats.doing} · 待办 ${stats.todo} · 平均进度 ${stats.progress}%`
}

function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function isBugItem(item) {
  return Array.isArray(item.tags) && item.tags.some((tag) => String(tag).trim().toLowerCase() === 'bug')
}

export function formatItem(item, index) {
  const pin = item.pinned === true ? '📌 ' : ''
  const head = `${index ? `[${index}] ` : ''}${pin}${item.id}  [${STATUS_LABEL[item.status] ?? item.status} ${item.progress}%]  优先级 ${PRIORITY_LABEL[item.priority] ?? item.priority}  「${item.title}」`
  const lines = [head]
  const meta = []
  if (item.pinned === true) meta.push('已置顶')
  if (item.project) meta.push(`项目: ${item.project}`)
  if (item.branch) meta.push(`分支: ${item.branch}`)
  if (item.tags && item.tags.length) meta.push(`标签: ${item.tags.join(', ')}`)
  if (item.carriedFrom) meta.push(`顺延自 ${item.carriedFrom}`)
  if (item.completedAt) meta.push(`完成于 ${formatDateTime(item.completedAt)}`)
  if (meta.length) lines.push(`    ${meta.join(' ｜ ')}`)
  if (item.detail) lines.push(`    详情: ${item.detail}`)
  if (Array.isArray(item.fixNodes) && item.fixNodes.length) {
    lines.push('    修复过程:')
    for (const node of item.fixNodes) {
      const when = node.at ? formatDateTime(node.at) : ''
      lines.push(`      · ${when ? `${when}  ` : ''}${node.text}`)
    }
  }
  if (item.fixDue) {
    const overdue = item.status !== 'done' && item.fixDue < localToday()
    lines.push(`    ${isBugItem(item) ? '修复时间' : '计划完成'}: ${item.fixDue}${overdue ? '（已逾期）' : ''}`)
  }
  for (const link of item.links ?? []) {
    lines.push(`    链接: ${link.label}${link.label !== link.url ? ` → ${link.url}` : ''}`)
  }
  const history = item.history ?? []
  if (history.length > 1 || (history[0] && history[0].note)) {
    lines.push('    进度记录:')
    for (const h of history) {
      const note = h.note ? ` — ${h.note}` : ''
      lines.push(`      · ${formatDateTime(h.at)}  ${STATUS_LABEL[h.status] ?? h.status} ${h.progress}%${note}`)
    }
  }
  return lines.join('\n')
}

/**
 * Render a query() result.
 * @param {ReturnType<import('./store.js').TodoStore['query']>} result
 * @param {{ heading?: string }} [opts]
 */
export function formatQuery(result, opts = {}) {
  const { from, to, today, days, notes = {}, summaries = {}, traces = {}, stats, items } = result
  const lines = []
  const range = from === to ? dayTitle(from, today) : `${from} ~ ${to}`
  lines.push(`【${opts.heading ?? '工作日待办'}】${range} · 共 ${items.length} 项`)
  const dateSet = new Set([...Object.keys(days), ...Object.keys(notes), ...Object.keys(summaries), ...Object.keys(traces)])
  const dates = [...dateSet].sort()
  if (!dates.length) {
    lines.push('（该范围内没有待办事项）')
  }
  for (const date of dates) {
    const list = days[date] || []
    lines.push('')
    lines.push(`── ${dayTitle(date, today)}${list.length ? ` ｜ ${formatStats(stats[date])}` : ''}`)
    if (summaries[date]) {
      lines.push('每日工作总结:')
      for (const line of String(summaries[date]).split(/\r?\n/)) {
        const trimmed = line.trim()
        if (trimmed) lines.push(`  ${trimmed}`)
      }
    }
    if (notes[date]) lines.push(`备注: ${notes[date]}`)
    list.forEach((item, i) => {
      lines.push(formatItem(item, i + 1))
    })
    const events = traces[date] || []
    if (events.length) {
      lines.push('  当日留痕:')
      for (const e of events) lines.push(`    · ${traceLine(e)}`)
    }
  }
  return lines.join('\n')
}

export function formatAdded(date, results, today) {
  const lines = [`已记录到 ${dayTitle(date, today)}：`]
  for (const r of results) {
    if (r.merged) lines.push(`↻ 同日已存在同名事项，已合并更新：`)
    else lines.push(`✓ 新增事项：`)
    lines.push(formatItem(r.item, 0))
  }
  return lines.join('\n')
}

export function formatUpdated(item, today) {
  return `已更新 ${dayTitle(item.date, today)} 的事项：\n${formatItem(item, 0)}`
}

export function formatReordered(result, today) {
  const lines = [`已保存 ${dayTitle(result.date, today)} 的手动排序（置顶事项始终在前）：`]
  result.items.forEach((item, i) => {
    lines.push(`${i + 1}. ${item.pinned === true ? '📌 ' : ''}${item.title}（${item.id}）`)
  })
  return lines.join('\n')
}

export function formatRemoved(item) {
  return `已删除 ${item.date} 的事项：${item.title}（${item.id}）。已移入回收站，30 天内可用 todo_restore 恢复。`
}

export function formatRestored(item, today) {
  return `已从回收站恢复 ${dayTitle(item.date, today)} 的事项：\n${formatItem(item, 0)}`
}

export function formatCarried(result, today) {
  const lines = [`已把 ${result.moved.length} 项未完成事项结转到 ${dayTitle(result.toDate, today)}：`]
  if (!result.moved.length) lines.push('（没有可结转的事项）')
  result.moved.forEach((item, i) => lines.push(formatItem(item, i + 1)))
  if (result.skipped.length) {
    lines.push('')
    lines.push(`跳过 ${result.skipped.length} 项（目标日期已有同名事项）：`)
    for (const s of result.skipped) lines.push(`  · ${s.item.title}（${s.item.date}，${s.item.id}）`)
  }
  return lines.join('\n')
}

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']

export function formatRepeatDays(days) {
  const list = Array.isArray(days) ? [...new Set(days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b) : []
  if (!list.length) return '未选择重复日'
  if (list.length === 7) return '每天'
  if (list.length === 5 && list.every((d) => d <= 5)) return '工作日（周一至周五）'
  return '每' + list.map((d) => (d === 7 ? '周日' : WEEKDAY_NAMES[d])).join('、')
}

export function formatSettings(settings) {
  const onOff = (v) => (v ? '已开启' : '已关闭')
  const lines = ['【工作日待办提醒设置】']
  lines.push(`· 早上提醒：${onOff(settings.morning.enabled)} · ${formatRepeatDays(settings.morning.days)} ${settings.morning.time}（提醒当天待办）`)
  lines.push(`· 晚上下班提醒：${onOff(settings.evening.enabled)} · ${formatRepeatDays(settings.evening.days)} ${settings.evening.time}（提醒填写今天各项进展）`)
  lines.push(`· 每周周报：${onOff(settings.weekly.enabled)} · 每${WEEKDAY_NAMES[settings.weekly.weekday] ?? `周${settings.weekly.weekday}`} ${settings.weekly.time}（自动基于本周待办与完成度生成）`)
  lines.push(`· 自动注入今日待办：${onOff(settings.autoInject !== false)}（开启时每轮对话自动把今日清单加入助手上下文；关闭后助手需要时用 todo_query / todo_day 查询）`)
  lines.push(`· 待办排序：${settings.sortMode === 'manual' ? '手动排序（拖拽）' : '优先级高→低，同优先级按计划完成时间早→晚（自动）'}`)
  lines.push('')
  lines.push('说明：早上/晚上提醒默认只在工作日触发（days：[1,2,3,4,5] 表示周一至周五，可自行设置重复日）。到点时 DSH 未运行也没关系——当天稍后启动会补发当天错过的提醒；周报会补发最近一次错过的周期。修改设置后从下一次到点开始生效。')
  return lines.join('\n')
}
