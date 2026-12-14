import assert from "node:assert/strict"
import test from "node:test"
import { createSupplierReportLookup } from "./modules/inventory/supplierReportSuppliers.js"

const source = { id: "SOURCE", name: "Test item", warehouse_id: "WH2", batch_no: "LOT-1" }
const clone = { id: "CLONE", name: "Test-item", warehouse_id: "WH3", batch_no: "LOT-1", supplier_name: "Internal Transfer" }
const assigned = { id: "SUP-1", name: "Example Supplier" }
const lookup = (data) => createSupplierReportLookup({
  products: [], batches: [], suppliers: [assigned], receipts: [],
  warehouseKey: (value) => value, ...data,
})

test("the supplier registry resolves ID-only assignments and legacy item IDs", () => {
  const inventory = lookup({ products: [{ ...source, supplier_id: assigned.id }] })
  const line = inventory.resolve({ prod_id: "", item_id: source.id, batch_no: "LOT-1", issue_warehouse_id: "WH2" })
  assert.equal(line.product.id, source.id)
  assert.equal(line.supplier, assigned.name)
})

test("a transferred lot retains the named supplier from the source lot receipt", () => {
  const inventory = lookup({
    products: [source, clone],
    receipts: [{ product_id: source.id, batch_no: "LOT-1", party: "example  supplier" }],
  })
  assert.equal(inventory.resolve({ prod_id: clone.id, batch_no: "LOT1", issue_warehouse_id: "WH3" }).supplier, assigned.name)
  assert.equal(inventory.resolve({ prod_id: clone.id, batch_no: "LOT-2", issue_warehouse_id: "WH3" }).supplier, "")
})

test("supplier placeholders and conflicting receipt assignments do not create a false match", () => {
  const inventory = lookup({
    products: [source],
    receipts: [
      { product_id: source.id, batch_no: "LOT-1", party: "Warehouse Officer" },
      { product_id: source.id, batch_no: "LOT-1", party: "Recorded Supplier A" },
      { product_id: source.id, batch_no: "LOT-1", party: "Recorded Supplier B" },
    ],
  })
  assert.equal(inventory.resolve({ prod_id: source.id, batch_no: "LOT-1", issue_warehouse_id: "WH2" }).supplier, "")
})
