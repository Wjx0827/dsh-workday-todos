// -----------------------------------------------------------------------
// Global reminder layer (shell.overlay). It polls independently of the
// active panel so a due / catch-up reminder surfaces wherever the user is.
// -----------------------------------------------------------------------
export const reportOpenRequests = new Set()
export let pendingReportWeek = null

export function requestOpenReport(weekStart) {
  const week = weekStart || 'this'
  if (reportOpenRequests.size > 0) {
    pendingReportWeek = null
    for (const fn of reportOpenRequests) {
      try {
        fn(week)
      } catch {
        /* ignore a stale listener */
      }
    }
  } else {
    pendingReportWeek = week
  }
}

export function consumePendingReport() {
  const w = pendingReportWeek
  pendingReportWeek = null
  return w
}
