import { EMPTY_ARR, EMPTY_OBJ } from '../constants.js'
import { tf } from '../i18n.js'
import { parseDateStr, addDays, todayStr, weekdayShort, computeStats, sortForDisplay, haystack, clampProgress, buildProjectFacet, filterByProject, NO_PROJECT } from '../utils.js'
import { apiState, apiOp } from '../api.js'
import { Icon, EmptyArt } from '../icons.js'
import { reportOpenRequests, consumePendingReport } from '../reportBus.js'
import { TodoAddForm } from './forms.js'
import { TodoCard, StatsRow, NoteBox, DaySummaryBox, DayTrace } from './todo.js'
import { dayTraces, localDateOf } from '../../../lib/journal.js'
import { SettingsModal, ReportModal, CalendarModal, TrashModal } from './modals.js'
import { h, useState, useEffect, useRef, useMemo, useCallback } from '../react.js'

export function TodoPanel({ t }) {
  const [data, setData] = useState(null)
  const [today, setToday] = useState(() => todayStr())
  const [selectedDate, setSelectedDate] = useState(() => todayStr())
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [statusFilter, setStatusFilter] = useState('all')
  const [projectFilter, setProjectFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [showOverdue, setShowOverdue] = useState(true)
  const [showSettings, setShowSettings] = useState(false)
  const [showReport, setShowReport] = useState(false)
  const [reportWeek, setReportWeek] = useState('this')
  const [showTrash, setShowTrash] = useState(false)
  const [showCalendar, setShowCalendar] = useState(false)
  const [dragId, setDragId] = useState(null)
  const [dragOverId, setDragOverId] = useState(null)
  const dataJsonRef = useRef('')
  const dragIdRef = useRef(null)
  const todayRef = useRef(todayStr())
  const toastTimerRef = useRef(null)
  const mountedRef = useRef(true)

  const flash = useCallback((kind, text, extra) => {
    const next = { kind, text, id: Date.now() + Math.random() }
    if (extra && extra.action) next.action = extra.action
    setToast(next)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    const ms = (extra && extra.duration) || (kind === 'err' ? 5000 : 2200)
    toastTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setToast(null)
    }, ms)
  }, [])

  const load = useCallback(async (silent) => {
    try {
      const body = await apiState()
      if (!mountedRef.current) return true
      const json = JSON.stringify(body.data)
      if (json !== dataJsonRef.current) {
        dataJsonRef.current = json
        setData(body.data)
      }
      if (body.today) {
        const prev = todayRef.current
        if (prev !== body.today) {
          todayRef.current = body.today
          setToday(body.today)
          setSelectedDate((d) => (d === prev ? body.today : d))
        }
      }
      setLoadError(null)
      return true
    } catch (e) {
      if (mountedRef.current && !silent) setLoadError(e && e.message ? e.message : String(e))
      return false
    } finally {
      if (mountedRef.current && !silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    load(false)
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load(true)
    }, 4000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') load(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      mountedRef.current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [load])

  // A project filter belongs to the list in view: switching the day (or today
  // rolling over) starts again from "all projects".
  useEffect(() => {
    setProjectFilter('all')
  }, [selectedDate])

  const runOp = useCallback(
    async (op, payload, okText, toastOpts) => {
      setBusy(true)
      try {
        const body = await apiOp(op, payload)
        const json = JSON.stringify(body.data)
        dataJsonRef.current = json
        setData(body.data)
        if (body.today && body.today !== todayRef.current) {
          const prev = todayRef.current
          todayRef.current = body.today
          setToday(body.today)
          setSelectedDate((d) => (d === prev ? body.today : d))
        }
        setLoadError(null)
        if (okText) flash('ok', typeof okText === 'function' ? okText(body) : okText, toastOpts)
        return true
      } catch (e) {
        flash('err', tf(t, 'saveError', { msg: e && e.message ? e.message : String(e) }))
        return false
      } finally {
        if (mountedRef.current) setBusy(false)
      }
    },
    [flash, t],
  )

  const allItems = data && Array.isArray(data.items) ? data.items : EMPTY_ARR
  const notes = data && data.notes ? data.notes : EMPTY_OBJ
  const summaries = data && data.summaries && typeof data.summaries === 'object' ? data.summaries : EMPTY_OBJ
  const trashEntries = data && Array.isArray(data.trash) ? data.trash : EMPTY_ARR
  const sortMode = data && data.settings && data.settings.sortMode === 'manual' ? 'manual' : 'auto'

  // Open the weekly report in this panel when asked by the global reminder layer.
  useEffect(() => {
    const open = (week) => {
      setReportWeek(week || 'this')
      setShowReport(true)
    }
    reportOpenRequests.add(open)
    const pendingWeek = consumePendingReport()
    if (pendingWeek) open(pendingWeek)
    return () => {
      reportOpenRequests.delete(open)
    }
  }, [])

  const dayItems = useMemo(() => allItems.filter((it) => it.date === selectedDate), [allItems, selectedDate])
  const dayStats = useMemo(() => computeStats(dayItems), [dayItems])
  const traceMap = useMemo(() => {
    const dates = {}
    const add = (d) => {
      if (d) dates[d] = true
    }
    for (const d of Object.keys(notes)) add(d)
    for (const d of Object.keys(summaries)) add(d)
    for (const it of allItems) {
      if (!it) continue
      add(it.date)
      for (const e of Array.isArray(it.history) ? it.history : []) add(e && localDateOf(e.at))
    }
    const out = {}
    for (const d of Object.keys(dates)) {
      const events = dayTraces(allItems, d)
      if (events.length) out[d] = events
    }
    return out
  }, [allItems, notes, summaries])
  const isSearching = query.trim().length > 0
  const searched = useMemo(() => {
    if (!isSearching) return null
    const q = query.trim().toLowerCase()
    return allItems.filter((it) => haystack(it).includes(q))
  }, [allItems, query, isSearching])
  const baseItems = isSearching ? searched : dayItems
  const { projects: projectFacet, active: activeProject } = useMemo(
    () => buildProjectFacet(baseItems, statusFilter, projectFilter),
    [baseItems, statusFilter, projectFilter],
  )
  const projectScoped = useMemo(() => filterByProject(baseItems, activeProject), [baseItems, activeProject])
  const counts = useMemo(() => {
    const c = { all: projectScoped.length, todo: 0, doing: 0, done: 0 }
    for (const it of projectScoped) {
      if (c[it.status] !== undefined) c[it.status] += 1
    }
    return c
  }, [projectScoped])
  const projectAllCount = useMemo(
    () => (statusFilter === 'all' ? baseItems.length : baseItems.filter((it) => it.status === statusFilter).length),
    [baseItems, statusFilter],
  )
  const visible = useMemo(() => {
    const filtered = statusFilter === 'all' ? projectScoped : projectScoped.filter((it) => it.status === statusFilter)
    return sortForDisplay(filtered, isSearching, sortMode)
  }, [projectScoped, statusFilter, isSearching, sortMode])
  const canReorder = sortMode === 'manual' && !isSearching && statusFilter === 'all' && activeProject === 'all'
  const groups = useMemo(() => {
    if (!isSearching) return [{ date: selectedDate, items: visible }]
    const map = new Map()
    for (const it of visible) {
      const list = map.get(it.date)
      if (list) list.push(it)
      else map.set(it.date, [it])
    }
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([date, items]) => ({ date, items }))
  }, [visible, isSearching, selectedDate])
  const overdue = useMemo(() => (isSearching ? EMPTY_ARR : allItems.filter((it) => it.date < selectedDate && it.status !== 'done')), [allItems, selectedDate, isSearching])
  const defaults = useMemo(() => {
    const sorted = [...allItems].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    const ref = sorted.find((it) => it.branch) || sorted[0]
    return { project: (ref && ref.project) || '', branch: (ref && ref.branch) || '' }
  }, [allItems])
  const projectOptions = useMemo(() => {
    const set = new Set()
    for (const it of allItems) {
      const p = typeof it.project === 'string' ? it.project.trim() : ''
      if (p) set.add(p)
    }
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [allItems])
  const weekDays = useMemo(() => {
    const sel = parseDateStr(selectedDate)
    const dow = (sel.getDay() + 6) % 7
    const monday = addDays(selectedDate, -dow)
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  }, [selectedDate])
  const dayInfo = useMemo(() => {
    const map = {}
    for (const it of allItems) {
      const info = map[it.date] || (map[it.date] = { total: 0, done: 0 })
      info.total += 1
      if (it.status === 'done') info.done += 1
    }
    for (const d of Object.keys(traceMap)) {
      const info = map[d] || (map[d] = { total: 0, done: 0 })
      info.trace = traceMap[d].length
    }
    for (const d of Object.keys(summaries)) {
      if (summaries[d] && String(summaries[d]).trim()) {
        const info = map[d] || (map[d] = { total: 0, done: 0 })
        info.summary = true
      }
    }
    return map
  }, [allItems, traceMap, summaries])

  const toggleDone = useCallback(
    async (item) => {
      if (item.status === 'done') {
        const hist = Array.isArray(item.history) ? item.history : []
        let restore = null
        for (let i = hist.length - 1; i >= 0; i -= 1) {
          if (hist[i].status !== 'done') {
            restore = hist[i]
            break
          }
        }
        const p = restore ? clampProgress(restore.progress) : 0
        const status = p > 0 ? 'doing' : 'todo'
        await runOp('update', { id: item.id, patch: { status, progress: p, note: t('reopenNote') } })
      } else {
        await runOp('update', { id: item.id, patch: { status: 'done' } })
      }
    },
    [runOp, t],
  )
  const changeProgress = useCallback(
    async (item, value) => {
      if (value === item.progress) return
      await runOp('update', { id: item.id, patch: { progress: value } })
    },
    [runOp],
  )
  const saveEdit = useCallback(
    async (item, patch) => {
      const ok = await runOp('update', { id: item.id, patch }, t('updated'))
      if (ok) setEditingId(null)
      return ok
    },
    [runOp, t],
  )
  const deleteItem = useCallback(
    async (item) => {
      const undo = async () => {
        await runOp('restore', { id: item.id }, t('restored'))
      }
      return runOp('remove', { id: item.id }, t('deleted'), {
        action: { label: t('undo'), onClick: undo },
        duration: 8000,
      })
    },
    [runOp, t],
  )
  const carryAll = useCallback(
    () =>
      runOp('carryOver', { toDate: selectedDate }, (body) => {
        const result = (body && body.result) || {}
        const moved = Array.isArray(result.moved) ? result.moved.length : 0
        const skipped = Array.isArray(result.skipped) ? result.skipped.length : 0
        const msg = tf(t, 'carriedOver', { n: moved, date: selectedDate })
        return skipped ? msg + ' · ' + tf(t, 'carrySkipped', { n: skipped }) : msg
      }),
    [runOp, selectedDate, t],
  )
  const restoreEntry = useCallback(
    async (entry) => {
      const item = entry && entry.item ? entry.item : entry
      if (!item) return false
      return runOp('restore', { id: item.id }, t('restored'))
    },
    [runOp, t],
  )
  const purgeEntry = useCallback(
    async (entry) => {
      const item = entry && entry.item ? entry.item : entry
      if (!item) return false
      return runOp('purgeTrash', { id: item.id }, t('purged'))
    },
    [runOp, t],
  )
  const emptyTrash = useCallback(() => runOp('emptyTrash', {}, t('trashEmptied')), [runOp, t])
  const createItem = useCallback(
    async (payload) => {
      const ok = await runOp('add', { date: selectedDate, items: [payload] }, t('created'))
      if (ok) {
        setShowAdd(false)
        setStatusFilter('all')
        setProjectFilter('all')
      }
      return ok
    },
    [runOp, selectedDate, t],
  )
  const saveNote = useCallback(
    async (note) => {
      await runOp('setNote', { date: selectedDate, note })
    },
    [runOp, selectedDate],
  )
  const saveSummary = useCallback(
    async (text) => runOp('setSummary', { date: selectedDate, summary: text }),
    [runOp, selectedDate],
  )
  const draftSummary = useCallback(
    async (date) => {
      try {
        const body = await apiOp('summaryDraft', { date })
        const result = (body && body.result) || {}
        if (result.warning) flash('err', result.warning, { duration: 6000 })
        return result.text || ''
      } catch (e) {
        flash('err', tf(t, 'saveError', { msg: e && e.message ? e.message : String(e) }))
        return ''
      }
    },
    [flash, t],
  )
  const saveSettings = useCallback(
    async (draft) => {
      const ok = await runOp('settings', draft, t('settingsSaved'))
      if (ok) setShowSettings(false)
      return ok
    },
    [runOp, t],
  )
  const changeSortMode = useCallback(
    async (next) => {
      if (next === sortMode) return
      await runOp('settings', { sortMode: next }, next === 'manual' ? t('sortManualToast') : t('sortAutoToast'))
    },
    [runOp, sortMode, t],
  )
  const refreshAfterReport = useCallback(() => {
    load(true)
  }, [load])

  const reorderDayIds = useCallback(
    async (ids) => {
      if (!Array.isArray(ids) || ids.length < 2) return false
      return runOp('reorder', { date: selectedDate, ids }, null)
    },
    [runOp, selectedDate],
  )
  const togglePin = useCallback(
    async (item) => {
      const next = item.pinned !== true
      await runOp('update', { id: item.id, patch: { pinned: next } }, next ? t('pinnedToast') : t('unpinnedToast'))
    },
    [runOp, t],
  )
  const moveItemByKey = useCallback(
    async (item, delta) => {
      if (!canReorder) return
      const ids = visible.map((it) => it.id)
      const idx = ids.indexOf(item.id)
      if (idx < 0) return
      let j = idx + delta
      while (j >= 0 && j < ids.length && (visible[j].pinned === true) !== (item.pinned === true)) j += delta
      if (j < 0 || j >= ids.length) return
      const next = [...ids]
      const [moved] = next.splice(idx, 1)
      next.splice(j, 0, moved)
      await reorderDayIds(next)
    },
    [canReorder, visible, reorderDayIds],
  )
  const cardDragStart = useCallback((e, item) => {
    dragIdRef.current = item.id
    setDragId(item.id)
    setDragOverId(null)
    try {
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', item.id)
      }
    } catch {
      /* some browsers restrict dataTransfer outside dragstart */
    }
  }, [])
  const cardDragOver = useCallback(
    (e, item) => {
      const from = dragIdRef.current
      if (!from || from === item.id) return
      const fromItem = visible.find((it) => it.id === from)
      if (!fromItem || (fromItem.pinned === true) !== (item.pinned === true)) return
      e.preventDefault()
      try {
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
      } catch {
        /* ignore */
      }
      setDragOverId((cur) => (cur === item.id ? cur : item.id))
    },
    [visible],
  )
  const cardDrop = useCallback(
    async (e, item) => {
      e.preventDefault()
      const from = dragIdRef.current
      dragIdRef.current = null
      setDragId(null)
      setDragOverId(null)
      if (!from || from === item.id) return
      const ids = visible.map((it) => it.id)
      const fromIdx = ids.indexOf(from)
      const fromItem = fromIdx >= 0 ? visible[fromIdx] : null
      if (!fromItem || (fromItem.pinned === true) !== (item.pinned === true)) return
      const next = [...ids]
      next.splice(fromIdx, 1)
      const targetIdx = next.indexOf(item.id)
      if (targetIdx < 0) return
      let after = false
      try {
        const rect = e.currentTarget && typeof e.currentTarget.getBoundingClientRect === 'function' ? e.currentTarget.getBoundingClientRect() : null
        if (rect) after = e.clientY > rect.top + rect.height / 2
      } catch {
        /* ignore */
      }
      next.splice(after ? targetIdx + 1 : targetIdx, 0, from)
      await reorderDayIds(next)
    },
    [visible, reorderDayIds],
  )
  const cardDragEnd = useCallback(() => {
    dragIdRef.current = null
    setDragId(null)
    setDragOverId(null)
  }, [])

  const renderCard = (item, showDate, allowDrag) =>
    h(TodoCard, {
      key: item.id,
      t,
      item,
      projects: projectOptions,
      busy,
      showDate,
      draggable: !!allowDrag && canReorder,
      dragging: dragId === item.id,
      dragOver: dragOverId === item.id && dragId !== item.id,
      onDragStart: cardDragStart,
      onDragOver: cardDragOver,
      onDrop: cardDrop,
      onDragEnd: cardDragEnd,
      onKeyMove: moveItemByKey,
      onTogglePin: togglePin,
      editing: editingId === item.id,
      onStartEdit: (id) => {
        setEditingId(id)
        setShowAdd(false)
      },
      onCancelEdit: () => setEditingId(null),
      onSaveEdit: saveEdit,
      onDelete: deleteItem,
      onToggleDone: toggleDone,
      onProgress: changeProgress,
    })

  const content = []
  if (data) {
    if (!isSearching) content.push(h(StatsRow, { key: 'stats', t, stats: dayStats }))
    if (!isSearching)
      content.push(
        h(DaySummaryBox, {
          key: 'summary',
          t,
          date: selectedDate,
          value: summaries[selectedDate] || '',
          traceCount: (traceMap[selectedDate] || EMPTY_ARR).length,
          busy,
          onSave: saveSummary,
          onDraft: draftSummary,
        }),
      )
    if (!isSearching) content.push(h(DayTrace, { key: 'trace', t, events: traceMap[selectedDate] || EMPTY_ARR }))
    if (!isSearching) content.push(h(NoteBox, { key: 'note', t, date: selectedDate, value: notes[selectedDate] || '', onSave: saveNote }))
    if (!isSearching && overdue.length) {
      content.push(
        h(
          'div',
          { key: 'overdue-bar', className: 'wdt-overdue-bar' },
          h(Icon, { name: 'clock', size: 14 }),
          h('span', null, tf(t, 'overdueBanner', { n: overdue.length })),
          h('button', { type: 'button', onClick: () => setShowOverdue((v) => !v) }, showOverdue ? t('overdueHide') : t('overdueShow')),
          h('button', { type: 'button', disabled: busy, onClick: carryAll }, tf(t, 'carryTo', { date: selectedDate })),
        ),
      )
      if (showOverdue) {
        content.push(
          h(
            'section',
            { key: 'overdue-group', className: 'wdt-group' },
            h('div', { className: 'wdt-group-head' }, h('span', { className: 'wdt-group-title' }, tf(t, 'overdueTitle', { n: overdue.length }))),
            h('div', { className: 'wdt-list' }, sortForDisplay(overdue, true, sortMode).map((it) => renderCard(it, true))),
          ),
        )
      }
    }
    content.push(
      h(
        'div',
        { key: 'toolbar', className: 'wdt-toolbar' },
        h(
          'div',
          { className: 'wdt-filters', role: 'group' },
          [
            ['all', 'filterAll'],
            ['todo', 'statusTodo'],
            ['doing', 'statusDoing'],
            ['done', 'statusDone'],
          ].map(([value, key]) =>
            h(
              'button',
              {
                key: value,
                type: 'button',
                className: 'wdt-chip',
                'aria-pressed': statusFilter === value,
                onClick: () => setStatusFilter(value),
              },
              t(key),
              h('span', { className: 'wdt-chip-count' }, String(counts[value] || 0)),
            ),
          ),
        ),
        h(
          'div',
          { className: 'wdt-search' },
          h(Icon, { name: 'search', size: 14, className: 'wdt-search-icon' }),
          h('input', {
            className: 'wdt-search-input',
            type: 'search',
            value: query,
            placeholder: t('searchPlaceholder'),
            'aria-label': t('searchAria'),
            onChange: (e) => setQuery(e.target.value),
          }),
          query
            ? h(
                'button',
                { type: 'button', className: 'wdt-icon-btn wdt-search-clear', onClick: () => setQuery(''), title: t('searchClear'), 'aria-label': t('searchClear') },
                h(Icon, { name: 'x', size: 13 }),
              )
            : null,
        ),
        h(
          'select',
          {
            key: 'sort-mode',
            className: 'wdt-select wdt-sort-select',
            value: sortMode,
            title: t('sortDesc'),
            'aria-label': t('sortLabel'),
            onChange: (e) => changeSortMode(e.target.value),
          },
          h('option', { value: 'auto' }, t('sortAuto')),
          h('option', { value: 'manual' }, t('sortManual')),
        ),
      ),
    )
    if (projectFacet.length > 1) {
      const projectChips = [
        { value: 'all', label: t('filterAll'), count: projectAllCount },
        ...projectFacet.map((p) => ({ value: p.value, label: p.value === NO_PROJECT ? t('projectNone') : p.label, count: p.count })),
      ]
      content.push(
        h(
          'div',
          { key: 'project-bar', className: 'wdt-project-bar' },
          h(Icon, { name: 'folder', size: 13, className: 'wdt-project-bar-icon' }),
          h(
            'div',
            { className: 'wdt-filters wdt-project-filters', role: 'group', 'aria-label': t('projectFilterAria') },
            projectChips.map((p) =>
              h(
                'button',
                {
                  key: 'project-' + p.value,
                  type: 'button',
                  className: 'wdt-chip wdt-project-chip',
                  'aria-pressed': activeProject === p.value,
                  title: p.label,
                  onClick: () => setProjectFilter(p.value),
                },
                h('span', { className: 'wdt-project-name' }, p.label),
                h('span', { className: 'wdt-chip-count' }, String(p.count)),
              ),
            ),
          ),
        ),
      )
    }
    if (showAdd) {
      content.push(
        h(TodoAddForm, {
          key: 'add-form',
          t,
          date: selectedDate,
          busy,
          defaults,
          projects: projectOptions,
          onSubmit: createItem,
          onCancel: () => setShowAdd(false),
        }),
      )
    }
    if (isSearching) content.push(h('p', { key: 'search-summary', className: 'wdt-search-summary' }, tf(t, 'searchSummary', { q: query.trim(), n: visible.length })))

    if (visible.length) {
      for (const g of groups) {
        if (isSearching) {
          const gStats = computeStats(g.items)
          content.push(
            h(
              'section',
              { key: 'group-' + g.date, className: 'wdt-group' },
              h(
                'div',
                { className: 'wdt-group-head' },
                h('span', { className: 'wdt-group-title' }, h(Icon, { name: 'calendar', size: 13 }), `${g.date} ${weekdayShort(t, g.date)}`),
                h('span', { className: 'wdt-group-sub' }, tf(t, 'groupDone', { done: gStats.done, total: gStats.total })),
              ),
              h('div', { className: 'wdt-list' }, g.items.map((it) => renderCard(it, false))),
            ),
          )
        } else {
          content.push(h('div', { key: 'list', className: 'wdt-list' }, g.items.map((it) => renderCard(it, false, true))))
        }
      }
    } else if (isSearching) {
      content.push(h('div', { key: 'empty', className: 'wdt-empty' }, h(EmptyArt), h('p', { className: 'wdt-empty-title' }, t('emptySearch'))))
    } else if (statusFilter !== 'all' || activeProject !== 'all') {
      content.push(
        h(
          'div',
          { key: 'empty', className: 'wdt-empty' },
          h(EmptyArt),
          h('p', { className: 'wdt-empty-title' }, t('emptyFilter')),
          h(
            'button',
            {
              type: 'button',
              className: 'wdt-btn wdt-btn-ghost',
              onClick: () => {
                setStatusFilter('all')
                setProjectFilter('all')
              },
            },
            t('showAll'),
          ),
        ),
      )
    } else {
      content.push(
        h(
          'div',
          { key: 'empty', className: 'wdt-empty' },
          h(EmptyArt),
          h('p', { className: 'wdt-empty-title' }, t('emptyTitle')),
          h('p', { className: 'wdt-empty-hint' }, t('emptyHint')),
          h('button', { type: 'button', className: 'wdt-btn wdt-btn-primary', onClick: () => setShowAdd(true) }, h(Icon, { name: 'plus', size: 14 }), h('span', null, t('newTodo'))),
        ),
      )
    }
  }

  return h(
    'div',
    { className: 'wdt-panel' },
    h(
      'div',
      { className: 'wdt-root' },
      h(
        'header',
        { className: 'wdt-head' },
        h(
          'div',
          { className: 'wdt-head-top' },
          h('div', { className: 'wdt-title-wrap' }, h('h1', { className: 'wdt-title' }, t('title')), h('p', { className: 'wdt-sub' }, t('subtitle'))),
          h(
            'div',
            { className: 'wdt-head-actions' },
            h('button', { type: 'button', className: 'wdt-icon-btn', onClick: () => load(false), title: t('refresh'), 'aria-label': t('refresh') }, h(Icon, { name: 'refresh', size: 15 })),
            h(
              'button',
              {
                type: 'button',
                className: 'wdt-btn wdt-btn-ghost wdt-btn-sm',
                title: t('trashHint'),
                'aria-label': t('trashTitle'),
                onClick: () => setShowTrash(true),
              },
              h(Icon, { name: 'trash', size: 13 }),
              h('span', null, t('trashBtn')),
              trashEntries.length ? h('span', { className: 'wdt-trash-count' }, String(trashEntries.length)) : null,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'wdt-btn wdt-btn-soft wdt-btn-sm',
                title: t('reportTitle'),
                onClick: () => {
                  setReportWeek('this')
                  setShowReport(true)
                },
              },
              h(Icon, { name: 'calendar', size: 14 }),
              h('span', null, t('reportBtn')),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'wdt-icon-btn',
                title: t('settingsBtn'),
                'aria-label': t('settingsBtn'),
                onClick: () => setShowSettings(true),
              },
              h(Icon, { name: 'settings', size: 15 }),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'wdt-btn wdt-btn-primary',
                'aria-expanded': showAdd,
                onClick: () => {
                  setShowAdd((v) => !v)
                  setEditingId(null)
                },
              },
              h(Icon, { name: showAdd ? 'x' : 'plus', size: 14 }),
              h('span', null, showAdd ? t('cancel') : t('newTodo')),
            ),
          ),
        ),
        h(
          'div',
          { className: 'wdt-nav' },
          h('button', { type: 'button', className: 'wdt-nav-btn', onClick: () => setSelectedDate((d) => addDays(d, -1)), title: t('prevDay'), 'aria-label': t('prevDay') }, h(Icon, { name: 'chevron-left', size: 15 })),
          h(
            'button',
            {
              type: 'button',
              className: 'wdt-date wdt-date-btn',
              title: t('calendarOpen'),
              'aria-label': t('calendarOpen'),
              'aria-haspopup': 'dialog',
              'aria-expanded': showCalendar,
              onClick: () => setShowCalendar(true),
            },
            h('span', { className: 'wdt-date-main' }, selectedDate),
            h('span', { className: 'wdt-date-week' }, weekdayShort(t, selectedDate)),
            selectedDate === today ? h('span', { className: 'wdt-today-tag' }, t('today')) : null,
            h(Icon, { name: 'calendar', size: 13 }),
          ),
          h('button', { type: 'button', className: 'wdt-nav-btn', onClick: () => setSelectedDate((d) => addDays(d, 1)), title: t('nextDay'), 'aria-label': t('nextDay') }, h(Icon, { name: 'chevron-right', size: 15 })),
          selectedDate !== today
            ? h('button', { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', onClick: () => { setSelectedDate(today); setStatusFilter('all') } }, t('today'))
            : null,
          h('div', { className: 'wdt-spacer' }),
          h(
            'div',
            { className: 'wdt-week', role: 'group' },
            weekDays.map((d) => {
              const info = dayInfo[d]
              const dt = parseDateStr(d)
              const wdList = String(t('weekdays')).split(',')
              const wd = (wdList[(dt.getDay() + 6) % 7] || '').trim()
              const kind = info && info.total ? (info.done === info.total ? 'done' : 'open') : 'none'
              return h(
                'button',
                {
                  key: d,
                  type: 'button',
                  className: 'wdt-day',
                  'data-selected': d === selectedDate ? 'true' : 'false',
                  'data-today': d === today ? 'true' : 'false',
                  'aria-pressed': d === selectedDate,
                  'aria-label': `${d} ${weekdayShort(t, d)}${info && info.total ? ` · ${info.done}/${info.total}` : ''}`,
                  title: `${d} ${weekdayShort(t, d)}${info && info.total ? ` · ${info.done}/${info.total}` : ''}`,
                  onClick: () => {
                    setSelectedDate(d)
                    setStatusFilter('all')
                    setEditingId(null)
                  },
                },
                h('span', { className: 'wdt-day-wd' }, wd),
                h('span', { className: 'wdt-day-num' }, String(dt.getDate())),
                h('span', { className: 'wdt-day-dot', 'data-kind': kind }),
              )
            }),
          ),
        ),
      ),
      h(
        'div',
        { className: 'wdt-scroll' },
        loadError
          ? h(
              'div',
              { className: 'wdt-error', role: 'alert' },
              h(Icon, { name: 'alert', size: 15 }),
              h('span', null, tf(t, 'loadError', { msg: loadError })),
              h(
                'button',
                {
                  type: 'button',
                  className: 'wdt-btn wdt-btn-ghost wdt-btn-sm',
                  onClick: () => {
                    if (!data) setLoading(true)
                    load(false)
                  },
                },
                t('retry'),
              ),
            )
          : null,
        !data && loading ? h('div', { className: 'wdt-loading' }, h('span', { className: 'wdt-spinner' }), h('span', null, t('loading'))) : null,
        content,
      ),
    ),
    toast
      ? h(
          'div',
          { className: 'wdt-toast' + (toast.kind === 'err' ? ' wdt-toast-err' : ''), role: 'status', 'aria-live': 'polite' },
          h('span', null, toast.text),
          toast.action
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'wdt-toast-action',
                  onClick: () => {
                    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
                    const action = toast.action
                    setToast(null)
                    try {
                      action.onClick()
                    } catch {
                      /* ignore */
                    }
                  },
                },
                toast.action.label,
              )
            : null,
        )
      : null,
    showSettings && data && data.settings
      ? h(SettingsModal, {
          key: 'settings',
          t,
          settings: data.settings,
          busy,
          onSave: saveSettings,
          onClose: () => setShowSettings(false),
        })
      : null,
    showReport
      ? h(ReportModal, {
          key: 'report-' + reportWeek,
          t,
          initialWeek: reportWeek,
          busy,
          onRefresh: refreshAfterReport,
          onClose: () => setShowReport(false),
        })
      : null,
    showTrash
      ? h(TrashModal, {
          key: 'trash',
          t,
          entries: trashEntries,
          busy,
          onRestore: restoreEntry,
          onPurge: purgeEntry,
          onEmpty: emptyTrash,
          onClose: () => setShowTrash(false),
        })
      : null,
    showCalendar
      ? h(CalendarModal, {
          key: 'calendar',
          t,
          selectedDate,
          today,
          dayInfo,
          items: allItems,
          summaries,
          traces: traceMap,
          sortMode,
          onSelect: (d) => {
            setSelectedDate(d)
            setStatusFilter('all')
            setEditingId(null)
            setShowAdd(false)
            setShowCalendar(false)
          },
          onClose: () => setShowCalendar(false),
        })
      : null,
  )
}
