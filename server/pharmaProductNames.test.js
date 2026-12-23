import assert from "node:assert/strict"
import test from "node:test"
import { canonicalPharmaAlias } from "./modules/inventory/pharmaProductNames.js"
import { displayPharmaOrderItems } from "./modules/inventory/displayPharmaOrderItems.js"

test("approved ASHIENRO aliases normalize without conflating other strengths or formulations", () => {
  for (const alias of ["ASHIENRO BH", "ASHIENRO-BH", "Ashinero B.H."]) assert.equal(canonicalPharmaAlias(alias), "ASHIENRO BH")
  for (const alias of ["ASHIENRO 10%", "ASHINERO 10 % ORAL", "ASHINERO %10 — ORAL"]) assert.equal(canonicalPharmaAlias(alias), "ASHIENRO 10%")
  for (const name of ["ASHINERO", "ASHIENRO 1.0%", "ASHIENRO 20%", "ASHIENRO 10% INJECTION", "ASHIENRO BH 100ML"]) assert.equal(canonicalPharmaAlias(name), null)
})

test("historical order line display follows the linked product ID", async () => {
  const order = { id: "SO-1", items: [
    { productId: "bh", name: "ASHIENRO-BH", quantity: 10 },
    { productId: "unrelated", name: "ASHIENRO-BH", quantity: 1 },
  ] }
  const [mapped] = await displayPharmaOrderItems([order], {
    async query(_sql, args) {
      assert.deepEqual(args, [["bh", "unrelated"]])
      return [[{ id: "bh", name: "ASHIENRO BH" }, { id: "unrelated", name: "Different product" }]]
    },
  })
  assert.deepEqual(mapped.items, [{ ...order.items[0], name: "ASHIENRO BH" }, order.items[1]])
  assert.equal(order.items[0].name, "ASHIENRO-BH")
})
