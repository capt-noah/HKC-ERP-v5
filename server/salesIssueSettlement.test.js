import assert from "node:assert/strict"
import test from "node:test"
import { creditSettlement } from "./modules/sales/salesIssueLogic.js"

test("credit settlement follows the incoming payment amount", () => {
  assert.deepEqual(creditSettlement(132000, 0), {
    amount_paid: 0,
    balance_due: 132000,
    payment_status: "Unpaid",
    settlement_status: "Unpaid",
  })
  assert.equal(creditSettlement(132000, 60000).settlement_status, "Ongoing")
  assert.equal(creditSettlement(132000, 131999.99).settlement_status, "Ongoing")
  assert.equal(creditSettlement(349800, 349800).settlement_status, "Fully Settled")
  assert.equal(creditSettlement(0, 0).settlement_status, "Unpaid")
})
