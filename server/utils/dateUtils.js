/**
 * Server Timezone-Safe Date Utility for HKC-ERP
 */

export function getLocalDateString(d = new Date()) {
  const dateObj = typeof d === "string" || typeof d === "number" ? new Date(d) : d
  if (isNaN(dateObj.getTime())) {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, "0")
    const day = String(now.getDate()).padStart(2, "0")
    return `${year}-${month}-${day}`
  }
  const year = dateObj.getFullYear()
  const month = String(dateObj.getMonth() + 1).padStart(2, "0")
  const day = String(dateObj.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

export function formatLocalDateDisplay(dateStr) {
  if (!dateStr || dateStr === "—" || dateStr === "N/A") return "—"
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (match) {
    const [, y, m, d] = match
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    const monthName = months[parseInt(m, 10) - 1] || m
    return `${monthName} ${parseInt(d, 10)}, ${y}`
  }
  return String(dateStr)
}

const addisReportClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Addis_Ababa",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
})

export function getDailyReportNotificationCutoff(now = new Date()) {
  const { year, month, day, hour } = Object.fromEntries(
    addisReportClock.formatToParts(now).map(({ type, value }) => [type, value])
  )
  const cutoffDate = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) - (Number(hour) < 20 ? 1 : 0)))
  return cutoffDate.toISOString().slice(0, 10)
}
