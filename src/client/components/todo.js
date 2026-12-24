import { tf } from '../i18n.js'
import { weekdayShort, fmtTime, isBugItem, todayStr } from '../utils.js'
import { hhmmOf } from '../../../lib/journal.js'
import { Icon } from '../icons.js'
import { ProgressSlider, TodoEditForm } from './forms.js'
import { h, useState, useEffect, useRef } from '../react.js'

export function TodoCard({
  t,
  item,
  projects,
  busy,
  editing,
  showDate,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onToggleDone,
  onProgress,
  onTogglePin,
  draggable,
  dragging,
  dragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onKeyMove,
}) {
  const [confirming, setConfirming] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  useEffect(() => {
    if (!editing) setConfirming(false)
  }, [editing])

  if (editing) {
    return h(
      'article',
      { className: 'wdt-card wdt-card-editing', 'data-status': item.status },
      h('div', { className: 'wdt-card-body' }, h(TodoEditForm, { t, item, projects, busy, onSave: (patch) => onSaveEdit(item, patch), onCancel: onCancelEdit })),
    )
  }

  const done = item.status === 'done'
  const statusKey = done ? 'statusDone' : item.status === 'doing' ? 'statusDoing' : 'statusTodo'
  const prioKey = item.priority === 'high' ? 'priorityHigh' : item.priority === 'low' ? 'priorityLow' : 'priorityMedium'
  const history = Array.isArray(item.history) ? item.history : []
  const links = Array.isArray(item.links) ? item.links : []
  const tags = Array.isArray(item.tags) ? item.tags : []
  const bug = isBugItem(item)
  const fixDue = typeof item.fixDue === 'string' ? item.fixDue.trim() : ''
  const fixOverdue = !!fixDue && !done && fixDue < todayStr()
  const fixNodes = Array.isArray(item.fixNodes) ? item.fixNodes.filter((n) => n && typeof n.text === 'string' && n.text.trim()) : []
  const statusLabel = (s) => t(s === 'done' ? 'statusDone' : s === 'doing' ? 'statusDoing' : 'statusTodo')

  const metaChips = []
  if (showDate) {
    metaChips.push(
      h('span', { key: 'date', className: 'wdt-chip-meta wdt-branch', title: item.date }, h(Icon, { name: 'calendar', size: 12 }), h('span', null, `${item.date} ${weekdayShort(t, item.date)}`)),
    )
  }
  if (item.project) {
    metaChips.push(
      h('span', { key: 'project', className: 'wdt-chip-meta', title: `${t('fieldProject')}: ${item.project}` }, h(Icon, { name: 'folder', size: 12 }), h('span', null, item.project)),
    )
  }
  if (item.branch) {
    metaChips.push(
      h('span', { key: 'branch', className: 'wdt-chip-meta wdt-branch', title: `${t('fieldBranch')}: ${item.branch}` }, h(Icon, { name: 'git-branch', size: 12 }), h('span', null, item.branch)),
    )
  }
  if (item.carriedFrom) {
    metaChips.push(
      h(
        'span',
        { key: 'carried', className: 'wdt-chip-meta', title: tf(t, 'carriedFrom', { date: item.carriedFrom }) },
        h(Icon, { name: 'calendar', size: 12 }),
        h('span', null, tf(t, 'carriedFrom', { date: item.carriedFrom })),
      ),
    )
  }
  for (const tag of tags) {
    if (String(tag).trim().toLowerCase() === 'bug') continue
    metaChips.push(
      h('span', { key: 'tag:' + tag, className: 'wdt-chip-meta wdt-tag', title: '#' + tag }, h('span', null, '#' + tag)),
    )
  }

  const linksRow = links.length
    ? h(
        'div',
        { className: 'wdt-links', 'aria-label': t('linksAria') },
        links.map((l, i) => {
          const safe = /^(https?:|mailto:)/i.test(String(l.url || ''))
          const inner = [
            h(Icon, { key: 'i', name: 'link', size: 12 }),
            h('span', { key: 'l', className: 'wdt-link-label' }, l.label || l.url),
            safe ? h(Icon, { key: 'e', name: 'external', size: 11 }) : null,
          ]
          return safe
            ? h('a', { key: i, className: 'wdt-link', href: l.url, target: '_blank', rel: 'noopener noreferrer', title: l.url }, inner)
            : h('span', { key: i, className: 'wdt-link wdt-link-plain', title: l.url }, inner)
        }),
      )
    : null

  const historyBlock = showHistory
    ? history.length
      ? h(
          'ol',
          { className: 'wdt-history' },
          [...history].reverse().map((entry, i) =>
            h(
              'li',
              { key: (entry.at || '') + ':' + i, className: 'wdt-history-item' },
              h('span', { className: 'wdt-history-dot', 'data-status': entry.status }),
              h('span', { className: 'wdt-history-time' }, fmtTime(entry.at)),
              h('span', { className: 'wdt-history-prog' }, `${statusLabel(entry.status)} ${entry.progress}%`),
              entry.note ? h('span', { className: 'wdt-history-note' }, entry.note) : null,
            ),
          ),
        )
      : h('p', { className: 'wdt-history-empty' }, t('historyEmpty'))
    : null

  return h(
    'article',
    {
      className: 'wdt-card' + (done ? ' is-done' : '') + (item.pinned === true ? ' is-pinned' : '') + (dragging ? ' is-dragging' : '') + (dragOver ? ' is-drag-over' : ''),
      'data-status': item.status,
      'data-pinned': item.pinned === true ? 'true' : 'false',
      'data-id': item.id,
      onDragOver: draggable ? (e) => onDragOver(e, item) : undefined,
      onDrop: draggable ? (e) => onDrop(e, item) : undefined,
    },
    h(
      'button',
      {
        type: 'button',
        className: 'wdt-check',
        'data-status': item.status,
        disabled: !!busy,
        onClick: () => onToggleDone(item),
        title: done ? t('reopen') : t('markDone'),
        'aria-label': done ? t('reopen') : t('markDone'),
        'aria-pressed': done,
      },
      h(Icon, { name: 'check', size: 14 }),
    ),
    h(
      'div',
      { className: 'wdt-card-body' },
      h(
        'div',
        { className: 'wdt-card-head' },
        h('h3', { className: 'wdt-card-title' }, item.title),
        h(
          'div',
          { className: 'wdt-card-actions' },
          draggable
            ? h(
                'span',
                {
                  className: 'wdt-drag-handle',
                  draggable: true,
                  role: 'button',
                  tabIndex: 0,
                  title: t('dragHint'),
                  'aria-label': t('dragHint'),
                  onDragStart: (e) => onDragStart(e, item),
                  onDragEnd: () => onDragEnd(),
                  onKeyDown: (e) => {
                    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                      e.preventDefault()
                      onKeyMove(item, e.key === 'ArrowUp' ? -1 : 1)
                    }
                  },
                },
                h(Icon, { name: 'grip', size: 15 }),
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'wdt-icon-btn wdt-pin-btn' + (item.pinned === true ? ' is-active' : ''),
              onClick: () => onTogglePin(item),
              disabled: !!busy,
              title: item.pinned === true ? t('unpin') : t('pin'),
              'aria-label': item.pinned === true ? t('unpin') : t('pin'),
              'aria-pressed': item.pinned === true,
            },
            h(Icon, { name: 'pin', size: 15 }),
          ),
          h(
            'button',
            { type: 'button', className: 'wdt-icon-btn', onClick: () => onStartEdit(item.id), disabled: !!busy, title: t('edit'), 'aria-label': t('edit') },
            h(Icon, { name: 'edit', size: 15 }),
          ),
          h(
            'button',
            { type: 'button', className: 'wdt-icon-btn wdt-danger', onClick: () => setConfirming(true), disabled: !!busy, title: t('delete'), 'aria-label': t('delete') },
            h(Icon, { name: 'trash', size: 15 }),
          ),
        ),
      ),
      h(
        'div',
        { className: 'wdt-badges' },
        h('span', { className: 'wdt-badge wdt-status-' + item.status }, t(statusKey)),
        bug ? h('span', { className: 'wdt-badge wdt-bug-badge', title: t('bugBadgeTitle') }, t('bugBadge')) : null,
        h('span', { className: 'wdt-badge wdt-priority-' + item.priority, title: t('priorityLabel') }, t(prioKey)),
        item.pinned === true ? h('span', { className: 'wdt-badge wdt-pinned-badge', title: t('pinnedBadge') }, h(Icon, { name: 'pin', size: 11 }), h('span', null, t('pinnedBadge'))) : null,
        metaChips,
      ),
      item.detail ? h('p', { className: 'wdt-card-detail' }, item.detail) : null,
      fixNodes.length
        ? h(
            'div',
            { className: 'wdt-fix-row wdt-fix-nodes-row' },
            h('span', { className: 'wdt-fix-label' }, t('fixNodesLabel')),
            h(
              'ol',
              { className: 'wdt-fix-nodes' },
              fixNodes.map((node, i) =>
                h(
                  'li',
                  { key: node.id || i, className: 'wdt-fix-node' },
                  h('span', { className: 'wdt-fix-node-time' }, node.at ? fmtTime(node.at) : ''),
                  h('span', { className: 'wdt-fix-node-text' }, node.text),
                ),
              ),
            ),
          )
        : null,
      fixDue
        ? h(
            'div',
            { className: 'wdt-fix-row wdt-fix-due-row' + (fixOverdue ? ' is-overdue' : '') },
            h(Icon, { name: 'calendar', size: 12 }),
            h('span', { className: 'wdt-fix-label' }, bug ? t('fixDueLabel') : t('planDueLabel')),
            h('span', { className: 'wdt-fix-due' }, fixDue),
            fixOverdue ? h('span', { className: 'wdt-badge wdt-overdue-badge' }, t('fixOverdue')) : null,
          )
        : null,
      h(
        'div',
        { className: 'wdt-progress-row' },
        h(ProgressSlider, { value: typeof item.progress === 'number' ? item.progress : 0, disabled: busy, label: t('fieldProgress') + ' ' + item.title, onCommit: (v) => onProgress(item, v) }),
        h('span', { className: 'wdt-progress-value' }, (typeof item.progress === 'number' ? item.progress : 0) + '%'),
      ),
      linksRow,
      h(
        'div',
        { className: 'wdt-card-foot' },
        h(
          'button',
          { type: 'button', className: 'wdt-history-toggle', 'aria-expanded': showHistory, onClick: () => setShowHistory((v) => !v) },
          h(Icon, { name: 'chevron-right', size: 12 }),
          tf(t, 'historyToggle', { n: history.length }),
        ),
        h(
          'span',
          { className: 'wdt-timestamps' },
          done && item.completedAt ? tf(t, 'completedAt', { t: fmtTime(item.completedAt) }) : tf(t, 'updatedAt', { t: fmtTime(item.updatedAt || item.createdAt) }),
        ),
      ),
      historyBlock,
      confirming
        ? h(
            'div',
            { className: 'wdt-confirm', role: 'alertdialog', 'aria-label': t('confirmDelete') },
            h('span', { className: 'wdt-confirm-text' }, t('confirmDelete')),
            h('button', { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', onClick: () => setConfirming(false) }, t('cancel')),
            h(
              'button',
              {
                type: 'button',
                className: 'wdt-btn wdt-btn-danger wdt-btn-sm',
                disabled: !!busy,
                onClick: () => {
                  setConfirming(false)
                  onDelete(item)
                },
              },
              t('confirm'),
            ),
          )
        : null,
    ),
  )
}

export function StatsRow({ t, stats }) {
  return h(
    'div',
    { className: 'wdt-stats' },
    h(
      'div',
      { className: 'wdt-stat' },
      h('span', { className: 'wdt-stat-label' }, t('statTotal')),
      h('span', { className: 'wdt-stat-value' }, String(stats.total), stats.todo > 0 ? h('small', null, tf(t, 'statTodoSub', { n: stats.todo })) : null),
    ),
    h(
      'div',
      { className: 'wdt-stat wdt-stat-done' },
      h('span', { className: 'wdt-stat-label' }, t('statDone')),
      h('span', { className: 'wdt-stat-value' }, String(stats.done)),
    ),
    h(
      'div',
      { className: 'wdt-stat wdt-stat-doing' },
      h('span', { className: 'wdt-stat-label' }, t('statDoing')),
      h('span', { className: 'wdt-stat-value' }, String(stats.doing)),
    ),
    h(
      'div',
      { className: 'wdt-stat' },
      h('span', { className: 'wdt-stat-label' }, t('statAvg')),
      h('span', { className: 'wdt-stat-value' }, String(stats.progress) + '%'),
      h('div', { className: 'wdt-stat-bar' }, h('span', { style: { width: stats.progress + '%' } })),
    ),
  )
}

export function NoteBox({ t, date, value, onSave }) {
  const [draft, setDraft] = useState(value || '')
  const ref = useRef(null)
  const cancelRef = useRef(false)
  useEffect(() => {
    setDraft(value || '')
  }, [date, value])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.max(20, el.scrollHeight) + 'px'
  }, [draft, date])
  const commit = () => {
    if (cancelRef.current) {
      cancelRef.current = false
      return
    }
    const v = draft.trim()
    if (v !== String(value || '').trim()) onSave(v)
  }
  return h(
    'div',
    { className: 'wdt-note' },
    h('div', { className: 'wdt-note-head' }, h(Icon, { name: 'note', size: 13 }), h('span', null, t('noteLabel'))),
    h('textarea', {
      ref,
      className: 'wdt-note-input',
      value: draft,
      rows: 1,
      placeholder: t('notePlaceholder'),
      'aria-label': t('noteAria'),
      onChange: (e) => setDraft(e.target.value),
      onBlur: commit,
      onKeyDown: (e) => {
        if (e.key === 'Escape') {
          cancelRef.current = true
          setDraft(value || '')
          e.currentTarget.blur()
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
      },
    }),
  )
}

export function DaySummaryBox({ t, date, value, traceCount, busy, onSave, onDraft }) {
  const [draft, setDraft] = useState(value || '')
  const [saved, setSaved] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const ref = useRef(null)
  const dirtyRef = useRef(false)
  const cancelRef = useRef(false)
  useEffect(() => {
    setDraft(value || '')
    dirtyRef.current = false
  }, [date, value])
  useEffect(() => {
    setSaved(false)
  }, [date])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.max(56, el.scrollHeight) + 'px'
  }, [draft, date])
  const saveNow = () => {
    const v = draft.trim()
    if (v === String(value || '').trim()) {
      dirtyRef.current = false
      setSaved(true)
      return
    }
    Promise.resolve(onSave(v)).then((ok) => {
      if (ok !== false) {
        dirtyRef.current = false
        setSaved(true)
      }
    })
  }
  const commit = () => {
    if (cancelRef.current) {
      cancelRef.current = false
      return
    }
    if (!dirtyRef.current) return
    saveNow()
  }
  const generate = async () => {
    if (drafting || busy) return
    setDrafting(true)
    try {
      const text = await onDraft(date)
      if (typeof text === 'string' && text) {
        setDraft(text)
        dirtyRef.current = true
        setSaved(false)
      }
    } finally {
      setDrafting(false)
    }
  }
  return h(
    'div',
    { className: 'wdt-summary' },
    h(
      'div',
      { className: 'wdt-summary-head' },
      h(Icon, { name: 'note', size: 13 }),
      h('span', { className: 'wdt-summary-title' }, t('daySummaryLabel')),
      traceCount ? h('span', { className: 'wdt-summary-meta' }, tf(t, 'traceCountBadge', { n: traceCount })) : null,
      saved ? h('span', { className: 'wdt-summary-saved' }, t('summarySaved')) : null,
      h('span', { className: 'wdt-summary-spacer' }),
      h(
        'button',
        { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', disabled: !!busy || drafting, onClick: generate },
        drafting ? t('summaryDrafting') : t('summaryDraft'),
      ),
      h('button', { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: !!busy || drafting, onClick: saveNow }, t('summarySaveBtn')),
    ),
    h('textarea', {
      ref,
      className: 'wdt-summary-input',
      value: draft,
      rows: 2,
      placeholder: t('daySummaryPlaceholder'),
      'aria-label': t('daySummaryAria'),
      onChange: (e) => {
        setDraft(e.target.value)
        dirtyRef.current = true
        setSaved(false)
      },
      onBlur: commit,
      onKeyDown: (e) => {
        if (e.key === 'Escape') {
          cancelRef.current = true
          setDraft(value || '')
          setSaved(false)
          e.currentTarget.blur()
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
      },
    }),
  )
}

function traceBody(t, e) {
  if (e.kind === 'fix') return tf(t, 'traceFix', { title: e.title, text: e.text || '' })
  const status = t(e.status === 'done' ? 'statusDone' : e.status === 'doing' ? 'statusDoing' : 'statusTodo')
  const delta = e.prevProgress !== null && e.prevProgress !== undefined && e.prevProgress !== e.progress ? `${e.prevProgress}%→${e.progress}%` : `${e.progress}%`
  return tf(t, 'traceItem', { title: e.title, status, delta, note: e.note ? ` — ${e.note}` : '' })
}

export function DayTrace({ t, events }) {
  const list = Array.isArray(events) ? events : []
  return h(
    'section',
    { className: 'wdt-trace' + (list.length ? '' : ' wdt-trace-empty') },
    h(
      'div',
      { className: 'wdt-trace-head' },
      h(Icon, { name: 'clock', size: 13 }),
      h('span', { className: 'wdt-trace-title' }, t('traceTitle')),
      list.length ? h('span', { className: 'wdt-trace-count' }, tf(t, 'traceCountBadge', { n: list.length })) : null,
    ),
    list.length
      ? h(
          'ol',
          { className: 'wdt-trace-list' },
          list.map((e, i) =>
            h(
              'li',
              { key: (e.at || '') + ':' + (e.kind || '') + ':' + (e.itemId || '') + ':' + i, className: 'wdt-trace-item', 'data-kind': e.kind || 'item' },
              h('span', { className: 'wdt-trace-time' }, hhmmOf(e.at)),
              h('span', { className: 'wdt-trace-dot', 'data-status': e.status }),
              h('span', { className: 'wdt-trace-text' }, traceBody(t, e)),
            ),
          ),
        )
      : h('p', { className: 'wdt-trace-empty-text' }, t('traceEmpty')),
  )
}

// -----------------------------------------------------------------------
// Main panel
// -----------------------------------------------------------------------
// -----------------------------------------------------------------------
// Reminder / settings / weekly report dialogs
// -----------------------------------------------------------------------
export function ReminderItemRow({ t, item, busy, onQuickUpdate, onPostpone, postponeTitle, showDate, onNotice }) {
  const [progress, setProgress] = useState(item.progress)
  const [note, setNote] = useState('')
  useEffect(() => {
    setProgress(item.progress)
  }, [item.progress])
  const done = item.status === 'done'
  const statusKey = done ? 'statusDone' : item.status === 'doing' ? 'statusDoing' : 'statusTodo'
  const submit = () => {
    const patch = {}
    const value = Number(progress)
    if (value !== item.progress) patch.progress = value
    const n = note.trim()
    if (n) patch.note = n
    if (!Object.keys(patch).length) {
      if (typeof onNotice === 'function') onNotice(t('quickNoChange'))
      return
    }
    onQuickUpdate(item.id, patch).then((ok) => {
      if (ok) setNote('')
    })
  }
  return h(
    'div',
    { className: 'wdt-rem-item' },
    h(
      'div',
      { className: 'wdt-rem-item-top' },
      showDate && item.date
        ? h('span', { className: 'wdt-rem-item-date', title: item.date }, h(Icon, { name: 'calendar', size: 11 }), h('span', null, `${item.date} ${weekdayShort(t, item.date)}`))
        : null,
      h('span', { className: 'wdt-rem-item-title' }, item.title),
      h('span', { className: 'wdt-badge wdt-status-' + item.status }, t(statusKey)),
    ),
    done
      ? h('span', { className: 'wdt-rem-note' }, '✓ ' + t('statusDone') + ' · ' + item.progress + '%')
      : h(
          'div',
          { className: 'wdt-rem-quick' },
          h('span', { className: 'wdt-rem-note' }, t('quickProgress')),
          h('input', {
            type: 'range',
            className: 'wdt-range',
            min: 0,
            max: 100,
            step: 5,
            value: progress,
            disabled: busy,
            'aria-label': t('quickProgress') + ' ' + item.title,
            onChange: (e) => setProgress(Number(e.target.value)),
          }),
          h('span', { className: 'wdt-rem-quick-val' }, progress + '%'),
          h('input', {
            type: 'text',
            className: 'wdt-input',
            value: note,
            placeholder: t('quickNotePlaceholder'),
            disabled: busy,
            onChange: (e) => setNote(e.target.value),
            onKeyDown: (e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submit()
              }
            },
          }),
          h('button', { type: 'button', className: 'wdt-btn wdt-btn-soft wdt-btn-sm', disabled: busy, onClick: submit }, t('quickSave')),
          h('button', { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', disabled: busy, onClick: () => onQuickUpdate(item.id, { status: 'done' }) }, t('quickDone')),
          typeof onPostpone === 'function'
            ? h('button', { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', disabled: busy, title: postponeTitle || '', onClick: () => onPostpone(item.id) }, t('quickPostpone'))
            : null,
        ),
  )
}
