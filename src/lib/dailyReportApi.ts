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
  isSale?: boolean
  saleDate?: string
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
  anotherCustomerName?: string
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
  const res = await fetch(`${API_BASE}${path}`, { headers: getAuthHeaders(), cache: "no-store" })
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

export async function fetchDailyReportNotification(): Promise<string | null> {
  const data = await fetchDailyReportJson<{ date: string } | null>(
    "/api/admin/daily-report-notification",
    "Failed to load the daily report notification"
  )
  return typeof data?.date === "string" ? data.date : null
}

export interface DailySalesRow {
  id: string
  date: string
  itemName: string
  qty: number
  uom: string
  cartons: number
  unitPrice: number
  total: number
  payAmount: number
  customer: string
  customerId?: string
  anotherCustomerName?: string
  fsNumber: string
  remark: string
}

export interface DailySalesDay {
  date: string
  rows: DailySalesRow[]
  totalCartons: number
  totalAmount: number
  totalPaid: number
}

export interface SupplierStockRow {
  id: string
  item: string
  warehouse: string
  unit: string
  opening: number | null
  sold: number
  balance: number
}

export interface SupplierStockGroup {
  supplierName: string
  rows: SupplierStockRow[]
}

export interface SupplierStockReport {
  asOf: string
  groups: SupplierStockGroup[]
}

export function fetchDailySalesReport() {
  return fetchDailyReportJson<DailySalesDay[]>("/api/inventory/daily-sales-report", "Failed to load daily report")
}

export function fetchSupplierStockReport() {
  return fetchDailyReportJson<SupplierStockReport>("/api/inventory/supplier-stock-report", "Failed to load supplier stock report")
}
