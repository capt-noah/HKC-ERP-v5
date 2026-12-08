import { API_BASE, getAuthHeaders } from "./apiPersistence"

export type TransactionCategory =
  | "ADDED"
  | "SOLD"
  | "TRANSFER_IN"
  | "TRANSFER_OUT"
  | "QUARANTINE"
  | "RELEASE"
  | "ADJUSTMENT"

export interface JournalLineDetail {
  id: string
  accountId: string
  accountCode: string
  accountName: string
  accountType: string
  description: string
  debitAmount: number
  creditAmount: number
  partyName: string | null
  partyType: string | null
}

export interface AccountingEntrySummary {
  id: string
  entryNumber: string
  entryDate: string
  sourceType: string
  sourceId: string
  description: string
  totalDebit: number
  totalCredit: number
  lines: JournalLineDetail[]
}

export interface AccountFlowSummary {
  accountCode: string
  accountName: string
  accountType: string
  amount: number
  journalEntryId: string
}

export interface LinkedPaymentSummary {
  id: string
  paymentNumber: string
  amount: number
  paymentMethod: string
  paymentDate: string
}

export interface LinkedTransactionRecords {
  salesOrderId: string | null
  salesIssueId: string | null
  fsNo: string | null
  referenceNo: string | null
  invoiceId: string | null
  invoiceNumber: string | null
  invoiceStatus: string | null
  payments: LinkedPaymentSummary[]
  journalEntryIds: string[]
}

export interface DailyReportTransaction {
  id: string
  sourceTable: "stock_movements" | "export_warehouse_movements"
  date: string
  createdAt: string
  category: TransactionCategory
  movementType: string
  productId: string
  productName: string
  sku: string
  unit: string
  packSize: number
  warehouseId: string
  warehouseCode: string
  warehouseName: string
  warehouseType: "PHARMA_WH" | "EXPORT_WH"
  quantity: number
  signedQuantity: number
  balanceAfter: number | null
  batchNo: string
  mfgDate: string
  expiryDate: string
  voucherNo: string
  plateNumber?: string
  supplierId: string | null
  supplierName: string
  party: string
  unitCost: number
  sellingPrice: number
  unitPrice: number
  totalValue: number
  referenceType: string
  referenceId: string
  referenceNo: string
  fsNo: string
  paymentType: string
  salesOrderId: string
  performedBy: string
  notes: string
  // Strictly populated by server ONLY for superadmin
  accountingEntries?: AccountingEntrySummary[]
  creditedFromAccounts?: AccountFlowSummary[]
  debitedToAccounts?: AccountFlowSummary[]
  linkedRecords?: LinkedTransactionRecords
}

export interface DailyReportQuery {
  dateFrom?: string
  dateTo?: string
  warehouse?: string
  category?: string
  limit?: number
}

async function fetchDailyReportJson<T>(path: string, fallbackError: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { headers: getAuthHeaders() })
  const contentType = res.headers.get("content-type") || ""
  if (!res.ok) {
    const err = contentType.includes("application/json") ? await res.json().catch(() => ({})) : {}
    throw new Error(err?.error || `${fallbackError} (${res.status})`)
  }
  if (!contentType.includes("application/json")) {
    throw new Error(`${fallbackError}: unexpected non-JSON response from ${path}`)
  }
  return (await res.json()) as T
}

export async function fetchDailyReportTransactions(query: DailyReportQuery = {}): Promise<DailyReportTransaction[]> {
  const params = new URLSearchParams()
  if (query.dateFrom) params.set("dateFrom", query.dateFrom)
  if (query.dateTo) params.set("dateTo", query.dateTo)
  if (query.warehouse && query.warehouse !== "ALL") params.set("warehouse", query.warehouse)
  if (query.category && query.category !== "ALL") params.set("category", query.category)
  if (query.limit) params.set("limit", String(query.limit))

  const qs = params.toString()
  const path = `/api/inventory/daily-report${qs ? `?${qs}` : ""}`
  const data = await fetchDailyReportJson<DailyReportTransaction[]>(path, "Failed to load daily report")
  return Array.isArray(data) ? data : []
}

export async function fetchTransactionNotifications(limit = 25): Promise<DailyReportTransaction[]> {
  const res = await fetch(`${API_BASE}/api/inventory/transaction-notifications?limit=${limit}`, {
    headers: getAuthHeaders(),
  })
  if (!res.ok || !(res.headers.get("content-type") || "").includes("application/json")) {
    return []
  }
  const data = await res.json().catch(() => [])
  return Array.isArray(data) ? data : []
}

export interface PharmaSupplierRow {
  id: string
  date: string
  supplierName: string
  itemName: string
  qty: number
  uom: string
  cartons: number
  packSize: number
  unitPrice: number
  total: number
  payAmount: number
  customer: string
  fsNumber: string
  remark: string
  warehouseCode: string
  warehouseName: string
}

export interface PharmaSupplierGroup {
  supplierName: string
  rows: PharmaSupplierRow[]
  totalCartons: number
  totalQty: number
  totalAmount: number
  totalPaid: number
}

export interface PharmaSupplierReportResponse {
  groups: PharmaSupplierGroup[]
  grandTotals: {
    totalCartons: number
    totalQty: number
    totalAmount: number
    totalPaid: number
    totalRows: number
  }
  availableSuppliers: string[]
}

export interface PharmaSupplierReportQuery {
  dateFrom?: string
  dateTo?: string
  warehouse?: string
  supplier?: string
}

export async function fetchPharmaSupplierReport(
  query: PharmaSupplierReportQuery = {}
): Promise<PharmaSupplierReportResponse> {
  const params = new URLSearchParams()
  if (query.dateFrom) params.set("dateFrom", query.dateFrom)
  if (query.dateTo) params.set("dateTo", query.dateTo)
  if (query.warehouse && query.warehouse !== "ALL") params.set("warehouse", query.warehouse)
  if (query.supplier && query.supplier !== "ALL") params.set("supplier", query.supplier)

  const qs = params.toString()
  const path = `/api/inventory/pharma-supplier-report${qs ? `?${qs}` : ""}`
  return await fetchDailyReportJson<PharmaSupplierReportResponse>(
    path,
    "Failed to load pharma supplier report"
  )
}
