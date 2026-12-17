import { deleteIntakeJournals, sameStockWarehouse, syncPharmaStockAfterDeletion } from "./inventoryDeletion.js"
import { pool } from "../../db/client.js"
import { withTransaction } from "../../db/transactionHelper.js"
import { getTableColumns, normalizeBodyToDbColumns, sanitizeSqlValue, unwrapRow } from "../../db/dbUtils.js"
import { getLocalDateString } from "../../utils/dateUtils.js"
import { getDefaultWarehouseForType } from "../../utils/warehouseUtils.js"
import { checkExportMovementDeletable, checkStockMovementDeletable } from "../governance/deletionGuardrails.js"

export async function listMovements(query = {}, tableName = "stock_movements") {
  let sql = `SELECT * FROM \`${tableName}\``
  const params = []
  const conditions = []

  const prodId = query.product_id || query.productId || query.commodity_id || query.commodityId
  if (prodId) {
    conditions.push("product_id = ?")
    params.push(prodId)
  }
  if (query.warehouse_id || query.warehouseId) {
    conditions.push("warehouse_id = ?")
    params.push(query.warehouse_id || query.warehouseId)
  }
  if (query.movement_type || query.type) {
    conditions.push("movement_type = ?")
    params.push(query.movement_type || query.type)
  }

  if (conditions.length > 0) {
    sql += " WHERE " + conditions.join(" AND ")
  }
  sql += " ORDER BY created_at DESC"

  const [rows] = await pool.query(sql, params)
  return { status: 200, body: rows.map((r) => unwrapRow(r, "relational")) }
}

export async function getMovement(id, tableName = "stock_movements") {
  const cleanId = String(id).trim()
  const [rows] = await pool.query(`SELECT * FROM \`${tableName}\` WHERE id = ?`, [cleanId])
  if (rows.length === 0) return { status: 404, body: { error: `Movement '${cleanId}' not found in ${tableName}.` } }
  return { status: 200, body: unwrapRow(rows[0], "relational") }
}

export async function recordMovement(body = {}, tableName = "stock_movements") {
  const movementId = body.id || `MOV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const payload = { ...body, id: movementId }

  if (tableName === "export_warehouse_movements") {
    if (!payload.product_id && payload.commodity_id) {
      payload.product_id = payload.commodity_id
    }
    if (payload.quantity_bags !== undefined && payload.net_quantity === undefined) {
      payload.net_quantity = payload.quantity_bags
    }
    if (payload.driver_name && !payload.party_name) {
      payload.party_name = payload.driver_name
    }
    if (payload.truck_plate && !payload.plate_number) {
      payload.plate_number = payload.truck_plate
    }
    if (!payload.warehouse_id && payload.product_id) {
      const [prodRows] = await pool.query("SELECT warehouse_id FROM export_products WHERE id = ?", [payload.product_id])
      if (prodRows.length > 0 && prodRows[0].warehouse_id) {
        payload.warehouse_id = prodRows[0].warehouse_id
      } else {
        payload.warehouse_id = await getDefaultWarehouseForType("EXPORT_WH")
      }
    }
  }

  if (tableName === "stock_movements") {
    if (!payload.warehouse_id && payload.product_id) {
      const [prodRows] = await pool.query("SELECT warehouse_id FROM pharma_products WHERE id = ?", [payload.product_id])
      if (prodRows.length > 0 && prodRows[0].warehouse_id) {
        payload.warehouse_id = prodRows[0].warehouse_id
      } else {
        payload.warehouse_id = await getDefaultWarehouseForType("PHARMA_WH")
      }
    }
    if (payload.batch_number && !payload.batch_no) {
      payload.batch_no = payload.batch_number
    }
    if (payload.reason && !payload.notes) {
      payload.notes = payload.reason
    } else if (payload.reason && payload.notes && !payload.notes.includes(payload.reason)) {
      payload.notes = `${payload.notes} (${payload.reason})`
    }
  }

  const validCols = await getTableColumns(tableName)
  const normalized = normalizeBodyToDbColumns(payload, validCols)

  if (!normalized.movement_date) {
    normalized.movement_date = getLocalDateString()
  }
  if (tableName === "stock_movements" && validCols?.has("intake_date") && !normalized.intake_date
    && ["RECEIPT", "INBOUND", "ENTRY", "OPENING_BALANCE"].includes(String(normalized.movement_type || "").toUpperCase())) {
    normalized.intake_date = normalized.movement_date
  }

  return await withTransaction(async (conn) => {
    const insertCols = Object.keys(normalized).filter((k) => k !== "created_at" && k !== "updated_at" && (!validCols || validCols.has(k)))
    const placeholders = insertCols.map(() => "?").join(", ")
    const values = insertCols.map((k) => sanitizeSqlValue(normalized[k]))

    await conn.query(
      `INSERT INTO \`${tableName}\` (\`${insertCols.join("`, `")}\`) VALUES (${placeholders})`,
      values
    )

    // Decrement export product net stock on reject deduction
    if (tableName === "export_warehouse_movements" && normalized.product_id && normalized.net_quantity) {
      if (normalized.movement_type === "REJECT_DEDUCTION" || String(normalized.movement_type).toUpperCase().includes("REJECT")) {
        await conn.query(
          "UPDATE export_products SET quantity = GREATEST(0, quantity - ?), updated_at = NOW(3) WHERE id = ?",
          [Number(normalized.net_quantity), normalized.product_id]
        )
      }
    }

    const [rows] = await conn.query(`SELECT * FROM \`${tableName}\` WHERE id = ?`, [movementId])
    return { status: 201, body: unwrapRow(rows[0], "relational") }
  })
}

export async function updateMovement(id, updates = {}, tableName = "stock_movements") {
  const cleanId = String(id).trim()
  const payload = { ...updates }
  if (tableName === "export_warehouse_movements") {
    if (!payload.reason && payload.notes) {
      payload.reason = payload.notes
    }
    if (payload.quantity_bags !== undefined && payload.net_quantity === undefined) {
      payload.net_quantity = payload.quantity_bags
    }
    if (payload.driver_name && !payload.party_name) {
      payload.party_name = payload.driver_name
    }
    if (payload.truck_plate && !payload.plate_number) {
      payload.plate_number = payload.truck_plate
    }
  }
  const validCols = await getTableColumns(tableName)
  const normalized = normalizeBodyToDbColumns(payload, validCols)

  return await withTransaction(async (conn) => {
    const updateCols = Object.keys(normalized).filter(
      (k) => k !== "id" && k !== "created_at" && (!validCols || validCols.has(k))
    )

    if (updateCols.length > 0) {
      const setClauses = updateCols.map((c) => `\`${c}\` = ?`).join(", ")
      const values = updateCols.map((k) => sanitizeSqlValue(normalized[k]))
      values.push(cleanId)
      await conn.query(`UPDATE \`${tableName}\` SET ${setClauses}, updated_at = NOW(3) WHERE id = ?`, values)
    }

    const [rows] = await conn.query(`SELECT * FROM \`${tableName}\` WHERE id = ?`, [cleanId])
    if (rows.length === 0) return { status: 404, body: { error: `Movement '${cleanId}' not found in ${tableName}.` } }
    return { status: 200, body: unwrapRow(rows[0], "relational") }
  })
}

export async function deleteMovement(id, tableName = "stock_movements") {
  const cleanId = String(id).trim()
  const isExport = tableName === "export_warehouse_movements"
  const productTable = isExport ? "export_products" : "pharma_products"
  const conflict = (error) => ({ status: 409, body: { error } })

  return await withTransaction(async (conn) => {
    const [target] = await conn.query(`SELECT product_id FROM \`${tableName}\` WHERE id = ?`, [cleanId])
    const [products] = target.length
      ? await conn.query(`SELECT * FROM \`${productTable}\` WHERE id = ? FOR UPDATE`, [target[0].product_id])
      : [[]]
    const [existing] = await conn.query(`SELECT * FROM \`${tableName}\` WHERE id = ? FOR UPDATE`, [cleanId])
    if (!existing.length) return { status: 404, body: { error: `Movement '${cleanId}' was not found.` } }
    const row = existing[0]
    const product = products[0]
    if (row.product_id !== target[0]?.product_id) return conflict("The movement changed. Refresh and try again.")

    const guard = isExport ? await checkExportMovementDeletable(cleanId, conn) : await checkStockMovementDeletable(cleanId, conn)
    if (!guard.canDelete) {
      return { status: 403, body: { error: guard.reason, isPermanentlyBlocked: true } }
    }

    if (!isExport && product) {
      const type = String(row.movement_type).toUpperCase()
      const quantity = Math.abs(Number(row.quantity || 0))
      const delta = type === "ADJUSTMENT_OUT" ? quantity : -quantity
      const [batches] = await conn.query("SELECT * FROM pharma_product_batches WHERE product_id = ? FOR UPDATE", [product.id])
      const matches = batches.filter((batch) =>
        sameStockWarehouse(batch.warehouse_id || product.warehouse_id, row.warehouse_id || product.warehouse_id)
        && (row.source_batch_id
          ? batch.id === row.source_batch_id
          : String(batch.batch_no || "").toLowerCase() === String(row.batch_no || "").toLowerCase())
      )
      if ((batches.length || row.source_batch_id) && matches.length !== 1) {
        return conflict("The movement does not identify one stock batch in this warehouse. Correct its batch link before deleting.")
      }
      const batch = matches[0]
      const remaining = Number(batch?.quantity ?? product.quantity ?? 0) + delta
      if (remaining < 0) return conflict("Stock from this receipt has already been used. Deleting it would make the batch balance negative.")
      if (String(batch?.qa_status).toLowerCase() === "quarantined") {
        return conflict("Resolve the batch quarantine before deleting the stock movement.")
      }
      const [later] = await conn.query(`
        SELECT id, warehouse_id, balance_after FROM stock_movements
        WHERE product_id = ? AND (movement_date, created_at, id) > (?, ?, ?)
        ORDER BY movement_date, created_at, id FOR UPDATE
      `, [row.product_id, row.movement_date, row.created_at, cleanId])
      const sameWarehouseRows = later.filter((entry) => sameStockWarehouse(entry.warehouse_id, row.warehouse_id) && entry.balance_after != null)
      if (sameWarehouseRows.some((entry) => Number(entry.balance_after) + delta < 0)) {
        return conflict("Deleting this movement would make a later stock balance negative.")
      }
      if (batch) {
        await conn.query("UPDATE pharma_product_batches SET quantity = ?, updated_at = NOW(3) WHERE id = ?", [remaining, batch.id])
      }
      if (sameWarehouseRows.length) {
        await conn.query("UPDATE stock_movements SET balance_after = balance_after + ?, updated_at = NOW(3) WHERE id IN (?)",
          [delta, sameWarehouseRows.map((entry) => entry.id)])
      }
      await syncPharmaStockAfterDeletion(conn, product, remaining)
    }

    const isExportReceipt = ["INBOUND_RECEIPT", "GRV_ENTRY", "ENTRY", "RECEIPT"].includes(String(row.movement_type).toUpperCase())
    if (isExport && isExportReceipt && Number(row.net_quantity) < Number(row.gross_quantity)) {
      return conflict("This receipt has been used or adjusted. Correct the linked dispatch or cleaning difference before deleting it.")
    }

    await conn.query(`DELETE FROM \`${tableName}\` WHERE id = ?`, [cleanId])
    const deletedJournalEntries = await deleteIntakeJournals(conn, [cleanId])

    if (isExport && product) {
      const [[totals]] = await conn.query(`
        SELECT COALESCE(SUM(net_quantity), 0) AS quantity,
          COALESCE(SUM(net_quantity * unit_price), 0) AS value
        FROM export_warehouse_movements
        WHERE product_id = ? AND UPPER(movement_type) IN ('INBOUND_RECEIPT','GRV_ENTRY','ENTRY','RECEIPT')
      `, [row.product_id])
      const quantity = Number(totals.quantity)
      const value = Number(totals.value)
      const cost = quantity > 0 ? Math.round(value / quantity * 100) / 100 : product.unit_cost
      const status = quantity === 0 ? "Out of Stock" : quantity < 20 ? "Low Stock" : "In Stock"
      await conn.query(`
        UPDATE export_products SET quantity = ?, total_quantity = ?, total_stock_value = ?,
          unit_cost = ?, status = ?, updated_at = NOW(3)
        WHERE id = ?
      `, [quantity, quantity + Number(product.quantity_sold || 0), value, cost, status, row.product_id])
    }

    return { status: 200, body: { success: true, deletedJournalEntries } }
  })
}

export async function updateMovementDifference(id, body = {}, tableName = "export_warehouse_movements") {
  const cleanId = String(id).trim()
  const diffQty = Number(
    body.differenceQty !== undefined
      ? body.differenceQty
      : body.rejectQuantity !== undefined
      ? body.rejectQuantity
      : body.reject_quantity !== undefined
      ? body.reject_quantity
      : 0
  )
  const notes = body.notes || body.reason || null

  return await withTransaction(async (conn) => {
    const [existing] = await conn.query(`SELECT * FROM \`${tableName}\` WHERE id = ?`, [cleanId])
    if (existing.length === 0) {
      return { status: 404, body: { error: `Movement '${cleanId}' not found in ${tableName}.` } }
    }

    const row = existing[0]
    const oldDiff = Number(row.reject_quantity || 0)
    const deltaDiff = diffQty - oldDiff

    let newReason = row.reason
    if (notes) {
      if (!newReason) {
        newReason = `[Diff: ${diffQty} Qtl - ${notes}]`
      } else if (newReason.includes("[Diff:")) {
        newReason = newReason.replace(/\[Diff:[^\]]+\]/, `[Diff: ${diffQty} Qtl - ${notes}]`)
      } else {
        newReason = `${newReason} [Diff: ${diffQty} Qtl - ${notes}]`
      }
    } else if (diffQty === 0 && newReason && newReason.includes("[Diff:")) {
      newReason = newReason.replace(/\[Diff:[^\]]+\]/, "").trim()
    }

    await conn.query(
      `UPDATE \`${tableName}\` SET reject_quantity = ?, reason = ?, updated_at = NOW(3) WHERE id = ?`,
      [diffQty, newReason, cleanId]
    )

    // Adjust export product quantity and underlying GRV inbound batches if difference changed
    if (tableName === "export_warehouse_movements" && row.product_id && deltaDiff !== 0) {
      if (deltaDiff > 0) {
        // Deduct extra difference quantity from active GRV entries (FIFO)
        let remainingToDeduct = deltaDiff
        const [grvs] = await conn.query(
          "SELECT * FROM `export_warehouse_movements` WHERE product_id = ? AND (movement_type = 'GRV_ENTRY' OR movement_type = 'entry') AND net_quantity > 0 ORDER BY movement_date ASC, created_at ASC",
          [row.product_id]
        )
        for (const grv of grvs) {
          if (remainingToDeduct <= 0) break
          const currentNet = Number(grv.net_quantity || 0)
          const deduct = Math.min(currentNet, remainingToDeduct)
          remainingToDeduct -= deduct
          const newNet = Math.max(0, currentNet - deduct)
          await conn.query(
            "UPDATE `export_warehouse_movements` SET net_quantity = ?, updated_at = NOW(3) WHERE id = ?",
            [newNet, grv.id]
          )
        }
      } else {
        // Restore difference quantity back to GRV entries (LIFO restore up to gross_quantity)
        let remainingToRestore = Math.abs(deltaDiff)
        const [grvs] = await conn.query(
          "SELECT * FROM `export_warehouse_movements` WHERE product_id = ? AND (movement_type = 'GRV_ENTRY' OR movement_type = 'entry') AND net_quantity < gross_quantity ORDER BY movement_date DESC, created_at DESC",
          [row.product_id]
        )
        for (const grv of grvs) {
          if (remainingToRestore <= 0) break
          const currentNet = Number(grv.net_quantity || 0)
          const gross = Number(grv.gross_quantity || 0)
          const availableRoom = Math.max(0, gross - currentNet)
          const restore = Math.min(availableRoom, remainingToRestore)
          remainingToRestore -= restore
          const newNet = currentNet + restore
          await conn.query(
            "UPDATE `export_warehouse_movements` SET net_quantity = ?, updated_at = NOW(3) WHERE id = ?",
            [newNet, grv.id]
          )
        }
      }

      // Recompute physical quantity and inventory stock valuation from active GRVs
      const [activeGrvs] = await conn.query(
        "SELECT COALESCE(SUM(net_quantity), 0) as total_qty, COALESCE(SUM(net_quantity * unit_price), 0) as total_val FROM `export_warehouse_movements` WHERE product_id = ? AND (movement_type = 'GRV_ENTRY' OR movement_type = 'entry')",
        [row.product_id]
      )
      const activeQty = Number(activeGrvs[0]?.total_qty || 0)
      const activeVal = Number(activeGrvs[0]?.total_val || 0)
      const weightedCost = activeQty > 0 ? Math.round((activeVal / activeQty) * 100) / 100 : Number(row.unit_price || 0)

      await conn.query(
        "UPDATE export_products SET quantity = ?, total_stock_value = ?, unit_cost = ?, status = ?, updated_at = NOW(3) WHERE id = ?",
        [
          activeQty,
          activeVal,
          weightedCost,
          activeQty === 0 ? "Out of Stock" : activeQty < 20 ? "Low Stock" : "In Stock",
          row.product_id,
        ]
      )
    }

    const [rows] = await conn.query(`SELECT * FROM \`${tableName}\` WHERE id = ?`, [cleanId])
    return { status: 200, body: unwrapRow(rows[0], "relational") }
  })
}
