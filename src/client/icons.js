import { h } from './react.js'

// -----------------------------------------------------------------------
// Icons
// -----------------------------------------------------------------------
export const ICONS = {
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  plus: ['M12 5v14', 'M5 12h14'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  'chevron-left': ['M14.5 5.5L8 12l6.5 6.5'],
  'chevron-right': ['M9.5 5.5L16 12l-6.5 6.5'],
  'chevron-down': ['M5.5 9.5L12 16l6.5-6.5'],
  edit: ['M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3z', 'M13.5 6.5l4 4'],
  trash: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12', 'M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7'],
  folder: ['M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z'],
  'git-branch': ['M6 3v15', 'M18 9a9 9 0 0 1-9 9', { tag: 'circle', cx: 18, cy: 6, r: 3 }, { tag: 'circle', cx: 6, cy: 18, r: 3 }],
  link: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5'],
  refresh: ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'],
  search: ['M20 20l-3.6-3.6', { tag: 'circle', cx: 11, cy: 11, r: 7 }],
  clock: ['M12 7v5l3 2', { tag: 'circle', cx: 12, cy: 12, r: 9 }],
  settings: [
    { tag: 'circle', cx: 12, cy: 12, r: 3 },
    'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z',
  ],
  note: ['M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z', 'M14 3v6h6', 'M8 13h8', 'M8 17h5'],
  calendar: ['M8 3v4', 'M16 3v4', 'M4 10h16', { tag: 'rect', x: 4, y: 5, width: 16, height: 16, rx: 2.5 }],
  alert: ['M12 3l10 18H2z', 'M12 10v4', 'M12 17.5v.5'],
  inbox: ['M4 13l2.5-8h11L20 13', 'M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5h-5.5a2.5 2.5 0 0 1-5 0H4z'],
  pin: ['M9 4h6v6l3 3v1H6v-1l3-3z', 'M12 14v6'],
  grip: ['M9 6h.01', 'M15 6h.01', 'M9 12h.01', 'M15 12h.01', 'M9 18h.01', 'M15 18h.01'],
}

export function Icon({ name, size = 16, className, style }) {
  const def = ICONS[name] || []
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      className,
      style: { display: 'block', flex: 'none', ...(style || {}) },
    },
    def.map((d, i) => (typeof d === 'string' ? h('path', { key: i, d }) : h(d.tag, { key: i, ...d }))),
  )
}

export function SidebarIcon({ size = 16 }) {
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      style: { display: 'block' },
    },
    h('rect', { x: 4.5, y: 4, width: 15, height: 17, rx: 3.2 }),
    h('path', { d: 'M8.5 4h7v2.2a1.3 1.3 0 0 1-1.3 1.3h-4.4A1.3 1.3 0 0 1 8.5 6.2z' }),
    h('path', { d: 'M8.5 14.2l2.4 2.4 4.6-5.2' }),
  )
}

export function EmptyArt() {
  return h(
    'svg',
    { width: 100, height: 84, viewBox: '0 0 100 84', fill: 'none', 'aria-hidden': true, className: 'wdt-empty-art' },
    h('rect', { x: 26, y: 16, width: 48, height: 58, rx: 9, fill: 'currentColor', opacity: 0.05 }),
    h('rect', { x: 26, y: 16, width: 48, height: 58, rx: 9, stroke: 'currentColor', strokeOpacity: 0.25, strokeWidth: 1.5 }),
    h('rect', { x: 39, y: 10, width: 22, height: 12, rx: 5, fill: 'var(--dsw-alias-bg-layer-1, #fff)', stroke: 'currentColor', strokeOpacity: 0.4, strokeWidth: 1.5 }),
    h('circle', { cx: 38, cy: 38, r: 5, stroke: 'currentColor', strokeOpacity: 0.32, strokeWidth: 1.5 }),
    h('path', { d: 'M35.5 38l1.8 1.8 3-3.2', stroke: 'var(--dsw-alias-state-success-primary, #1f9d5c)', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
    h('rect', { x: 48, y: 35.5, width: 16, height: 5, rx: 2.5, fill: 'currentColor', opacity: 0.16 }),
    h('circle', { cx: 38, cy: 54, r: 5, stroke: 'currentColor', strokeOpacity: 0.32, strokeWidth: 1.5 }),
    h('rect', { x: 48, y: 51.5, width: 11, height: 5, rx: 2.5, fill: 'currentColor', opacity: 0.16 }),
    h('path', { d: 'M78 24l2.2 4.8L85 31l-4.8 2.2L78 38l-2.2-4.8L71 31l4.8-2.2z', fill: 'var(--dsw-alias-brand-primary, #4f6ef7)', opacity: 0.55 }),
    h('circle', { cx: 18, cy: 48, r: 2.2, fill: 'var(--dsw-alias-brand-primary, #4f6ef7)', opacity: 0.35 }),
    h('circle', { cx: 84, cy: 58, r: 1.6, fill: 'var(--dsw-alias-state-success-primary, #1f9d5c)', opacity: 0.5 }),
  )
}
