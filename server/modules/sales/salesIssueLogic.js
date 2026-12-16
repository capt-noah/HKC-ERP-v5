export function calculateAmount(quantity, unitPrice) {
  const qty = Number(quantity)
  const price = Number(unitPrice)
  if (!Number.isFinite(qty) || !Number.isFinite(price)) return 0
  return Math.round(qty * price * 100) / 100
}

export function parseExpiryDate(value) {
  if (!value) return null
  if (/^\d{4}-\d{2}$/.test(value)) {
    const [year, month] = value.split("-").map(Number)
    return new Date(Date.UTC(year, month, 0))
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T00:00:00.000Z`)
  }
  return null
}

export function isExpiredBatch(expiry, today = new Date()) {
  const expiryDate = parseExpiryDate(expiry)
  if (!expiryDate) return false
  const current = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
  return expiryDate < current
}

export function availableBatchesForProduct(product, warehouseId, today = new Date()) {
  const warehouseQty = new Map((product.stockBreakdown || []).map((row) => [row.warehouse, Number(row.qty || 0)]))
  if (!warehouseQty.has(warehouseId)) return []
  const warehouseAvailable = Number(warehouseQty.get(warehouseId) || 0)

  return (product.batches || [])
    .map((batch) => ({
      batch_id: batch.batchNo,
      batch_no: batch.batchNo,
      item_id: product.id,
      item_name: product.name,
      warehouse_id: warehouseId,
      available_quantity: Math.min(Number(batch.qty || 0), warehouseAvailable),
      manufacturing_date: batch.manufacturingDate || batch.manufacturing_date || product.manufacturingDate || "",
      expiry: batch.expiry,
      expiry_date: batch.expiry,
      status: batch.status,
      packaging_unit: product.unit,
      unit_price: Number(product.sellingPrice || product.unitCost || 0),
      unit_cost: Number(product.unitCost || 0),
    }))
    .filter((batch) => batch.available_quantity > 0 && batch.status !== "Pending QA" && batch.status !== "Quarantined" && !isExpiredBatch(batch.expiry, today))
    .sort((a, b) => {
      const aDate = parseExpiryDate(a.expiry)?.getTime() ?? Number.MAX_SAFE_INTEGER
      const bDate = parseExpiryDate(b.expiry)?.getTime() ?? Number.MAX_SAFE_INTEGER
      return aDate - bDate
    })
}

export function validateSalesIssueDraft(issue, inputItems) {
  const items = Array.isArray(inputItems) ? inputItems : Array.isArray(issue?.items) ? issue.items : []
  const errors = []
  const fsNo = issue?.fs_no || issue?.fsNo || issue?.id
  const customer = issue?.customer_id || issue?.customer_name || issue?.customer || issue?.customerId
  const warehouse = issue?.warehouse_id || issue?.warehouse
  const date = issue?.sale_date || issue?.issueDate || issue?.date

  if (!fsNo) errors.push("FS No is required.")
  if (!date) errors.push("Date is required.")
  if (!customer) errors.push("Customer is required.")
  if (!warehouse) errors.push("Warehouse is required.")
  if (!Array.isArray(items) || items.length === 0) errors.push("At least one item row is required.")

  const isExport = /wh1|export/i.test(String(warehouse || ""))

  for (const [index, item] of items.entries()) {
    const label = `Row ${index + 1}`
    if (!item.item_id && !item.productId && !item.item_name) errors.push(`${label}: Item is required.`)
    if (!isExport && !item.batch_id && !item.batch_no) errors.push(`${label}: Batch is required.`)
    if (Number(item.quantity ?? item.qty) <= 0) errors.push(`${label}: Quantity must be greater than zero.`)
    if (Number(item.unit_price ?? item.price ?? item.unitPrice) < 0) errors.push(`${label}: Unit price must be greater than or equal to zero.`)
  }

  return errors
}

export function assertBalancedJournal(lines) {
  const debit = lines.reduce((sum, line) => sum + Number(line.debit_amount || 0), 0)
  const credit = lines.reduce((sum, line) => sum + Number(line.credit_amount || 0), 0)
  return Math.round((debit - credit) * 100) === 0
}

export function suggestSalesIssueReference(rows, prefix) {
  const usedNumbers = new Set()
  const paymentType = prefix === "CSI" ? "cash" : "credit"
  let lastFiscal = null
  const manualDates = []

  for (const row of rows) {
    const reference = String(row.reference_no || "").trim().toUpperCase()
    if (!reference) continue
    const fiscal = reference.match(/^(CRSI|CSI)[ -]*(\d{8})$/)
    const cancelled = String(row.status || "").toLowerCase() === "cancelled"
    const dateKey = `${row.sale_date || ""} ${row.created_at || ""}`

    if (fiscal) {
      if (fiscal[1] !== prefix) continue
      const number = Number(fiscal[2])
      usedNumbers.add(number)
      if (!cancelled && (!lastFiscal || dateKey > lastFiscal.dateKey ||
        (dateKey === lastFiscal.dateKey && number > lastFiscal.number))) {
        lastFiscal = { number, dateKey }
      }
      continue
    }

    if (cancelled || /^PS-/.test(reference) || /^EXP-WH[ -](?:PROCESSING|PS)$/i.test(row.warehouse_id || "")) continue

    // The reference series can differ from the invoice payment terms on legacy issues.
    const manualPrefix = reference.match(/^(CRSI|CSI)(?=[^A-Z]|$)/)?.[1]
    if (manualPrefix ? manualPrefix === prefix : String(row.payment_type || "").trim().toLowerCase() === paymentType) {
      manualDates.push(dateKey)
    }
  }

  const subsequentManualCount = lastFiscal ? manualDates.filter((date) => date > lastFiscal.dateKey).length : 0
  const format = (number) => `${prefix}${String(number).padStart(8, "0")}`
  const findAvailable = (start) => {
    while (usedNumbers.has(start)) start += 1
    return format(start)
  }
  const start = (lastFiscal?.number || 0) + 1
  return {
    nextReferenceNo: findAvailable(start + subsequentManualCount),
    plainNextReferenceNo: findAvailable(start),
    subsequentManualCount,
  }
}

export function salesWarehouseKey(value, warehouses = []) {
  const key = String(value || "").trim().toUpperCase()
  const warehouse = warehouses.find((row) => [row.id, row.code, row.name].some(
    (field) => field && String(field).trim().toUpperCase() === key
  ))
  const code = String(warehouse?.code || warehouse?.id || key).toUpperCase()
  const alias = /^(WH1)(?:-AGRI-EXP)?$|^(WH2)(?:-VET-(?:IND|CENTRAL|ALEM))?$|^(WH3)(?:-VET-(?:CHN|REGIONAL|LEBU))?$/.exec(code)
  return alias?.slice(1).find(Boolean) || code
}

export class SalesStockConflict extends Error {
  constructor(message) {
    super(message)
    this.code = "SALES_STOCK_CONFLICT"
  }
}

export function selectPharmaIssueLots({ batches, product, warehouse, warehouses, batchId, batchNo, quantity }) {
  const eligible = batches.filter((batch) => batch.product_id === product.id &&
    salesWarehouseKey(batch.warehouse_id || product.warehouse_id, warehouses) === warehouse &&
    String(batch.qa_status || "").toUpperCase() !== "QUARANTINED")
  const exact = batchId && batchId !== batchNo
  const selected = exact
    ? eligible.filter((batch) => batch.id === batchId &&
        (!batchNo || String(batch.batch_no).toUpperCase() === String(batchNo).toUpperCase()))
    : eligible.filter((batch) => String(batch.batch_no).toUpperCase() === String(batchNo || batchId || "").toUpperCase())
  const description = `${product.name || product.id}, batch ${batchNo || batchId || "not selected"}, ${warehouse}`
  if (!selected.length) throw new SalesStockConflict(`Select a released batch for ${description}.`)

  if (selected.length !== 1) {
    throw new SalesStockConflict(`Multiple lots share ${description}. Select the exact lot before posting.`)
  }

  const [batch] = selected
  const available = Math.max(0, Number(batch.quantity || 0))
  if (Math.round(quantity * 100) > Math.round(available * 100)) {
    throw new SalesStockConflict(`Insufficient stock for ${description}. Available: ${available}, requested: ${quantity}. Select another lot on a separate issue line if needed.`)
  }
  return [{ batch, quantity }]
}

export function creditSettlement(netReceivable, received) {
  const amount_paid = Math.round(Math.max(0, Number(received) || 0) * 100) / 100
  const balance_due = Math.round(Math.max(0, netReceivable - amount_paid) * 100) / 100
  const paid = amount_paid > 0 && balance_due === 0
  return {
    amount_paid,
    balance_due,
    payment_status: paid ? "Paid" : amount_paid > 0 ? "Partially Paid" : "Unpaid",
    settlement_status: paid ? "Fully Settled" : amount_paid > 0 ? "Ongoing" : "Unpaid",
  }
}
