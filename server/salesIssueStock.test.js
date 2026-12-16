import assert from "node:assert/strict"
import test from "node:test"
import { salesWarehouseKey, selectPharmaIssueLots } from "./modules/sales/salesIssueLogic.js"

const product = { id: "100G", name: "ASHTYL 100G", warehouse_id: "WH3-VET-LEBU" }
const lot = (id, product_id, warehouse_id, quantity, qa_status = "Released") => ({
  id, product_id, warehouse_id, quantity, qa_status, batch_no: "ALG26215",
})
const wrongProduct = lot("5g-lebu", "5G", "WH3-VET-LEBU", 10000)
const wrongWarehouse = lot("100g-alem", "100G", "WH2-VET-ALEM", 10000)
const chosen = lot("100g-lebu", "100G", "WH3-VET-LEBU", 255)
const input = {
  batches: [wrongProduct, wrongWarehouse, chosen],
  batchNo: "ALG26215", batchId: "100g-lebu", quantity: 120, warehouse: "WH3", product,
}

test("a shared batch number never overrides the issue product or warehouse", () => {
  assert.deepEqual(selectPharmaIssueLots(input), [{ batch: chosen, quantity: 120 }])
  for (const batch of [wrongProduct, wrongWarehouse]) {
    assert.throws(() => selectPharmaIssueLots({ ...input, batchId: batch.id }), /Select a released batch/)
  }
})

test("rejects insufficient and quarantined stock even when other products have plenty", () => {
  assert.throws(() => selectPharmaIssueLots({ ...input, quantity: 336 }), /Available: 255, requested: 336/)
  assert.throws(() => selectPharmaIssueLots({
    ...input, batches: [wrongProduct, wrongWarehouse, { ...chosen, qa_status: "Quarantined" }],
  }), /Select a released batch/)
})

test("legacy printed batch numbers resolve within the product and warehouse only", () => {
  const otherBin = lot("100g-lebu-receipt2", "100G", "WH3", 100)
  assert.deepEqual(selectPharmaIssueLots({
    ...input, batchId: "ALG26215",
  }), [{ batch: chosen, quantity: 120 }])
  assert.throws(() => selectPharmaIssueLots({
    ...input, batchId: "ALG26215", batches: [...input.batches, otherBin],
  }), /Multiple lots share/)
  assert.throws(() => selectPharmaIssueLots({ ...input, batches: [...input.batches, otherBin], quantity: 300 }), /Insufficient stock/)
  assert.equal(salesWarehouseKey("Lebu", [{ id: "local-id", code: "WH3-VET-LEBU", name: "Lebu" }]), "WH3")
})

test("a selected empty lot cannot draw from another receipt with the same printed number", () => {
  const empty = lot(chosen.id, chosen.product_id, chosen.warehouse_id, 0)
  const otherReceipt = lot("other-receipt", chosen.product_id, chosen.warehouse_id, 1000)
  assert.throws(() => selectPharmaIssueLots({
    ...input, batches: [empty, otherReceipt],
  }), /Available: 0, requested: 120/)
})
