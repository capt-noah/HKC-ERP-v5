import { salesWarehouseKey } from "../sales/salesIssueLogic.js"
import { getMysqlPool } from "../../db/mysqlClient.js"

const pool = getMysqlPool()

export async function checkProductDeletable(productId, conn = pool) {
  const cleanId = String(productId).trim()

  // 1. Check pharma sales issue items
  const [pharmaSales] = await conn.query(
    "SELECT COUNT(*) as cnt FROM `sales_issue_items` WHERE product_id = ? OR item_id = ?",
    [cleanId, cleanId]
  )
  if (pharmaSales[0].cnt > 0) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      salesCount: pharmaSales[0].cnt,
      reason: `Product has ${pharmaSales[0].cnt} sales transaction(s). Deleting it is prohibited to preserve historical invoices, COGS, and General Ledger integrity.`,
    }
  }

  // 2. Check stock movements for outbound sales / dispatch
  const [movements] = await conn.query(
    "SELECT COUNT(*) as cnt FROM `stock_movements` WHERE product_id = ? AND (movement_type IN ('ISSUE', 'OUTBOUND_SALE', 'DISPATCH', 'SALES_ISSUE') OR reference_type = 'SALES_ISSUE')",
    [cleanId]
  )
  if (movements[0].cnt > 0) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      salesCount: movements[0].cnt,
      reason: `Product has ${movements[0].cnt} outbound sale/dispatch movement(s). Deletion is prohibited.`,
    }
  }

  // 3. Check export movements for dispatch / sales
  const [expMov] = await conn.query(
    "SELECT COUNT(*) as cnt FROM `export_warehouse_movements` WHERE product_id = ? AND movement_type IN ('OUTBOUND_DISPATCH', 'DISPATCH', 'SALE', 'OUTBOUND')",
    [cleanId]
  )
  if (expMov[0].cnt > 0) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      salesCount: expMov[0].cnt,
      reason: `Export product has ${expMov[0].cnt} outbound dispatch movement(s). Deletion is prohibited.`,
    }
  }

  return {
    canDelete: true,
    isPermanentlyBlocked: false,
    salesCount: 0,
    reason: "Product has zero sales transactions. Eligible for deletion.",
  }
}

export async function checkBatchDeletable(batchId, conn = pool) {
  const cleanId = String(batchId).trim()

  const [bRows] = await conn.query(
    "SELECT id, product_id, warehouse_id, batch_no FROM `pharma_product_batches` WHERE id = ?",
    [cleanId]
  )
  if (bRows.length === 0) {
    return { canDelete: true, isPermanentlyBlocked: false, reason: "Batch not found." }
  }

  const batch = bRows[0]
  const batchNo = batch.batch_no

  // 1. Check sales_issue_items
  const [salesItems] = await conn.query(`
    SELECT issue.warehouse_id, item.batch_id FROM sales_issue_items item
    JOIN sales_issues issue ON issue.id = item.sales_issue_id
    WHERE item.batch_id = ? OR (
      (item.product_id = ? OR item.item_id = ?) AND
      (item.batch_no = ? OR item.batch_number = ? OR item.batch_id = ?)
      AND NOT EXISTS (SELECT 1 FROM pharma_product_batches other WHERE other.id = item.batch_id)
    )
  `, [cleanId, batch.product_id, batch.product_id, batchNo, batchNo, batchNo])
  const saleCount = salesItems.filter((row) => row.batch_id === cleanId || !row.warehouse_id ||
    salesWarehouseKey(row.warehouse_id) === salesWarehouseKey(batch.warehouse_id)).length
  if (saleCount > 0) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      salesCount: saleCount,
      reason: `Batch '${batchNo}' has been issued in ${saleCount} sales transaction(s). Deleting it is prohibited to preserve sales orders and COGS history.`,
    }
  }

  // 2. Check outbound stock movements
  const [movements] = await conn.query(`
    SELECT source_batch_id, warehouse_id FROM stock_movements
    WHERE product_id = ? AND (source_batch_id = ? OR (NULLIF(source_batch_id, '') IS NULL AND batch_no = ?))
      AND (movement_type IN ('ISSUE', 'OUTBOUND_SALE', 'DISPATCH', 'SALES_ISSUE') OR reference_type = 'SALES_ISSUE')
  `, [batch.product_id, cleanId, batchNo])
  const outboundCount = movements.filter((row) => row.source_batch_id === cleanId || !row.warehouse_id ||
    salesWarehouseKey(row.warehouse_id) === salesWarehouseKey(batch.warehouse_id)).length
  if (outboundCount > 0) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      salesCount: outboundCount,
      reason: `Batch '${batchNo}' has ${outboundCount} outbound sale movement(s). Deletion is prohibited.`,
    }
  }

  return {
    canDelete: true,
    isPermanentlyBlocked: false,
    salesCount: 0,
    reason: `Batch '${batchNo}' has zero sales. Eligible for deletion.`,
  }
}

export async function checkExportMovementDeletable(movementId, conn = pool) {
  const cleanId = String(movementId).trim()

  const [mRows] = await conn.query(
    "SELECT id, product_id, movement_type, voucher_no, net_quantity FROM `export_warehouse_movements` WHERE id = ? LIMIT 1",
    [cleanId]
  )
  if (mRows.length === 0) {
    return { canDelete: true, isPermanentlyBlocked: false, reason: "Movement not found." }
  }

  const mov = mRows[0]
  const mType = String(mov.movement_type || "").toUpperCase()

  if (["DISPATCH", "SALE", "OUTBOUND", "OUTBOUND_DISPATCH"].includes(mType)) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      reason: `Movement '${mov.voucher_no || cleanId}' is an outbound dispatch/sale movement. Deletion is prohibited to preserve sales and export integrity.`,
    }
  }

  if (mType.includes("REJECT") || mType.includes("LOSS")) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      reason: "Use the stock cleaning or difference workflow to reverse this adjustment.",
    }
  }

  return {
    canDelete: true,
    isPermanentlyBlocked: false,
    reason: `Movement '${mov.voucher_no || cleanId}' has zero outbound sales. Eligible for deletion.`,
  }
}

export async function checkStockMovementDeletable(movementId, conn = pool) {
  const cleanId = String(movementId).trim()

  const [mRows] = await conn.query(
    "SELECT id, product_id, batch_no, movement_type, reference_type FROM `stock_movements` WHERE id = ? LIMIT 1",
    [cleanId]
  )
  if (mRows.length === 0) {
    return { canDelete: true, isPermanentlyBlocked: false, reason: "Movement not found." }
  }

  const mov = mRows[0]
  const mType = String(mov.movement_type || "").toUpperCase()
  const rType = String(mov.reference_type || "").toUpperCase()

  if (["ISSUE", "OUTBOUND_SALE", "DISPATCH", "SALES_ISSUE"].includes(mType) || rType === "SALES_ISSUE") {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      reason: `Stock movement '${cleanId}' is an outbound sale/dispatch movement. Deletion is prohibited.`,
    }
  }

  if (!["RECEIPT", "INBOUND", "ENTRY", "OPENING_BALANCE", "ADJUSTMENT_IN", "ADJUSTMENT_OUT"].includes(mType)) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      reason: "Use the original transfer, quarantine, or source-record workflow to correct this movement.",
    }
  }

  return {
    canDelete: true,
    isPermanentlyBlocked: false,
    reason: `Stock movement '${cleanId}' is eligible for deletion.`,
  }
}

export async function checkSalesOrderDeletable(soId) {
  const cleanId = String(soId).trim()

  // 1. Check if sales order is linked to any sales issue (Sales Issues must be deleted first from Sales Issued)
  const [issues] = await pool.query(
    "SELECT COUNT(*) as cnt, GROUP_CONCAT(COALESCE(NULLIF(fs_no, ''), id) SEPARATOR ', ') as fs_list FROM `sales_issues` WHERE sales_order_id = ? OR reference_no = ?",
    [cleanId, cleanId]
  )
  if (issues[0].cnt > 0) {
    const fsDesc = issues[0].fs_list ? ` (${issues[0].fs_list})` : ""
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      requiresApproval: false,
      reason: `Sales Order '${cleanId}' has ${issues[0].cnt} linked Sales Issue(s)${fsDesc}. Delete the Sales Issue from the Sales Issue page first to reverse stock and finance records.`,
    }
  }

  // 2. Check active non-cancelled invoices referencing this sales order without a sales issue
  const [invoices] = await pool.query(
    "SELECT COUNT(*) as cnt FROM `invoices` WHERE sales_order_id = ? AND LOWER(COALESCE(status, '')) != 'cancelled'",
    [cleanId]
  )
  if (invoices[0].cnt > 0) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      requiresApproval: false,
      reason: `Sales Order '${cleanId}' has ${invoices[0].cnt} active linked Invoice(s). Delete the linked Sales Issue or Invoice first.`,
    }
  }

  // 3. Check order stage, delivery_status, and approval_status (no nonexistent `status` column)
  const [soRows] = await pool.query(
    "SELECT id, stage, approval_status, delivery_status FROM `sales_orders` WHERE id = ? OR order_number = ? LIMIT 1",
    [cleanId, cleanId]
  )
  let approvalStatus = "Pending"
  if (soRows.length > 0) {
    const so = soRows[0]
    approvalStatus = String(so.approval_status || "Pending")
    const stage = String(so.stage || "").toLowerCase()
    const deliveryStatus = String(so.delivery_status || "").toLowerCase()
    if (
      ["issued", "delivered", "fulfilled", "completed"].includes(stage) ||
      ["delivered", "fulfilled"].includes(deliveryStatus)
    ) {
      return {
        canDelete: false,
        isPermanentlyBlocked: true,
        requiresApproval: false,
        approvalStatus,
        reason: `Sales Order '${cleanId}' has stage '${so.stage}'. Orders that have been issued or delivered cannot be deleted directly.`,
      }
    }
  }

  const requiresApproval = approvalStatus.toLowerCase() === "approved"
  return {
    canDelete: true,
    isPermanentlyBlocked: false,
    requiresApproval,
    approvalStatus,
    reason: requiresApproval
      ? `Sales Order '${cleanId}' is Approved and has zero Sales Issues. Direct deletion is restricted to Superadmin (Sales Admin must submit a Deletion Request).`
      : `Sales Order '${cleanId}' (${approvalStatus}) has zero Sales Issues and is eligible for deletion.`,
  }
}

export async function checkSalesIssueDeletable(issueId) {
  const cleanId = String(issueId).trim()
  const [rows] = await pool.query(
    "SELECT id, fs_no, issue_number, status, sales_order_id FROM `sales_issues` WHERE id = ? OR fs_no = ? OR issue_number = ? LIMIT 1",
    [cleanId, cleanId, cleanId]
  )

  if (rows.length === 0) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      requiresApproval: false,
      reason: `Sales Issue '${cleanId}' was not found.`,
    }
  }

  const issue = rows[0]
  const idVal = String(issue.id || cleanId).trim()
  const fsVal = String(issue.fs_no || issue.issue_number || idVal).trim()
  const statusVal = String(issue.status || "Draft")
  const isPosted = statusVal.toUpperCase() === "POSTED"

  const [invRows] = await pool.query(
    "SELECT id, invoice_number FROM `invoices` WHERE id IN (?, ?) OR sales_issue_id IN (?, ?) OR fs_no IN (?, ?)",
    [`INV-SI-${idVal}`, `INV-SI-${fsVal}`, idVal, fsVal, idVal, fsVal]
  )
  const invKeys = Array.from(
    new Set(invRows.flatMap((r) => [r.id, r.invoice_number]).filter(Boolean).map(String))
  )

  let paymentIds = []
  if (invKeys.length > 0) {
    const [payRows] = await pool.query(
      "SELECT id FROM `payments` WHERE sales_issue_id IN (?, ?) OR linked_invoice_id IN (?) OR reference IN (?, ?)",
      [idVal, fsVal, invKeys, idVal, fsVal]
    )
    paymentIds = payRows.map((p) => String(p.id))
  } else {
    const [payRows] = await pool.query(
      "SELECT id FROM `payments` WHERE sales_issue_id IN (?, ?) OR reference IN (?, ?)",
      [idVal, fsVal, idVal, fsVal]
    )
    paymentIds = payRows.map((p) => String(p.id))
  }

  const sourceKeys = Array.from(new Set([idVal, fsVal, ...invKeys, ...paymentIds]))
  const jeIds = [
    `JE-SALE-${idVal}`,
    `JE-SALE-${fsVal}`,
    `JE-COGS-${idVal}`,
    `JE-COGS-${fsVal}`,
    ...paymentIds.map((pid) => `JE-PAY-${pid}`),
  ]
  const [jeRows] = await pool.query(
    "SELECT COUNT(DISTINCT id) as cnt FROM `journal_entries` WHERE id IN (?) OR source_id IN (?)",
    [jeIds, sourceKeys]
  )
  const [smRows] = await pool.query(
    "SELECT COUNT(*) as cnt FROM `stock_movements` WHERE reference_type = 'SALES_ISSUE' AND reference_id IN (?, ?)",
    [idVal, fsVal]
  )
  const [expRows] = await pool.query(
    "SELECT COUNT(*) as cnt FROM `export_warehouse_movements` WHERE voucher_no IN (?, ?) AND movement_type = 'OUTBOUND_DISPATCH'",
    [idVal, fsVal]
  )

  const warningSummary = {
    invoices: invRows.length,
    payments: paymentIds.length,
    journalEntries: Number(jeRows[0]?.cnt || 0),
    stockMovements: Number(smRows[0]?.cnt || 0) + Number(expRows[0]?.cnt || 0),
  }

  return {
    canDelete: true,
    isPermanentlyBlocked: false,
    requiresApproval: isPosted,
    status: statusVal,
    fsNo: fsVal,
    salesOrderId: issue.sales_order_id || null,
    warningSummary,
    reason: isPosted
      ? `Deleting Posted Sales Issue '${fsVal}' reverses inventory deductions and removes ${warningSummary.invoices} invoice(s), ${warningSummary.payments} payment(s), and ${warningSummary.journalEntries} journal entry/entries.`
      : `Sales Issue '${fsVal}' (${statusVal}) is eligible for direct deletion.`,
  }
}

export async function checkPurchaseOrderDeletable(poId) {
  const cleanId = String(poId).trim()

  // 1. Check if PO has received stock movements
  const [movements] = await pool.query(
    "SELECT COUNT(*) as cnt FROM `stock_movements` WHERE reference_type = 'purchase_order' AND reference_id = ?",
    [cleanId]
  )
  if (movements[0].cnt > 0) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      reason: `Purchase Order '${cleanId}' has already received inventory into the warehouse (${movements[0].cnt} stock movement). Deletion is prohibited.`,
    }
  }

  // 2. Check if PO has vendor invoices
  const [invoices] = await pool.query(
    "SELECT COUNT(*) as cnt FROM `invoices` WHERE purchase_order_id = ?",
    [cleanId]
  )
  if (invoices[0].cnt > 0) {
    return {
      canDelete: false,
      isPermanentlyBlocked: true,
      reason: `Purchase Order '${cleanId}' has linked invoice(s). Deletion is prohibited.`,
    }
  }

  // 3. Check PO status
  const [poRows] = await pool.query(
    "SELECT id, status FROM `purchase_orders` WHERE id = ? LIMIT 1",
    [cleanId]
  )
  if (poRows.length > 0) {
    const po = poRows[0]
    const st = String(po.status || "").toLowerCase()
    if (["received", "fulfilled", "partially received"].includes(st)) {
      return {
        canDelete: false,
        isPermanentlyBlocked: true,
        reason: `Purchase Order '${cleanId}' has status '${po.status}'. Orders with received goods cannot be deleted.`,
      }
    }
  }

  return {
    canDelete: true,
    isPermanentlyBlocked: false,
    reason: `Purchase Order '${cleanId}' has zero received goods. Eligible for deletion.`,
  }
}

export async function validateRecordDeletable(resource, id) {
  const normResource = String(resource).trim().toLowerCase()
  if (normResource === "pharma_products" || normResource === "export_products") {
    return await checkProductDeletable(id)
  }
  if (normResource === "pharma_product_batches") {
    return await checkBatchDeletable(id)
  }
  if (normResource === "export_warehouse_movements") {
    return await checkExportMovementDeletable(id)
  }
  if (normResource === "stock_movements") {
    return await checkStockMovementDeletable(id)
  }
  if (normResource === "sales_orders") {
    return await checkSalesOrderDeletable(id)
  }
  if (normResource === "sales_issues" || normResource === "sales-issues") {
    return await checkSalesIssueDeletable(id)
  }
  if (normResource === "purchase_orders") {
    return await checkPurchaseOrderDeletable(id)
  }
  // All other records default to eligible
  return { canDelete: true, isPermanentlyBlocked: false, reason: "Eligible" }
}
