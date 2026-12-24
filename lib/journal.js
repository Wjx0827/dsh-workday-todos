// Daily work trace and work-summary helpers (pure functions, no I/O).

export const STATUS_LABEL = { todo: '待办', doing: '进行中', done: '已完成' }

function pad2(n) {
  return String(n).padStart(2, '0')
}

/** Local calendar date (YYYY-MM-DD) of an ISO timestamp. */
export function localDateOf(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** Local HH:MM of an ISO timestamp. */
export function hhmmOf(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/**
 * Every work event that happened on a local calendar date:
 * each progress-history entry and each append-only repair-process node,
 * collected from ALL items (an item carried to another day still leaves its
 * trace on the original day). Sorted oldest first.
 */
export function dayTraces(items, date) {
  const events = []
  const list = Array.isArray(items) ? items : []
  for (const it of list) {
    if (!it || typeof it !== 'object') continue
    const hist = Array.isArray(it.history) ? it.history : []
    let prev = null
    for (const h of hist) {
      if (!h || !h.at) continue
      if (localDateOf(h.at) === date) {
        events.push({
          kind: 'item',
          at: h.at,
          itemId: it.id,
          title: it.title,
          project: it.project || '',
          date: it.date,
          status: h.status || it.status,
          progress: typeof h.progress === 'number' ? h.progress : Number(it.progress) || 0,
          prevProgress: prev ? Number(prev.progress) || 0 : null,
          note: h.note || '',
        })
      }
      prev = h
    }
    if (!hist.length && it.createdAt && localDateOf(it.createdAt) === date) {
      events.push({
        kind: 'item',
        at: it.createdAt,
        itemId: it.id,
        title: it.title,
        project: it.project || '',
        date: it.date,
        status: it.status,
        progress: Number(it.progress) || 0,
        prevProgress: null,
        note: '',
        created: true,
      })
    }
    for (const node of Array.isArray(it.fixNodes) ? it.fixNodes : []) {
      if (!node || !node.at || localDateOf(node.at) !== date) continue
      events.push({
        kind: 'fix',
        at: node.at,
        itemId: it.id,
        title: it.title,
        project: it.project || '',
        date: it.date,
        status: it.status,
        progress: Number(it.progress) || 0,
        note: '',
        text: node.text || '',
      })
    }
  }
  events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  return events
}

/** One-line human-readable description of a trace event. */
export function traceLine(e) {
  if (!e) return ''
  const time = hhmmOf(e.at)
  if (e.kind === 'fix') return `${time} 「${e.title}」 修复过程：${e.text || ''}`
  const label = STATUS_LABEL[e.status] || e.status || ''
  const prev = e.prevProgress
  const delta = prev !== null && prev !== undefined && prev !== e.progress ? `${prev}%→${e.progress}%` : `${e.progress}%`
  const note = e.note ? ` — ${e.note}` : ''
  return `${time} 「${e.title}」 ${label} ${delta}${note}`
}

function latestNoteOfDay(it, traces) {
  let note = ''
  for (const e of traces) {
    if (e.kind === 'item' && e.itemId === it.id && e.note) note = e.note
  }
  if (note) return note
  const hist = Array.isArray(it.history) ? it.history : []
  for (let i = hist.length - 1; i >= 0; i -= 1) {
    if (hist[i] && hist[i].note) return String(hist[i].note)
  }
  return ''
}

/**
 * Deterministic draft of a day's work summary, built from the day's items,
 * its traces and the day remark. Meant to be edited by the user before saving.
 */
export function draftDaySummary({ date, items = [], notes = {} } = {}) {
  const all = Array.isArray(items) ? items : []
  const traces = dayTraces(all, date)
  const dayItems = all.filter((it) => it && it.date === date)
  const total = dayItems.length
  const done = dayItems.filter((it) => it.status === 'done').length
  const doing = dayItems.filter((it) => it.status === 'doing').length
  const todo = total - done - doing
  const progress = total ? Math.round(dayItems.reduce((s, it) => s + (Number(it.progress) || 0), 0) / total) : 0
  const dayNote = notes && typeof notes[date] === 'string' ? notes[date].trim() : ''
  if (!total && !traces.length) {
    return dayNote ? `本日无待办事项。\n当日备注：${dayNote}` : '本日无待办事项与进度记录。'
  }
  const lines = []
  lines.push(`本日共 ${total} 项待办（已完成 ${done} · 进行中 ${doing} · 待办 ${todo}），平均完成度 ${progress}%。`)
  const ordered = [...dayItems].sort((a, b) => {
    const rank = { doing: 0, todo: 1, done: 2 }
    const r = (rank[a.status] ?? 3) - (rank[b.status] ?? 3)
    if (r !== 0) return r
    return String(a.createdAt || '') < String(b.createdAt || '') ? -1 : 1
  })
  for (const it of ordered) {
    const label = STATUS_LABEL[it.status] || it.status
    const note = latestNoteOfDay(it, traces)
    lines.push(`- 【${label}】${it.title}（${Number(it.progress) || 0}%）${note ? `：${note}` : ''}`)
  }
  const dayIds = new Set(dayItems.map((it) => it.id))
  const others = new Map()
  for (const e of traces) {
    if (e.kind !== 'item' || dayIds.has(e.itemId)) continue
    others.set(e.itemId, e)
  }
  if (others.size) {
    lines.push('其他日期事项当日进展：')
    for (const e of others.values()) {
      lines.push(`- ${hhmmOf(e.at)} ${e.title}（${STATUS_LABEL[e.status] || e.status} ${e.progress}%）${e.note ? `：${e.note}` : ''}`)
    }
  }
  if (dayNote) lines.push(`当日备注：${dayNote}`)
  return lines.join('\n')
}
