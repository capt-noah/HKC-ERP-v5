import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { pool } from "../db/client.js"

const [, , file, flag] = process.argv
assert(file && (!flag || flag === "--apply"), "Usage: node server/scripts/reconcileSalesIssueStock.js manifest.json [--apply]")

const manifest = JSON.parse(await readFile(file, "utf8"))
const selected = manifest.filter((line) => line.verified === true)
assert(selected.length, "No confirmed dispatch allocations in the manifest.")
assert.equal(new Set(selected.map((line) => line.movement_id)).size, selected.length, "Duplicate movement in manifest.")

const cents = (value) => Math.round(Number(value) * 100)
const extended = (quantity, cost) => Math.round(cents(quantity) * cents(cost) / 100)
const decimal = (value) => (value / 100).toFixed(2)
const sum = (rows, key) => rows.reduce((total, row) => total + cents(row[key]), 0)
const json = (value) => value ? (typeof value === "string" ? JSON.parse(value) : value) : {}
const byPosting = selected.toSorted((a, b) => a.movement_id.localeCompare(b.movement_id))

async function reconcile(conn) {
  const one = async (sql, params) => {
    const [rows] = await conn.query(sql, params)
    assert.equal(rows.length, 1, `Expected one matching record for ${params[0]}`)
    return rows[0]
  }

  const soldChanges = new Map()
  const journalChanges = new Map()
  const lockedBatches = new Map()
  const originalQuantities = new Map()
  const batch = async (allocation, productId, warehouse, expectedBatches) => {
    const { batch_id: id, quantity } = allocation
    assert(typeof id === "string" && Number.isFinite(quantity) && quantity > 0 && cents(quantity) / 100 === quantity, "Enter a lot ID and a positive quantity in units.")
    const row = lockedBatches.get(id) || await one("SELECT * FROM pharma_product_batches WHERE id = ? FOR UPDATE", [id])
    if (!lockedBatches.has(id)) {
      originalQuantities.set(id, cents(row.quantity))
      lockedBatches.set(id, row)
    }
    assert.equal(originalQuantities.get(id), cents(allocation.expected_quantity), `Review the current balance of ${id}`)
    assert.equal(cents(row.unit_cost), cents(allocation.unit_cost), `Review the cost of ${id}`)
    assert.equal(row.product_id, productId, `Wrong product in lot ${id}`)
    assert.equal(row.warehouse_id, warehouse, `Wrong warehouse in lot ${id}`)
    if (expectedBatches) assert(expectedBatches.includes(row.batch_no), `Lot ${id} was absent from the original movement.`)
    return row
  }
  const addSold = (id, delta) => soldChanges.set(id, (soldChanges.get(id) || 0) + delta)

  for (const line of byPosting) {
    const { fs, movement_id: movementId, quantity, issued, restore } = line
    assert(Array.isArray(issued) && Array.isArray(restore), `Confirm issue and restore lots for ${fs}`)
    assert.equal(sum(issued, "quantity"), cents(quantity), `Incomplete dispatch allocation for ${fs}`)
    assert.equal(sum(restore, "quantity"), line.recorded_warehouse === line.warehouse ? cents(quantity) : 0,
      `Wrong restore quantity for ${fs}. The emptied WH2 transfer lots receive zero.`)
    const issue = await one("SELECT * FROM sales_issues WHERE fs_no = ? FOR UPDATE", [fs])
    assert.equal(issue.status, "Posted", `Issue ${fs} is no longer posted`)
    const move = await one("SELECT * FROM stock_movements WHERE id = ? FOR UPDATE", [movementId])
    assert.equal(move.reference_type, "SALES_ISSUE")
    assert.equal(move.movement_type, "ISSUE")
    assert.equal(move.reference_id, fs)
    assert.equal(move.product_id, line.recorded_product, "Original movement changed or has already been corrected.")
    assert.equal(move.warehouse_id, line.recorded_warehouse)
    assert.equal(move.batch_no, line.recorded_batches)
    assert.equal(cents(move.quantity), cents(quantity))
    assert.equal(cents(move.unit_cost), cents(line.recorded_unit_cost))
    const [[expected]] = await conn.query(
      "SELECT SUM(quantity) AS quantity FROM sales_issue_items WHERE sales_issue_id = ? AND product_id = ? AND batch_no = ?",
      [issue.id, line.expected_product, line.issue_batch]
    )
    const used = byPosting.filter((r) => r.fs === fs && r.expected_product === line.expected_product && r.issue_batch === line.issue_batch)
    assert(sum(used, "quantity") <= cents(expected.quantity), `Issue line quantities changed for ${fs}`)

    for (const allocation of restore) {
      const row = await batch(allocation, line.recorded_product, line.recorded_warehouse, move.batch_no.split(", "))
      row.quantity = decimal(cents(row.quantity) + cents(allocation.quantity))
    }
    let correctedCost = 0
    for (const [index, allocation] of issued.entries()) {
      const row = await batch(allocation, line.expected_product, line.warehouse)
      assert.notEqual(String(row.qa_status).toUpperCase(), "QUARANTINED")
      assert(cents(row.quantity) >= cents(allocation.quantity), `Insufficient quantity in ${row.id}`)
      row.quantity = decimal(cents(row.quantity) - cents(allocation.quantity))
      correctedCost += extended(allocation.quantity, allocation.unit_cost)
      const notes = `${move.notes || ""}\nStock reconciliation: original movement ${move.id}, ${move.product_id} / ${move.warehouse_id} / ${move.batch_no} / ${move.quantity}.`.trim()
      if (index === 0) {
        await conn.query(
          `UPDATE stock_movements SET product_id=?, warehouse_id=?, batch_no=?, source_batch_id=?,
            quantity=?, unit_cost=?, unit_price=?, expiry_date=?, mfg_date=?, notes=? WHERE id=?`,
          [row.product_id, row.warehouse_id, row.batch_no, row.id, allocation.quantity, allocation.unit_cost,
            allocation.unit_cost, row.expiry_date, row.mfg_date, notes, movementId]
        )
      } else {
        await conn.query(
          `INSERT INTO stock_movements (id, product_id, warehouse_id, batch_no, source_batch_id,
            quantity, unit_cost, unit_price, expiry_date, mfg_date, notes, movement_type, balance_after,
            reference_type, reference_id, selling_price, party, performed_by, movement_date, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, movement_type, balance_after,
             reference_type, reference_id, selling_price, party, performed_by, movement_date, created_at
           FROM stock_movements WHERE id=?`,
          [`${movementId}-R${index}`, row.product_id, row.warehouse_id, row.batch_no, row.id, allocation.quantity,
            allocation.unit_cost, allocation.unit_cost, row.expiry_date, row.mfg_date, notes, movementId]
        )
      }
    }
    if (line.update_issue_batch) {
      assert.equal(issued.length, 1, `Expected a single replacement lot for ${fs}`)
      const destination = lockedBatches.get(issued[0].batch_id)
      const [orderRows] = await conn.query("SELECT items FROM sales_orders WHERE id = ? FOR UPDATE", [issue.sales_order_id])
      const orderedItems = json(orderRows[0]?.items)
      assert(Array.isArray(orderedItems) && orderedItems.some((item) =>
        item.productId === line.expected_product && item.batch_no === destination.batch_no &&
          cents(item.qty ?? item.quantity) === cents(quantity)
      ), `Replacement lot does not agree with the linked order for ${fs}`)
      const [update] = await conn.query(
        `UPDATE sales_issue_items SET batch_id=?, batch_no=?, batch_number=?
         WHERE sales_issue_id=? AND product_id=? AND batch_no=? AND quantity=?`,
        [destination.id, destination.batch_no, destination.batch_no,
          issue.id, line.expected_product, line.issue_batch, quantity]
      )
      assert.equal(update.affectedRows, 1, `Expected one Sales Issue line to update for ${fs}`)
    }
    addSold(line.recorded_product, -cents(quantity))
    addSold(line.expected_product, cents(quantity))
    journalChanges.set(fs, (journalChanges.get(fs) || 0) + correctedCost - extended(quantity, move.unit_cost))
    console.log(`${fs}: ${quantity} from ${line.recorded_name} (${line.recorded_warehouse}) to ${line.product_name} (${line.warehouse})`)
  }

  for (const row of lockedBatches.values()) {
    await conn.query("UPDATE pharma_product_batches SET quantity = ? WHERE id = ?", [row.quantity, row.id])
  }

  const entries = /^(RECEIPT|INBOUND|ENTRY|OPENING_BALANCE|ADJUSTMENT_IN|TRANSFER_IN)$/
  const exits = /^(ISSUE|OUTBOUND|DISPATCH|ADJUSTMENT_OUT|TRANSFER_OUT|QUARANTINE)$/
  for (const [id, soldChange] of soldChanges) {
    const product = await one("SELECT * FROM pharma_products WHERE id=? FOR UPDATE", [id])
    const [batches] = await conn.query(
      "SELECT quantity, unit_cost FROM pharma_product_batches WHERE product_id=? AND COALESCE(qa_status, '') <> 'Quarantined' FOR UPDATE", [id]
    )
    const qty = sum(batches, "quantity")
    const sold = cents(product.quantity_sold) + soldChange
    assert(sold >= 0 && qty >= 0, `Negative product totals for ${id}`)
    const [ledger] = await conn.query(
      "SELECT id, movement_type, quantity, balance_after FROM stock_movements WHERE product_id=? ORDER BY created_at, id FOR UPDATE", [id]
    )
    let balance = 0
    for (const move of ledger) {
      assert(entries.test(move.movement_type) || exits.test(move.movement_type), `Review movement type ${move.movement_type}`)
      balance += (entries.test(move.movement_type) ? 1 : -1) * cents(move.quantity)
      assert(balance >= 0, `Negative historical stock at ${move.id}. Check the dispatch and receipt records.`)
      if (balance !== cents(move.balance_after)) {
        await conn.query("UPDATE stock_movements SET balance_after=? WHERE id=?", [decimal(balance), move.id])
      }
    }
    assert.equal(balance, qty, `Ledger and batch balances disagree for ${id}`)
    const cost = batches.reduce((total, b) => total + extended(b.quantity, b.unit_cost), 0)
    const weighted = qty > 0 ? decimal(Math.round(cost * 100 / qty)) : product.unit_cost
    await conn.query(
      `UPDATE pharma_products SET quantity=?, quantity_sold=?, total_quantity=?, unit_cost=?,
        number_of_cartons=?, status=? WHERE id=?`,
      [decimal(qty), decimal(sold), decimal(qty + sold), weighted,
        Math.floor(qty / 100 / (Number(product.quantity_per_pack) || 1)), qty === 0 ? "Out of Stock" : qty < 2000 ? "Low Stock" : "In Stock", id]
    )
  }

  for (const [fs, delta] of journalChanges) {
    const id = `JE-COGS-${fs}`
    const header = await one("SELECT * FROM journal_entries WHERE id=? FOR UPDATE", [id])
    const [lines] = await conn.query("SELECT * FROM journal_entry_lines WHERE journal_entry_id=? FOR UPDATE", [id])
    const prior = cents(header.total_amount)
    const dr = lines.find((l) => cents(l.debit_amount) > 0)
    const cr = lines.find((l) => cents(l.credit_amount) > 0)
    assert(lines.length === 2 && dr && cr && cents(dr.debit_amount) === prior && cents(cr.credit_amount) === prior &&
      cents(dr.credit_amount) === 0 && cents(cr.debit_amount) === 0, `Deduplicate or reconcile ${id} before repairing stock.`)
    const cost = prior + delta
    assert(cost >= 0)
    await conn.query("UPDATE journal_entries SET total_amount=? WHERE id=?", [decimal(cost), id])
    await conn.query("UPDATE journal_entry_lines SET debit_amount=? WHERE id=?", [decimal(cost), dr.id])
    await conn.query("UPDATE journal_entry_lines SET credit_amount=? WHERE id=?", [decimal(cost), cr.id])

    const issue = await one("SELECT id, account_entries FROM sales_issues WHERE fs_no=? FOR UPDATE", [fs])
    const invoice = await one("SELECT id, gl_distribution FROM invoices WHERE sales_issue_id=? FOR UPDATE", [issue.id])
    const cogs = [
      { account_id: dr.account_id, debit: Number(decimal(cost)), credit: 0, description: dr.description },
      { account_id: cr.account_id, debit: 0, credit: Number(decimal(cost)), description: cr.description },
    ]
    const accounts = { ...json(issue.account_entries), cogs_lines: cogs }
    delete accounts.cogs_debit_lines
    delete accounts.cogs_credit_lines
    await conn.query("UPDATE sales_issues SET account_entries=? WHERE id=?", [JSON.stringify(accounts), issue.id])
    await conn.query("UPDATE invoices SET gl_distribution=? WHERE id=?", [
      JSON.stringify({ ...json(invoice.gl_distribution), cogs_lines: cogs }), invoice.id,
    ])
    console.log(`${fs}: COGS ${decimal(prior)} → ${decimal(cost)}`)
  }
}

try {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    await reconcile(conn)
    if (flag === "--apply") {
      await conn.commit()
      console.log("Reconciliation committed.")
    } else {
      await conn.rollback()
      console.log("Preview passed. All changes rolled back.")
    }
  } catch (error) {
    await conn.rollback()
    throw error
  } finally {
    conn.release()
  }
} finally {
  await pool.end()
}
