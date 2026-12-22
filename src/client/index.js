import { NS } from './constants.js'
import { DICT } from './i18n.js'
import { SidebarIcon } from './icons.js'
import { CSS } from './styles.js'
import { ReminderHost } from './components/reminders.js'
import { TodoPanel } from './components/TodoPanel.js'
import { h } from './react.js'

export default {
  inject: ['slots', 'locale'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(NS, DICT))
    const t = ctx.locale.bind(NS)
    ctx.effect(() => {
      const style = document.createElement('style')
      style.setAttribute('data-workday-todos', '')
      style.textContent = CSS
      document.head.appendChild(style)
      return () => {
        style.remove()
      }
    })
    let layout
    ctx.inject(['layout'], (scoped) => {
      layout = scoped.layout
      scoped.effect(() => () => {
        layout = null
      })
    })
    const offRow = ctx.slots.inject('sidebar.panellist', () =>
      ctx.slots.register(
        {
          name: 'sidebar.panellist',
          id: 'workday-todos',
          order: 20,
          label: () => t('nav'),
          locale: NS,
        },
        (owner = {}) => h(SidebarIcon, { size: owner.size ?? 16 }),
      ),
    )
    const offPanel = ctx.slots.inject('main', () =>
      ctx.slots.register(
        {
          name: 'main',
          key: 'workday-todos',
          locale: NS,
          inject: () => ({ t }),
        },
        () => h(TodoPanel, { t }),
      ),
    )
    const openWorkdayPanel = () => {
      try {
        const info = layout && layout.panelInfo && typeof layout.panelInfo.getSnapshot === 'function' ? layout.panelInfo.getSnapshot() : null
        const active = info && typeof info === 'object' ? info.activePanelId || (info.panel && info.panel.id) : null
        if (layout && typeof layout.selectPanel === 'function' && active !== 'workday-todos') layout.selectPanel('workday-todos')
      } catch {
        /* panel switch is best-effort */
      }
    }
    const offReminder = ctx.slots.inject('shell.overlay', () =>
      ctx.slots.register(
        {
          name: 'shell.overlay',
          id: 'workday-todos.reminders',
          order: 200,
          locale: NS,
        },
        () => h(ReminderHost, { t, onOpenPanel: openWorkdayPanel }),
      ),
    )
    ctx.effect(() => () => {
      try {
        if (typeof offRow === 'function') offRow()
      } catch {
        /* ignore */
      }
      try {
        if (typeof offPanel === 'function') offPanel()
      } catch {
        /* ignore */
      }
      try {
        if (typeof offReminder === 'function') offReminder()
      } catch {
        /* ignore */
      }
      try {
        if (layout && layout.panelInfo && layout.panelInfo.getSnapshot && layout.panelInfo.getSnapshot().activePanelId === 'workday-todos') layout.selectPanel(null)
      } catch {
        /* ignore */
      }
    })
  },
}
