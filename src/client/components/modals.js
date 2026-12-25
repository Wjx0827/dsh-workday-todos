import { EMPTY_ARR } from '../constants.js'
import { tf } from '../i18n.js'
import { pad2, parseDateStr, addDays, weekdayShort, fmtTime, computeStats, sortForDisplay } from '../utils.js'
import { apiOp } from '../api.js'
import { Icon } from '../icons.js'
import { hhmmOf, traceLine } from '../../../lib/journal.js'
import { React, h, useState, useEffect } from '../react.js'

export function SettingsModal({ t, settings, busy, onSave, onClose }) {
  const withDays = (row) => ({ ...row, days: Array.isArray(row.days) ? [...row.days] : [1, 2, 3, 4, 5] })
  const [draft, setDraft] = useState(() => ({
    morning: withDays(settings.morning),
    evening: withDays(settings.evening),
    weekly: { ...settings.weekly },
    autoInject: settings.autoInject !== false,
    sortMode: settings.sortMode === 'manual' ? 'manual' : 'auto',
  }))
  const [error, setError] = useState(null)
  const [perm, setPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'))
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const patchKind = (kind, patch) => {
    setError(null)
    setDraft((d) => ({ ...d, [kind]: { ...d[kind], ...patch } }))
  }
  const toggleDay = (kind, day) => {
    setError(null)
    setDraft((d) => {
      const cur = Array.isArray(d[kind].days) ? d[kind].days : []
      const next = cur.includes(day) ? cur.filter((x) => x !== day) : [...cur, day].sort((a, b) => a - b)
      return { ...d, [kind]: { ...d[kind], days: next } }
    })
  }
  const wdList = String(t('weekdaysFull')).split(',')
  const weekdayOptions = []
  for (let idx = 0; idx < 7; idx += 1) weekdayOptions.push({ value: idx === 0 ? 7 : idx, label: (wdList[idx] || '').trim() })
  weekdayOptions.sort((a, b) => a.value - b.value)
  const requestNotify = async () => {
    try {
      if (typeof Notification === 'undefined') return
      const res = await Notification.requestPermission()
      setPerm(res)
    } catch {
      /* ignore */
    }
  }
  const toggleRow = (kind, labelKey, children, footer) =>
    h(
      'div',
      { key: kind, className: 'wdt-settings-row' + (footer ? ' wdt-settings-row-col' : '') },
      h(
        'div',
        { className: 'wdt-settings-row-top' },
        h(
          'div',
          { className: 'wdt-settings-main' },
          h('span', { className: 'wdt-settings-label' }, t(labelKey)),
          h('span', { className: 'wdt-settings-desc' }, draft[kind].enabled ? t('enabledOn') : t('enabledOff')),
        ),
        h(
          'div',
          { className: 'wdt-settings-ctrl' },
          children,
          h('button', {
            type: 'button',
            role: 'switch',
            className: 'wdt-switch',
            'aria-checked': draft[kind].enabled ? 'true' : 'false',
            'aria-label': t(labelKey),
            onClick: () => patchKind(kind, { enabled: !draft[kind].enabled }),
          }),
        ),
      ),
      footer || null,
    )
  const timeInput = (kind, labelKey) =>
    h('input', {
      type: 'time',
      className: 'wdt-input',
      value: draft[kind].time,
      'aria-label': t(labelKey) + ' ' + 'HH:MM',
      onChange: (e) => patchKind(kind, { time: e.target.value }),
    })
  const dayNames = String(t('weekdays')).split(',').map((s) => s.trim())
  const fullDayNames = String(t('weekdaysFull')).split(',').map((s) => s.trim())
  const dayPicker = (kind) => {
    const days = Array.isArray(draft[kind].days) ? draft[kind].days : []
    return h(
      'div',
      { className: 'wdt-day-picker', role: 'group', 'aria-label': t('repeatDaysLabel') },
      [1, 2, 3, 4, 5, 6, 7].map((d) =>
        h(
          'button',
          {
            key: d,
            type: 'button',
            className: 'wdt-day-chip',
            'aria-pressed': days.includes(d) ? 'true' : 'false',
            'aria-label': fullDayNames[d % 7] || String(d),
            title: fullDayNames[d % 7] || String(d),
            onClick: () => toggleDay(kind, d),
          },
          dayNames[d - 1] || String(d),
        ),
      ),
      h('span', { className: 'wdt-spacer' }),
      h('button', { type: 'button', className: 'wdt-day-quick', onClick: () => patchKind(kind, { days: [1, 2, 3, 4, 5] }) }, t('daysWorkdays')),
      h('button', { type: 'button', className: 'wdt-day-quick', onClick: () => patchKind(kind, { days: [1, 2, 3, 4, 5, 6, 7] }) }, t('daysEveryday')),
    )
  }
  const submit = () => {
    for (const kind of ['morning', 'evening']) {
      if (draft[kind].enabled && (!Array.isArray(draft[kind].days) || draft[kind].days.length === 0)) {
        setError(t('daysRequired'))
        return
      }
    }
    setError(null)
    onSave(draft)
  }
  const notifyState =
    perm === 'granted'
      ? h('span', { className: 'wdt-notify-state' }, '✓ ' + t('desktopNotifyGranted'))
      : perm === 'denied'
        ? h('span', { className: 'wdt-notify-state' }, t('desktopNotifyDenied'))
        : perm === 'unsupported'
          ? h('span', { className: 'wdt-notify-state' }, t('desktopNotifyUnsupported'))
          : h('button', { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', onClick: requestNotify }, t('desktopNotifyGrant'))
  return h(
    'div',
    {
      className: 'wdt-overlay',
      onMouseDown: (e) => {
        if (e.target === e.currentTarget) onClose()
      },
    },
    h(
      'div',
      { className: 'wdt-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('settingsTitle') },
      h(
        'div',
        { className: 'wdt-modal-head' },
        h('span', { className: 'wdt-modal-icon' }, h(Icon, { name: 'settings', size: 17 })),
        h('div', { className: 'wdt-modal-title-wrap' }, h('h2', { className: 'wdt-modal-title' }, t('settingsTitle'))),
        h('button', { type: 'button', className: 'wdt-modal-close', title: t('close'), 'aria-label': t('close'), onClick: onClose }, h(Icon, { name: 'x', size: 15 })),
      ),
      h(
        'div',
        { className: 'wdt-modal-body' },
        toggleRow('morning', 'morningLabel', timeInput('morning', 'morningLabel'), dayPicker('morning')),
        toggleRow('evening', 'eveningLabel', timeInput('evening', 'eveningLabel'), dayPicker('evening')),
        toggleRow(
          'weekly',
          'weeklyLabel',
          [
            h('span', { key: 'every', className: 'wdt-rem-note' }, t('weeklyEvery')),
            h(
              'select',
              {
                key: 'wd',
                className: 'wdt-select',
                value: String(draft.weekly.weekday),
                'aria-label': t('weeklyLabel') + ' ' + 'weekday',
                onChange: (e) => patchKind('weekly', { weekday: Number(e.target.value) }),
              },
              weekdayOptions.map((o) => h('option', { key: o.value, value: String(o.value) }, o.label)),
            ),
            timeInput('weekly', 'weeklyLabel'),
          ],
        ),
        h(
          'div',
          { className: 'wdt-settings-row' },
          h(
            'div',
            { className: 'wdt-settings-main' },
            h('span', { className: 'wdt-settings-label' }, t('autoInjectLabel')),
            h('span', { className: 'wdt-settings-desc' }, t('autoInjectDesc') + ' · ' + (draft.autoInject ? t('enabledOn') : t('enabledOff'))),
          ),
          h(
            'div',
            { className: 'wdt-settings-ctrl' },
            h('button', {
              type: 'button',
              role: 'switch',
              className: 'wdt-switch',
              'aria-checked': draft.autoInject ? 'true' : 'false',
              'aria-label': t('autoInjectLabel'),
              onClick: () => setDraft((d) => ({ ...d, autoInject: !d.autoInject })),
            }),
          ),
        ),
        h(
          'div',
          { className: 'wdt-settings-row' },
          h(
            'div',
            { className: 'wdt-settings-main' },
            h('span', { className: 'wdt-settings-label' }, t('sortLabel')),
            h('span', { className: 'wdt-settings-desc' }, t('sortDesc')),
          ),
          h(
            'div',
            { className: 'wdt-settings-ctrl' },
            h(
              'select',
              {
                className: 'wdt-select',
                value: draft.sortMode,
                'aria-label': t('sortLabel'),
                onChange: (e) => setDraft((d) => ({ ...d, sortMode: e.target.value === 'manual' ? 'manual' : 'auto' })),
              },
              h('option', { value: 'auto' }, t('sortAuto')),
              h('option', { value: 'manual' }, t('sortManual')),
            ),
          ),
        ),
        h(
          'div',
          { className: 'wdt-settings-row' },
          h(
            'div',
            { className: 'wdt-settings-main' },
            h('span', { className: 'wdt-settings-label' }, t('desktopNotify')),
            h('span', { className: 'wdt-settings-desc' }, t('desktopNotifyHint')),
          ),
          h('div', { className: 'wdt-settings-ctrl' }, notifyState),
        ),
        h('p', { className: 'wdt-settings-hint' }, t('settingsHint')),
        error ? h('p', { className: 'wdt-form-error', role: 'alert' }, error) : null,
      ),
      h(
        'div',
        { className: 'wdt-modal-foot' },
        h('button', { type: 'button', className: 'wdt-btn wdt-btn-ghost', disabled: busy, onClick: onClose }, t('cancelBtn')),
        h('button', { type: 'button', className: 'wdt-btn wdt-btn-primary', disabled: busy, onClick: submit }, busy ? t('saving') : t('saveSettings')),
      ),
    ),
  )
}

export function ReportModal({ t, initialWeek, busy, onRefresh, onClose }) {
  const [week, setWeek] = useState(() => (initialWeek === 'last' ? 'last' : initialWeek && initialWeek !== 'this' ? initialWeek : 'this'))
  const [view, setView] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [working, setWorking] = useState(false)
  const [toast, setToast] = useState(null)
  const [weeks, setWeeks] = useState([])
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (editing) setEditing(false)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, editing])
  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), 2200)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setView(null)
    setEditing(false)
    apiOp('report', { week })
      .then((body) => {
        if (cancelled) return
        setView(body.result)
        setWeeks(Array.isArray(body.result && body.result.weeks) ? body.result.weeks : [])
        setLoading(false)
      })
      .catch((e) => {
        if (cancelled) return
        setError(e && e.message ? e.message : String(e))
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [week])
  const generate = async () => {
    setWorking(true)
    try {
      const body = await apiOp('report', { week, generate: true })
      setView(body.result)
      setWeeks(Array.isArray(body.result && body.result.weeks) ? body.result.weeks : [])
      setError(null)
      setToast(t('reportGenerated'))
      if (onRefresh) onRefresh()
    } catch (e) {
      setToast(tf(t, 'saveError', { msg: e && e.message ? e.message : String(e) }))
    } finally {
      setWorking(false)
    }
  }
  const content = view ? (view.stored ? view.stored.content : view.live ? view.live.content : '') : ''
  const startEdit = () => {
    if (!view || !view.stored) return
    setDraft(content)
    setEditing(true)
  }
  const cancelEdit = () => setEditing(false)
  const saveEdit = async () => {
    if (!view || !draft.trim()) return
    setWorking(true)
    try {
      const body = await apiOp('reportEdit', { week, content: draft })
      setView(body.result)
      setWeeks(Array.isArray(body.result && body.result.weeks) ? body.result.weeks : [])
      setEditing(false)
      setError(null)
      setToast(t('reportEdited'))
      if (onRefresh) onRefresh()
    } catch (e) {
      setToast(tf(t, 'saveError', { msg: e && e.message ? e.message : String(e) }))
    } finally {
      setWorking(false)
    }
  }
  const sourceNotes = []
  if (view && view.stored) {
    if (view.stored.source === 'llm') sourceNotes.push(tf(t, 'reportByModel', { model: view.stored.model || '' }))
    if (view.stored.warning) sourceNotes.push(view.stored.warning)
    if (view.stored.edited) sourceNotes.push(tf(t, 'reportEditedNote', { time: view.stored.editedAt ? fmtTime(view.stored.editedAt) : '' }))
  }
  const copy = async () => {
    if (!content) return
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(content)
      } else {
        const ta = document.createElement('textarea')
        ta.value = content
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        ta.remove()
      }
      setToast(t('reportCopied'))
    } catch {
      setToast(t('reportCopied'))
    }
  }
  const download = () => {
    if (!content || !view) return
    try {
      const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `工作周报-${view.weekStart}_${view.weekEnd}.md`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      /* ignore */
    }
  }
  const saved = !!(view && view.stored)
  const shiftWeek = (delta) => {
    if (!view) return
    setWeek(addDays(view.weekStart, delta * 7))
  }
  const tabs = [
    ['last', 'reportLastWeek'],
    ['this', 'reportThisWeek'],
  ]
  const body = []
  body.push(
    h(
      'div',
      { key: 'nav', className: 'wdt-report-nav' },
      h('button', { type: 'button', className: 'wdt-nav-btn', disabled: loading || working, title: t('reportPrevWeek'), 'aria-label': t('reportPrevWeek'), onClick: () => shiftWeek(-1) }, h(Icon, { name: 'chevron-left', size: 15 })),
      h('span', { className: 'wdt-report-nav-label' }, view ? tf(t, 'reportWeekRange', { from: view.weekStart, to: view.weekEnd }) : '…'),
      h('button', { type: 'button', className: 'wdt-nav-btn', disabled: loading || working, title: t('reportNextWeek'), 'aria-label': t('reportNextWeek'), onClick: () => shiftWeek(1) }, h(Icon, { name: 'chevron-right', size: 15 })),
      h('button', { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: loading || working || week === 'this', onClick: () => setWeek('this') }, t('reportThisWeekJump')),
    ),
  )
  if (weeks.length) {
    body.push(
      h(
        'div',
        { key: 'weeks', className: 'wdt-report-weeks' },
        h('span', { className: 'wdt-rem-note' }, t('reportWeeks')),
        weeks.map((wk) =>
          h(
            'button',
            {
              key: wk.weekStart,
              type: 'button',
              className: 'wdt-chip',
              disabled: working,
              title: wk.generatedAt ? tf(t, 'reportSavedAt', { time: fmtTime(wk.generatedAt) }) : '',
              'aria-pressed': !!(view && view.weekStart === wk.weekStart),
              onClick: () => setWeek(wk.weekStart),
            },
            `${wk.weekStart.slice(5)} ~ ${wk.weekEnd.slice(5)}`,
          ),
        ),
      ),
    )
  }
  body.push(
    h(
      'div',
      { key: 'tabs', className: 'wdt-report-tabs' },
      tabs.map(([value, key]) =>
        h(
          'button',
          { key: value, type: 'button', className: 'wdt-chip', disabled: working, 'aria-pressed': week === value, onClick: () => setWeek(value) },
          t(key),
        ),
      ),
      view ? h('span', { className: 'wdt-report-badge', 'data-saved': saved ? 'true' : 'false' }, saved ? tf(t, 'reportSavedAt', { time: fmtTime(view.stored.generatedAt) }) : t('reportLive')) : null,
    ),
  )
  if (loading) body.push(h('div', { key: 'loading', className: 'wdt-loading' }, h('span', { className: 'wdt-spinner' }), h('span', null, t('reportLoading'))))
  else if (error) body.push(h('div', { key: 'error', className: 'wdt-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), h('span', null, error)))
  else if (view) {
    if (editing) {
      body.push(
        h('textarea', {
          key: 'content',
          className: 'wdt-report-editor',
          value: draft,
          spellCheck: false,
          'aria-label': t('reportEdit'),
          onChange: (e) => setDraft(e.target.value),
        }),
      )
    } else {
      body.push(
        h(
          'pre',
          { key: 'content', className: 'wdt-report-pre' },
          content || t('reportEmpty'),
        ),
      )
    }
    if (sourceNotes.length) body.push(h('div', { key: 'source', className: 'wdt-rem-note wdt-report-note' }, sourceNotes.join(' · ')))
  }
  const foot = editing
    ? [
        h('button', { key: 'cancel', type: 'button', className: 'wdt-btn wdt-btn-ghost', disabled: working, onClick: cancelEdit }, t('reportCancel')),
        h('button', { key: 'save', type: 'button', className: 'wdt-btn wdt-btn-primary', disabled: working || !draft.trim(), onClick: saveEdit }, working ? t('saving') : t('reportSave')),
      ]
    : [
        h('button', { key: 'close', type: 'button', className: 'wdt-btn wdt-btn-ghost', onClick: onClose }, t('close')),
        h('button', { key: 'copy', type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: !content, onClick: copy }, t('reportCopy')),
        h('button', { key: 'dl', type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: !content, onClick: download }, t('reportDownload')),
        h(
          'button',
          { key: 'edit', type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: busy || working || loading || !saved || !content, title: saved ? '' : t('reportEditHint'), onClick: startEdit },
          h(Icon, { name: 'edit', size: 14 }),
          h('span', null, t('reportEdit')),
        ),
        h(
          'button',
          { key: 'gen', type: 'button', className: 'wdt-btn wdt-btn-primary', disabled: busy || working || loading, onClick: generate },
          h(Icon, { name: 'refresh', size: 14 }),
          h('span', null, working ? t('reportGenerating') : saved ? t('reportRegenerate') : t('reportGenerate')),
        ),
      ]
  return h(
    'div',
    {
      className: 'wdt-overlay',
      onMouseDown: (e) => {
        if (e.target === e.currentTarget) onClose()
      },
    },
    h(
      'div',
      { className: 'wdt-modal wdt-modal-lg', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('reportTitle') },
      h(
        'div',
        { className: 'wdt-modal-head' },
        h('span', { className: 'wdt-modal-icon', 'data-kind': 'weekly' }, h(Icon, { name: 'calendar', size: 17 })),
        h(
          'div',
          { className: 'wdt-modal-title-wrap' },
          h('h2', { className: 'wdt-modal-title' }, t('reportTitle')),
          view
            ? h('div', { className: 'wdt-modal-sub' }, h('span', null, tf(t, 'reportWeekRange', { from: view.weekStart, to: view.weekEnd })))
            : null,
        ),
        h('button', { type: 'button', className: 'wdt-modal-close', title: t('close'), 'aria-label': t('close'), onClick: onClose }, h(Icon, { name: 'x', size: 15 })),
      ),
      h('div', { className: 'wdt-modal-body' }, body),
      h('div', { className: 'wdt-modal-foot' }, foot),
      toast ? h('div', { className: 'wdt-toast', role: 'status', 'aria-live': 'polite' }, toast) : null,
    ),
  )
}

export function CalendarModal({ t, selectedDate, today, dayInfo, items, summaries, traces, sortMode, onSelect, onClose }) {
  const initial = parseDateStr(selectedDate || today)
  const [cursor, setCursor] = useState(() => ({ y: initial.getFullYear(), m: initial.getMonth() }))
  const [activeDate, setActiveDate] = useState(selectedDate || today)
  const months = String(t('months')).split(',')
  const wdList = String(t('weekdays')).split(',').map((s) => s.trim())
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const shiftMonth = (delta) => {
    setCursor((c) => {
      const d = new Date(c.y, c.m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  }
  const goToday = () => {
    const d = parseDateStr(today)
    setCursor({ y: d.getFullYear(), m: d.getMonth() })
    setActiveDate(today)
  }
  const first = new Date(cursor.y, cursor.m, 1)
  const offset = (first.getDay() + 6) % 7
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate()
  const cells = []
  for (let i = 0; i < offset; i += 1) cells.push(h('div', { key: 'blank-' + i, className: 'wdt-cal-cell-blank' }))
  for (let d = 1; d <= daysInMonth; d += 1) {
    const dateStr = `${cursor.y}-${pad2(cursor.m + 1)}-${pad2(d)}`
    const info = dayInfo[dateStr]
    const kind = info && info.total ? (info.done === info.total ? 'done' : 'open') : 'none'
    cells.push(
      h(
        'button',
        {
          key: dateStr,
          type: 'button',
          className: 'wdt-cal-cell',
          'data-today': dateStr === today ? 'true' : 'false',
          'data-selected': dateStr === activeDate ? 'true' : 'false',
          'aria-label': `${dateStr} ${weekdayShort(t, dateStr)}${info && info.total ? ` · ${info.done}/${info.total}` : ''}`,
          onClick: () => setActiveDate(dateStr),
        },
        h('span', null, String(d)),
        h('span', { className: 'wdt-cal-dot', 'data-kind': kind }),
      ),
    )
  }
  const activeItems = sortForDisplay((items || EMPTY_ARR).filter((it) => it.date === activeDate), false, sortMode)
  const activeStats = computeStats(activeItems)
  const activeWeekday = weekdayShort(t, activeDate)
  const activeSummary = summaries && summaries[activeDate] ? String(summaries[activeDate]).trim() : ''
  const activeTraces = traces && Array.isArray(traces[activeDate]) ? traces[activeDate] : []
  return h(
    'div',
    {
      className: 'wdt-overlay',
      onMouseDown: (e) => {
        if (e.target === e.currentTarget) onClose()
      },
    },
    h(
      'div',
      { className: 'wdt-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('calendarTitle') },
      h(
        'div',
        { className: 'wdt-modal-head' },
        h('span', { className: 'wdt-modal-icon' }, h(Icon, { name: 'calendar', size: 17 })),
        h('div', { className: 'wdt-modal-title-wrap' }, h('h2', { className: 'wdt-modal-title' }, t('calendarTitle'))),
        h('button', { type: 'button', className: 'wdt-modal-close', title: t('close'), 'aria-label': t('close'), onClick: onClose }, h(Icon, { name: 'x', size: 15 })),
      ),
      h(
        'div',
        { className: 'wdt-modal-body' },
        h(
          'div',
          { className: 'wdt-report-nav' },
          h('button', { type: 'button', className: 'wdt-nav-btn', title: t('calendarPrev'), 'aria-label': t('calendarPrev'), onClick: () => shiftMonth(-1) }, h(Icon, { name: 'chevron-left', size: 15 })),
          h('span', { className: 'wdt-report-nav-label' }, tf(t, 'calendarMonth', { year: cursor.y, month: months[cursor.m] || '' })),
          h('button', { type: 'button', className: 'wdt-nav-btn', title: t('calendarNext'), 'aria-label': t('calendarNext'), onClick: () => shiftMonth(1) }, h(Icon, { name: 'chevron-right', size: 15 })),
          h('div', { className: 'wdt-spacer' }),
          h('button', { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', onClick: goToday }, t('today')),
        ),
        h('div', { className: 'wdt-cal-grid' }, wdList.map((w, i) => h('div', { key: 'wd-' + i, className: 'wdt-cal-wd' }, w)), cells),
        h(
          'div',
          { className: 'wdt-cal-agenda' },
          h(
            'div',
            { className: 'wdt-cal-agenda-head' },
            h('span', { className: 'wdt-cal-agenda-date' }, `${activeDate} ${activeWeekday}`),
            h(
              'span',
              { className: 'wdt-cal-agenda-stats' },
              activeStats.total ? tf(t, 'calendarStats', { done: activeStats.done, doing: activeStats.doing, todo: activeStats.todo }) : '',
            ),
            activeStats.total ? h('button', { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', onClick: () => onSelect(activeDate) }, t('calendarViewDay')) : null,
          ),
          activeItems.length
            ? h(
                'div',
                { className: 'wdt-cal-agenda-list' },
                activeItems.map((it) =>
                  h(
                    'button',
                    { key: it.id, type: 'button', className: 'wdt-cal-item', 'data-status': it.status, onClick: () => onSelect(activeDate) },
                    h('span', { className: 'wdt-cal-item-bar', 'data-status': it.status }),
                    h('span', { className: 'wdt-cal-item-title' }, it.title),
                    typeof it.progress === 'number' ? h('span', { className: 'wdt-cal-item-progress' }, `${it.progress}%`) : null,
                  ),
                ),
              )
            : h('p', { className: 'wdt-rem-note' }, t('calendarEmptyDay')),
          activeSummary
            ? h(
                'div',
                { className: 'wdt-cal-summary' },
                h('span', { className: 'wdt-cal-summary-label' }, t('daySummaryLabel')),
                h('p', { className: 'wdt-cal-summary-text' }, activeSummary),
              )
            : null,
          activeTraces.length
            ? h(
                'div',
                { className: 'wdt-cal-traces' },
                h('span', { className: 'wdt-cal-summary-label' }, tf(t, 'traceCountBadge', { n: activeTraces.length })),
                h(
                  'ol',
                  { className: 'wdt-trace-list' },
                  activeTraces.map((e, i) =>
                    h(
                      'li',
                      { key: (e.at || '') + ':' + i, className: 'wdt-trace-item', 'data-kind': e.kind || 'item' },
                      h('span', { className: 'wdt-trace-time' }, hhmmOf(e.at)),
                      h('span', { className: 'wdt-trace-text' }, traceLine(e)),
                    ),
                  ),
                ),
              )
            : null,
        ),
      ),
    ),
  )
}

export function TrashModal({ t, entries, busy, onRestore, onPurge, onEmpty, onClose }) {
  const [confirming, setConfirming] = useState(null)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return h(
    'div',
    {
      className: 'wdt-overlay',
      onMouseDown: (e) => {
        if (e.target === e.currentTarget) onClose()
      },
    },
    h(
      'div',
      { className: 'wdt-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('trashTitle') },
      h(
        'div',
        { className: 'wdt-modal-head' },
        h('span', { className: 'wdt-modal-icon' }, h(Icon, { name: 'trash', size: 16 })),
        h(
          'div',
          { className: 'wdt-modal-title-wrap' },
          h('h2', { className: 'wdt-modal-title' }, t('trashTitle')),
          h('div', { className: 'wdt-modal-sub' }, h('span', null, t('trashHint'))),
        ),
        h('button', { type: 'button', className: 'wdt-modal-close', title: t('close'), 'aria-label': t('close'), onClick: onClose }, h(Icon, { name: 'x', size: 15 })),
      ),
      h(
        'div',
        { className: 'wdt-modal-body' },
        entries.length
          ? h(
              'ul',
              { className: 'wdt-trash-list' },
              entries.map((entry) => {
                const it = entry.item
                if (!it) return null
                return h(
                  'li',
                  { key: it.id, className: 'wdt-trash-item' },
                  h(
                    'div',
                    { className: 'wdt-trash-main' },
                    h('div', { className: 'wdt-trash-title' }, it.title),
                    h(
                      'div',
                      { className: 'wdt-trash-meta' },
                      h('span', null, `${it.date} ${weekdayShort(t, it.date)}`),
                      entry.deletedAt ? h('span', null, tf(t, 'deletedAt', { t: fmtTime(entry.deletedAt) })) : null,
                      it.project ? h('span', null, it.project) : null,
                      it.branch ? h('span', null, it.branch) : null,
                    ),
                  ),
                  h(
                    'div',
                    { className: 'wdt-trash-actions' },
                    confirming === it.id
                      ? h(
                          React.Fragment,
                          null,
                          h('span', { className: 'wdt-trash-confirm-text' }, t('purgeConfirm')),
                          h('button', { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', disabled: busy, onClick: () => setConfirming(null) }, t('cancel')),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'wdt-btn wdt-btn-danger wdt-btn-sm',
                              disabled: busy,
                              onClick: () => {
                                setConfirming(null)
                                onPurge(entry)
                              },
                            },
                            t('purge'),
                          ),
                        )
                      : h(
                          React.Fragment,
                          null,
                          h(
                            'button',
                            { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: busy, onClick: () => onRestore(entry) },
                            h(Icon, { name: 'refresh', size: 12 }),
                            h('span', null, t('restore')),
                          ),
                          h(
                            'button',
                            { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', disabled: busy, onClick: () => setConfirming(it.id) },
                            t('purge'),
                          ),
                        ),
                  ),
                )
              }),
            )
          : h('p', { className: 'wdt-trash-empty' }, t('trashEmpty')),
      ),
      h(
        'div',
        { className: 'wdt-modal-foot' },
        entries.length
          ? h(
              'button',
              {
                type: 'button',
                className: 'wdt-btn wdt-btn-ghost wdt-btn-sm',
                disabled: busy,
                onClick: () => {
                  if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('emptyTrashConfirm'))) return
                  onEmpty()
                },
              },
              t('emptyTrash'),
            )
          : null,
        h('button', { type: 'button', className: 'wdt-btn wdt-btn-soft', onClick: onClose }, t('close')),
      ),
    ),
  )
}
