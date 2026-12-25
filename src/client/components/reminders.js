import { EMPTY_ARR } from '../constants.js'
import { tf } from '../i18n.js'
import { weekdayShort, computeStats, postponeTargetDate, overdueCarryTarget, sortForDisplay, fmtTime } from '../utils.js'
import { apiState, apiOp } from '../api.js'
import { Icon } from '../icons.js'
import { requestOpenReport } from '../reportBus.js'
import { ReminderItemRow } from './todo.js'
import { React, h, useState, useEffect, useRef, useCallback } from '../react.js'

export const SNOOZE_CHOICES = [10, 30, 60]

export function ReminderDialog({ t, reminder, items, overdue, report, summary, sortMode, busy, onAck, onGoToday, onOpenReport, onQuickUpdate, onPostpone, onSnooze, onSilence, onNotice, onSaveSummary, onDraftSummary, onSaveReport, onRegenerateReport }) {
  const [customMin, setCustomMin] = useState('15')
  const customValue = Number(customMin)
  const customValid = customMin !== '' && Number.isInteger(customValue) && customValue >= 1 && customValue <= 1440
  const kind = reminder.kind
  const isWeekly = kind === 'weekly'
  const isEvening = kind === 'evening'
  const [summaryText, setSummaryText] = useState(summary || '')
  const [summarySaved, setSummarySaved] = useState(false)
  const [summaryDrafting, setSummaryDrafting] = useState(false)
  const [reportEditing, setReportEditing] = useState(false)
  const [reportDraft, setReportDraft] = useState('')
  const [reportWorking, setReportWorking] = useState(false)
  const reportContent = report && typeof report.content === 'string' ? report.content : ''
  const startReportEdit = () => {
    setReportDraft(reportContent)
    setReportEditing(true)
  }
  const cancelReportEdit = () => setReportEditing(false)
  const saveReportEdit = async () => {
    if (reportWorking || typeof onSaveReport !== 'function') return
    if (!String(reportDraft || '').trim()) return
    setReportWorking(true)
    try {
      const ok = await onSaveReport(reminder.weekStart, reportDraft)
      if (ok !== false) setReportEditing(false)
    } finally {
      setReportWorking(false)
    }
  }
  const regenerateReport = async () => {
    if (reportWorking || typeof onRegenerateReport !== 'function') return
    setReportWorking(true)
    try {
      await onRegenerateReport(reminder.weekStart)
    } finally {
      setReportWorking(false)
    }
  }
  const summaryDirty = isEvening && String(summaryText || '').trim() !== String(summary || '').trim()
  const saveSummary = async () => {
    if (typeof onSaveSummary !== 'function') return true
    const ok = await onSaveSummary(summaryText)
    if (ok !== false) setSummarySaved(true)
    return ok !== false
  }
  const flushSummary = async () => {
    if (!summaryDirty) return true
    return saveSummary()
  }
  const generateSummaryDraft = async () => {
    if (summaryDrafting || typeof onDraftSummary !== 'function') return
    setSummaryDrafting(true)
    try {
      const text = await onDraftSummary(reminder.date)
      if (typeof text === 'string' && text) {
        setSummaryText(text)
        setSummarySaved(false)
      }
    } finally {
      setSummaryDrafting(false)
    }
  }
  const safeAck = async () => {
    if (await flushSummary()) onAck(reminder.id)
  }
  const safeGoToday = async () => {
    if (await flushSummary()) onGoToday(reminder.id)
  }
  const safeSilence = async () => {
    if (await flushSummary()) onSilence(reminder.id)
  }
  const titleKey = kind === 'morning' ? 'reminderMorningTitle' : kind === 'evening' ? 'reminderEveningTitle' : 'reminderWeeklyTitle'
  const iconName = kind === 'morning' ? 'clock' : kind === 'evening' ? 'note' : 'calendar'
  const late = reminder.dueAt && reminder.firedAt && Date.parse(reminder.firedAt) - Date.parse(reminder.dueAt) > 5 * 60 * 1000
  // `items` is the live list for that day (an empty array is a valid state,
  // e.g. after every item was postponed); fall back to the snapshot only when
  // the live list is not available yet.
  const list = isWeekly ? EMPTY_ARR : Array.isArray(items) ? items : reminder.items || EMPTY_ARR
  const stats = isWeekly ? reminder.stats || computeStats(EMPTY_ARR) : computeStats(list)
  const openLeft = stats.total - stats.done
  // Evening reminder only: an unfinished item can be carried to the next day
  // (a stale catch-up reminder never moves items into the past).
  const postponeTarget = postponeTargetDate(kind, reminder.date)
  const postponeTitle = postponeTarget ? tf(t, 'quickPostponeTitle', { date: postponeTarget.slice(5), weekday: weekdayShort(t, postponeTarget) }) : ''
  // Unfinished items from earlier days: shown in the same dialog so they can
  // be updated or carried over into the current day's list right away.
  const overdueList = isWeekly ? EMPTY_ARR : sortForDisplay(Array.isArray(overdue) ? overdue : reminder.overdue || EMPTY_ARR, true, sortMode)
  const overdueTarget = overdueCarryTarget(reminder.date)
  const overdueTitle = overdueTarget ? tf(t, 'quickPostponeTitle', { date: overdueTarget.slice(5), weekday: weekdayShort(t, overdueTarget) }) : ''
  const body = []
  if (isWeekly) {
    body.push(
      h(
        'div',
        { key: 'stats', className: 'wdt-rem-stats' },
        tf(t, 'reminderWeekStats', { total: stats.total, done: stats.done, progress: stats.progress }),
      ),
    )
    if (reportEditing) {
      body.push(
        h('textarea', {
          key: 'report-editor',
          className: 'wdt-report-editor wdt-rem-report-editor',
          value: reportDraft,
          spellCheck: false,
          'aria-label': t('reportEdit'),
          disabled: busy || reportWorking,
          onChange: (e) => setReportDraft(e.target.value),
        }),
        h(
          'div',
          { key: 'report-actions', className: 'wdt-rem-report-actions' },
          h('button', { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', disabled: busy || reportWorking, onClick: cancelReportEdit }, t('reportCancel')),
          h(
            'button',
            { type: 'button', className: 'wdt-btn wdt-btn-primary wdt-btn-sm', disabled: busy || reportWorking || !String(reportDraft || '').trim(), onClick: saveReportEdit },
            reportWorking ? t('saving') : t('reportSave'),
          ),
        ),
      )
    } else {
      body.push(
        h(
          'pre',
          { key: 'content', className: 'wdt-report-pre' },
          reportContent ? reportContent.slice(0, 2600) + (reportContent.length > 2600 ? '\n…' : '') : t('reportNotGenerated'),
        ),
        h(
          'div',
          { key: 'report-actions', className: 'wdt-rem-report-actions' },
          h(
            'button',
            { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: busy || reportWorking, onClick: startReportEdit },
            h(Icon, { name: 'edit', size: 13 }),
            h('span', null, t('reportEdit')),
          ),
          h(
            'button',
            { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: busy || reportWorking, onClick: regenerateReport },
            h(Icon, { name: 'refresh', size: 13 }),
            h('span', null, reportWorking ? t('reportGenerating') : reportContent ? t('reportRegenerate') : t('reportGenerate')),
          ),
        ),
      )
    }
    if (report) {
      const notes = []
      if (report.source === 'llm') notes.push(tf(t, 'reportByModel', { model: report.model || '' }))
      if (report.warning) notes.push(report.warning)
      if (report.edited) notes.push(tf(t, 'reportEditedNote', { time: report.editedAt ? fmtTime(report.editedAt) : '' }))
      if (notes.length) body.push(h('div', { key: 'report-note', className: 'wdt-rem-note' }, notes.join(' · ')))
    }
  } else {
    body.push(
      h(
        'div',
        { key: 'stats', className: 'wdt-rem-stats' },
        tf(t, 'reminderWeekStats', { total: stats.total, done: stats.done, progress: stats.progress }),
        openLeft > 0 ? h('span', { className: 'wdt-rem-note' }, tf(t, 'reminderOpenLeft', { n: openLeft })) : null,
      ),
    )
    if (!list.length) body.push(h('p', { key: 'empty', className: 'wdt-rem-note' }, t('reminderEmptyDay')))
    else
      body.push(
        h(
          'div',
          { key: 'list', className: 'wdt-rem-list' },
          list.map((it) =>
            h(ReminderItemRow, {
              key: it.id,
              t,
              item: it,
              busy,
              onQuickUpdate,
              onNotice,
              onPostpone: kind === 'evening' && postponeTarget && typeof onPostpone === 'function' ? (id) => onPostpone(id, postponeTarget) : null,
              postponeTitle,
            }),
          ),
        ),
      )
    if (overdueList.length) {
      body.push(
        h(
          'div',
          { key: 'overdue', className: 'wdt-rem-overdue' },
          h('div', { className: 'wdt-rem-overdue-head' }, h('span', { className: 'wdt-rem-overdue-title' }, tf(t, 'overdueTitle', { n: overdueList.length })), h('span', { className: 'wdt-rem-note' }, t('reminderOverdueHint'))),
          h(
            'div',
            { className: 'wdt-rem-list' },
            overdueList.map((it) =>
              h(ReminderItemRow, {
                key: 'overdue-' + it.id,
                t,
                item: it,
                busy,
                showDate: true,
                onQuickUpdate,
                onNotice,
                onPostpone: overdueTarget && typeof onPostpone === 'function' ? (id) => onPostpone(id, overdueTarget) : null,
                postponeTitle: overdueTitle,
              }),
            ),
          ),
        ),
      )
    }
    if (isEvening && typeof onSaveSummary === 'function') {
      body.push(
        h(
          'div',
          { key: 'summary', className: 'wdt-rem-summary' },
          h(
            'div',
            { className: 'wdt-rem-summary-head' },
            h(Icon, { name: 'note', size: 13 }),
            h('span', { className: 'wdt-rem-summary-title' }, t('daySummaryLabel')),
            h('div', { className: 'wdt-spacer' }),
            summarySaved && !summaryDirty ? h('span', { className: 'wdt-rem-summary-saved' }, t('summarySaved')) : null,
          ),
          h('textarea', {
            className: 'wdt-summary-input wdt-rem-summary-input',
            rows: 3,
            value: summaryText,
            placeholder: t('daySummaryPlaceholder'),
            'aria-label': t('daySummaryAria'),
            disabled: busy,
            onChange: (e) => {
              setSummaryText(e.target.value)
              setSummarySaved(false)
            },
          }),
          h(
            'div',
            { className: 'wdt-rem-summary-actions' },
            h(
              'button',
              { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', disabled: busy || summaryDrafting, title: t('summaryDraftTitle'), onClick: generateSummaryDraft },
              summaryDrafting ? t('summaryDrafting') : t('summaryDraft'),
            ),
            h('button', { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: busy || summaryDrafting || !summaryDirty, onClick: saveSummary }, t('summarySaveBtn')),
          ),
        ),
      )
    }
    if (reminder.note) body.push(h('p', { key: 'note', className: 'wdt-rem-note' }, t('noteLabel') + '：' + reminder.note))
  }
  const foot = [
    h('button', { key: 'ack', type: 'button', className: 'wdt-btn wdt-btn-ghost', disabled: busy, onClick: safeAck }, t('reminderAck')),
  ]
  if (typeof onSilence === 'function') {
    foot.push(
      h('button', { key: 'mute', type: 'button', className: 'wdt-btn wdt-btn-ghost', disabled: busy, onClick: safeSilence }, t('reminderMuteToday')),
    )
  }
  if (typeof onSnooze === 'function') {
    foot.push(
      h(
        'div',
        { key: 'snooze', className: 'wdt-snooze' },
        h(
          'div',
          { className: 'wdt-snooze-chips' },
          SNOOZE_CHOICES.map((n) => h('button', { key: n, type: 'button', className: 'wdt-snooze-chip', disabled: busy, onClick: () => onSnooze(reminder.id, n) }, tf(t, 'reminderSnoozeMinutes', { n }))),
        ),
        h(
          'div',
          { className: 'wdt-snooze-custom' },
          h('input', {
            type: 'number',
            min: 1,
            max: 1440,
            step: 1,
            className: 'wdt-input',
            value: customMin,
            disabled: busy,
            'aria-label': t('reminderCustomMin'),
            title: t('reminderCustomMin'),
            onChange: (e) => setCustomMin(e.target.value),
          }),
          h(
            'button',
            { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', disabled: busy || !customValid, title: customValid ? '' : t('reminderCustomInvalid'), onClick: () => onSnooze(reminder.id, customValue) },
            t('reminderCustomApply'),
          ),
        ),
        customMin !== '' && !customValid ? h('span', { className: 'wdt-rem-note' }, t('reminderCustomInvalid')) : null,
      ),
    )
  }
  if (isWeekly) {
    foot.push(
      h(
        'button',
        { key: 'report', type: 'button', className: 'wdt-btn wdt-btn-primary', onClick: () => onOpenReport(reminder.id, reminder.weekStart) },
        h(Icon, { name: 'calendar', size: 14 }),
        h('span', null, t('reportBtn')),
      ),
    )
  } else {
    foot.push(
      h(
        'button',
        { key: 'go', type: 'button', className: 'wdt-btn wdt-btn-primary', onClick: safeGoToday },
        h(Icon, { name: 'chevron-right', size: 14 }),
        h('span', null, kind === 'evening' ? t('reminderLogProgress') : t('reminderGoToday')),
      ),
    )
  }
  return h(
    'div',
    {
      className: 'wdt-overlay',
      onMouseDown: (e) => {
        if (e.target === e.currentTarget && !busy) safeAck()
      },
    },
    h(
      'div',
      { className: 'wdt-modal wdt-reminder', role: 'dialog', 'aria-modal': 'true', 'aria-label': t(titleKey) },
      h(
        'div',
        { className: 'wdt-modal-head' },
        h('span', { className: 'wdt-modal-icon', 'data-kind': kind }, h(Icon, { name: iconName, size: 17 })),
        h(
          'div',
          { className: 'wdt-modal-title-wrap' },
          h('h2', { className: 'wdt-modal-title' }, t(titleKey)),
          h(
            'div',
            { className: 'wdt-modal-sub' },
            h(
              'span',
              null,
              isWeekly
                ? reminder.weekStart + ' ~ ' + reminder.weekEnd
                : (reminder.date || '') + ' ' + (reminder.date ? weekdayShort(t, reminder.date) : ''),
            ),
            late ? h('span', { className: 'wdt-late-tag' }, t('reminderLate')) : null,
          ),
        ),
        h(
          'button',
          { type: 'button', className: 'wdt-modal-close', title: t('reminderAck'), 'aria-label': t('reminderAck'), onClick: safeAck },
          h(Icon, { name: 'x', size: 15 }),
        ),
      ),
      h('div', { className: 'wdt-modal-body' }, body),
      h('div', { className: 'wdt-modal-foot' }, foot),
    ),
  )
}

export function ReminderHost({ t, onOpenPanel }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const mountedRef = useRef(true)
  const notifiedRef = useRef(new Set())
  const toastTimerRef = useRef(null)

  const flash = useCallback((text) => {
    setToast(text)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setToast(null)
    }, 5000)
  }, [])

  const load = useCallback(async () => {
    try {
      const body = await apiState()
      if (mountedRef.current) setData(body.data)
    } catch {
      /* keep the last snapshot; the next poll retries */
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    load()
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') load()
    }, 5000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      mountedRef.current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [load])

  const allPending = data && data.reminders && Array.isArray(data.reminders.pending) ? data.reminders.pending : EMPTY_ARR
  const nowMs = Date.now()
  const pending = allPending.filter((r) => !r.snoozedUntil || Date.parse(r.snoozedUntil) <= nowMs)
  const reminder = pending.length ? pending[pending.length - 1] : null

  // Best-effort system notifications for newly arrived reminders.
  useEffect(() => {
    for (const r of pending) {
      if (notifiedRef.current.has(r.id)) continue
      notifiedRef.current.add(r.id)
      try {
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') continue
        const title = r.kind === 'morning' ? t('reminderMorningTitle') : r.kind === 'evening' ? t('reminderEveningTitle') : t('reminderWeeklyTitle')
        const overdueCount = Array.isArray(r.overdue) ? r.overdue.length : 0
        const body =
          r.kind === 'weekly'
            ? `${r.weekStart} ~ ${r.weekEnd}`
            : `${r.date} · ${tf(t, 'reminderWeekStats', { total: r.stats ? r.stats.total : 0, done: r.stats ? r.stats.done : 0, progress: r.stats ? r.stats.progress : 0 })}` +
              (overdueCount ? ` · ${tf(t, 'overdueBanner', { n: overdueCount })}` : '')
        new Notification(title, { body, tag: r.key })
      } catch {
        /* notifications are best-effort */
      }
    }
  }, [pending, t])

  const runOp = useCallback(
    async (op, payload) => {
      setBusy(true)
      try {
        const body = await apiOp(op, payload)
        if (mountedRef.current) setData(body.data)
        if (op === 'update') flash(t('updated'))
        return true
      } catch (e) {
        if (mountedRef.current) flash((e && e.message) || String(e))
        return false
      } finally {
        if (mountedRef.current) setBusy(false)
      }
    },
    [flash, t],
  )

  const openPanel = useCallback(() => {
    try {
      if (typeof onOpenPanel === 'function') onOpenPanel()
    } catch {
      /* panel switch is best-effort */
    }
  }, [onOpenPanel])

  const ack = useCallback((id) => runOp('ackReminder', { id }), [runOp])
  const snooze = useCallback(
    async (id, minutes) => {
      const ok = await runOp('snoozeReminder', { id, minutes })
      if (ok) {
        const mins = Number(minutes) || 10
        const due = new Date(Date.now() + mins * 60000)
        const time = String(due.getHours()).padStart(2, '0') + ':' + String(due.getMinutes()).padStart(2, '0')
        notifiedRef.current.delete(id)
        flash(tf(t, 'reminderSnoozed', { time }))
      }
    },
    [runOp, flash, t],
  )
  const silence = useCallback(
    async (id) => {
      const ok = await runOp('silenceReminder', { id })
      if (ok) flash(t('reminderMuted'))
    },
    [runOp, flash, t],
  )
  const goToday = useCallback(
    async (id) => {
      openPanel()
      return runOp('ackReminder', { id })
    },
    [openPanel, runOp],
  )
  const openReport = useCallback(
    async (id, weekStart) => {
      openPanel()
      requestOpenReport(weekStart)
      return runOp('ackReminder', { id })
    },
    [openPanel, runOp],
  )
  const quickUpdate = useCallback((id, patch) => runOp('update', { id, patch }), [runOp])
  const saveSummary = useCallback((date, text) => runOp('setSummary', { date, summary: text }), [runOp])
  const saveReport = useCallback(
    async (weekStart, content) => {
      setBusy(true)
      try {
        const body = await apiOp('reportEdit', { week: weekStart, content })
        if (mountedRef.current) setData(body.data)
        flash(t('reportEdited'))
        return true
      } catch (e) {
        if (mountedRef.current) flash((e && e.message) || String(e))
        return false
      } finally {
        if (mountedRef.current) setBusy(false)
      }
    },
    [flash, t],
  )
  const regenerateReport = useCallback(
    async (weekStart) => {
      setBusy(true)
      try {
        const body = await apiOp('report', { week: weekStart, generate: true })
        if (mountedRef.current) setData(body.data)
        flash(t('reportGenerated'))
        return true
      } catch (e) {
        if (mountedRef.current) flash((e && e.message) || String(e))
        return false
      } finally {
        if (mountedRef.current) setBusy(false)
      }
    },
    [flash, t],
  )
  const draftSummary = useCallback(async (date) => {
    try {
      const body = await apiOp('summaryDraft', { date })
      const result = (body && body.result) || {}
      if (result.warning) flash(result.warning)
      return result.text || ''
    } catch (e) {
      flash((e && e.message) || String(e))
      return ''
    }
  }, [flash])
  const postpone = useCallback(
    async (id, toDate) => {
      setBusy(true)
      try {
        const body = await apiOp('carryOver', { toDate, ids: [id] })
        if (mountedRef.current) setData(body.data)
        const result = (body && body.result) || {}
        const moved = Array.isArray(result.moved) ? result.moved.length : 0
        if (!moved) {
          const skipped = Array.isArray(result.skipped) ? result.skipped[0] : null
          flash(skipped && skipped.reason === 'duplicate' ? t('reminderPostponeDuplicate') : t('reminderPostponeFailed'))
          return false
        }
        flash(tf(t, 'reminderPostponed', { date: toDate.slice(5) }))
        return true
      } catch (e) {
        if (mountedRef.current) flash((e && e.message) || String(e))
        return false
      } finally {
        if (mountedRef.current) setBusy(false)
      }
    },
    [flash, t],
  )

  if (!reminder && !toast) return null
  const allItems = data && Array.isArray(data.items) ? data.items : EMPTY_ARR
  const sortMode = data && data.settings && data.settings.sortMode === 'manual' ? 'manual' : 'auto'
  const liveItems = reminder && reminder.kind !== 'weekly' ? allItems.filter((it) => it.date === reminder.date) : EMPTY_ARR
  const liveOverdue =
    reminder && reminder.kind !== 'weekly' ? sortForDisplay(allItems.filter((it) => it.date < reminder.date && it.status !== 'done'), true, sortMode) : EMPTY_ARR
  const liveItemsOrNull = data && Array.isArray(data.items) ? liveItems : null
  const liveOverdueOrNull = data && Array.isArray(data.items) ? liveOverdue : null
  const report = reminder && reminder.kind === 'weekly' && data && data.reports ? data.reports[reminder.weekStart] : null
  const savedSummaries = data && data.summaries && typeof data.summaries === 'object' ? data.summaries : {}
  const summaryValue = reminder
    ? reminder.kind === 'evening'
      ? savedSummaries[reminder.date] !== undefined
        ? savedSummaries[reminder.date]
        : reminder.summary || ''
      : ''
    : ''

  return h(
    React.Fragment,
    null,
    reminder
      ? h(ReminderDialog, {
          key: reminder.id,
          t,
          reminder,
          items: liveItemsOrNull,
          overdue: liveOverdueOrNull,
          report,
          summary: summaryValue,
          sortMode,
          busy,
          onAck: ack,
          onGoToday: goToday,
          onOpenReport: openReport,
          onQuickUpdate: quickUpdate,
          onNotice: flash,
          onPostpone: postpone,
          onSnooze: snooze,
          onSilence: silence,
          onSaveSummary: (text) => saveSummary(reminder.date, text),
          onDraftSummary: draftSummary,
          onSaveReport: saveReport,
          onRegenerateReport: regenerateReport,
        })
      : null,
    toast ? h('div', { className: 'wdt-global-toast', role: 'alert' }, toast) : null,
  )
}
