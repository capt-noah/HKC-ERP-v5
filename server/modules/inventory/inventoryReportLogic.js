import { canonicalPharmaAlias, displayPharmaName } from "./pharmaProductNames.js"
import { getCreditReceived, loadCreditReceiptTotals } from "../sales/creditReceipts.js"
import { pool } from "../../db/client.js"
import { getAllWarehouses } from "../../utils/warehouseUtils.js"
import { getDailyReportNotificationCutoff, getLocalDateString } from "../../utils/dateUtils.js"
import { createSupplierReportLookup, recordedReceiptSupplier, supplierNameKey } from "./supplierReportSuppliers.js"

function canonicalWarehouseKey(val, warehouses = []) {
  if (!val) return ""
  const clean = String(val).trim().toUpperCase()
  const matched = warehouses.find((w) => {
    const id = String(w.id || "").trim().toUpperCase()
    const code = String(w.code || "").trim().toUpperCase()
    const name = String(w.name || "").trim().toUpperCase()
    return id === clean || code === clean || name === clean
  })
  if (matched) return String(matched.id || matched.code).trim().toUpperCase()
  if (/\bWH[-_\s]?0?1\b/i.test(clean) || clean.includes("AGRI-EXP") || clean.includes("MODJO")) return "WH1"
  if (/\bWH[-_\s]?0?2\b/i.test(clean) || clean.includes("VET-ALEM") || clean.includes("ALEM BANK") || clean.includes("VET-IND")) return "WH2"
  if (/\bWH[-_\s]?0?3\b/i.test(clean) || clean.includes("VET-LEBU") || clean.includes("LEBU") || clean.includes("VET-CHN")) return "WH3"
  return clean
}

function resolveWarehouseInfo(rawWh, warehouses = []) {
  const key = canonicalWarehouseKey(rawWh, warehouses)
  const matched = warehouses.find((w) => {
    const wId = String(w.id || "").trim().toUpperCase()
    const wCode = String(w.code || "").trim().toUpperCase()
    const wName = String(w.name || "").trim().toUpperCase()
    const rawUp = String(rawWh || "").trim().toUpperCase()
    return wId === rawUp || wCode === rawUp || wName === rawUp || wId === key
  })
  const wType = matched?.warehouse_type || (key === "WH1" ? "EXPORT_WH" : "PHARMA_WH")
  return {
    warehouseId: matched?.id || rawWh || key || "WH2",
    warehouseCode: matched?.code || matched?.id || rawWh || key || "WH2",
    warehouseName: matched?.name || matched?.code || rawWh || key || "WH2",
    warehouseType: wType,
    canonicalKey: key,
  }
}

function reportWarehouseScope(user, warehouses) {
  const roles = Array.isArray(user?.roles) ? user.roles : [user?.role]
  const ids = Array.isArray(user?.warehouse_ids) ? user.warehouse_ids : [user?.warehouse_id].filter(Boolean)
  return !roles.includes("superadmin") && ids.length
    ? new Set(ids.map((id) => canonicalWarehouseKey(id, warehouses)))
    : null
}

function classifyPharmaMovement(rawType) {
  const t = String(rawType || "").toUpperCase()
  if (t === "RECEIPT" || t === "INBOUND" || t === "ADJUSTMENT_IN" || t === "ENTRY" || t === "OPENING_BALANCE") {
    return "ADDED"
  }
  if (t === "ISSUE" || t === "OUTBOUND" || t === "DISPATCH" || t === "OUTBOUND_DISPATCH" || t === "LEAVE") {
    return "SOLD"
  }
  if (t === "TRANSFER_IN") return "TRANSFER_IN"
  if (t === "TRANSFER_OUT" || t === "TRANSFER") return "TRANSFER_OUT"
  if (t === "QUARANTINE") return "QUARANTINE"
  if (t === "RELEASE") return "RELEASE"
  return "ADJUSTMENT"
}

function classifyExportMovement(rawType, reason = "") {
  const t = String(rawType || "").toUpperCase()
  if (t === "REJECT_DEDUCTION" || t === "REJECT" || /reject|loss|cleaning/i.test(String(reason || ""))) {
    return "ADJUSTMENT"
  }
  if (t === "GRV_ENTRY" || t === "ENTRY" || t === "RECEIPT") {
    return "ADDED"
  }
  if (t === "OUTBOUND_DISPATCH" || t === "ISSUE" || t === "OUTBOUND" || t === "DISPATCH") {
    return "SOLD"
  }
  return "ADJUSTMENT"
}

function normalizeDateStr(rawDate, createdAt) {
  if (rawDate && /^\d{4}-\d{2}-\d{2}/.test(String(rawDate))) {
    return String(rawDate).slice(0, 10)
  }
  if (createdAt) {
    const s = String(createdAt)
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
    const d = new Date(createdAt)
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10)
  }
  return getLocalDateString()
}

export async function getDailyReportTransactions(query = {}, user = null) {
  const warehouses = await getAllWarehouses()

  // Enforce warehouse scoping for non-superadmin inventory users
  const userRoles = Array.isArray(user?.roles) ? user.roles : (user?.role ? [user.role] : [])
  const isSuperAdmin = userRoles.includes("superadmin")
  const userWhIds = Array.isArray(user?.warehouse_ids)
    ? user.warehouse_ids
    : (user?.warehouse_id ? [user.warehouse_id] : [])
  const scopedKeys = (!isSuperAdmin && userWhIds.length > 0)
    ? new Set(userWhIds.map((w) => canonicalWarehouseKey(w, warehouses)))
    : null

  // 1. Query Pharma Stock Movements joined with Pharma Products and Sales Issues
  const [pharmaRows] = await pool.query(`
    SELECT
      sm.*,
      p.name AS prod_name,
      p.sku AS prod_sku,
      p.unit AS prod_unit,
      p.supplier_name AS prod_supplier_name,
      p.supplier_id AS prod_supplier_id,
      p.quantity_per_pack AS prod_pack_size,
      p.unit_cost AS prod_unit_cost,
      p.selling_price AS prod_selling_price,
      si.fs_no AS si_fs_no,
      si.reference_no AS si_reference_no,
      si.status AS si_status,
      si.sale_date AS si_sale_date,
      si.customer_name AS si_customer_name,
      si.another_customer_name AS si_another_customer_name,
      si.payment_type AS si_payment_type,
      si.sales_order_id AS si_sales_order_id
    FROM stock_movements sm
    LEFT JOIN pharma_products p ON p.id = sm.product_id
    LEFT JOIN sales_issues si ON (
      sm.reference_type = 'SALES_ISSUE'
      AND (si.fs_no = sm.reference_id OR si.id = sm.reference_id)
    )
    ORDER BY sm.movement_date DESC, sm.created_at DESC
  `)

  // 2. Query Export Warehouse Movements joined with Export Products and Sales Issues
  const [exportRows] = await pool.query(`
    SELECT
      ewm.*,
      ep.name AS prod_name,
      ep.sku AS prod_sku,
      ep.unit AS prod_unit,
      ep.supplier_name AS prod_supplier_name,
      ep.supplier_id AS prod_supplier_id,
      ep.unit_cost AS prod_unit_cost,
      ep.selling_price AS prod_selling_price,
      si.fs_no AS si_fs_no,
      si.reference_no AS si_reference_no,
      si.status AS si_status,
      si.sale_date AS si_sale_date,
      si.customer_name AS si_customer_name,
      si.another_customer_name AS si_another_customer_name,
      si.payment_type AS si_payment_type,
      si.sales_order_id AS si_sales_order_id
    FROM export_warehouse_movements ewm
    LEFT JOIN export_products ep ON ep.id = ewm.product_id
    LEFT JOIN sales_issues si ON (
      ewm.movement_type IN ('OUTBOUND_DISPATCH', 'ISSUE', 'OUTBOUND', 'DISPATCH')
      AND (si.fs_no = ewm.voucher_no OR si.id = ewm.voucher_no)
    )
    ORDER BY ewm.movement_date DESC, ewm.created_at DESC
  `)

  // 3. Strictly for Super Admin only: preload Journal Entries + Chart of Accounts + Invoices + Payments
  let jeBySourceKey = new Map()
  let jeById = new Map()
  let invoicesByIssueKey = new Map()
  let paymentsByInvoiceOrIssue = new Map()

  if (isSuperAdmin) {
    const [jeRows] = await pool.query(`
      SELECT id, entry_number, entry_date, source_type, source_id, description, total_amount
      FROM journal_entries
      ORDER BY created_at DESC
    `)
    const [jelRows] = await pool.query(`
      SELECT
        jel.id,
        jel.journal_entry_id,
        jel.account_id,
        COALESCE(jel.account_code, coa.code, jel.account_id) AS account_code,
        COALESCE(jel.account_name, coa.name, '') AS account_name,
        coa.account_type AS account_type,
        jel.description,
        jel.debit_amount,
        jel.credit_amount,
        jel.party_name,
        jel.party_type
      FROM journal_entry_lines jel
      LEFT JOIN chart_of_accounts coa ON (coa.id = jel.account_id OR coa.code = jel.account_code)
      ORDER BY jel.id ASC
    `)

    const linesByJeId = new Map()
    for (const line of jelRows) {
      if (!linesByJeId.has(line.journal_entry_id)) linesByJeId.set(line.journal_entry_id, [])
      linesByJeId.get(line.journal_entry_id).push({
        id: line.id,
        accountId: line.account_id,
        accountCode: line.account_code || line.account_id || "",
        accountName: line.account_name || "",
        accountType: line.account_type || "",
        description: line.description || "",
        debitAmount: Number(line.debit_amount || 0),
        creditAmount: Number(line.credit_amount || 0),
        partyName: line.party_name || null,
        partyType: line.party_type || null,
      })
    }

    const pushJeKey = (key, entry) => {
      if (!key) return
      const k = String(key).trim()
      if (!k) return
      if (!jeBySourceKey.has(k)) jeBySourceKey.set(k, [])
      const arr = jeBySourceKey.get(k)
      if (!arr.some((e) => e.id === entry.id)) arr.push(entry)
    }

    for (const je of jeRows) {
      const jeLines = linesByJeId.get(je.id) || []
      const totalDebit = jeLines.reduce((s, l) => s + Number(l.debitAmount || 0), 0)
      const totalCredit = jeLines.reduce((s, l) => s + Number(l.creditAmount || 0), 0)
      const formattedJe = {
        id: je.id,
        entryNumber: je.entry_number || je.id,
        entryDate: je.entry_date ? String(je.entry_date).slice(0, 10) : "",
        sourceType: je.source_type || "",
        sourceId: je.source_id || "",
        description: je.description || "",
        totalDebit: totalDebit > 0 ? totalDebit : Number(je.total_amount || 0),
        totalCredit: totalCredit > 0 ? totalCredit : Number(je.total_amount || 0),
        lines: jeLines,
      }
      jeById.set(je.id, formattedJe)
      pushJeKey(je.source_id, formattedJe)
      if (String(je.source_id || "").startsWith("STK-IN-")) {
        pushJeKey(String(je.source_id).replace(/^STK-IN-/, ""), formattedJe)
      }
    }

    const [invRows] = await pool.query(`
      SELECT id, invoice_number, sales_issue_id, fs_no, sales_order_id, status, total_amount, amount_paid, balance_due
      FROM invoices
    `)
    for (const inv of invRows) {
      const mappedInv = {
        id: inv.id,
        invoiceNumber: inv.invoice_number || inv.id,
        salesIssueId: inv.sales_issue_id || inv.fs_no || null,
        fsNo: inv.fs_no || inv.sales_issue_id || null,
        salesOrderId: inv.sales_order_id || null,
        status: inv.status || "Unpaid",
        totalAmount: Number(inv.total_amount || 0),
        amountPaid: Number(inv.amount_paid || 0),
        balanceDue: Number(inv.balance_due || 0),
      }
      if (inv.sales_issue_id) invoicesByIssueKey.set(String(inv.sales_issue_id), mappedInv)
      if (inv.fs_no) invoicesByIssueKey.set(String(inv.fs_no), mappedInv)
    }

    const [payRows] = await pool.query(`
      SELECT id, reference, linked_invoice_id, sales_issue_id, amount, method, date
      FROM payments
      ORDER BY created_at DESC
    `)
    for (const p of payRows) {
      const mappedPay = {
        id: p.id,
        paymentNumber: p.reference || p.id,
        amount: Number(p.amount || 0),
        paymentMethod: p.method || "",
        paymentDate: p.date ? String(p.date).slice(0, 10) : "",
      }
      if (p.linked_invoice_id) {
        if (!paymentsByInvoiceOrIssue.has(p.linked_invoice_id)) paymentsByInvoiceOrIssue.set(p.linked_invoice_id, [])
        paymentsByInvoiceOrIssue.get(p.linked_invoice_id).push(mappedPay)
      }
      if (p.sales_issue_id) {
        if (!paymentsByInvoiceOrIssue.has(p.sales_issue_id)) paymentsByInvoiceOrIssue.set(p.sales_issue_id, [])
        paymentsByInvoiceOrIssue.get(p.sales_issue_id).push(mappedPay)
      }
    }
  }

  const attachFinancialContext = (tx) => {
    if (!isSuperAdmin) return tx

    const matchedJes = []
    const addJeIfUnique = (je) => {
      if (je && !matchedJes.some((m) => m.id === je.id)) matchedJes.push(je)
    }

    // Collect candidate lookup keys for journal entries
    const candidateKeys = [tx.id, tx.referenceId, tx.fsNo, tx.referenceNo, tx.voucherNo].filter(Boolean)
    for (const k of candidateKeys) {
      const list = jeBySourceKey.get(String(k))
      if (list) list.forEach(addJeIfUnique)
    }

    // Explicit deterministic ID matches
    const candidateJeIds = [
      `JE-${tx.id}`,
      `JE-STK-IN-${tx.id}`,
      tx.fsNo ? `JE-SALE-${tx.fsNo}` : null,
      tx.fsNo ? `JE-COGS-${tx.fsNo}` : null,
      tx.fsNo ? `JE-SI-${tx.fsNo}` : null,
      tx.referenceNo ? `JE-SALE-${tx.referenceNo}` : null,
      tx.referenceNo ? `JE-COGS-${tx.referenceNo}` : null,
    ].filter(Boolean)
    for (const jId of candidateJeIds) {
      addJeIfUnique(jeById.get(jId))
    }

    const linkedInvoice = tx.category === "SOLD"
      ? (invoicesByIssueKey.get(String(tx.fsNo || "")) || invoicesByIssueKey.get(String(tx.referenceId || "")) || null)
      : null

    if (linkedInvoice?.id) {
      const invJes = jeBySourceKey.get(String(linkedInvoice.id))
      if (invJes) invJes.forEach(addJeIfUnique)
    }

    const linkedPayments = [
      ...(linkedInvoice?.id ? (paymentsByInvoiceOrIssue.get(linkedInvoice.id) || []) : []),
      ...(tx.fsNo ? (paymentsByInvoiceOrIssue.get(tx.fsNo) || []) : []),
    ]
    const uniquePayments = Array.from(new Map(linkedPayments.map((p) => [p.id, p])).values())

    const creditedFromAccounts = []
    const debitedToAccounts = []
    for (const je of matchedJes) {
      for (const l of je.lines || []) {
        if (l.creditAmount > 0) {
          creditedFromAccounts.push({
            accountCode: l.accountCode,
            accountName: l.accountName,
            accountType: l.accountType,
            amount: l.creditAmount,
            journalEntryId: je.id,
          })
        }
        if (l.debitAmount > 0) {
          debitedToAccounts.push({
            accountCode: l.accountCode,
            accountName: l.accountName,
            accountType: l.accountType,
            amount: l.debitAmount,
            journalEntryId: je.id,
          })
        }
      }
    }

    return {
      ...tx,
      accountingEntries: matchedJes,
      creditedFromAccounts,
      debitedToAccounts,
      linkedRecords: {
        salesOrderId: tx.salesOrderId || linkedInvoice?.salesOrderId || null,
        salesIssueId: tx.category === "SOLD" ? (tx.fsNo || tx.referenceId || null) : null,
        fsNo: tx.fsNo || null,
        referenceNo: tx.referenceNo || null,
        invoiceId: linkedInvoice?.id || null,
        invoiceNumber: linkedInvoice?.invoiceNumber || null,
        invoiceStatus: linkedInvoice?.status || null,
        payments: uniquePayments,
        journalEntryIds: matchedJes.map((j) => j.id),
      },
    }
  }

  const transactions = []

  for (const r of pharmaRows) {
    const wh = resolveWarehouseInfo(r.warehouse_id, warehouses)
    if (scopedKeys && !scopedKeys.has(wh.canonicalKey)) continue

    const category = classifyPharmaMovement(r.movement_type)
    const isSale = category === "SOLD" && (r.si_status != null
      ? String(r.si_status).toUpperCase() === "POSTED"
      : String(r.reference_type).toUpperCase() === "SALES_ISSUE")
    const isInflow = category === "ADDED" || category === "TRANSFER_IN" || category === "RELEASE"
    const qty = Math.abs(Number(r.quantity || 0))
    const unitCost = Number(r.unit_cost ?? r.prod_unit_cost ?? 0)
    const sellingPrice = Number(r.selling_price ?? r.prod_selling_price ?? 0)
    const unitPrice = category === "SOLD" ? (sellingPrice > 0 ? sellingPrice : Number(r.unit_price || unitCost)) : Number(r.unit_price || unitCost)
    const totalValue = Math.round(qty * unitPrice * 100) / 100

    const partyRaw = r.party || ""
    const isGenericParty = /^(supplier arrival|customer dispatch|store transfer|quarantine hold)$/i.test(partyRaw.trim())
    const resolvedParty = category === "SOLD"
      ? (r.si_customer_name || (!isGenericParty ? partyRaw : "") || "Customer Dispatch")
      : category === "ADDED"
      ? ((!isGenericParty ? partyRaw : "") || r.prod_supplier_name || "Supplier")
      : (partyRaw || wh.warehouseCode)

    const resolvedSupplier = category === "ADDED"
      ? ((!isGenericParty ? partyRaw : "") || r.prod_supplier_name || "")
      : (r.prod_supplier_name || "")

    transactions.push(
      attachFinancialContext({
        id: r.id,
        sourceTable: "stock_movements",
        date: normalizeDateStr(r.movement_date, r.created_at),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        category,
        isSale,
        saleDate: isSale && r.si_sale_date ? normalizeDateStr(r.si_sale_date, null) : undefined,
        movementType: r.movement_type,
        productId: r.product_id,
        productName: r.prod_name || r.product_id,
        sku: r.prod_sku || r.product_id,
        unit: r.prod_unit || "Unit",
        packSize: Number(r.prod_pack_size || 1),
        warehouseId: wh.warehouseId,
        warehouseCode: wh.warehouseCode,
        warehouseName: wh.warehouseName,
        warehouseType: "PHARMA_WH",
        quantity: qty,
        signedQuantity: isInflow ? qty : -qty,
        balanceAfter: r.balance_after == null ? null : Number(r.balance_after),
        batchNo: r.batch_no || "",
        mfgDate: r.mfg_date || "",
        expiryDate: r.expiry_date || "",
        voucherNo: r.reference_id || "",
        supplierId: r.prod_supplier_id || null,
        supplierName: resolvedSupplier,
        party: resolvedParty,
        anotherCustomerName: isSale ? r.si_another_customer_name || undefined : undefined,
        unitCost,
        sellingPrice,
        unitPrice,
        totalValue,
        referenceType: r.reference_type || r.movement_type,
        referenceId: r.reference_id || r.id,
        referenceNo: r.si_reference_no || r.reference_id || "",
        fsNo: r.si_fs_no || (r.reference_type === "SALES_ISSUE" ? r.reference_id : ""),
        paymentType: r.si_payment_type || "",
        salesOrderId: r.si_sales_order_id || "",
        performedBy: r.performed_by || (category === "SOLD" ? "Sales Officer" : "Warehouse Officer"),
        notes: r.notes || "",
      })
    )
  }

  for (const r of exportRows) {
    const wh = resolveWarehouseInfo(r.warehouse_id, warehouses)
    if (scopedKeys && !scopedKeys.has(wh.canonicalKey)) continue

    const category = classifyExportMovement(r.movement_type, r.reason)
    const isSale = category === "SOLD" && (r.si_status != null
      ? String(r.si_status).toUpperCase() === "POSTED"
      : /^sales issue\b/i.test(String(r.reason || "").trim()))
    const isInflow = category === "ADDED"
    const rawQty = category === "ADJUSTMENT"
      ? Number(r.reject_quantity || Math.abs(Number(r.net_quantity || r.gross_quantity || 0)))
      : Math.abs(Number(r.gross_quantity || r.net_quantity || 0))
    const qty = category === "SOLD"
      ? Math.abs(Number(r.net_quantity || r.gross_quantity || 0))
      : rawQty

    const unitCost = Number(r.unit_price ?? r.prod_unit_cost ?? 0)
    const sellingPrice = Number(r.selling_price ?? r.prod_selling_price ?? 0)
    const unitPrice = category === "SOLD" ? (sellingPrice > 0 ? sellingPrice : unitCost) : unitCost
    const totalValue = Math.round(qty * unitPrice * 100) / 100

    const resolvedParty = category === "SOLD"
      ? (r.si_customer_name || r.party_name || "Customer Dispatch")
      : category === "ADDED"
      ? (r.party_name || r.prod_supplier_name || "Supplier")
      : (r.party_name || "WH1 Cleaning / Processing Line")

    transactions.push(
      attachFinancialContext({
        id: r.id,
        sourceTable: "export_warehouse_movements",
        date: normalizeDateStr(r.movement_date, r.created_at),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        category,
        isSale,
        saleDate: isSale && r.si_sale_date ? normalizeDateStr(r.si_sale_date, null) : undefined,
        movementType: r.movement_type,
        productId: r.product_id,
        productName: r.prod_name || r.product_id,
        sku: r.prod_sku || r.product_id,
        unit: r.uom || r.prod_unit || "Quintal",
        packSize: 1,
        warehouseId: wh.warehouseId,
        warehouseCode: wh.warehouseCode,
        warehouseName: wh.warehouseName,
        warehouseType: "EXPORT_WH",
        quantity: qty,
        signedQuantity: isInflow ? qty : -qty,
        balanceAfter: null,
        batchNo: r.batch_no || (r.voucher_no ? `GRV-${r.voucher_no}` : "COMMODITY-WH1"),
        mfgDate: "",
        expiryDate: "",
        voucherNo: r.voucher_no || "",
        plateNumber: r.plate_number || "",
        supplierId: r.prod_supplier_id || null,
        supplierName: category === "ADDED" ? (r.party_name || r.prod_supplier_name || "") : (r.prod_supplier_name || ""),
        party: resolvedParty,
        anotherCustomerName: isSale ? r.si_another_customer_name || undefined : undefined,
        unitCost,
        sellingPrice,
        unitPrice,
        totalValue,
        referenceType: r.movement_type,
        referenceId: r.voucher_no || r.id,
        referenceNo: r.si_reference_no || r.voucher_no || "",
        fsNo: r.si_fs_no || (category === "SOLD" ? r.voucher_no : ""),
        paymentType: r.si_payment_type || "",
        salesOrderId: r.si_sales_order_id || "",
        performedBy: r.created_by || (category === "SOLD" ? "Sales Officer" : "Warehouse Officer"),
        notes: r.reason || "",
      })
    )
  }

  // Sort newest first by createdAt descending, fallback to date descending
  transactions.sort((a, b) => {
    const tDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    if (tDiff !== 0) return tDiff
    return b.date.localeCompare(a.date)
  })

  // Apply optional query filters
  let filtered = transactions
  if (query.dateFrom) {
    filtered = filtered.filter((t) => t.date >= String(query.dateFrom))
  }
  if (query.dateTo) {
    filtered = filtered.filter((t) => t.date <= String(query.dateTo))
  }
  if (query.warehouse && query.warehouse !== "ALL") {
    const targetKey = canonicalWarehouseKey(query.warehouse, warehouses)
    filtered = filtered.filter((t) => canonicalWarehouseKey(t.warehouseId, warehouses) === targetKey)
  }
  if (query.category && query.category !== "ALL") {
    filtered = filtered.filter((t) => t.category === String(query.category).toUpperCase())
  }
  if (query.limit && Number(query.limit) > 0) {
    filtered = filtered.slice(0, Number(query.limit))
  }

  return { status: 200, body: filtered }
}

export async function getDailyReportNotification(user = null) {
  const userRoles = Array.isArray(user?.roles) ? user.roles : (user?.role ? [user.role] : [])
  if (!userRoles.includes("superadmin")) {
    return { status: 403, body: { error: "Only Super Admin can access daily report notifications." } }
  }

  const [rows] = await pool.query(`
    SELECT DATE_FORMAT(si.sale_date, '%Y-%m-%d') AS date
    FROM sales_issues si
    WHERE UPPER(si.status) = 'POSTED' AND si.sale_date = ?
      AND (
        EXISTS (
          SELECT 1 FROM stock_movements sm
          WHERE sm.reference_type = 'SALES_ISSUE'
            AND sm.movement_type IN ('ISSUE', 'OUTBOUND', 'DISPATCH', 'OUTBOUND_DISPATCH', 'LEAVE')
            AND sm.reference_id IN (si.id, si.fs_no)
        ) OR EXISTS (
          SELECT 1 FROM export_warehouse_movements ewm
          WHERE ewm.movement_type IN ('OUTBOUND_DISPATCH', 'ISSUE', 'OUTBOUND', 'DISPATCH')
            AND ewm.voucher_no IN (si.id, si.fs_no)
        )
      )
    LIMIT 1
  `, [getDailyReportNotificationCutoff()])
  return { status: 200, body: rows[0] ?? null }
}

export async function getPharmaSupplierReport(query = {}, user = null) {
  const warehouses = await getAllWarehouses()
  const userRoles = Array.isArray(user?.roles) ? user.roles : (user?.role ? [user.role] : [])
  const isSuperAdmin = userRoles.includes("superadmin")
  const userWhIds = Array.isArray(user?.warehouse_ids)
    ? user.warehouse_ids
    : (user?.warehouse_id ? [user.warehouse_id] : [])
  const scopedKeys = (!isSuperAdmin && userWhIds.length > 0)
    ? new Set(userWhIds.map((w) => canonicalWarehouseKey(w, warehouses)))
    : null

  const [[products], [batches], [suppliers], [receipts]] = await Promise.all([
    pool.query("SELECT id, name, unit, warehouse_id, batch_no, quantity_per_pack, supplier_id, supplier_name FROM pharma_products"),
    pool.query("SELECT id, product_id, batch_no FROM pharma_product_batches"),
    pool.query("SELECT id, name FROM suppliers"),
    pool.query(`
      SELECT product_id, batch_no, party, notes FROM stock_movements
      WHERE movement_type IN ('RECEIPT', 'INBOUND', 'ENTRY', 'OPENING_BALANCE') AND party IS NOT NULL
    `),
  ])
  const supplierLookup = createSupplierReportLookup({
    products, batches, suppliers, receipts,
    warehouseKey: (value) => canonicalWarehouseKey(value, warehouses),
  })
  const fallbackPackByName = new Map()

  for (const p of products) {
    const nameKey = String(p.name || "").trim().toLowerCase()
    const pack = Number(p.quantity_per_pack || 1)
    if (pack > 1 && !fallbackPackByName.has(nameKey)) {
      fallbackPackByName.set(nameKey, pack)
    }
  }

  // Query all sales issue line items for pharma warehouses
  const [issueItemRows] = await pool.query(`
    SELECT
      sii.id AS line_id,
      sii.sales_issue_id,
      sii.product_id AS prod_id,
      sii.item_id,
      sii.item_name,
      sii.batch_id,
      sii.batch_no,
      sii.batch_number,
      sii.quantity,
      sii.unit_price,
      sii.total_price,
      sii.amount,
      si.fs_no,
      si.reference_no,
      si.sale_date,
      si.customer_name,
      si.warehouse_id AS issue_warehouse_id,
      si.payment_type,
      si.payment_status,
      si.total_amount AS issue_total_amount,
      inv.id AS invoice_id,
      inv.total_amount AS inv_total_amount,
      inv.amount_paid AS inv_amount_paid
    FROM sales_issue_items sii
    JOIN sales_issues si ON si.id = sii.sales_issue_id
    LEFT JOIN invoices inv ON inv.id = (
      SELECT candidate.id FROM invoices candidate
      WHERE candidate.sales_issue_id = si.id OR candidate.fs_no = si.fs_no
      ORDER BY (candidate.sales_issue_id = si.id) DESC, (candidate.id = CONCAT('INV-SI-', si.id)) DESC, candidate.id
      LIMIT 1
    )
    WHERE UPPER(si.status) = 'POSTED'
    ORDER BY si.sale_date ASC, si.created_at ASC, sii.id ASC
  `)

  // Preload payment references by invoice / sales_issue
  const [payRows] = await pool.query(`
    SELECT linked_invoice_id, sales_issue_id, method, reference, date, amount
    FROM payments
    ORDER BY date ASC, created_at ASC
  `)
  const payRefsByKey = new Map()
  for (const p of payRows) {
    const label = [p.method, p.reference, p.date ? String(p.date).slice(0, 10) : ""].filter(Boolean).join(" ")
    if (label) {
      if (p.sales_issue_id) {
        if (!payRefsByKey.has(p.sales_issue_id)) payRefsByKey.set(p.sales_issue_id, [])
        payRefsByKey.get(p.sales_issue_id).push(label)
      }
      if (p.linked_invoice_id) {
        if (!payRefsByKey.has(p.linked_invoice_id)) payRefsByKey.set(p.linked_invoice_id, [])
        payRefsByKey.get(p.linked_invoice_id).push(label)
      }
    }
  }

  const targetWhKey = (query.warehouse && query.warehouse !== "ALL")
    ? canonicalWarehouseKey(query.warehouse, warehouses)
    : null
  const targetSupplier = (query.supplier && query.supplier !== "ALL")
    ? supplierNameKey(query.supplier)
    : null

  const rows = []

  for (const r of issueItemRows) {
    const { product: prod, supplier } = supplierLookup.resolve(r)
    const rawWh = r.issue_warehouse_id || prod?.warehouse_id || "WH2"
    const wh = resolveWarehouseInfo(rawWh, warehouses)

    // Filter strictly to Pharma warehouses
    if (wh.warehouseType !== "PHARMA_WH") continue
    if (scopedKeys && !scopedKeys.has(wh.canonicalKey)) continue
    if (targetWhKey && wh.canonicalKey !== targetWhKey) continue

    const saleDate = normalizeDateStr(r.sale_date, null)
    if (query.dateFrom && saleDate < String(query.dateFrom)) continue
    if (query.dateTo && saleDate > String(query.dateTo)) continue

    const itemName = prod?.name || r.item_name || "Unknown Product"
    const nameKey = String(itemName).trim().toLowerCase()
    const resolvedSupplier = supplier || "Unassigned Supplier"

    if (targetSupplier && supplierNameKey(resolvedSupplier) !== targetSupplier) continue

    const qty = Number(r.quantity || 0)
    const unitPrice = Number(r.unit_price || 0)
    const lineTotal = Math.round((Number(r.total_price || r.amount || qty * unitPrice)) * 100) / 100
    const uom = prod?.unit || "Box"
    const rawPack = Number(prod?.quantity_per_pack || 1)
    const packSize = rawPack > 1 ? rawPack : (fallbackPackByName.get(nameKey) || 1)
    const cartons = packSize > 1 ? Math.round((qty / packSize) * 100) / 100 : 0

    // Compute paid amount cleanly without double counting multi-item invoices
    const invTotal = Number(r.inv_total_amount || r.issue_total_amount || 0)
    const invPaid = Number(r.inv_amount_paid || 0)
    let payAmount = 0
    if (invPaid > 0 && invTotal > 0) {
      payAmount = Math.round((lineTotal * Math.min(1, invPaid / invTotal)) * 100) / 100
    } else if (String(r.payment_status || "").toLowerCase() === "paid" && invTotal === 0) {
      payAmount = lineTotal
    }

    const payRefNotes = [
      ...(payRefsByKey.get(r.sales_issue_id) || []),
      ...(r.invoice_id ? (payRefsByKey.get(r.invoice_id) || []) : []),
    ]
    const customerDisplay = payRefNotes.length > 0
      ? `${r.customer_name || "Customer"} (${payRefNotes[0]})`
      : (r.customer_name || "Customer")

    const remark = r.reference_no && r.reference_no !== r.fs_no ? r.reference_no : ""

    rows.push({
      id: r.line_id,
      date: saleDate,
      supplierName: resolvedSupplier,
      itemName,
      qty,
      uom,
      cartons,
      packSize,
      unitPrice,
      total: lineTotal,
      payAmount,
      customer: customerDisplay,
      fsNumber: r.fs_no || r.sales_issue_id || "",
      remark,
      warehouseCode: wh.warehouseCode,
      warehouseName: wh.warehouseName,
    })
  }

  // Group by supplier
  const groupMap = new Map()
  for (const row of rows) {
    const supplierKey = supplierNameKey(row.supplierName)
    if (!groupMap.has(supplierKey)) {
      groupMap.set(supplierKey, {
        supplierName: row.supplierName,
        rows: [],
        totalCartons: 0,
        totalQty: 0,
        totalAmount: 0,
        totalPaid: 0,
      })
    }
    const g = groupMap.get(supplierKey)
    g.rows.push({ ...row, supplierName: g.supplierName })
    g.totalCartons = Math.round((g.totalCartons + row.cartons) * 100) / 100
    g.totalQty = Math.round((g.totalQty + row.qty) * 100) / 100
    g.totalAmount = Math.round((g.totalAmount + row.total) * 100) / 100
    g.totalPaid = Math.round((g.totalPaid + row.payAmount) * 100) / 100
  }

  const groups = Array.from(groupMap.values()).sort((a, b) => {
    if (a.supplierName === "Unassigned Supplier") return 1
    if (b.supplierName === "Unassigned Supplier") return -1
    return a.supplierName.localeCompare(b.supplierName)
  })

  const grandTotals = groups.reduce(
    (acc, g) => ({
      totalCartons: Math.round((acc.totalCartons + g.totalCartons) * 100) / 100,
      totalQty: Math.round((acc.totalQty + g.totalQty) * 100) / 100,
      totalAmount: Math.round((acc.totalAmount + g.totalAmount) * 100) / 100,
      totalPaid: Math.round((acc.totalPaid + g.totalPaid) * 100) / 100,
      totalRows: acc.totalRows + g.rows.length,
    }),
    { totalCartons: 0, totalQty: 0, totalAmount: 0, totalPaid: 0, totalRows: 0 }
  )

  return {
    status: 200,
    body: {
      groups,
      grandTotals,
      availableSuppliers: [...new Map(supplierLookup.availableSuppliers.map((name) => [supplierNameKey(name), name])).values()]
        .sort((a, b) => a.localeCompare(b)),
    },
  }
}

export async function getDailySalesReport(user) {
  const [warehouses, [rows], receipts] = await Promise.all([
    getAllWarehouses(),
    pool.query(`
      SELECT line.id, line.sales_issue_id, line.item_name, line.quantity, line.unit_price,
        line.total_price, line.amount, issue.sale_date, issue.created_at, issue.warehouse_id,
        issue.fs_no, issue.reference_no, issue.customer_id, issue.customer_name, issue.another_customer_name, issue.payment_type,
        issue.amount_paid, issue.net_receivable, issue.total_amount,
        COALESCE(pharma.name, commodity.name) AS product_name,
        COALESCE(pharma.unit, commodity.unit) AS unit, pharma.quantity_per_pack
      FROM sales_issue_items line
      JOIN sales_issues issue ON issue.id = line.sales_issue_id
      LEFT JOIN pharma_products pharma ON pharma.id = COALESCE(NULLIF(line.product_id, ''), line.item_id)
      LEFT JOIN export_products commodity ON commodity.id = COALESCE(NULLIF(line.product_id, ''), line.item_id)
      WHERE UPPER(issue.status) = 'POSTED'
      ORDER BY issue.sale_date DESC, issue.created_at ASC, issue.id, line.id
    `),
    loadCreditReceiptTotals(),
  ])
  const scope = reportWarehouseScope(user, warehouses)
  const issues = new Map()
  for (const line of rows) {
    const warehouse = resolveWarehouseInfo(line.warehouse_id, warehouses)
    if (scope && !scope.has(warehouse.canonicalKey)) continue
    const lines = issues.get(line.sales_issue_id) || []
    lines.push(line)
    issues.set(line.sales_issue_id, lines)
  }

  const cents = (amount) => Math.round(Number(amount || 0) * 100)
  const days = new Map()
  for (const lines of issues.values()) {
    const issue = lines[0]
    const date = normalizeDateStr(issue.sale_date, issue.created_at)
    const totals = lines.map((line) => cents(line.total_price ?? line.amount ?? Number(line.quantity) * Number(line.unit_price)))
    const subtotal = totals.reduce((sum, value) => sum + value, 0)
    const due = cents(issue.net_receivable ?? issue.total_amount)
    const received = /^cash$/i.test(String(issue.payment_type).trim())
      ? cents(issue.amount_paid ?? (due / 100))
      : cents(getCreditReceived(receipts, issue.sales_issue_id, issue.fs_no))
    const paid = Math.max(0, Math.min(due, received))
    const day = days.get(date) || { date, rows: [], totalCartons: 0, totalAmount: 0, totalPaid: 0 }
    days.set(date, day)

    // Allocate whole cents across the issue once, including when one product was split across lots.
    let cumulativeTotal = 0
    let allocated = 0
    let cartons = 0
    lines.forEach((line, index) => {
      const qty = Number(line.quantity || 0)
      const pack = Number(line.quantity_per_pack || 1)
      const lineCartons = pack > 1 ? Math.round(qty / pack * 100) / 100 : 0
      cumulativeTotal += totals[index]
      const nextAllocated = subtotal > 0 ? Math.round(paid * cumulativeTotal / subtotal) : 0
      day.rows.push({
        id: line.id,
        date,
        itemName: displayPharmaName(line.item_name, line.product_name) || "Unknown item",
        qty,
        uom: line.unit || "Unit",
        cartons: lineCartons,
        unitPrice: Number(line.unit_price || 0),
        total: totals[index] / 100,
        payAmount: (nextAllocated - allocated) / 100,
        customer: line.customer_name || "",
        customerId: line.customer_id || undefined,
        anotherCustomerName: line.another_customer_name || undefined,
        fsNumber: line.fs_no || line.sales_issue_id,
        remark: line.reference_no === line.fs_no ? "" : line.reference_no || "",
      })
      cartons += lineCartons
      allocated = nextAllocated
    })
    day.totalCartons = (cents(day.totalCartons) + cents(cartons)) / 100
    day.totalAmount = (cents(day.totalAmount) + subtotal) / 100
    day.totalPaid = (cents(day.totalPaid) + allocated) / 100
  }
  return { status: 200, body: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)) }
}

export async function getSupplierStockReport(user) {
  const [warehouses, [products], [batches], [suppliers], [movements]] = await Promise.all([
    getAllWarehouses(),
    pool.query("SELECT id, name, unit, warehouse_id, batch_no, quantity, supplier_id, supplier_name FROM pharma_products"),
    pool.query("SELECT id, product_id, warehouse_id, batch_no, quantity, qa_status FROM pharma_product_batches"),
    pool.query("SELECT id, name FROM suppliers"),
    pool.query(`
      SELECT sm.id, sm.product_id, sm.warehouse_id, sm.batch_no, sm.source_batch_id, sm.movement_type,
        sm.quantity, sm.party, sm.notes, sm.reference_type,
        EXISTS (
          SELECT 1 FROM sales_issues issue
          WHERE (issue.id = sm.reference_id OR issue.fs_no = sm.reference_id)
            AND UPPER(issue.status) = 'POSTED'
        ) AS posted_sale
      FROM stock_movements sm
    `),
  ])
  const scope = reportWarehouseScope(user, warehouses)
  const asOf = getLocalDateString()
  const productById = new Map(products.map((product) => [product.id, product]))
  const supplierById = new Map(suppliers.map((supplier) => [supplier.id, recordedReceiptSupplier({ party: supplier.name })]))
  const batchesById = new Map()
  const lotsByKey = new Map()
  const productsWithLots = new Set()
  const lots = []
  const registeredSuppliers = new Map([...supplierById.values()].filter(Boolean).map((name) => [supplierNameKey(name), name]))
  const supplierNames = new Map(registeredSuppliers)

  const warehouseFor = (value) => resolveWarehouseInfo(value, warehouses)
  const visible = (warehouse) => warehouse.warehouseType === "PHARMA_WH" && (!scope || scope.has(warehouse.canonicalKey))
  const keyFor = (productId, warehouse, batchNo) => JSON.stringify([productId, warehouse.canonicalKey, String(batchNo || "").trim().toUpperCase()])

  function addLot(product, warehouse, batch, balance) {
    const key = keyFor(product.id, warehouse, batch.batch_no)
    const lot = { key, product, warehouse, balance, intake: null, sold: 0, receiptSuppliers: new Set() }
    lots.push(lot)
    return lot
  }

  for (const batch of batches) {
    const product = productById.get(batch.product_id)
    if (!product) continue
    productsWithLots.add(product.id)
    const warehouse = warehouseFor(batch.warehouse_id || product.warehouse_id)
    if (!visible(warehouse)) continue
    const balance = String(batch.qa_status).toLowerCase() === "quarantined" ? 0 : Number(batch.quantity || 0)
    const lot = addLot(product, warehouse, batch, balance)
    batchesById.set(batch.id, lot)
    const matching = lotsByKey.get(lot.key) || []
    matching.push(lot)
    lotsByKey.set(lot.key, matching)
  }

  for (const product of products) {
    const warehouse = warehouseFor(product.warehouse_id)
    if (productsWithLots.has(product.id) || !visible(warehouse)) continue
    const lot = addLot(product, warehouse, product, Number(product.quantity || 0))
    lotsByKey.set(lot.key, [lot])
  }

  const unmatchedLots = new Map()
  for (const movement of movements) {
    const product = productById.get(movement.product_id)
    if (!product) continue
    const warehouse = warehouseFor(movement.warehouse_id || product.warehouse_id)
    if (!visible(warehouse)) continue
    const key = keyFor(product.id, warehouse, movement.batch_no)
    const source = batchesById.get(movement.source_batch_id)
    const matching = lotsByKey.get(key) || []
    let lot = source?.product.id === product.id && source.warehouse.canonicalKey === warehouse.canonicalKey
      ? source : matching.length === 1 ? matching[0] : unmatchedLots.get(key)
    if (!lot) {
      lot = addLot(product, warehouse, movement, 0)
      unmatchedLots.set(key, lot)
    }

    const category = classifyPharmaMovement(movement.movement_type)
    const qty = Math.abs(Number(movement.quantity || 0))
    const kind = String(movement.movement_type).toUpperCase()
    if (category === "SOLD" && movement.posted_sale && String(movement.reference_type).toUpperCase() === "SALES_ISSUE") lot.sold += qty
    const supplierReceipt = ["RECEIPT", "INBOUND", "ENTRY", "OPENING_BALANCE"].includes(kind)
    if ((supplierReceipt || kind === "TRANSFER_IN") && qty > 0) {
      lot.intake = (lot.intake ?? 0) + qty
    }
    if (supplierReceipt) {
      const supplier = registeredSuppliers.get(supplierNameKey(movement.party)) || recordedReceiptSupplier(movement)
      if (supplier) {
        const supplierKey = supplierNameKey(supplier)
        lot.receiptSuppliers.add(supplierKey)
        if (!supplierNames.has(supplierKey)) supplierNames.set(supplierKey, supplier)
      }
    }
  }

  function lotSupplierKey(lot) {
    if (lot.receiptSuppliers.size > 1) return ""
    if (lot.receiptSuppliers.size === 1) return lot.receiptSuppliers.values().next().value
    const name = supplierById.get(lot.product.supplier_id) || recordedReceiptSupplier({ party: lot.product.supplier_name })
    const key = supplierNameKey(name)
    if (name && !supplierNames.has(key)) supplierNames.set(key, name)
    return key
  }

  const groups = new Map()
  for (const lot of lots) {
    const { product, warehouse } = lot
    let supplierKey = lotSupplierKey(lot)
    const matching = lotsByKey.get(lot.key) || []
    // Legacy movements can identify a product and printed batch without identifying the intake row.
    if (unmatchedLots.get(lot.key) === lot && lot.receiptSuppliers.size === 0 && matching.length) {
      const candidates = new Set(matching.map(lotSupplierKey))
      supplierKey = candidates.size === 1 ? candidates.values().next().value : ""
    }
    const supplierName = supplierNames.get(supplierKey) || "Unassigned Supplier"
    const groupKey = supplierNameKey(supplierName)
    const group = groups.get(groupKey) || { supplierName, rows: new Map() }
    groups.set(groupKey, group)
    const unit = product.unit || "Unit"
    const item = canonicalPharmaAlias(product.name) || product.name
    // Lot attribution uses product IDs above. Combine compatible rows only at display time.
    const nameKey = String(item || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()
    const rowKey = JSON.stringify([nameKey || product.id, warehouse.canonicalKey, unit.trim().toLowerCase()])
    const row = group.rows.get(rowKey) || {
      id: rowKey, item, warehouse: warehouse.warehouseCode, unit,
      opening: null, sold: 0, balance: 0,
    }
    if (lot.intake !== null) row.opening = (row.opening ?? 0) + lot.intake
    row.sold += lot.sold
    row.balance += lot.balance
    group.rows.set(rowKey, row)
  }

  return {
    status: 200,
    body: {
      asOf,
      groups: [...groups.values()].map((group) => ({
        supplierName: group.supplierName,
        rows: [...group.rows.values()].sort((a, b) => a.warehouse.localeCompare(b.warehouse) || a.unit.localeCompare(b.unit) || a.item.localeCompare(b.item)),
      })).sort((a, b) => {
        if (a.supplierName === "Unassigned Supplier") return 1
        if (b.supplierName === "Unassigned Supplier") return -1
        return a.supplierName.localeCompare(b.supplierName)
      }),
    },
  }
}
