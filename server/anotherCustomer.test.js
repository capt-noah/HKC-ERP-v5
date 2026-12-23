import assert from "node:assert/strict"
import test from "node:test"
import { attachAnotherCustomer, normalizeAnotherCustomer } from "./modules/sales/anotherCustomer.js"

test("another customer is optional text and does not repeat the license holder", () => {
  assert.equal(normalizeAnotherCustomer("  Other   Customer  ", "License Holder"), "Other Customer")
  assert.equal(normalizeAnotherCustomer("  LICENSE HOLDER ", "License Holder"), null)
  assert.equal(normalizeAnotherCustomer("", "License Holder"), null)
  assert.throws(() => normalizeAnotherCustomer("a".repeat(256), ""), { status: 400 })
})

test("payments display the second name from the linked posted sale without changing the account", async () => {
  const conn = {
    async query(sql) {
      if (sql.includes("FROM invoices")) return [[
        { id: "I1", sales_issue_id: "SI1", fs_no: "0001", customer_id: "owner" },
        { id: "I2", sales_issue_id: "SI2", fs_no: "0002", customer_id: "owner" },
      ]]
      if (sql.includes("FROM sales_issues")) return [[
        { id: "SI1", fs_no: "0001", customer_id: "owner", another_customer_name: "Different customer" },
        { id: "SI2", fs_no: "0002", customer_id: "owner", another_customer_name: null },
      ]]
      assert.fail(sql)
    },
  }
  const rows = [
    { id: "P1", direction: "Received", linked_invoice_id: "I1", customer_id: "owner", customer_name: "License holder", amount: 100 },
    { id: "P2", direction: "Received", linked_invoice_id: "I2", customer_id: "owner", amount: 50 },
    { id: "P3", direction: "Received", linked_invoice_id: "I1", sales_issue_id: "SI2", customer_id: "owner", amount: 25 },
    { id: "P4", direction: "Received", linked_invoice_id: "I1", customer_id: "unrelated", amount: 25 },
    { id: "P5", direction: "Made", linked_invoice_id: "I1", customer_id: "owner", amount: 25 },
  ]
  assert.deepEqual(await attachAnotherCustomer("payments", rows, conn), [
    { ...rows[0], another_customer_name: "Different customer" }, ...rows.slice(1),
  ])
})

test("an older issue with no second name does not inherit later order edits", async () => {
  const conn = {
    async query(sql) {
      assert.match(sql, /FROM sales_issues/)
      return [[{ id: "SI1", fs_no: "1", another_customer_name: null }]]
    },
  }
  const invoice = { id: "I1", sales_issue_id: "SI1", sales_order_id: "SO1", customer_name: "License holder" }
  assert.deepEqual(await attachAnotherCustomer("invoices", [invoice], conn), [invoice])
})

test("posted name corrections are restricted to Superadmin", async () => {
  const { salesRouter } = await import("./router/salesRouter.js")
  const route = salesRouter.stack.find((layer) => layer.route?.path === "/sales-issues/:id/another-customer")
  assert(route)
  const authorize = route.route.stack[0].handle
  for (const [user, expected] of [
    [undefined, 401],
    [{ roles: ["sales"] }, 403],
    [{ roles: ["inventory"] }, 403],
    [{ roles: ["finance"] }, 403],
    [{ roles: ["superadmin"] }, 200],
  ]) {
    let result
    const response = { status(code) { result = code; return this }, json() {} }
    authorize({ user, method: "PATCH" }, response, () => { result = 200 })
    assert.equal(result, expected)
  }
})

test("a new Sales Issue copies the order's second name and saves the same account owner", async () => {
  const { createSalesIssue } = await import("./modules/sales/salesIssues.js")
  let header
  const conn = {
    async query(sql, args) {
      if (sql.includes("SELECT another_customer_name FROM sales_orders")) return [[{ another_customer_name: "Other customer" }]]
      if (sql.trim().startsWith("SELECT")) return [[]]
      if (sql.includes("INSERT INTO `sales_issues`")) {
        const fields = sql.match(/\(\s*([^)]*)\) VALUES/)[1].split(",").map((field) => field.trim())
        header = Object.fromEntries(fields.map((field, index) => [field, args[index]]))
        assert.equal(sql.split("ON DUPLICATE")[0].split("?").length - 1, args.length)
      }
      return [{ affectedRows: 1 }]
    },
  }
  const issue = {
    fs_no: "12345", sales_order_id: "SO-1", customer_id: "owner", customer_name: "License holder",
    warehouse_id: "WH3", payment_type: "Credit", sale_date: "2026-12-22",
    items: [{ item_id: "I1", item_name: "Item", batch_no: "LOT", quantity: 1, unit_price: 100, amount: 100 }],
  }
  const created = await createSalesIssue(issue, null, conn)
  assert.equal(created.status, 200)
  assert.equal(created.body.another_customer_name, "Other customer")
  assert.deepEqual([header.customer_id, header.customer_name, header.another_customer_name, header.balance_due],
    ["owner", "License holder", "Other customer", 100])
  const cleared = await createSalesIssue({ ...issue, another_customer_name: "" }, null, conn)
  assert.equal(cleared.status, 200)
  assert.equal(header.another_customer_name, null)
})
