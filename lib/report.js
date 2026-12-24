// Weekly report builder for the workday-todo plugin (pure functions, no I/O).
import { dayTraces, traceLine } from './journal.js'

function pad2(n) {
  return String(n).padStart(2, '0')
}

function parseDate(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  return new Date(y, m - 1, d)
}

function dateString(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(dateStr) {
  const dow = parseDate(dateStr).getDay()
  return dow === 0 ? 7 : dow
}

/** Monday of the week containing dateStr. */
export function weekStartOf(dateStr) {
  return shift(dateStr, -(isoWeekday(dateStr) - 1))
}

/** Sunday of the week starting at weekStart. */
export function weekEndOf(weekStart) {
  return shift(weekStart, 6)
}

function shift(dateStr, delta) {
  const d = parseDate(dateStr)
  d.setDate(d.getDate() + delta)
  return dateString(d)
}

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']

export function weekdayName(dateStr) {
  return WEEKDAY_NAMES[isoWeekday(dateStr)]
}

function mmdd(dateStr) {
  return String(dateStr).slice(5)
}

function localStamp(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${dateString(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function statsOf(items) {
  const total = items.length
  const done = items.filter((i) => i.status === 'done').length
  const doing = items.filter((i) => i.status === 'doing').length
  const todo = total - done - doing
  const progress = total ? Math.round(items.reduce((s, i) => s + (Number(i.progress) || 0), 0) / total) : 0
  return { total, done, doing, todo, progress, completionRate: total ? Math.round((done / total) * 100) : 0 }
}

const STATUS_RANK = { doing: 0, todo: 1, done: 2 }

function renderMarkdown({ weekStart, weekEnd, stats, bugStats, projects, days, summaries, generatedAt, trigger }) {
  const out = []
  out.push(`# 工作周报（${weekStart} ~ ${weekEnd}）`)
  out.push('')
  out.push('## 一、本周概览')
  out.push(`- 事项总数：${stats.total} 项（已完成 ${stats.done} · 进行中 ${stats.doing} · 待办 ${stats.todo}）`)
  out.push(`- 平均完成度：${stats.progress}%`)
  out.push(`- 事项完成率：${stats.completionRate}%（${stats.done}/${stats.total}）`)
  if (bugStats && bugStats.total) {
    const avg = bugStats.avgFixDays !== null && bugStats.avgFixDays !== undefined ? `，平均修复时长 ${bugStats.avgFixDays} 天` : ''
    out.push(`- Bug 修复：本周 ${bugStats.total} 个 Bug，已修复 ${bugStats.fixed} 个${avg}`)
  }
  out.push('')
  out.push('## 二、按项目')
  if (projects.length) {
    for (const p of projects) {
      out.push(`- ${p.project}：${p.total} 项（已完成 ${p.done} · 进行中 ${p.doing} · 待办 ${p.todo}）· 平均进度 ${p.progress}%`)
    }
  } else {
    out.push('- 本周暂无事项')
  }
  out.push('')

  const group = (status, label) => {
    const list = summaries.filter((it) => it.status === status)
    out.push(`### ${label}（${list.length}）`)
    if (!list.length) {
      out.push('- 无')
    } else {
      for (const it of list) {
        const meta = []
        if (it.project) meta.push(`项目：${it.project}`)
        if (it.branch) meta.push(`分支：${it.branch}`)
        if (status === 'done' && it.completedAt) meta.push(`完成于 ${localStamp(it.completedAt)}`)
        const tail = meta.length ? `（${meta.join('；')}）` : ''
        const box = status === 'done' ? 'x' : ' '
        out.push(`- [${box}] **${it.title}** — ${it.progress}%${tail}`)
        if (it.latestNote) out.push(`  - 最新进展：${it.latestNote}`)
        if (it.fixNodes && it.fixNodes.length) {
          out.push('  - 修复过程：')
          for (const node of it.fixNodes) {
            const when = node.at ? localStamp(node.at) : ''
            out.push(`    - ${when ? `${when} ` : ''}${node.text}`)
          }
        }
        if (it.fixDue) {
          const bug = Array.isArray(it.tags) && it.tags.some((tag) => String(tag).trim().toLowerCase() === 'bug')
          out.push(`  - ${bug ? '修复时间' : '计划完成'}：${it.fixDue}`)
        }
        if (it.links && it.links.length) {
          out.push(`  - 相关链接：${it.links.map((l) => `${l.label || l.url} ${l.url}`).join('；')}`)
        }
      }
    }
    out.push('')
  }

  out.push('## 三、事项进展')
  group('done', '已完成')
  group('doing', '进行中')
  group('todo', '待办')

  out.push('## 四、每日记录')
  let hasDay = false
  for (const d of days) {
    if (!d.total && !d.note && !d.summary && !(d.trace && d.trace.length)) continue
    hasDay = true
    const parts = []
    if (d.total) parts.push(`${d.total} 项`, `完成 ${d.done}`, `平均进度 ${d.progress}%`)
    else parts.push('无事项')
    if (d.note) parts.push(`备注：${d.note}`)
    out.push(`- ${mmdd(d.date)} ${weekdayName(d.date)}：${parts.join(' · ')}`)
    if (d.summary) {
      out.push('  - 当日总结：')
      for (const line of String(d.summary).split(/\r?\n/)) {
        const trimmed = line.trim()
        if (trimmed) out.push(`    ${trimmed}`)
      }
    }
    if (d.trace && d.trace.length) {
      out.push('  - 当日留痕：')
      for (const e of d.trace) out.push(`    - ${traceLine(e)}`)
    }
  }
  if (!hasDay) out.push('- 本周暂无记录')
  out.push('')

  out.push('## 五、下周关注')
  const open = summaries.filter((it) => it.status !== 'done')
  if (open.length) {
    for (const it of open) {
      const tail = it.project ? `（${it.project}${it.branch ? ` · ${it.branch}` : ''}）` : ''
      out.push(`- [ ] ${it.title}${tail} — 当前 ${it.progress}%`)
    }
  } else if (stats.total) {
    out.push('- 本周记录的事项已全部完成 🎉')
  } else {
    out.push('- 本周暂无待办事项')
  }
  out.push('')
  out.push('---')
  out.push(`> 生成时间：${localStamp(generatedAt)} · ${trigger === 'auto' ? '定时自动生成' : '手动生成'}`)
  return out.join('\n')
}

/**
 * Build the weekly report object for the week starting at `weekStart` (Monday).
 * @param {{ weekStart: string, items?: Array<object>, notes?: Record<string,string>, summaries?: Record<string,string>, now?: Date, trigger?: 'auto'|'manual' }} input
 */
export function buildWeeklyReport(input = {}) {
  const weekStart = input.weekStart
  const weekEnd = weekEndOf(weekStart)
  const now = input.now instanceof Date ? input.now : new Date()
  const trigger = input.trigger === 'auto' ? 'auto' : 'manual'
  const notes = input.notes && typeof input.notes === 'object' ? input.notes : {}
  const daySummaries = input.summaries && typeof input.summaries === 'object' ? input.summaries : {}
  const all = Array.isArray(input.items) ? input.items : []
  const inWeek = all.filter((it) => it && typeof it.date === 'string' && it.date >= weekStart && it.date <= weekEnd)
  const sorted = [...inWeek].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1
    const s = (STATUS_RANK[a.status] ?? 3) - (STATUS_RANK[b.status] ?? 3)
    if (s !== 0) return s
    return String(a.createdAt || '') < String(b.createdAt || '') ? -1 : 1
  })
  const stats = statsOf(inWeek)
  const bugItems = inWeek.filter((it) => Array.isArray(it.tags) && it.tags.some((tag) => String(tag).trim().toLowerCase() === 'bug'))
  const fixedBugs = bugItems.filter((it) => it.status === 'done')
  const durations = fixedBugs
    .map((it) => {
      const a = Date.parse(it.createdAt || '')
      const b = Date.parse(it.completedAt || '')
      return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 86400000 : null
    })
    .filter((v) => v !== null)
  const bugStats = {
    total: bugItems.length,
    fixed: fixedBugs.length,
    avgFixDays: durations.length ? Math.round((durations.reduce((s, v) => s + v, 0) / durations.length) * 10) / 10 : null,
  }

  const projMap = new Map()
  for (const it of inWeek) {
    const name = it.project || '未分类'
    let p = projMap.get(name)
    if (!p) {
      p = { project: name, total: 0, done: 0, doing: 0, todo: 0, progressSum: 0 }
      projMap.set(name, p)
    }
    p.total += 1
    if (it.status === 'done') p.done += 1
    else if (it.status === 'doing') p.doing += 1
    else p.todo += 1
    p.progressSum += Number(it.progress) || 0
  }
  const projects = [...projMap.values()]
    .map((p) => ({
      project: p.project,
      total: p.total,
      done: p.done,
      doing: p.doing,
      todo: p.todo,
      progress: p.total ? Math.round(p.progressSum / p.total) : 0,
    }))
    .sort((a, b) => b.total - a.total || a.project.localeCompare(b.project))

  const days = []
  for (let i = 0; i < 7; i += 1) {
    const date = shift(weekStart, i)
    const list = inWeek.filter((it) => it.date === date)
    const s = statsOf(list)
    const summary = typeof daySummaries[date] === 'string' ? daySummaries[date] : ''
    days.push({
      date,
      weekday: isoWeekday(date),
      total: s.total,
      done: s.done,
      doing: s.doing,
      progress: s.progress,
      note: notes[date] || '',
      summary,
      trace: dayTraces(all, date),
    })
  }

  const summaries = sorted.map((it) => {
    const hist = Array.isArray(it.history) ? it.history : []
    let latestNote = ''
    for (let i = hist.length - 1; i >= 0; i -= 1) {
      if (hist[i] && hist[i].note) {
        latestNote = String(hist[i].note)
        break
      }
    }
    return {
      id: it.id,
      date: it.date,
      title: it.title,
      detail: it.detail || '',
      status: it.status,
      progress: Number(it.progress) || 0,
      priority: it.priority || 'medium',
      project: it.project || '',
      branch: it.branch || '',
      fixNodes: Array.isArray(it.fixNodes) ? it.fixNodes.map((n) => ({ text: n.text, at: n.at || '' })) : [],
      fixDue: it.fixDue || '',
      tags: Array.isArray(it.tags) ? it.tags : [],
      links: Array.isArray(it.links) ? it.links : [],
      completedAt: it.completedAt || null,
      updatedAt: it.updatedAt || null,
      latestNote,
    }
  })

  const generatedAt = now.toISOString()
  const content = renderMarkdown({ weekStart, weekEnd, stats, bugStats, projects, days, summaries, generatedAt, trigger })
  return { weekStart, weekEnd, generatedAt, trigger, stats, bugStats, projects, days, items: summaries, content }
}
