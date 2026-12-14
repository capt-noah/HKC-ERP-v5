import assert from "node:assert/strict"
import test from "node:test"
import { getDailyReportNotificationCutoff } from "./utils/dateUtils.js"

test("Daily Report notifications open at 8 p.m. Ethiopia time", () => {
  assert.equal(getDailyReportNotificationCutoff(new Date("2026-12-14T16:59:59Z")), "2026-12-13")
  assert.equal(getDailyReportNotificationCutoff(new Date("2026-12-14T17:00:00Z")), "2026-12-14")
  assert.equal(getDailyReportNotificationCutoff(new Date("2026-12-14T21:00:00Z")), "2026-12-14")
  assert.equal(getDailyReportNotificationCutoff(new Date("2027-01-01T15:30:00Z")), "2026-12-31")
})
