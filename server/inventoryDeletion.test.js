import assert from "node:assert/strict"
import test from "node:test"
import { pool } from "./db/client.js"
import { deleteMovement } from "./modules/inventory/inventoryMovementLogic.js"
import { deleteProduct } from "./modules/inventory/inventoryProductLogic.js"

function useTransactionFixture(t, read) {
  const writes = []
  const events = []
  t.mock.method(pool, "getConnection", async () => ({
    beginTransaction: async () => { events.push("begin") },
    commit: async () => { events.push("commit") },
    rollback: async () => { events.push("rollback") },
    release: () => { events.push("release") },
    query: async (sql, args) => {
      const query = sql.trim()
      if (/^(UPDATE|DELETE) /i.test(query)) {
        writes.push({ query, args })
        return [{ affectedRows: 1 }]
      }
      return [read(query)]
    },
  }))
  return { writes, events }
}

test("stock product deletion uses exact product and child IDs for accounting cleanup", async (t) => {
  const { writes, events } = useTransactionFixture(t, (sql) => {
    if (sql.includes("COUNT(")) return [{ cnt: 0 }]
    if (sql.startsWith("SELECT id FROM pharma_products")) return [{ id: "product-1" }]
    if (sql.startsWith("SELECT id FROM export_products")) return []
    if (sql.startsWith("SELECT id FROM pharma_product_batches")) return [{ id: "batch-1" }]
    if (sql.startsWith("SELECT id FROM stock_movements")) return [{ id: "receipt-1" }]
    assert.fail(sql)
  })

  assert.equal((await deleteProduct("product-1")).status, 200)
  assert.deepEqual(events, ["begin", "commit", "release"])
  assert(writes.some(({ query, args }) => query.startsWith("DELETE FROM pharma_products") && args[0] === "product-1"))
  assert(!writes.some(({ query }) => query.startsWith("DELETE FROM export_products")))
  const journals = writes.find(({ query }) => query.startsWith("DELETE FROM journal_entries"))
  assert(journals.args[0].includes("STK-IN-batch-1"))
  assert(journals.args[0].includes("STK-IN-receipt-1"))
  assert(!journals.query.includes("description"))
})

test("missing and previously issued stock products are rejected before any writes", async (t) => {
  await t.test("missing product", async (caseTest) => {
    const { writes } = useTransactionFixture(caseTest, () => [])
    assert.equal((await deleteProduct("missing-product")).status, 404)
    assert.deepEqual(writes, [])
  })
  await t.test("issued product", async (caseTest) => {
    const { writes } = useTransactionFixture(caseTest, (sql) => {
      if (sql.includes("COUNT(")) return [{ cnt: 1 }]
      return sql.includes("pharma_products") ? [{ id: "issued-product" }] : []
    })
    assert.equal((await deleteProduct("issued-product")).status, 403)
    assert.deepEqual(writes, [])
  })
})

function useReceiptFixture(t, remaining) {
  const receipt = {
    id: "receipt-1", product_id: "product-1", warehouse_id: "WH3", movement_type: "RECEIPT",
    batch_no: "LOT", source_batch_id: "batch-1", quantity: 10, movement_date: "2026-12-17", created_at: "2026-12-17 08:00:00",
  }
  return useTransactionFixture(t, (sql) => {
    if (sql.includes("FROM `pharma_products`")) return [{ id: "product-1", warehouse_id: "WH3", quantity_per_pack: 5 }]
    if (sql.startsWith("SELECT * FROM pharma_product_batches")) {
      return [
        { id: "batch-1", batch_no: "LOT", warehouse_id: "WH3-VET-LEBU", quantity: remaining, unit_cost: 4 },
        { id: "batch-2", batch_no: "LOT", warehouse_id: "WH2", quantity: 50, unit_cost: 4 },
      ]
    }
    if (sql.startsWith("SELECT quantity, unit_cost")) return [{ quantity: remaining - 10, unit_cost: 4 }, { quantity: 50, unit_cost: 4 }]
    if (sql.startsWith("SELECT id, warehouse_id, balance_after")) {
      return [{ id: "same-warehouse", warehouse_id: "WH3", balance_after: 30 }, { id: "other-warehouse", warehouse_id: "WH2", balance_after: 13 }]
    }
    if (sql.includes("FROM stock_movements") || sql.includes("FROM `stock_movements`")) return [receipt]
    assert.fail(sql)
  })
}

test("receipt deletion updates only the selected batch and warehouse balances", async (t) => {
  const { writes, events } = useReceiptFixture(t, 20)
  assert.equal((await deleteMovement("receipt-1")).status, 200)
  assert.deepEqual(events, ["begin", "commit", "release"])
  assert.deepEqual(writes.find(({ query }) => query.startsWith("UPDATE pharma_product_batches")).args, [10, "batch-1"])
  assert.deepEqual(writes.find(({ query }) => query.startsWith("UPDATE stock_movements")).args, [-10, ["same-warehouse"]])
  assert.equal(writes.find(({ query }) => query.startsWith("UPDATE pharma_products")).args[0], 60)
})

test("receipt deletion cannot make remaining batch stock negative", async (t) => {
  const { writes } = useReceiptFixture(t, 5)
  assert.equal((await deleteMovement("receipt-1")).status, 409)
  assert.deepEqual(writes, [])
})
