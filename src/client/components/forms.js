import {
  weekdayShort,
  parseTags,
  parseLinks,
  linksToText,
  clampProgress,
  statusForProgress,
  isBugItem,
  findBugLink,
  withBugTag,
  withoutBugTag,
  mergeBugLink,
} from '../utils.js'
import { Icon } from '../icons.js'
import { h, useState, useEffect, useRef } from '../react.js'

// "Todo / Bug" switch: Bug mode is a collapsed quick-record form (summary title + link only).
function ModeTabs({ t, bugMode, onChange, disabled }) {
  return h(
    'div',
    { className: 'wdt-mode-tabs', role: 'group', 'aria-label': t('modeLabel') },
    h(
      'button',
      {
        type: 'button',
        className: 'wdt-mode-tab' + (bugMode ? '' : ' is-active'),
        'aria-pressed': !bugMode,
        disabled: !!disabled,
        onClick: () => onChange(false),
      },
      t('modeTodo'),
    ),
    h(
      'button',
      {
        type: 'button',
        className: 'wdt-mode-tab wdt-mode-bug' + (bugMode ? ' is-active' : ''),
        'aria-pressed': bugMode,
        disabled: !!disabled,
        onClick: () => onChange(true),
      },
      t('modeBug'),
    ),
  )
}

export function ProgressSlider({ value, disabled, label, onCommit }) {
  const [draft, setDraft] = useState(value)
  const draggingRef = useRef(false)
  const draftRef = useRef(value)
  draftRef.current = draft
  useEffect(() => {
    if (!draggingRef.current) {
      setDraft(value)
      draftRef.current = value
    }
  }, [value])
  const commit = () => {
    if (!draggingRef.current) return
    draggingRef.current = false
    const v = draftRef.current
    if (v !== value) onCommit(v)
  }
  const cancel = () => {
    draggingRef.current = false
    setDraft(value)
    draftRef.current = value
  }
  return h('input', {
    type: 'range',
    min: 0,
    max: 100,
    step: 5,
    value: draft,
    disabled: !!disabled,
    className: 'wdt-range',
    'aria-label': label,
    'aria-valuetext': draft + '%',
    onChange: (e) => {
      draggingRef.current = true
      const v = Number(e.target.value)
      draftRef.current = v
      setDraft(v)
    },
    onPointerUp: commit,
    onPointerCancel: cancel,
    onKeyUp: (e) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) commit()
    },
    onBlur: commit,
  })
}

export function StatusSelect({ t, value, onChange, disabled }) {
  return h(
    'select',
    { className: 'wdt-select', value, disabled: !!disabled, onChange: (e) => onChange(e.target.value) },
    h('option', { value: 'todo' }, t('statusTodo')),
    h('option', { value: 'doing' }, t('statusDoing')),
    h('option', { value: 'done' }, t('statusDone')),
  )
}

export function PrioritySelect({ t, value, onChange, disabled }) {
  return h(
    'select',
    { className: 'wdt-select', value, disabled: !!disabled, onChange: (e) => onChange(e.target.value) },
    h('option', { value: 'high' }, t('priorityHigh')),
    h('option', { value: 'medium' }, t('priorityMedium')),
    h('option', { value: 'low' }, t('priorityLow')),
  )
}

// Project combobox: choose from the projects already used by todos, while still
// allowing a brand-new project name to be typed in directly.
export function ProjectPicker({ t, value, projects, onChange, disabled, placeholder }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const rootRef = useRef(null)
  const list = Array.isArray(projects) ? projects : []
  const current = typeof value === 'string' ? value.trim() : ''
  const options = [{ value: '', label: t('projectNone') }].concat(list.map((p) => ({ value: p, label: p })))
  useEffect(() => {
    if (!open) return undefined
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [open])
  const close = () => {
    setOpen(false)
    setActive(-1)
  }
  const pick = (v) => {
    onChange(v)
    close()
  }
  const openList = () => {
    if (disabled || open) return
    setOpen(true)
    setActive(-1)
  }
  return h(
    'div',
    { className: 'wdt-combo' + (open ? ' is-open' : ''), ref: rootRef },
    h(
      'div',
      { className: 'wdt-combo-control' },
      h('input', {
        className: 'wdt-input wdt-combo-input',
        value: value || '',
        placeholder,
        disabled: !!disabled,
        role: 'combobox',
        'aria-label': t('fieldProject'),
        'aria-expanded': open,
        'aria-autocomplete': 'list',
        autoComplete: 'off',
        onChange: (e) => {
          onChange(e.target.value)
          openList()
        },
        onClick: openList,
        onKeyDown: (e) => {
          if (e.key === 'Escape') {
            if (open) {
              e.stopPropagation()
              close()
            }
            return
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!open) {
              setOpen(true)
              setActive(-1)
              return
            }
            const step = e.key === 'ArrowDown' ? 1 : -1
            setActive((prev) => {
              const n = options.length
              if (prev < 0) return step > 0 ? 0 : n - 1
              return (prev + step + n) % n
            })
          } else if (e.key === 'Enter' && open && active >= 0 && options[active]) {
            e.preventDefault()
            pick(options[active].value)
          }
        },
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'wdt-combo-toggle',
          tabIndex: -1,
          disabled: !!disabled,
          'aria-label': t('projectPick'),
          title: t('projectPick'),
          onMouseDown: (e) => e.preventDefault(),
          onClick: () => {
            if (open) close()
            else openList()
          },
        },
        h(Icon, { name: 'chevron-down', size: 12 }),
      ),
    ),
    open
      ? h(
          'div',
          { className: 'wdt-combo-menu', role: 'listbox', 'aria-label': t('fieldProject') },
          options.map((o, i) =>
            h(
              'button',
              {
                key: o.value === '' ? '__none' : 'p:' + o.value,
                type: 'button',
                role: 'option',
                'aria-selected': current === o.value,
                className: 'wdt-combo-option' + (current === o.value ? ' is-selected' : '') + (active === i ? ' is-active' : '') + (o.value === '' ? ' is-empty' : ''),
                title: o.label,
                onMouseEnter: () => setActive(i),
                onMouseDown: (e) => e.preventDefault(),
                onClick: () => pick(o.value),
              },
              o.label,
            ),
          ),
        )
      : null,
  )
}

export function TodoEditForm({ t, item, projects, busy, onSave, onCancel }) {
  const [title, setTitle] = useState(item.title || '')
  const [detail, setDetail] = useState(item.detail || '')
  const [status, setStatus] = useState(item.status || 'todo')
  const [progress, setProgress] = useState(typeof item.progress === 'number' ? item.progress : 0)
  const [priority, setPriority] = useState(item.priority || 'medium')
  const [project, setProject] = useState(item.project || '')
  const [branch, setBranch] = useState(item.branch || '')
  const [tagsText, setTagsText] = useState(Array.isArray(item.tags) ? item.tags.join(', ') : '')
  const [linksText, setLinksText] = useState(linksToText(item.links))
  const [bugMode, setBugMode] = useState(isBugItem(item))
  const [bugUrl, setBugUrl] = useState(() => {
    const link = findBugLink(item.links)
    return link ? link.url : ''
  })
  const [fixStrategy, setFixStrategy] = useState(item.fixStrategy || '')
  const [fixDue, setFixDue] = useState(item.fixDue || '')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  const onModeChange = (on) => {
    setBugMode(on)
    if (on) {
      setTagsText((prev) => withBugTag(parseTags(prev)).join(', '))
      if (!bugUrl) {
        const link = findBugLink(parseLinks(linksText))
        if (link) setBugUrl(link.url)
      }
    } else {
      setTagsText((prev) => withoutBugTag(parseTags(prev)).join(', '))
    }
  }
  const onStatusChange = (s) => {
    setStatus(s)
    if (s === 'done') setProgress(100)
    else if (s === 'todo') setProgress(0)
    else setProgress((p) => (p >= 100 || p <= 0 ? 50 : p))
  }
  const onProgressChange = (raw) => {
    const n = clampProgress(raw)
    setProgress(n)
    setStatus(statusForProgress(n))
  }
  const submit = async (e) => {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError(t('requiredTitle'))
      return
    }
    setError('')
    const patch = bugMode
      ? {
          title: cleanTitle,
          project: project.trim(),
          setLinks: mergeBugLink(parseLinks(linksText), bugUrl, t('bugLinkLabel')),
          setTags: withBugTag(parseTags(tagsText)),
          fixStrategy: fixStrategy.trim(),
          fixDue: fixDue.trim(),
        }
      : {
          title: cleanTitle,
          detail: detail.trim(),
          status,
          progress,
          priority,
          project: project.trim(),
          branch: branch.trim(),
          setLinks: parseLinks(linksText),
          setTags: parseTags(tagsText),
          fixStrategy: '',
          fixDue: fixDue.trim(),
        }
    if (note.trim()) patch.note = note.trim()
    await onSave(patch)
  }
  const noteField = h(
    'label',
    { key: 'note', className: 'wdt-field' },
    h('span', { className: 'wdt-field-label' }, t('fieldNote')),
    h('input', { className: 'wdt-input', value: note, placeholder: t('notePlaceholder2'), onChange: (e) => setNote(e.target.value) }),
  )
  const projectField = (key) =>
    h(
      'div',
      { key, className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldProject')),
      h(ProjectPicker, { t, value: project, projects, onChange: setProject, disabled: busy, placeholder: t('projectPlaceholder') }),
    )
  const bugFields = [
    projectField('bug-project'),
    h(
      'label',
      { key: 'bug-link', className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldBugLink')),
      h('input', {
        className: 'wdt-input',
        value: bugUrl,
        placeholder: t('bugLinkPlaceholder'),
        disabled: !!busy,
        onChange: (e) => setBugUrl(e.target.value),
      }),
    ),
    h(
      'label',
      { key: 'bug-strategy', className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldFixStrategy')),
      h('textarea', {
        className: 'wdt-textarea',
        rows: 2,
        value: fixStrategy,
        placeholder: t('fixStrategyPlaceholder'),
        disabled: !!busy,
        onChange: (e) => setFixStrategy(e.target.value),
      }),
    ),
    h(
      'label',
      { key: 'bug-due', className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldFixDue')),
      h('input', {
        className: 'wdt-input',
        type: 'date',
        value: fixDue,
        disabled: !!busy,
        onChange: (e) => setFixDue(e.target.value),
      }),
    ),
  ]
  const fullFields = [
    h(
      'div',
      { key: 'grid', className: 'wdt-form-grid' },
      projectField('project'),
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldStatus')), h(StatusSelect, { t, value: status, onChange: onStatusChange, disabled: busy })),
      h(
        'label',
        { className: 'wdt-field' },
        h('span', { className: 'wdt-field-label' }, t('fieldProgress')),
        h('input', { className: 'wdt-input', type: 'number', min: 0, max: 100, step: 5, value: progress, disabled: !!busy, onChange: (e) => onProgressChange(e.target.value) }),
      ),
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldPriority')), h(PrioritySelect, { t, value: priority, onChange: setPriority, disabled: busy })),
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldBranch')), h('input', { className: 'wdt-input', value: branch, placeholder: t('branchPlaceholder'), onChange: (e) => setBranch(e.target.value) })),
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldPlanDue')), h('input', { className: 'wdt-input', type: 'date', value: fixDue, disabled: !!busy, onChange: (e) => setFixDue(e.target.value) })),
    ),
    h(
      'label',
      { key: 'detail', className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldDetail')),
      h('textarea', { className: 'wdt-textarea', rows: 2, value: detail, placeholder: t('detailPlaceholder'), onChange: (e) => setDetail(e.target.value) }),
    ),
    h(
      'div',
      { key: 'tags-links', className: 'wdt-form-grid' },
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldTags')), h('input', { className: 'wdt-input', value: tagsText, placeholder: t('tagsPlaceholder'), onChange: (e) => setTagsText(e.target.value) })),
      h(
        'label',
        { className: 'wdt-field' },
        h('span', { className: 'wdt-field-label' }, t('fieldLinks')),
        h('textarea', { className: 'wdt-textarea', rows: 2, value: linksText, placeholder: t('linksPlaceholder'), onChange: (e) => setLinksText(e.target.value) }),
      ),
    ),
    noteField,
  ]
  return h(
    'form',
    {
      className: 'wdt-form',
      onSubmit: submit,
      onKeyDown: (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      },
    },
    h('div', { className: 'wdt-form-title' }, h(Icon, { name: 'edit', size: 14 }), h('span', null, t('editTitle'))),
    h(ModeTabs, { t, bugMode, onChange: onModeChange, disabled: busy }),
    h(
      'label',
      { className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, bugMode ? t('fieldBugTitle') : t('fieldTitle')),
      h('input', {
        className: 'wdt-input wdt-input-lg',
        value: title,
        placeholder: bugMode ? t('bugTitlePlaceholder') : t('titlePlaceholder'),
        onChange: (e) => {
          setTitle(e.target.value)
          if (error) setError('')
        },
        'aria-invalid': error ? true : undefined,
        autoFocus: true,
      }),
    ),
    error ? h('div', { className: 'wdt-form-error', role: 'alert' }, error) : null,
    bugMode ? bugFields : fullFields,
    h(
      'div',
      { className: 'wdt-form-foot' },
      h('button', { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', onClick: onCancel, disabled: !!busy }, t('cancel')),
      h('button', { type: 'submit', className: 'wdt-btn wdt-btn-primary wdt-btn-sm', disabled: !!busy }, busy ? t('saving') : t('save')),
    ),
  )
}

export function TodoAddForm({ t, date, busy, defaults, projects, onSubmit, onCancel }) {
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const [status, setStatus] = useState('todo')
  const [progress, setProgress] = useState(0)
  const [priority, setPriority] = useState('medium')
  const [project, setProject] = useState(defaults.project || '')
  const [branch, setBranch] = useState(defaults.branch || '')
  const [tagsText, setTagsText] = useState('')
  const [linksText, setLinksText] = useState('')
  const [bugMode, setBugMode] = useState(false)
  const [bugUrl, setBugUrl] = useState('')
  const [fixStrategy, setFixStrategy] = useState('')
  const [fixDue, setFixDue] = useState('')
  const [error, setError] = useState('')
  const titleRef = useRef(null)
  useEffect(() => {
    if (titleRef.current) titleRef.current.focus()
  }, [])
  const onStatusChange = (s) => {
    setStatus(s)
    if (s === 'done') setProgress(100)
    else if (s === 'todo') setProgress(0)
    else setProgress((p) => (p >= 100 || p <= 0 ? 50 : p))
  }
  const onProgressChange = (raw) => {
    const n = clampProgress(raw)
    setProgress(n)
    setStatus(statusForProgress(n))
  }
  const submit = async (e) => {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError(t('requiredTitle'))
      if (titleRef.current) titleRef.current.focus()
      return
    }
    setError('')
    if (bugMode) {
      await onSubmit({
        title: cleanTitle,
        project: project.trim(),
        tags: ['bug'],
        links: mergeBugLink([], bugUrl, t('bugLinkLabel')),
        fixStrategy: fixStrategy.trim(),
        fixDue: fixDue.trim(),
      })
      return
    }
    await onSubmit({
      title: cleanTitle,
      detail: detail.trim(),
      status,
      progress,
      priority,
      project: project.trim(),
      branch: branch.trim(),
      tags: parseTags(tagsText),
      links: parseLinks(linksText),
      fixDue: fixDue.trim(),
    })
  }
  const bugFields = [
    h(
      'div',
      { key: 'bug-project', className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldProject')),
      h(ProjectPicker, { t, value: project, projects, onChange: setProject, disabled: busy, placeholder: t('projectPlaceholder') }),
    ),
    h(
      'label',
      { key: 'bug-link', className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldBugLink')),
      h('input', {
        className: 'wdt-input',
        value: bugUrl,
        placeholder: t('bugLinkPlaceholder'),
        disabled: !!busy,
        onChange: (e) => setBugUrl(e.target.value),
      }),
    ),
    h(
      'label',
      { key: 'bug-strategy', className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldFixStrategy')),
      h('textarea', {
        className: 'wdt-textarea',
        rows: 2,
        value: fixStrategy,
        placeholder: t('fixStrategyPlaceholder'),
        disabled: !!busy,
        onChange: (e) => setFixStrategy(e.target.value),
      }),
    ),
    h(
      'label',
      { key: 'bug-due', className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldFixDue')),
      h('input', {
        className: 'wdt-input',
        type: 'date',
        value: fixDue,
        disabled: !!busy,
        onChange: (e) => setFixDue(e.target.value),
      }),
    ),
  ]
  const addFullFields = [
    h(
      'div',
      { key: 'grid', className: 'wdt-form-grid' },
      h(
        'div',
        { key: 'project', className: 'wdt-field' },
        h('span', { className: 'wdt-field-label' }, t('fieldProject')),
        h(ProjectPicker, { t, value: project, projects, onChange: setProject, disabled: busy, placeholder: t('projectPlaceholder') }),
      ),
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldStatus')), h(StatusSelect, { t, value: status, onChange: onStatusChange, disabled: busy })),
      h(
        'label',
        { className: 'wdt-field' },
        h('span', { className: 'wdt-field-label' }, t('fieldProgress')),
        h('input', { className: 'wdt-input', type: 'number', min: 0, max: 100, step: 5, value: progress, disabled: !!busy, onChange: (e) => onProgressChange(e.target.value) }),
      ),
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldPriority')), h(PrioritySelect, { t, value: priority, onChange: setPriority, disabled: busy })),
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldBranch')), h('input', { className: 'wdt-input', value: branch, placeholder: t('branchPlaceholder'), onChange: (e) => setBranch(e.target.value) })),
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldPlanDue')), h('input', { className: 'wdt-input', type: 'date', value: fixDue, disabled: !!busy, onChange: (e) => setFixDue(e.target.value) })),
    ),
    h(
      'label',
      { key: 'detail', className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, t('fieldDetail')),
      h('textarea', { className: 'wdt-textarea', rows: 2, value: detail, placeholder: t('detailPlaceholder'), onChange: (e) => setDetail(e.target.value) }),
    ),
    h(
      'div',
      { key: 'tags-links', className: 'wdt-form-grid' },
      h('label', { className: 'wdt-field' }, h('span', { className: 'wdt-field-label' }, t('fieldTags')), h('input', { className: 'wdt-input', value: tagsText, placeholder: t('tagsPlaceholder'), onChange: (e) => setTagsText(e.target.value) })),
      h(
        'label',
        { className: 'wdt-field' },
        h('span', { className: 'wdt-field-label' }, t('fieldLinks')),
        h('textarea', { className: 'wdt-textarea', rows: 2, value: linksText, placeholder: t('linksPlaceholder'), onChange: (e) => setLinksText(e.target.value) }),
      ),
    ),
  ]
  return h(
    'form',
    {
      className: 'wdt-form-card',
      onSubmit: submit,
      onKeyDown: (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      },
    },
    h(
      'div',
      { className: 'wdt-form-title' },
      h(Icon, { name: 'plus', size: 14 }),
      h('span', null, t('addTitle')),
      h('span', { className: 'wdt-form-date' }, `${date} ${weekdayShort(t, date)}`),
    ),
    h(ModeTabs, { t, bugMode, onChange: setBugMode, disabled: busy }),
    h(
      'label',
      { className: 'wdt-field' },
      h('span', { className: 'wdt-field-label' }, bugMode ? t('fieldBugTitle') : t('fieldTitle')),
      h('input', {
        ref: titleRef,
        className: 'wdt-input wdt-input-lg',
        value: title,
        placeholder: bugMode ? t('bugTitlePlaceholder') : t('titlePlaceholder'),
        onChange: (e) => {
          setTitle(e.target.value)
          if (error) setError('')
        },
        'aria-invalid': error ? true : undefined,
      }),
    ),
    error ? h('div', { className: 'wdt-form-error', role: 'alert' }, error) : null,
    bugMode ? bugFields : addFullFields,
    h(
      'div',
      { className: 'wdt-form-foot' },
      h('button', { type: 'button', className: 'wdt-btn wdt-btn-ghost wdt-btn-sm', onClick: onCancel, disabled: !!busy }, t('cancel')),
      h('button', { type: 'submit', className: 'wdt-btn wdt-btn-primary wdt-btn-sm', disabled: !!busy }, busy ? t('saving') : t('create')),
    ),
  )
}
