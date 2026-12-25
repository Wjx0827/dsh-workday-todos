// Workday todo store: durable JSON, pure data operations shared by the
// agent-facing tools and the Web GUI's HTTP routes.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { buildWeeklyReport, isoWeekday, weekEndOf, weekStartOf } from './report.js'
import { dayTraces, draftDaySummary } from './journal.js'

export const STATUSES = ['todo', 'doing', 'done']
export const PRIORITIES = ['high', 'medium', 'low']

export const REMINDER_KINDS = ['morning', 'evening', 'weekly']

/** Deleted items stay restorable in the recycle bin for 30 days. */
export const TRASH_TTL_DAYS = 30
export const SNOOZE_OPTIONS = [10, 30, 60]
/** A bug's fix strategy: pre-recorded, editable plan steps (one per line). */
export const MAX_FIX_STRATEGY_LENGTH = 4000
export const MAX_REPORT_CONTENT_LENGTH = 60000
/** Repeat days used by the morning / evening reminders: Monday … Friday. */
export const DEFAULT_REPEAT_DAYS = [1, 2, 3, 4, 5]

/** Default reminder schedule: morning 09:00, evening 18:00, weekly report Friday 17:00. */
export const DEFAULT_SETTINGS = {
  morning: { enabled: true, time: '09:00', days: [...DEFAULT_REPEAT_DAYS] },
  evening: { enabled: true, time: '18:00', days: [...DEFAULT_REPEAT_DAYS] },
  weekly: { enabled: true, weekday: 5, time: '17:00' },
  /** When true, today's todos are injected into the system prompt every turn. */
  autoInject: true,
  /**
   * List ordering: 'auto' sorts by priority then planned completion date
   * (fixDue); 'manual' uses the drag-and-drop `order` saved per day.
   */
  sortMode: 'auto',
}

export class TodoError extends Error {
  constructor(message) {
    super(message)
    this.name = 'TodoError'
  }
}

/** Resolve the DSH home directory the same way the host does. */
export function dshHomeDir() {
  const raw = process.env.DSH_HOME
  if (typeof raw === 'string' && raw.trim()) {
    return path.resolve(expandHome(raw.trim()))
  }
  return path.join(os.homedir(), '.dsh')
}

function expandHome(p) {
  if (p === '~') return os.homedir()
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2))
  return p
}

export function localDateString(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Shift a YYYY-MM-DD date string by delta days (local calendar arithmetic). */
export function shiftDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + deltaDays)
  return localDateString(dt)
}

export function normalizeDate(value, today = localDateString()) {
  if (value === undefined || value === null || value === '') return today
  const s = String(value).trim().toLowerCase()
  if (s === 'today' || s === '今天' || s === '今日') return today
  if (s === 'yesterday' || s === '昨天') return shiftDate(today, -1)
  if (s === 'tomorrow' || s === '明天') return shiftDate(today, 1)
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s)
  if (!m) throw new TodoError(`无效日期 "${value}"，请使用 YYYY-MM-DD 格式（也支持 today / yesterday / tomorrow）`)
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const dt = new Date(y, mo - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) {
    throw new TodoError(`无效日期 "${value}"：该日期不存在`)
  }
  return localDateString(dt)
}

function cleanText(value) {
  if (value === undefined || value === null) return undefined
  const s = String(value).trim()
  return s ? s : undefined
}

function cleanTitle(value) {
  const s = cleanText(value)
  if (!s) return ''
  return s.replace(/\s+/g, ' ').replace(/[。.]+$/u, '').trim()
}

function sameTitle(a, b) {
  return a.toLowerCase() === b.toLowerCase()
}

export function normalizeProgress(value) {
  if (value === undefined || value === null || value === '') return undefined
  const n = typeof value === 'number' ? value : Number(String(value).replace(/%/g, '').trim())
  if (!Number.isFinite(n)) throw new TodoError(`无效进度 "${value}"：应为 0-100 的数字或百分比`)
  return Math.max(0, Math.min(100, Math.round(n)))
}

export function normalizeStatus(value) {
  if (value === undefined || value === null || value === '') return undefined
  const s = String(value).trim().toLowerCase()
  if (['done', 'complete', 'completed', 'finished', '完成', '已完成', '搞定', 'finished✓'].includes(s)) return 'done'
  if (['doing', 'in_progress', 'in-progress', 'inprogress', 'progress', 'wip', '进行中', '在做', '处理中', '进行'].includes(s)) return 'doing'
  if (['todo', 'pending', 'open', 'not_started', '待办', '未开始', '未完成', '待处理', '计划'].includes(s)) return 'todo'
  throw new TodoError(`无效状态 "${value}"，可用：todo（待办）/ doing（进行中）/ done（已完成）`)
}

export function normalizePriority(value) {
  if (value === undefined || value === null || value === '') return undefined
  const s = String(value).trim().toLowerCase()
  if (['high', 'urgent', 'p0', 'p1', '高', '紧急', '重要'].includes(s)) return 'high'
  if (['medium', 'normal', 'mid', 'p2', '中', '普通', '一般'].includes(s)) return 'medium'
  if (['low', 'p3', '低', '不急'].includes(s)) return 'low'
  throw new TodoError(`无效优先级 "${value}"，可用：high / medium / low`)
}

export function normalizeLinks(input) {
  if (input === undefined || input === null) return undefined
  const arr = Array.isArray(input) ? input : [input]
  const out = []
  for (const entry of arr) {
    if (entry === undefined || entry === null) continue
    let label = ''
    let url = ''
    if (typeof entry === 'string') {
      const s = entry.trim()
      if (!s) continue
      const idx = s.indexOf('|')
      if (idx >= 0) {
        label = s.slice(0, idx).trim()
        url = s.slice(idx + 1).trim()
      } else {
        const m = /(https?:\/\/[^\s]+)/.exec(s)
        if (m) {
          url = m[1]
          label = s.replace(m[1], '').replace(/^[\s\-–—:：]+|[\s\-–—:：]+$/g, '')
        } else {
          url = s
        }
      }
    } else if (typeof entry === 'object') {
      url = String(entry.url ?? entry.href ?? '').trim()
      label = String(entry.label ?? entry.title ?? '').trim()
    }
    if (!url) continue
    if (!label) label = url
    if (!out.some((l) => l.url === url)) out.push({ label, url })
  }
  return out
}

export function normalizeTags(input) {
  if (input === undefined || input === null) return undefined
  const arr = Array.isArray(input) ? input : String(input).split(/[,，、;；]+/)
  const out = []
  for (const t of arr) {
    const s = String(t ?? '').trim().replace(/^#+/, '')
    if (s && !out.includes(s)) out.push(s)
  }
  return out
}

/** Normalize a HH:MM (24h) time string; returns fallback for empty input. */
export function normalizeTime(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const s = String(value).trim().replace(/：/g, ':')
  let h
  let m
  let match = /^(\d{1,2}):(\d{1,2})$/.exec(s)
  if (match) {
    h = Number(match[1])
    m = Number(match[2])
  } else {
    match = /^(\d{1,2})$/.exec(s)
    if (!match) throw new TodoError(`无效时间 "${value}"，请使用 24 小时制 HH:MM，例如 09:00`)
    h = Number(match[1])
    m = 0
  }
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    throw new TodoError(`无效时间 "${value}"，请使用 24 小时制 HH:MM，例如 09:00`)
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

const WEEKDAY_INPUT = {
  mon: 1, monday: 1, tue: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thursday: 4,
  fri: 5, friday: 5, sat: 6, saturday: 6, sun: 7, sunday: 7,
  '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7,
  '周一': 1, '周二': 2, '周三': 3, '周四': 4, '周五': 5, '周六': 6, '周日': 7, '周天': 7,
}

/** Normalize a weekday: 1 = Monday … 7 = Sunday (0 is accepted as Sunday). */
export function normalizeWeekday(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const s = String(value).trim().toLowerCase()
  if (WEEKDAY_INPUT[s] !== undefined) return WEEKDAY_INPUT[s]
  const n = Number(s)
  if (Number.isInteger(n) && n >= 0 && n <= 7) return n === 0 ? 7 : n
  throw new TodoError(`无效星期 "${value}"，请使用 1-7（1=周一 … 7=周日）或“周五”这样的写法`)
}

/** Normalize a repeat-days list: unique, sorted 1..7; invalid entries are ignored. */
export function normalizeRepeatDays(value, fallback = DEFAULT_REPEAT_DAYS) {
  if (!Array.isArray(value)) return [...fallback]
  const out = []
  for (const v of value) {
    try {
      const n = normalizeWeekday(v, NaN)
      if (Number.isInteger(n) && n >= 1 && n <= 7 && !out.includes(n)) out.push(n)
    } catch {
      // ignore invalid weekday entries in stored data
    }
  }
  if (!out.length && value.length > 0) return [...fallback]
  out.sort((a, b) => a - b)
  return out
}

/** Fill missing reminder settings with defaults (never throws). */
export function normalizeSettings(raw) {
  const out = {
    morning: { ...DEFAULT_SETTINGS.morning, days: [...DEFAULT_SETTINGS.morning.days] },
    evening: { ...DEFAULT_SETTINGS.evening, days: [...DEFAULT_SETTINGS.evening.days] },
    weekly: { ...DEFAULT_SETTINGS.weekly },
    autoInject: DEFAULT_SETTINGS.autoInject,
    sortMode: DEFAULT_SETTINGS.sortMode,
  }
  if (!raw || typeof raw !== 'object') return out
  if (typeof raw.autoInject === 'boolean') out.autoInject = raw.autoInject
  if (raw.sortMode === 'manual' || raw.sortMode === 'auto') out.sortMode = raw.sortMode
  for (const kind of ['morning', 'evening']) {
    const r = raw[kind]
    if (!r || typeof r !== 'object') continue
    if (typeof r.enabled === 'boolean') out[kind].enabled = r.enabled
    try {
      out[kind].time = normalizeTime(r.time, out[kind].time)
    } catch {
      // keep default on corrupt stored value
    }
    try {
      out[kind].days = normalizeRepeatDays(r.days, out[kind].days)
    } catch {
      // keep default on corrupt stored value
    }
  }
  const w = raw.weekly
  if (w && typeof w === 'object') {
    if (typeof w.enabled === 'boolean') out.weekly.enabled = w.enabled
    try {
      out.weekly.time = normalizeTime(w.time, out.weekly.time)
    } catch {
      // keep default
    }
    try {
      out.weekly.weekday = normalizeWeekday(w.weekday, out.weekly.weekday)
    } catch {
      // keep default
    }
  }
  return out
}

/** Validate and merge a reminder-settings patch onto the current settings. */
export function applySettingsPatch(base, patch) {
  const next = normalizeSettings(base)
  if (!patch || typeof patch !== 'object') return next
  for (const kind of ['morning', 'evening']) {
    const p = patch[kind]
    if (p === undefined) continue
    if (typeof p === 'boolean') {
      next[kind].enabled = p
      continue
    }
    if (!p || typeof p !== 'object') throw new TodoError(`${kind} 应为对象 { enabled?, time?, days? }`)
    if (p.enabled !== undefined) {
      if (typeof p.enabled !== 'boolean') throw new TodoError(`${kind}.enabled 应为布尔值`)
      next[kind].enabled = p.enabled
    }
    if (p.time !== undefined) next[kind].time = normalizeTime(p.time, next[kind].time)
    if (p.days !== undefined) {
      if (!Array.isArray(p.days)) throw new TodoError(`${kind}.days 应为数组，例如 [1,2,3,4,5]（1=周一 … 7=周日）`)
      const days = []
      for (const v of p.days) {
        const n = normalizeWeekday(v, NaN)
        if (!Number.isInteger(n) || n < 1 || n > 7) throw new TodoError(`无效星期 "${String(v)}"，请使用 1-7（1=周一 … 7=周日）`)
        if (!days.includes(n)) days.push(n)
      }
      days.sort((a, b) => a - b)
      next[kind].days = days
    }
  }
  for (const kind of ['morning', 'evening']) {
    if (next[kind].enabled && next[kind].days.length === 0) {
      throw new TodoError(`${kind}.days 至少选择一天（1=周一 … 7=周日）`)
    }
  }
  const w = patch.weekly
  if (w !== undefined) {
    if (typeof w === 'boolean') {
      next.weekly.enabled = w
    } else if (!w || typeof w !== 'object') {
      throw new TodoError('weekly 应为对象 { enabled?, weekday?, time? }')
    } else {
      if (w.enabled !== undefined) {
        if (typeof w.enabled !== 'boolean') throw new TodoError('weekly.enabled 应为布尔值')
        next.weekly.enabled = w.enabled
      }
      if (w.time !== undefined) next.weekly.time = normalizeTime(w.time, next.weekly.time)
      if (w.weekday !== undefined) next.weekly.weekday = normalizeWeekday(w.weekday, next.weekly.weekday)
    }
  }
  if (patch.autoInject !== undefined) {
    if (typeof patch.autoInject !== 'boolean') throw new TodoError('autoInject 应为布尔值')
    next.autoInject = patch.autoInject
  }
  if (patch.sortMode !== undefined) {
    if (patch.sortMode !== 'auto' && patch.sortMode !== 'manual') throw new TodoError('sortMode 应为 "auto"（优先级 + 计划完成时间）或 "manual"（手动排序）')
    next.sortMode = patch.sortMode
  }
  return next
}

function statusRank(s) {
  return s === 'doing' ? 0 : s === 'todo' ? 1 : 2
}

function priorityRank(p) {
  return p === 'high' ? 0 : p === 'medium' ? 1 : 2
}

function normalizeTrash(raw, nowIso) {
  const out = []
  if (!Array.isArray(raw)) return out
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry.item && typeof entry.item === 'object' ? entry.item : null
    if (!item || typeof item.id !== 'string' || !item.id) continue
    const deletedAt = typeof entry.deletedAt === 'string' && entry.deletedAt ? entry.deletedAt : nowIso
    out.push({ item, deletedAt })
  }
  return out
}

const FIX_STEP_MARKER = /^\s*(?:[（(]\d+[)）]|\d+\s*[.、)）]|[-*•])\s*/

/**
 * Split a fix-strategy input into clean plan steps. Accepts a string (one step
 * per line, or inline numbering such as "1. 调研 2. 落地代码 3. 改提示词"),
 * an array of strings, or an array of `{ text }` objects. Leading list markers
 * are stripped; steps are kept in order.
 */
export function fixStrategySteps(value) {
  if (value === undefined || value === null) return []
  const list = Array.isArray(value) ? value : [value]
  const out = []
  for (const entry of list) {
    const raw = entry && typeof entry === 'object' ? entry.text ?? entry.step : entry
    if (typeof raw !== 'string') continue
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed) continue
      // Also split inline numbering ("…，2. … 3. …") that is not at the start of a line.
      const parts = trimmed.split(/(?<=[\s，,；;。、])\d+\s*[.、)）]\s*/)
      for (const part of parts) {
        const step = part.replace(FIX_STEP_MARKER, '').replace(/[，,；;]+$/u, '').trim()
        if (step) out.push(step)
      }
    }
  }
  return out
}

/** Canonical stored form: one step per line, no list markers, length-capped. */
export function normalizeFixStrategy(value) {
  const text = fixStrategySteps(value).join('\n')
  return text.length > MAX_FIX_STRATEGY_LENGTH ? text.slice(0, MAX_FIX_STRATEGY_LENGTH) : text
}

function legacyFixNodesText(raw) {
  if (!Array.isArray(raw)) return ''
  return raw
    .map((entry) => (entry && typeof entry === 'object' ? entry.text : entry))
    .filter((text) => typeof text === 'string' && text.trim())
    .join('\n')
}

function normalizeStoredItem(raw) {
  if (!raw || typeof raw !== 'object') return raw
  const item = { ...raw }
  item.pinned = raw.pinned === true
  if (!Number.isFinite(raw.order)) delete item.order
  const hasStrategy = raw.fixStrategy !== undefined && raw.fixStrategy !== null && raw.fixStrategy !== ''
    && !(Array.isArray(raw.fixStrategy) && !raw.fixStrategy.length)
  // Legacy repair-process nodes ({id,text,at}) become editable strategy steps.
  item.fixStrategy = normalizeFixStrategy(hasStrategy ? raw.fixStrategy : legacyFixNodesText(raw.fixNodes))
  delete item.fixNodes
  item.fixDue = typeof raw.fixDue === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.fixDue) ? raw.fixDue : ''
  return item
}

/**
 * Normalize an optional calendar date (YYYY-MM-DD, also accepts today / tomorrow
 * / 今天 / 明天). An empty value clears the field and returns ''.
 */
export function normalizeOptionalDate(value, today = localDateString()) {
  if (value === undefined || value === null) return undefined
  const s = String(value).trim()
  if (!s) return ''
  return normalizeDate(s, today)
}

function fixDueKey(it) {
  return typeof it.fixDue === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(it.fixDue) ? it.fixDue : ''
}

/**
 * Sort items for display.
 * - 'auto' (default): date → pinned first → priority (high→low) → planned
 *   completion date fixDue (earliest first, items without a date last) →
 *   status → createdAt. The manual `order` is ignored.
 * - 'manual': date → pinned first → saved drag order → status → priority →
 *   createdAt.
 */
export function sortItems(items, sortMode = 'auto') {
  const manual = sortMode === 'manual'
  return [...items].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1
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

/** Priority → planned completion date → status → creation time. */
function autoCompare(a, b) {
  const pr = priorityRank(a.priority) - priorityRank(b.priority)
  if (pr !== 0) return pr
  const da = fixDueKey(a)
  const db = fixDueKey(b)
  if (da !== db) {
    if (!da) return 1
    if (!db) return -1
    return da < db ? -1 : 1
  }
  const sr = statusRank(a.status) - statusRank(b.status)
  if (sr !== 0) return sr
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
}

export function computeStats(items) {
  const total = items.length
  const done = items.filter((i) => i.status === 'done').length
  const doing = items.filter((i) => i.status === 'doing').length
  const todo = total - done - doing
  const progress = total ? Math.round(items.reduce((s, i) => s + (i.progress || 0), 0) / total) : 0
  return { total, done, doing, todo, progress }
}

export class TodoStore {
  /**
   * @param {string} file absolute path of the JSON data file
   * @param {{ now?: () => Date }} [options]
   */
  constructor(file, options = {}) {
    this.file = file
    this.now = options.now ?? (() => new Date())
    this.data = {
      version: 1,
      items: [],
      notes: {},
      summaries: {},
      trash: [],
      settings: normalizeSettings(),
      reminders: { fired: {}, pending: [], armedAt: this.freshArmedAt(), silenced: {} },
      reports: {},
    }
    this._armedDirty = false
    this._trashDirty = false
    this.mtimeMs = -1
    this.load()
  }

  freshArmedAt() {
    const iso = this.now().toISOString()
    return { morning: iso, evening: iso, weekly: iso }
  }

  /** Re-read the data file if another instance (tool / route / process) wrote it. */
  refresh() {
    try {
      const stat = fs.statSync(this.file)
      if (stat.mtimeMs !== this.mtimeMs) this.load()
    } catch {
      // missing file: keep the in-memory state
    }
    if (this._trashDirty) {
      this._trashDirty = false
      try {
        this.save()
      } catch {
        // best effort: the expired entries are still hidden in memory
      }
    }
  }

  load() {
    try {
      const stat = fs.statSync(this.file)
      const raw = fs.readFileSync(this.file, 'utf8')
      const parsed = JSON.parse(raw)
      this.mtimeMs = stat.mtimeMs
      if (parsed && typeof parsed === 'object') {
        const rem = parsed.reminders && typeof parsed.reminders === 'object' ? parsed.reminders : {}
        const nowIso = this.now().toISOString()
        const armed = rem.armedAt && typeof rem.armedAt === 'object' && !Array.isArray(rem.armedAt) ? rem.armedAt : null
        const armedAt = {
          morning: typeof armed?.morning === 'string' ? armed.morning : nowIso,
          evening: typeof armed?.evening === 'string' ? armed.evening : nowIso,
          weekly: typeof armed?.weekly === 'string' ? armed.weekly : nowIso,
        }
        // First load of an older data file: remember when the schedule was
        // armed so that already-passed occurrences do not fire retroactively.
        if (!armed || !armed.morning || !armed.evening || !armed.weekly) this._armedDirty = true
        const silencedRaw = rem.silenced && typeof rem.silenced === 'object' && !Array.isArray(rem.silenced) ? rem.silenced : {}
        const silenced = {}
        for (const kind of REMINDER_KINDS) {
          if (typeof silencedRaw[kind] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(silencedRaw[kind])) silenced[kind] = silencedRaw[kind]
        }
        const rawSummaries = parsed.summaries && typeof parsed.summaries === 'object' && !Array.isArray(parsed.summaries) ? parsed.summaries : {}
        const summaries = {}
        for (const [d, text] of Object.entries(rawSummaries)) {
          if (/^\d{4}-\d{2}-\d{2}$/.test(d) && typeof text === 'string') summaries[d] = text
        }
        this.data = {
          version: 1,
          items: Array.isArray(parsed.items) ? parsed.items.map(normalizeStoredItem) : [],
          notes: parsed.notes && typeof parsed.notes === 'object' && !Array.isArray(parsed.notes) ? parsed.notes : {},
          summaries,
          trash: normalizeTrash(parsed.trash, nowIso),
          settings: normalizeSettings(parsed.settings),
          reminders: {
            fired: rem.fired && typeof rem.fired === 'object' && !Array.isArray(rem.fired) ? rem.fired : {},
            pending: Array.isArray(rem.pending) ? rem.pending.filter((r) => r && typeof r === 'object' && typeof r.id === 'string') : [],
            armedAt,
            silenced,
          },
          reports: parsed.reports && typeof parsed.reports === 'object' && !Array.isArray(parsed.reports) ? parsed.reports : {},
        }
        this.pruneTrash(this.now(), { save: false })
      }
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        console.error(`[workday-todos] failed to read ${this.file}, starting with empty data: ${err.message}`)
      } else {
        // First run: persist the armedAt markers on the next tick.
        this._armedDirty = true
      }
    }
  }

  save() {
    const dir = path.dirname(this.file)
    fs.mkdirSync(dir, { recursive: true })
    const tmp = `${this.file}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
    fs.renameSync(tmp, this.file)
    try {
      this.mtimeMs = fs.statSync(this.file).mtimeMs
    } catch {
      this.mtimeMs = -1
    }
  }

  newId() {
    let id
    do {
      id = `t_${this.now().getTime().toString(36)}${randomBytes(3).toString('hex')}`
    } while (this.data.items.some((i) => i.id === id) || this.data.trash.some((e) => e.item.id === id))
    return id
  }

  /**
   * Add one or more items. Items are objects with at least `title`.
   * @param {{ date?: string, project?: string, branch?: string, workspace?: string, items: Array<object> }} input
   */
  addItems(input = {}) {
    const now = this.now()
    const nowIso = now.toISOString()
    const today = localDateString(now)
    const date = normalizeDate(input.date, today)
    const rawItems = Array.isArray(input.items) ? input.items : input.title ? [input] : []
    if (!rawItems.length) throw new TodoError('items 不能为空：至少提供一个待办事项（title）')
    const defaults = {
      project: cleanText(input.project),
      branch: cleanText(input.branch),
      workspace: cleanText(input.workspace),
    }
    const results = []
    let dirty = false
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') throw new TodoError('items 中每一项都必须是对象')
      const title = cleanTitle(raw.title)
      if (!title) throw new TodoError('每个待办事项都需要 title（事项标题）')
      if (raw.pinned !== undefined && typeof raw.pinned !== 'boolean') throw new TodoError('pinned 应为布尔值')
      const links = normalizeLinks(raw.links) ?? []
      const tags = normalizeTags(raw.tags) ?? []
      const project = cleanText(raw.project) ?? defaults.project
      const branch = cleanText(raw.branch) ?? defaults.branch
      const workspace = cleanText(raw.workspace) ?? defaults.workspace
      const existing = this.data.items.find((it) => it.date === date && sameTitle(it.title, title))
      if (existing) {
        const patch = { note: cleanText(raw.note) ?? '' }
        if (raw.detail !== undefined) patch.detail = raw.detail
        if (raw.progress !== undefined) patch.progress = raw.progress
        if (raw.status !== undefined) patch.status = raw.status
        if (raw.priority !== undefined) patch.priority = raw.priority
        if (raw.pinned !== undefined) patch.pinned = raw.pinned
        if (raw.fixStrategy !== undefined) patch.fixStrategy = raw.fixStrategy
        else if (raw.fixNodes !== undefined) patch.fixStrategy = raw.fixNodes
        if (raw.fixDue !== undefined) patch.fixDue = raw.fixDue
        if (project !== undefined) patch.project = project
        if (branch !== undefined) patch.branch = branch
        if (workspace !== undefined) patch.workspace = workspace
        if (raw.links !== undefined) patch.addLinks = links
        if (raw.tags !== undefined) patch.addTags = tags
        const item = this.updateItem(existing.id, patch, { skipSave: true })
        results.push({ item, merged: true })
        dirty = true
        continue
      }
      let progress = normalizeProgress(raw.progress)
      let status = normalizeStatus(raw.status)
      if (progress === undefined) {
        if (status === 'done') progress = 100
        else if (status === 'doing') progress = 50
        else progress = 0
      }
      if (status === undefined) status = progress >= 100 ? 'done' : progress > 0 ? 'doing' : 'todo'
      if (status === 'done') progress = 100
      const priority = normalizePriority(raw.priority) ?? 'medium'
      const pinned = raw.pinned === true
      const detail = cleanText(raw.detail) ?? ''
      const note = cleanText(raw.note) ?? ''
      const fixStrategy = normalizeFixStrategy(raw.fixStrategy ?? raw.fixNodes ?? '')
      const fixDue = normalizeOptionalDate(raw.fixDue, today) ?? ''
      const item = {
        id: this.newId(),
        date,
        title,
        detail,
        fixStrategy,
        fixDue,
        status,
        progress,
        priority,
        pinned,
        project: project ?? '',
        branch: branch ?? '',
        workspace: workspace ?? '',
        links,
        tags,
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: status === 'done' ? nowIso : null,
        history: [{ at: nowIso, progress, status, ...(note ? { note } : {}) }],
      }
      this.data.items.push(item)
      results.push({ item, merged: false })
      dirty = true
    }
    if (dirty) this.save()
    return { date, results }
  }

  /**
   * Update an item. `patch` supports: title, detail, priority, project, branch,
   * workspace, status, progress, note, addLinks, setLinks, addTags, setTags, removeTags.
   */
  updateItem(id, patch = {}, opts = {}) {
    const item = this.data.items.find((it) => it.id === id)
    if (!item) throw new TodoError(`未找到 id 为 "${id}" 的待办事项`)
    const now = this.now()
    const nowIso = now.toISOString()
    const beforeProgress = item.progress
    const beforeStatus = item.status
    let changed = false

    if (patch.title !== undefined) {
      const t = cleanTitle(patch.title)
      if (!t) throw new TodoError('title 不能为空')
      if (t !== item.title) {
        item.title = t
        changed = true
      }
    }
    if (patch.detail !== undefined) {
      const d = cleanText(patch.detail) ?? ''
      if (d !== item.detail) {
        item.detail = d
        changed = true
      }
    }
    const rawStrategy = patch.fixStrategy !== undefined ? patch.fixStrategy : patch.fixNodes
    if (rawStrategy !== undefined) {
      // Whole-field replace: the strategy is a plan the user keeps editing,
      // not an append-only log.
      const next = normalizeFixStrategy(rawStrategy)
      if (next !== (item.fixStrategy ?? '')) {
        item.fixStrategy = next
        changed = true
      }
    }
    if (patch.fixDue !== undefined) {
      const d = normalizeOptionalDate(patch.fixDue, localDateString(now)) ?? ''
      if (d !== (item.fixDue ?? '')) {
        item.fixDue = d
        changed = true
      }
    }
    if (patch.priority !== undefined) {
      const p = normalizePriority(patch.priority)
      if (p && p !== item.priority) {
        item.priority = p
        changed = true
      }
    }
    let compact = false
    if (patch.pinned !== undefined) {
      if (typeof patch.pinned !== 'boolean') throw new TodoError('pinned 应为布尔值')
      if (patch.pinned !== (item.pinned === true)) {
        item.pinned = patch.pinned
        // Pinning lifts the item to the top of the pinned group; unpinning drops
        // the manual order so the item returns to the automatic ordering.
        if (patch.pinned) item.order = -1
        else delete item.order
        compact = true
        changed = true
      }
    }
    for (const key of ['project', 'branch', 'workspace']) {
      if (patch[key] !== undefined) {
        const v = cleanText(patch[key]) ?? ''
        if (v !== item[key]) {
          item[key] = v
          changed = true
        }
      }
    }
    if (patch.setLinks !== undefined) {
      const links = normalizeLinks(patch.setLinks) ?? []
      if (JSON.stringify(links) !== JSON.stringify(item.links)) {
        item.links = links
        changed = true
      }
    }
    if (patch.addLinks !== undefined) {
      for (const l of normalizeLinks(patch.addLinks) ?? []) {
        if (!item.links.some((x) => x.url === l.url)) {
          item.links.push(l)
          changed = true
        }
      }
    }
    if (patch.setTags !== undefined) {
      const tags = normalizeTags(patch.setTags) ?? []
      if (JSON.stringify(tags) !== JSON.stringify(item.tags)) {
        item.tags = tags
        changed = true
      }
    }
    if (patch.addTags !== undefined) {
      for (const t of normalizeTags(patch.addTags) ?? []) {
        if (!item.tags.includes(t)) {
          item.tags.push(t)
          changed = true
        }
      }
    }
    if (patch.removeTags !== undefined) {
      const rm = normalizeTags(patch.removeTags) ?? []
      const next = item.tags.filter((t) => !rm.includes(t))
      if (next.length !== item.tags.length) {
        item.tags = next
        changed = true
      }
    }

    const progress = patch.progress !== undefined ? normalizeProgress(patch.progress) : undefined
    const status = patch.status !== undefined ? normalizeStatus(patch.status) : undefined
    if (progress !== undefined || status !== undefined) {
      let nextProgress = progress !== undefined ? progress : item.progress
      let nextStatus = status !== undefined ? status : item.status
      if (status !== undefined) {
        if (nextStatus === 'done') {
          nextProgress = 100
        } else if (progress === undefined) {
          if (nextStatus === 'todo') nextProgress = 0
          else if (nextStatus === 'doing' && item.progress >= 100) nextProgress = 50
        }
      } else if (progress !== undefined) {
        nextStatus = nextProgress >= 100 ? 'done' : nextProgress > 0 ? 'doing' : 'todo'
      }
      if (nextStatus === 'done') nextProgress = 100
      if (nextProgress !== beforeProgress || nextStatus !== beforeStatus) {
        item.progress = nextProgress
        item.status = nextStatus
        item.completedAt = nextStatus === 'done' ? item.completedAt ?? nowIso : null
        changed = true
      }
    }

    const note = typeof patch.note === 'string' ? patch.note.trim() : ''
    const moved = item.progress !== beforeProgress || item.status !== beforeStatus
    if (moved || note) {
      const entry = { at: nowIso, progress: item.progress, status: item.status }
      if (note) entry.note = note
      item.history.push(entry)
      changed = true
    }
    if (changed) item.updatedAt = nowIso
    if (compact) this.compactOrders(item.date)
    if (!opts.skipSave && changed) this.save()
    return item
  }

  /**
   * Renumber manual `order` values of one day (pinned items first) so that the
   * stored order stays contiguous after pin / unpin / carry-over / restore.
   * Days that never had a manual order keep the automatic status+priority sort.
   */
  compactOrders(date) {
    const dayItems = this.data.items.filter((it) => it.date === date)
    if (!dayItems.length) return
    if (!dayItems.some((it) => Number.isFinite(it.order))) {
      for (const it of dayItems) delete it.order
      return
    }
    sortItems(dayItems, 'manual').forEach((it, index) => {
      it.order = index
    })
  }

  /**
   * Apply a manual order for one day. `ids` must list every item of that day
   * exactly once in the desired display order; pinned items are always kept
   * in front of the unpinned ones.
   */
  reorderItems(dateInput, ids) {
    const now = this.now()
    const date = normalizeDate(dateInput, localDateString(now))
    if (!Array.isArray(ids)) throw new TodoError('ids 应为事项 id 数组')
    const wanted = ids.map((id) => String(id))
    if (new Set(wanted).size !== wanted.length) throw new TodoError('ids 中存在重复的事项 id')
    const dayItems = this.data.items.filter((it) => it.date === date)
    if (!dayItems.length) throw new TodoError(`${date} 没有可排序的待办事项`)
    const byId = new Map(dayItems.map((it) => [it.id, it]))
    for (const id of wanted) {
      if (!byId.has(id)) throw new TodoError(`事项 "${id}" 不在 ${date} 当天的待办中`)
    }
    if (wanted.length !== dayItems.length) {
      throw new TodoError(`ids 需要包含 ${date} 当天的全部 ${dayItems.length} 项事项（当前提供了 ${wanted.length} 项）`)
    }
    const pinned = wanted.filter((id) => byId.get(id).pinned === true)
    const normal = wanted.filter((id) => byId.get(id).pinned !== true)
    ;[...pinned, ...normal].forEach((id, index) => {
      byId.get(id).order = index
    })
    // Asking for an explicit order means the manual mode is what the user wants.
    const switched = this.data.settings.sortMode !== 'manual'
    if (switched) this.data.settings.sortMode = 'manual'
    this.save()
    return { date, items: sortItems(dayItems, 'manual'), sortMode: 'manual', switched }
  }

  removeItem(id) {
    const idx = this.data.items.findIndex((it) => it.id === id)
    if (idx < 0) throw new TodoError(`未找到 id 为 "${id}" 的待办事项`)
    const [removed] = this.data.items.splice(idx, 1)
    // Soft delete: keep the item in the recycle bin so it can be undone.
    this.data.trash = this.data.trash.filter((e) => e.item.id !== removed.id)
    this.data.trash.push({ item: removed, deletedAt: this.now().toISOString() })
    this.pruneTrash(this.now(), { save: false })
    this.save()
    return removed
  }

  /** Drop recycle-bin entries older than TRASH_TTL_DAYS. */
  pruneTrash(now = this.now(), { save = true } = {}) {
    const list = Array.isArray(this.data.trash) ? this.data.trash : []
    const cutoff = now.getTime() - TRASH_TTL_DAYS * 24 * 60 * 60 * 1000
    const next = list.filter((entry) => {
      const t = Date.parse(entry?.deletedAt)
      return !Number.isFinite(t) || t >= cutoff
    })
    const removed = list.length - next.length
    if (removed) {
      this.data.trash = next
      if (save) this.save()
      else this._trashDirty = true
    }
    return removed
  }

  /** Recycle-bin entries, newest deletion first. */
  trashEntries() {
    this.pruneTrash(this.now())
    return [...this.data.trash].sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : a.deletedAt > b.deletedAt ? -1 : 0))
  }

  /** Restore an item from the recycle bin (matches the item id). */
  restoreItem(id) {
    this.pruneTrash(this.now())
    const idx = this.data.trash.findIndex((e) => e.item.id === id)
    if (idx < 0) throw new TodoError(`回收站中未找到 id 为 "${id}" 的待办事项（可能已超过 ${TRASH_TTL_DAYS} 天被自动清理）`)
    const [entry] = this.data.trash.splice(idx, 1)
    const item = entry.item
    if (this.data.items.some((it) => it.id === item.id)) item.id = this.newId()
    item.updatedAt = this.now().toISOString()
    this.data.items.push(item)
    this.compactOrders(item.date)
    this.save()
    return item
  }

  /** Permanently remove one entry from the recycle bin. */
  purgeFromTrash(id) {
    const before = this.data.trash.length
    this.data.trash = this.data.trash.filter((e) => e.item.id !== id)
    if (before === this.data.trash.length) throw new TodoError(`回收站中未找到 id 为 "${id}" 的待办事项`)
    this.save()
    return { removed: before - this.data.trash.length }
  }

  /** Permanently empty the recycle bin. */
  emptyTrash() {
    const removed = this.data.trash.length
    if (removed) {
      this.data.trash = []
      this.save()
    }
    return { removed }
  }

  /**
   * Carry overdue (unfinished, dated before toDate) items over to toDate.
   * The original progress/history is kept, `carriedFrom` remembers the earliest
   * date, and same-title items already on toDate are skipped as duplicates.
   */
  carryOver(toDateInput, { ids } = {}) {
    const now = this.now()
    const nowIso = now.toISOString()
    const today = localDateString(now)
    const toDate = normalizeDate(toDateInput, today)
    const wanted = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null
    const moved = []
    const skipped = []
    for (const it of this.data.items) {
      if (it.date >= toDate || it.status === 'done') continue
      if (wanted && !wanted.has(it.id)) continue
      const dup = this.data.items.find((x) => x !== it && x.date === toDate && sameTitle(x.title, it.title))
      if (dup) {
        skipped.push({ item: it, reason: 'duplicate', duplicateId: dup.id })
        continue
      }
      const from = it.date
      it.carriedFrom = it.carriedFrom || from
      it.date = toDate
      delete it.order
      it.updatedAt = nowIso
      if (!Array.isArray(it.history)) it.history = []
      it.history.push({ at: nowIso, progress: it.progress, status: it.status, note: `从未完成事项顺延（原日期 ${from}）` })
      moved.push(it)
    }
    if (moved.length) {
      this.compactOrders(toDate)
      this.save()
    }
    return { toDate, moved, skipped }
  }

  /** Set or clear the free-form note of a day. */
  setNote(dateInput, note) {
    const date = normalizeDate(dateInput, localDateString(this.now()))
    const text = String(note ?? '').trim()
    if (text) this.data.notes[date] = text
    else delete this.data.notes[date]
    this.save()
    return { date, note: text }
  }

  /** Set or clear the work summary of a day. */
  setSummary(dateInput, summary) {
    const date = normalizeDate(dateInput, localDateString(this.now()))
    const text = String(summary ?? '').trim()
    if (text) this.data.summaries[date] = text
    else delete this.data.summaries[date]
    this.save()
    return { date, summary: text }
  }

  /** Work events (progress history + repair-process nodes) recorded on a local date. */
  dayTraces(dateInput, items = this.data.items) {
    const date = normalizeDate(dateInput, localDateString(this.now()))
    return dayTraces(items, date)
  }

  /** Deterministic draft of a day's work summary, built from that day's traces. */
  draftSummary(dateInput) {
    const date = normalizeDate(dateInput, localDateString(this.now()))
    return draftDaySummary({ date, items: this.data.items, notes: this.data.notes })
  }

  /** Query items by date / range / status / keyword / project. */
  query(input = {}) {
    const now = this.now()
    const today = localDateString(now)
    let from
    let to
    if (input.date !== undefined && input.date !== null && input.date !== '') {
      const d = normalizeDate(input.date, today)
      from = d
      to = d
    } else {
      from = input.from !== undefined && input.from !== null && input.from !== '' ? normalizeDate(input.from, today) : undefined
      to = input.to !== undefined && input.to !== null && input.to !== '' ? normalizeDate(input.to, today) : undefined
      if (!from && !to) {
        from = today
        to = today
      } else {
        if (!from) from = to
        if (!to) to = from
        if (from > to) {
          const t = from
          from = to
          to = t
        }
      }
    }
    const status = input.status !== undefined && input.status !== null && input.status !== '' && input.status !== 'all' ? normalizeStatus(input.status) : undefined
    const keyword = cleanText(input.keyword)?.toLowerCase()
    const project = cleanText(input.project)?.toLowerCase()
    const items = sortItems(
      this.data.items.filter((it) => {
        if (it.date < from || it.date > to) return false
        if (status && it.status !== status) return false
        if (project && String(it.project ?? '').toLowerCase() !== project) return false
        if (keyword) {
          const hay = [it.title, it.detail, ...(it.fixStrategy ?? '').split('\n'), it.fixDue, it.project, it.branch, ...(it.tags ?? []), ...(it.links ?? []).map((l) => `${l.label} ${l.url}`)]
            .join(' ')
            .toLowerCase()
          if (!hay.includes(keyword)) return false
        }
        return true
      }),
      this.data.settings.sortMode,
    )
    const days = {}
    for (const it of items) {
      if (!days[it.date]) days[it.date] = []
      days[it.date].push(it)
    }
    const notes = {}
    for (const [d, n] of Object.entries(this.data.notes)) {
      if (d >= from && d <= to) notes[d] = n
    }
    const summaries = {}
    for (const [d, text] of Object.entries(this.data.summaries || {})) {
      if (d >= from && d <= to) summaries[d] = text
    }
    const traces = {}
    let cursor = from
    let guard = 0
    while (cursor <= to && guard < 4000) {
      const list = dayTraces(this.data.items, cursor)
      if (list.length) traces[cursor] = list
      cursor = shiftDate(cursor, 1)
      guard += 1
    }
    const stats = {}
    for (const [d, list] of Object.entries(days)) stats[d] = computeStats(list)
    return { from, to, today, items, days, notes, summaries, traces, stats }
  }

  // -------------------------------------------------------------------------
  // Reminder settings (morning / evening / weekly report)
  // -------------------------------------------------------------------------

  getSettings() {
    return normalizeSettings(this.data.settings)
  }

  updateSettings(patch) {
    const prev = this.getSettings()
    const next = applySettingsPatch(this.data.settings, patch)
    this.data.settings = next
    const nowIso = this.now().toISOString()
    for (const kind of ['morning', 'evening', 'weekly']) {
      if (JSON.stringify(prev[kind]) !== JSON.stringify(next[kind])) {
        // The schedule was (re)armed now: occurrences that already passed
        // before this change do not fire; later ones (today's or catch-up) do.
        this.data.reminders.armedAt[kind] = nowIso
      }
    }
    this.save()
    return next
  }

  /** Local Date for a YYYY-MM-DD date and a HH:MM time. */
  localDateTime(dateStr, time) {
    const [y, m, d] = String(dateStr).split('-').map(Number)
    const [hh, mm] = String(time).split(':').map(Number)
    return new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0)
  }

  /**
   * Occurrences whose time has come by `now` and that were not fired yet.
   * Daily reminders catch up only within the same day; the weekly report
   * catches up the most recent missed occurrence (even from a previous week).
   */
  dueReminderOccurrences(now = this.now()) {
    const today = localDateString(now)
    const settings = this.getSettings()
    const fired = this.data.reminders.fired
    const armedAt = this.data.reminders.armedAt || {}
    const silenced = this.data.reminders.silenced || {}
    const due = []
    const weekday = isoWeekday(today)
    for (const kind of ['morning', 'evening']) {
      const conf = settings[kind]
      if (!conf.enabled) continue
      // "今天不再提醒" silences only this kind, and only for today.
      if (silenced[kind] === today) continue
      // Repeat days: 1 = Monday … 7 = Sunday; skip days that are not selected.
      if (!Array.isArray(conf.days) || !conf.days.includes(weekday)) continue
      const dueAt = this.localDateTime(today, conf.time)
      if (now.getTime() < dueAt.getTime()) continue
      const armed = Date.parse(armedAt[kind] || 0) || 0
      if (dueAt.getTime() <= armed) continue
      const key = `${kind}:${today}`
      if (!fired[key]) due.push({ kind, key, date: today, dueAt: dueAt.toISOString() })
    }
    const w = settings.weekly
    if (w.enabled && silenced.weekly !== today) {
      const delta = (isoWeekday(today) - w.weekday + 7) % 7
      let occDate = shiftDate(today, -delta)
      let dueAt = this.localDateTime(occDate, w.time)
      if (now.getTime() < dueAt.getTime()) {
        occDate = shiftDate(occDate, -7)
        dueAt = this.localDateTime(occDate, w.time)
      }
      const armed = Date.parse(armedAt.weekly || 0) || 0
      if (dueAt.getTime() <= armed) return due
      const key = `weekly:${occDate}`
      if (!fired[key]) due.push({ kind: 'weekly', key, date: occDate, dueAt: dueAt.toISOString() })
    }
    return due
  }

  newReminderId() {
    let id
    do {
      id = `r_${this.now().getTime().toString(36)}${randomBytes(3).toString('hex')}`
    } while (this.data.reminders.pending.some((r) => r.id === id))
    return id
  }

  /**
   * Fire every reminder whose time has come (including the catch-up case
   * after DSH was closed). Returns the newly created reminder records.
   */
  tickReminders(now = this.now(), { preparedReports } = {}) {
    const due = this.dueReminderOccurrences(now)
    if (!due.length) {
      if (this._armedDirty) {
        this._armedDirty = false
        this.save()
      }
      return []
    }
    const created = []
    for (const occ of due) {
      const firedAt = now.toISOString()
      let reminder
      if (occ.kind === 'weekly') {
        const weekStart = weekStartOf(occ.date)
        // An existing report with content is kept untouched: the scheduled
        // reminder never regenerates (or overwrites) a report that already has
        // content — only an explicit "regenerate" click may replace it. When
        // the week has no report yet, use the model-generated report prepared
        // asynchronously by the host, otherwise fall back to the rule report.
        const existing = this.data.reports && this.data.reports[weekStart]
        const existingContent = existing && typeof existing === 'object' && typeof existing.content === 'string' ? existing.content.trim() : ''
        let report
        if (existingContent) {
          report = existing
        } else {
          const prepared = preparedReports && typeof preparedReports === 'object' ? preparedReports[weekStart] : null
          report = prepared || this.buildReport(weekStart, { trigger: 'auto', now })
          this.data.reports[weekStart] = report
        }
        reminder = {
          id: this.newReminderId(),
          kind: 'weekly',
          key: occ.key,
          date: occ.date,
          weekStart,
          weekEnd: report.weekEnd || weekEndOf(weekStart),
          dueAt: occ.dueAt,
          firedAt,
          stats: report.stats || computeStats([]),
        }
      } else {
        const items = sortItems(this.data.items.filter((it) => it.date === occ.date), this.data.settings.sortMode)
        // Unfinished items from earlier days ride along in the reminder so the
        // dialog can show (and act on) them without waiting for live data.
        const overdue = sortItems(this.data.items.filter((it) => it.date < occ.date && it.status !== 'done'), this.data.settings.sortMode)
        const snapshot = (it) => ({
          id: it.id,
          date: it.date,
          title: it.title,
          status: it.status,
          progress: it.progress,
          priority: it.priority,
          project: it.project || '',
          branch: it.branch || '',
          carriedFrom: it.carriedFrom || '',
          updatedAt: it.updatedAt || null,
        })
        reminder = {
          id: this.newReminderId(),
          kind: occ.kind,
          key: occ.key,
          date: occ.date,
          dueAt: occ.dueAt,
          firedAt,
          stats: computeStats(items),
          note: this.data.notes[occ.date] ?? '',
          summary: this.data.summaries[occ.date] ?? '',
          items: items.map(snapshot),
          overdue: overdue.map(snapshot),
        }
      }
      this.data.reminders.fired[occ.key] = { at: firedAt, dueAt: occ.dueAt }
      // Only the newest reminder of each kind stays pending.
      this.data.reminders.pending = this.data.reminders.pending.filter((r) => r && r.kind !== occ.kind)
      this.data.reminders.pending.push(reminder)
      created.push(reminder)
    }
    // Prune old fired markers (they are only needed for dedupe / catch-up).
    const keepFrom = shiftDate(localDateString(now), -60)
    for (const key of Object.keys(this.data.reminders.fired)) {
      const idx = key.indexOf(':')
      const date = idx >= 0 ? key.slice(idx + 1) : ''
      if (date && date < keepFrom) delete this.data.reminders.fired[key]
    }
    this._armedDirty = false
    this.save()
    return created
  }

  pendingReminders() {
    return Array.isArray(this.data.reminders.pending) ? this.data.reminders.pending : []
  }

  ackReminder(id) {
    const before = this.pendingReminders().length
    this.data.reminders.pending = this.pendingReminders().filter((r) => r.id !== id)
    const removed = before - this.data.reminders.pending.length
    if (removed) this.save()
    return { removed, pending: this.data.reminders.pending }
  }

  /**
   * Postpone a pending reminder: it stays pending but hidden until snoozedUntil.
   * The occurrence stays marked as fired, so no duplicate reminder is created.
   */
  snoozeReminder(id, minutes = 10) {
    const r = this.pendingReminders().find((x) => x.id === id)
    if (!r) throw new TodoError(`未找到 id 为 "${id}" 的待办提醒`)
    const n = Number(minutes)
    if (!Number.isFinite(n) || n <= 0 || n > 24 * 60) throw new TodoError('稍后提醒的分钟数需为 1-1440 之间的数字')
    const now = this.now()
    r.snoozedUntil = new Date(now.getTime() + Math.round(n) * 60000).toISOString()
    r.snoozeCount = (r.snoozeCount || 0) + 1
    this.save()
    return { id: r.id, snoozedUntil: r.snoozedUntil }
  }

  /**
   * "今天不再提醒": silence the reminder's kind for the rest of today and mark
   * the occurrence as handled (so it does not come back tomorrow either).
   */
  silenceReminder(id) {
    const r = this.pendingReminders().find((x) => x.id === id)
    if (!r) throw new TodoError(`未找到 id 为 "${id}" 的待办提醒`)
    const today = localDateString(this.now())
    if (!this.data.reminders.silenced || typeof this.data.reminders.silenced !== 'object') this.data.reminders.silenced = {}
    this.data.reminders.silenced[r.kind] = today
    if (r.key) {
      const prev = this.data.reminders.fired[r.key] && typeof this.data.reminders.fired[r.key] === 'object' ? this.data.reminders.fired[r.key] : {}
      this.data.reminders.fired[r.key] = { ...prev, at: this.now().toISOString(), silenced: true }
    }
    this.data.reminders.pending = this.pendingReminders().filter((x) => x.kind !== r.kind)
    this.save()
    return { id: r.id, kind: r.kind, silencedDate: today }
  }

  /** Pending reminders whose snooze window (if any) has elapsed. */
  visibleReminders(now = this.now()) {
    const t = now.getTime()
    return this.pendingReminders().filter((r) => {
      if (!r.snoozedUntil) return true
      const until = Date.parse(r.snoozedUntil)
      return !Number.isFinite(until) || until <= t
    })
  }

  ackAllReminders() {
    const removed = this.pendingReminders().length
    if (removed) {
      this.data.reminders.pending = []
      this.save()
    }
    return { removed, pending: [] }
  }

  // -------------------------------------------------------------------------
  // Weekly reports
  // -------------------------------------------------------------------------

  /** Resolve "this" / "last" / any date in the week to the Monday date. */
  resolveWeekStart(input, now = this.now()) {
    const today = localDateString(now)
    const s = input === undefined || input === null ? '' : String(input).trim().toLowerCase()
    if (!s || s === 'this' || s === 'this week' || s === '本周' || s === '这周' || s === '本星期') return weekStartOf(today)
    if (s === 'last' || s === 'last week' || s === '上周' || s === '上星期') return shiftDate(weekStartOf(today), -7)
    return weekStartOf(normalizeDate(input, today))
  }

  /** Build (without saving) the weekly report for the week starting at weekStart. */
  buildReport(weekStart, { trigger = 'manual', now = this.now() } = {}) {
    return buildWeeklyReport({ weekStart, items: this.data.items, notes: this.data.notes, summaries: this.data.summaries, now, trigger })
  }

  /** Generate and persist the weekly report for the given week selector. */
  generateReport(weekInput, { trigger = 'manual', now = this.now(), skipSave = false } = {}) {
    const weekStart = this.resolveWeekStart(weekInput, now)
    const report = this.buildReport(weekStart, { trigger, now })
    this.data.reports[weekStart] = report
    if (!skipSave) this.save()
    return report
  }

  /** Persist a pre-built report snapshot (e.g. a model-generated weekly report). */
  saveReport(weekInput, report, { now = this.now(), skipSave = false } = {}) {
    const weekStart = this.resolveWeekStart(weekInput, now)
    const next = { ...report, weekStart, weekEnd: report && report.weekEnd ? report.weekEnd : weekEndOf(weekStart) }
    this.data.reports[weekStart] = next
    if (!skipSave) this.save()
    return next
  }

  /**
   * Replace the body of a saved weekly report with a manually edited version.
   * The snapshot keeps its original source/model/generatedAt, and is flagged as
   * edited so the UI can show that the text no longer matches the generation.
   * A week without a saved report yet can be written from scratch: the manual
   * text becomes the week's first saved snapshot (source "manual").
   */
  editReport(weekInput, content, { now = this.now(), skipSave = false } = {}) {
    const weekStart = this.resolveWeekStart(weekInput, now)
    const stored = this.data.reports && this.data.reports[weekStart]
    if (typeof content !== 'string') throw new TodoError('周报内容必须是文本')
    const text = content.replace(/\r\n?/g, '\n').trim()
    if (!text) throw new TodoError('周报内容不能为空')
    if (text.length > MAX_REPORT_CONTENT_LENGTH) {
      throw new TodoError(`周报内容过长（最多 ${MAX_REPORT_CONTENT_LENGTH} 个字符）`)
    }
    const editedAt = now instanceof Date ? now.toISOString() : new Date(now).toISOString()
    const base =
      stored && typeof stored === 'object'
        ? stored
        : { ...this.buildReport(weekStart, { trigger: 'manual', now }), source: 'manual' }
    const next = { ...base, weekStart, weekEnd: base.weekEnd || weekEndOf(weekStart), content: text, edited: true, editedAt }
    this.data.reports[weekStart] = next
    if (!skipSave) this.save()
    return next
  }

  /**
   * Stored report (if any) for a week. A week that has never been generated is
   * empty by default — there is no implicit rule-based preview content.
   */
  getReport(weekInput) {
    const weekStart = this.resolveWeekStart(weekInput, this.now())
    const stored = this.data.reports[weekStart] || null
    return {
      weekStart,
      weekEnd: weekEndOf(weekStart),
      stored,
    }
  }

  /** Saved report snapshots, newest week first. */
  listReports() {
    const reports = this.data.reports && typeof this.data.reports === 'object' ? this.data.reports : {}
    return Object.keys(reports)
      .sort()
      .reverse()
      .map((weekStart) => ({
        weekStart,
        weekEnd: weekEndOf(weekStart),
        generatedAt: typeof reports[weekStart]?.generatedAt === 'string' ? reports[weekStart].generatedAt : null,
        trigger: reports[weekStart]?.trigger === 'auto' ? 'auto' : 'manual',
      }))
  }
}
