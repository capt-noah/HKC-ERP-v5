import { pool } from "../../db/client.js"

export async function loadCreditReceiptTotals(conn = pool, issueIds = null) {
  const [rows] = await conn.query(
    `SELECT COALESCE(NULLIF(p.sales_issue_id, ''), i.sales_issue_id) AS issue_id, SUM(p.amount) AS paid
      FROM payments p
      LEFT JOIN invoices i ON i.id = p.linked_invoice_id
      WHERE p.direction = 'Received'
      ${issueIds ? "AND COALESCE(NULLIF(p.sales_issue_id, ''), i.sales_issue_id) IN (?)" : ""}
      GROUP BY issue_id`,
    issueIds ? [issueIds] : []
  )
  return new Map(rows.filter((row) => row.issue_id).map((row) => [row.issue_id.toLowerCase(), Number(row.paid)]))
}

export function getCreditReceived(totals, id, fsNo) {
  const keys = new Set([id, fsNo].filter(Boolean).map((key) => String(key).toLowerCase()))
  return [...keys].reduce((sum, key) => sum + (totals.get(key) || 0), 0)
}
