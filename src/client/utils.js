import { STATUS_ORDER, PRIORITY_ORDER } from './constants.js'

// -----------------------------------------------------------------------
// date / format helpers
// -----------------------------------------------------------------------
export function pad2(n) {
  return String(n).padStart(2, '0')
}
export function toDateStr(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
export function parseDateStr(s) {
  const parts = String(s).split('-').map(Number)
  return new Date(parts[0], parts[1] - 1, parts[2])
}
export function addDays(s, n) {
  const d = parseDateStr(s)
  d.setDate(d.getDate() + n)
  return toDateStr(d)
}
export function todayStr() {
  return toDateStr(new Date())
}
export function isValidDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false
  return toDateStr(parseDateStr(s)) === s
}
// Next occurrence of a weekday strictly after `s` (0 = Sunday … 6 = Saturday).
export function nextWeekday(s, weekday) {
  const d = parseDateStr(s)
  let diff = (weekday - d.getDay() + 7) % 7
  if (diff === 0) diff = 7
  return addDays(s, diff)
}
export function weekdayShort(t, dateStr) {
  const list = String(t('weekdaysFull')).split(',')
  return list[parseDateStr(dateStr).getDay()] || ''
}
export function fmtTime(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso ?? '')
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}
export function computeStats(items) {
  const total = items.length
  const done = items.filter((i) => i.status === 'done').length
  const doing = items.filter((i) => i.status === 'doing').length
  const todo = total - done - doing
  const progress = total ? Math.round(items.reduce((s, i) => s + (Number(i.progress) || 0), 0) / total) : 0
  return { total, done, doing, todo, progress }
}
function fixDueKey(it) {
  return typeof it.fixDue === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(it.fixDue) ? it.fixDue : ''
}
/**
 * Mirror of the host's sortItems(): 'auto' orders by priority (high→low) then
 * planned completion date fixDue (earliest first, missing last); 'manual'
 * follows the saved drag order. Pinned items always come first.
 */
export function sortForDisplay(list, byDateDesc, sortMode = 'auto') {
  const manual = sortMode === 'manual'
  return [...list].sort((a, b) => {
    if (byDateDesc && a.date !== b.date) return a.date < b.date ? 1 : -1
    const pin = (a.pinned === true ? 0 : 1) - (b.pinned === true ? 0 : 1)
    if (pin !== 0) return pin
    if (manual) {
      const oa = Number.isFinite(a.order) ? a.order : Number.POSITIVE_INFINITY
      const ob = Number.isFinite(b.order) ? b.order : Number.POSITIVE_INFINITY
      if (oa !== ob) return oa < ob ? -1 : 1
    }
    return autoCompare(a, b)
  })
}

function autoCompare(a, b) {
    const p = (PRIORITY_ORDER[a.priority] ?? 3) - (PRIORITY_ORDER[b.priority] ?? 3)
    if (p !== 0) return p
    const da = fixDueKey(a)
    const db = fixDueKey(b)
    if (da !== db) {
      if (!da) return 1
      if (!db) return -1
      return da < db ? -1 : 1
    }
    const s = (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3)
    if (s !== 0) return s
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
}
export function haystack(it) {
  const tags = Array.isArray(it.tags) ? it.tags.join(' ') : ''
  const links = Array.isArray(it.links) ? it.links.map((l) => `${l.label || ''} ${l.url || ''}`).join(' ') : ''
  const fixNodes = Array.isArray(it.fixNodes) ? it.fixNodes.map((n) => (n && n.text) || '').join(' ') : ''
  return [it.title || '', it.detail || '', fixNodes, it.fixDue || '', it.project || '', it.branch || '', tags, links, it.date || ''].join(' ').toLowerCase()
}
export function parseTags(text) {
  const out = []
  for (const part of String(text || '').split(/[,，、;；]+/)) {
    const s = part.trim().replace(/^#+/, '')
    if (s && !out.includes(s)) out.push(s)
  }
  return out
}
export function parseLinks(text) {
  const out = []
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const idx = line.indexOf('|')
    let label = ''
    let url = line
    if (idx >= 0) {
      label = line.slice(0, idx).trim()
      url = line.slice(idx + 1).trim()
    }
    if (!url) continue
    if (/^www\./i.test(url)) url = 'https://' + url
    if (!label) label = url
    if (!out.some((l) => l.url === url)) out.push({ label, url })
  }
  return out
}
export function linksToText(links) {
  return (Array.isArray(links) ? links : [])
    .map((l) => (l.label && l.label !== l.url ? `${l.label}|${l.url}` : l.url))
    .join('\n')
}
export function clampProgress(raw) {
  if (raw === '' || raw === null || raw === undefined) return 0
  const n = Number(raw)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, Math.round(n)))
}
export function statusForProgress(p) {
  return p >= 100 ? 'done' : p > 0 ? 'doing' : 'todo'
}

// -----------------------------------------------------------------------
// Bug quick-record helpers
// A bug is just a normal todo carrying the "bug" tag; its brief summary is
// the title and its bug link is an ordinary entry in `links`.
// -----------------------------------------------------------------------
export function isBugItem(item) {
  return !!item && Array.isArray(item.tags) && item.tags.some((tag) => String(tag).trim().toLowerCase() === 'bug')
}
export function isBugLinkLabel(label) {
  return /^bug(\s*(链接|link))?$/i.test(String(label || '').trim())
}
export function findBugLink(links) {
  const list = Array.isArray(links) ? links : []
  return list.find((l) => l && isBugLinkLabel(l.label)) || null
}
export function withBugTag(tags) {
  const list = Array.isArray(tags) ? tags.slice() : []
  if (!list.some((tag) => String(tag).trim().toLowerCase() === 'bug')) list.push('bug')
  return list
}
export function withoutBugTag(tags) {
  return (Array.isArray(tags) ? tags : []).filter((tag) => String(tag).trim().toLowerCase() !== 'bug')
}
export function normalizeLinkUrl(raw) {
  let url = String(raw ?? '').trim()
  if (!url) return ''
  if (/^www\./i.test(url)) url = 'https://' + url
  return url
}
// Keep every non-bug link untouched, replace (or add / remove) the single bug link.
export function mergeBugLink(links, url, label) {
  const list = (Array.isArray(links) ? links : []).filter((l) => l && !isBugLinkLabel(l.label))
  const clean = normalizeLinkUrl(url)
  if (clean) list.push({ label: label || 'Bug link', url: clean })
  return list
}

// -----------------------------------------------------------------------
// Reminder quick-postpone helper
// -----------------------------------------------------------------------
// Target date for the evening-reminder "顺延" button of a single item: the day
// after the reminder date, but never in the past (a catch-up reminder from an
// earlier day carries the item to today instead).
export function postponeTargetDate(kind, reminderDate, today = todayStr()) {
  if (kind !== 'evening' || !reminderDate) return ''
  const next = addDays(reminderDate, 1)
  return next < today ? today : next
}

// Target date for carrying an overdue (earlier, unfinished) item shown in a
// reminder: the day the reminder belongs to, but never in the past (a pending
// reminder left over from an earlier day carries the item to today instead).
export function overdueCarryTarget(reminderDate, today = todayStr()) {
  if (!reminderDate) return ''
  return reminderDate < today ? today : reminderDate
}

// -----------------------------------------------------------------------
// Project facet helpers (project filter chips)
// -----------------------------------------------------------------------
export const NO_PROJECT = '\u0000none'
export function projectValueOf(item) {
  const name = item && typeof item.project === 'string' ? item.project.trim() : ''
  return name || NO_PROJECT
}
// Build the project facet for the list currently in view (one day, or the
// search results). `total` counts every status so chip order stays stable;
// `count` only counts items matching the active status filter. The returned
// `active` falls back to 'all' when the selected project is not in the list.
export function buildProjectFacet(items, statusFilter, selectedProject) {
  const list = Array.isArray(items) ? items : []
  const map = new Map()
  for (const it of list) {
    const value = projectValueOf(it)
    let entry = map.get(value)
    if (!entry) {
      entry = { value, label: value === NO_PROJECT ? '' : value, total: 0, count: 0 }
      map.set(value, entry)
    }
    entry.total += 1
    if (statusFilter === 'all' || it.status === statusFilter) entry.count += 1
  }
  // Bigger projects first, then alphabetical; "no project" sorts last on ties.
  const projects = [...map.values()].sort(
    (a, b) =>
      b.total - a.total ||
      (a.value === NO_PROJECT ? 1 : 0) - (b.value === NO_PROJECT ? 1 : 0) ||
      a.label.localeCompare(b.label),
  )
  const active = selectedProject === 'all' || map.has(selectedProject) ? selectedProject : 'all'
  return { projects, active }
}
export function filterByProject(items, activeProject) {
  if (!activeProject || activeProject === 'all') return items
  return items.filter((it) => projectValueOf(it) === activeProject)
}
