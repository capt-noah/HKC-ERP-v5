import { randomUUID } from "node:crypto"
import { withTransaction } from "../../db/transactionHelper.js"
import { pool } from "../../db/client.js"

export function normalizeAnotherCustomer(value, owner) {
  if (value == null || value === "") return null
  if (typeof value !== "string" || value.trim().length > 255) {
    throw Object.assign(new Error("Another customer must be a name of up to 255 characters."), { status: 400 })
  }
  const name = value.trim().replace(/\s+/g, " ")
  return name && name.toLowerCase() !== String(owner || "").trim().replace(/\s+/g, " ").toLowerCase() ? name : null
}

// Decorate only the records the caller was already allowed to read.
export async function attachAnotherCustomer(table, records, conn = pool) {
  if (!["invoices", "payments"].includes(table) || !records.length) return records
  const ids = (values) => [...new Set(values.filter(Boolean).map(String))]
  const invoiceIds = table === "payments" ? ids(records.map((record) => record.linked_invoice_id)) : []
  const [linkedInvoices] = invoiceIds.length
    ? await conn.query("SELECT id, sales_issue_id, fs_no, sales_order_id, customer_id FROM invoices WHERE id IN (?)", [invoiceIds])
    : [[]]
  const invoices = new Map(linkedInvoices.map((invoice) => [invoice.id, invoice]))
  const keysFor = (record) => {
    const invoice = table === "payments" ? invoices.get(record.linked_invoice_id) : record
    return ids(invoice?.sales_issue_id || invoice?.fs_no
      ? [invoice.sales_issue_id, invoice.fs_no]
      : [record.sales_issue_id])
  }
  const issueKeys = ids(records.flatMap(keysFor))
  const [issues] = issueKeys.length
    ? await conn.query("SELECT id, fs_no, customer_id, another_customer_name FROM sales_issues WHERE id IN (?) OR fs_no IN (?)", [issueKeys, issueKeys])
    : [[]]
  const issueById = new Map(issues.map((issue) => [issue.id, issue]))
  const issueByFs = new Map()
  for (const issue of issues) {
    if (issue.fs_no) issueByFs.set(issue.fs_no, issueByFs.has(issue.fs_no) ? null : issue)
  }
  const orderIds = ids(records.filter((record) => !keysFor(record).length).map((record) => {
    const invoice = table === "payments" ? invoices.get(record.linked_invoice_id) : record
    return invoice?.sales_order_id || record.sales_order_id
  }))
  const [orders] = orderIds.length
    ? await conn.query("SELECT id, customer_id, another_customer_name FROM sales_orders WHERE id IN (?)", [orderIds])
    : [[]]
  const orderById = new Map(orders.map((order) => [order.id, order]))

  return records.map((record) => {
    if (record.purchase_order_id || record.supplier_id || (table === "payments" && String(record.direction).toLowerCase() !== "received")) return record
    const keys = keysFor(record)
    const invoice = table === "payments" ? invoices.get(record.linked_invoice_id) : record
    const source = keys.length
      ? keys.map((key) => issueById.get(key) || issueByFs.get(key)).find(Boolean)
      : orderById.get(invoice?.sales_order_id || record.sales_order_id)
    if (table === "payments" && record.sales_issue_id && invoice && source?.id &&
        record.sales_issue_id !== source.id && record.sales_issue_id !== source.fs_no) return record
    if (!source?.another_customer_name || (record.customer_id && source.customer_id && record.customer_id !== source.customer_id)) return record
    return { ...record, another_customer_name: source.another_customer_name }
  })
}

export async function correctPostedIssueAnotherCustomer(id, value, user) {
  return withTransaction(async (conn) => {
    const [[issue]] = await conn.query(
      "SELECT id, customer_name, another_customer_name, status FROM sales_issues WHERE id = ? FOR UPDATE",
      [id],
    )
    if (!issue) return { status: 404, body: { error: "Sales Issue not found." } }
    if (String(issue.status).toLowerCase() !== "posted") {
      return { status: 409, body: { error: "Use the Sales Issue editor for a draft." } }
    }
    const name = normalizeAnotherCustomer(value, issue.customer_name)
    if (issue.another_customer_name !== name) {
      await conn.query("UPDATE sales_issues SET another_customer_name = ?, updated_at = NOW(3) WHERE id = ?", [name, issue.id])
      await conn.query(`
        INSERT INTO user_activity_logs
          (id, user_id, username, fullname, action, resource, module, entity_type, entity_id, details, created_at)
        VALUES (?, ?, ?, ?, 'Edited another customer', 'sales_issues', 'sales_issues', 'sales_issues', ?, ?, NOW(3))
      `, [`LOG-${randomUUID()}`, user.id, user.username, user.fullname || user.name || user.username, issue.id,
        JSON.stringify({ previous: issue.another_customer_name, current: name })])
    }
    return { status: 200, body: { another_customer_name: name } }
  })
}
