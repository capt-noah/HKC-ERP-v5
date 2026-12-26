import assert from "node:assert/strict"
import test from "node:test"
import { pool } from "./db/client.js"
import { getSupplierStockReport } from "./modules/inventory/inventoryReportLogic.js"

test("supplier stock counts repeated and legacy intakes without guessing conflicting suppliers", async (t) => {
  const product = { id: "product", name: "Veterinary product", warehouse_id: "WH2", supplier_id: "supplier-a", unit: "Box" }
  const batch = { product_id: product.id, warehouse_id: "WH2", batch_no: "LOT", quantity: 0 }
  const movement = { product_id: product.id, warehouse_id: "WH2", batch_no: "LOT", movement_type: "RECEIPT" }
  const batches = [
    { ...batch, id: "first", quantity: 1 },
    { ...batch, id: "second", quantity: 2 },
  ]
  const movements = [
    { ...movement, id: "receipt-1", quantity: 8, source_batch_id: "first" },
    { ...movement, id: "receipt-2", quantity: 7, source_batch_id: "first" },
    { ...movement, id: "receipt-3", quantity: 4, party: "Initial Stock Deposit" },
    { ...movement, id: "receipt-4", quantity: 3, party: "Initial stock receipt for Veterinary product" },
    { ...movement, id: "sale-1", quantity: 10, movement_type: "ISSUE", reference_type: "SALES_ISSUE", posted_sale: 1 },
    { ...movement, id: "sale-2", quantity: 6, movement_type: "ISSUE", reference_type: "SALES_ISSUE", posted_sale: 0 },
    { ...movement, id: "transfer-out", quantity: 9, movement_type: "TRANSFER_OUT" },
  ]
  const tables = {
    warehouses: [{ id: "WH2", code: "WH2-VET-ALEM", warehouse_type: "PHARMA_WH" }],
    pharma_products: [product],
    pharma_product_batches: batches,
    suppliers: [
      { id: "supplier-a", name: "Supplier A" },
      { id: "supplier-b", name: "Supplier B" },
      { id: "generic", name: "Initial Stock Deposit" },
    ],
    stock_movements: movements,
  }
  t.mock.method(pool, "query", async (sql) => {
    const [, table] = sql.match(/FROM `?(warehouses|pharma_products|pharma_product_batches|suppliers|stock_movements)\b/)
    return [tables[table]]
  })
  const totals = async () => {
    const { body } = await getSupplierStockReport({ role: "inventory", warehouse_id: "WH2" })
    return body.groups.flatMap(({ supplierName, rows }) => rows.map(({ opening, sold, balance }) => ({
      supplierName, opening, sold, balance,
    })))
  }

  assert.deepEqual(await totals(), [
    { supplierName: "Supplier A", opening: 22, sold: 10, balance: 3 },
  ])

  movements.push({ ...movement, id: "receipt-5", quantity: 2, source_batch_id: "second", party: "Supplier B" })
  assert.deepEqual(await totals(), [
    { supplierName: "Supplier A", opening: 15, sold: 0, balance: 1 },
    { supplierName: "Supplier B", opening: 2, sold: 0, balance: 2 },
    { supplierName: "Unassigned Supplier", opening: 7, sold: 10, balance: 0 },
  ])
})
