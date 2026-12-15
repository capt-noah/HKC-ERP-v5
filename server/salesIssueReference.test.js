import assert from "node:assert/strict"
import test from "node:test"
import { suggestSalesIssueReference } from "./modules/sales/salesIssueLogic.js"

function issue(reference_no, sale_date, options = {}) {
  return { reference_no, sale_date, payment_type: "Credit", status: "Posted", ...options }
}

test("keeps separate cash and credit reference sequences even on legacy cash issues with a credit reference", () => {
  const rows = [
    issue("CRSI00000040", "2026-11-27", { payment_type: "Cash" }),
    issue("CSI 00000007", "2026-11-23", { payment_type: "Cash" }),
    issue("CRSI0000803", "2026-10-19"),
  ]
  assert.equal(suggestSalesIssueReference(rows, "CSI").nextReferenceNo, "CSI00000008")
  assert.equal(suggestSalesIssueReference(rows, "CRSI").nextReferenceNo, "CRSI00000041")
})

test("reserves positions for handwritten references entered after the last fiscal reference", () => {
  const rows = [
    issue("CRSI-000000111111", "2026-11-27", { created_at: "14:00", payment_type: "Cash" }),
    issue("Handwritten 42", "2026-11-28"),
    issue("CRSI00000040", "2026-11-27", { created_at: "10:00" }),
    issue("Handwritten 39", "2026-11-27", { created_at: "09:00" }),
    issue("CSI00000010", "2026-11-28"),
    issue("Handwritten cancelled", "2026-11-28", { status: "Cancelled" }),
    issue("Service Contract 1", "2026-11-28", { warehouse_id: "EXP-WH Processing" }),
    issue("", "2026-11-29"),
  ]
  assert.deepEqual(suggestSalesIssueReference(rows, "CRSI"), {
    nextReferenceNo: "CRSI00000043",
    plainNextReferenceNo: "CRSI00000041",
    subsequentManualCount: 2,
  })
})

test("skips used numbers, including cancelled references and alternate separators", () => {
  const rows = [
    issue("CRSI00000040", "2026-11-27"),
    issue("crsi 00000041", "2026-11-28", { status: "Cancelled" }),
    issue("CRSI-00000042", "2026-11-24"),
  ]
  assert.equal(suggestSalesIssueReference(rows, "CRSI").nextReferenceNo, "CRSI00000043")
})

test("uses the latest sale and resolves identical timestamps by sequence number", () => {
  const rows = [
    issue("CSI00009999", "2026-10-25"),
    issue("CSI00000004", "2026-12-02", { created_at: "09:30" }),
    issue("CSI00000005", "2026-12-02", { created_at: "09:30" }),
    issue("CSI00000010", "2026-12-02", { created_at: "08:30" }),
  ]
  assert.equal(suggestSalesIssueReference(rows, "CSI").nextReferenceNo, "CSI00000006")
  assert.equal(suggestSalesIssueReference(rows, "CRSI").nextReferenceNo, "CRSI00000001")
})
