import { API_BASE, getAuthHeaders } from "./apiPersistence"

export type SalesIssueStatus = "Draft" | "Posted" | "Cancelled"
export type PaymentType = "Cash" | "Credit"

export interface SalesIssueItem {
  id?: string
  sales_issue_id?: string
  item_id: string
  item_name: string
  batch_id: string
  batch_no: string
  warehouse_id?: string
  warehouse?: string
  packaging_unit?: string
  available_quantity?: number
  quantity: number
  unit_price: number
  amount: number
}

export interface SalesIssue {
  id: string
  fs_no: string
  sales_order_id?: string
  service_order_id?: string
  issue_type?: "GOODS" | "PROCESSING_SERVICE"
  reference_no: string
  sale_date: string
  customer_id: string
  customer_name: string
  another_customer_name?: string | null
  warehouse_id: string
  payment_type: PaymentType
  status: SalesIssueStatus
  total_quantity: number
  subtotal?: number
  vat_rate?: number
  vat_amount?: number
  tax_rule_id?: string | null
  tax_rate?: number
  tax_amount?: number
  apply_wht?: boolean
  wht_rate?: number
  wht_amount?: number
  net_receivable?: number
  total_amount: number
  amount_paid?: number
  balance_due?: number
  payment_status?: string
  settlement_status?: "Unpaid" | "Ongoing" | "Fully Settled"
  created_by: string
  posted_by?: string | null
  posted_at?: string | null
  items?: SalesIssueItem[]
  account_entries?: any
  accountEntries?: any
}

export interface AvailableBatch {
  id?: string
  batch_id: string
  batch_no: string
  item_id: string
  item_name: string
  warehouse_id: string
  available_quantity: number
  manufacturing_date?: string
  expiry: string
  expiry_date?: string
  packaging_unit: string
  unit_price: number
  unit_cost?: number
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const authHeaders = getAuthHeaders()
  const sep = path.includes("?") ? "&" : "?"
  const cacheBustPath = `${path}${sep}_t=${Date.now()}`
  const method = init?.method || "GET"
  const endpoint = `${method} ${path.split("?")[0]}`
  const checkBeforeRetry = method === "GET" ? "" : " Check the Sales Issue list before retrying."
  let response: Response
  let text: string
  try {
    response = await fetch(`${API_BASE}${cacheBustPath}`, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        ...authHeaders,
        ...(init?.headers || {}),
      },
      cache: "no-store",
    })
    text = await response.text()
  } catch {
    throw new Error(`The connection failed before ${endpoint} returned a complete response.${checkBeforeRetry}`)
  }

  let body
  try {
    body = JSON.parse(text)
  } catch {
    throw new Error(`The server returned an unexpected response for ${endpoint} (HTTP ${response.status}).${checkBeforeRetry}`)
  }
  if (!response.ok) {
    const details = Array.isArray(body?.details) ? body.details.join(" ") : ""
    const message = [body?.error || body?.message || "Request failed", details].filter(Boolean).join(" ")
    throw new Error(`${message} (${endpoint}, HTTP ${response.status})`)
  }
  return body as T
}

export async function listSalesIssues(params: URLSearchParams) {
  const result = await api<any>(`/api/sales-issues?${params.toString()}`)
  if (Array.isArray(result)) {
    return { rows: result as SalesIssue[], total: result.length, page: 1, pageSize: result.length }
  }
  return {
    rows: Array.isArray(result?.rows) ? (result.rows as SalesIssue[]) : [],
    total: typeof result?.total === "number" ? result.total : 0,
    page: result?.page || 1,
    pageSize: result?.pageSize || 20,
  }
}

export function getSalesIssue(id: string) {
  return api<SalesIssue>(`/api/sales-issues/${encodeURIComponent(id)}`)
}

export function createSalesIssue(issue: Partial<SalesIssue> & { items: SalesIssueItem[] }) {
  return api<SalesIssue>("/api/sales-issues", {
    method: "POST",
    body: JSON.stringify(issue),
  })
}

export function updateSalesIssue(id: string, issue: Partial<SalesIssue> & { items: SalesIssueItem[] }) {
  return api<SalesIssue>(`/api/sales-issues/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(issue),
  })
}

export function updatePostedIssueAnotherCustomer(id: string, name: string) {
  return api<{ another_customer_name: string | null }>(`/api/sales-issues/${encodeURIComponent(id)}/another-customer`, {
    method: "PATCH",
    body: JSON.stringify({ another_customer_name: name }),
  })
}

export function postSalesIssue(id: string) {
  return api<{ id: string; status: SalesIssueStatus }>(`/api/sales-issues/${encodeURIComponent(id)}/post`, { method: "POST" })
}

export function cancelSalesIssue(id: string) {
  return api<SalesIssue>(`/api/sales-issues/${encodeURIComponent(id)}/cancel`, { method: "POST" })
}

export function deleteSalesIssue(id: string) {
  return api<{ ok: true }>(`/api/sales-issues/${encodeURIComponent(id)}`, { method: "DELETE" })
}

export interface NextFsNoInfo {
  nextFsNo: string
  plainNextFsNo: string
  lastFiscalFsNo: string | null
  lastSaleDate: string | null
  subsequentManualCount: number
  format: string
}

export function getNextFsNo() {
  return api<NextFsNoInfo>("/api/sales-issues/next-fs-no")
}

export interface NextReferenceNoInfo {
  nextReferenceNo: string
  plainNextReferenceNo: string
  subsequentManualCount: number
}

export function getNextReferenceNumbers(signal?: AbortSignal) {
  return api<Record<PaymentType, NextReferenceNoInfo>>("/api/sales-issues/next-reference-no", { signal })
}

export function getAvailableBatches(itemId: string, warehouseId: string) {
  const params = new URLSearchParams({ item_id: itemId, warehouse_id: warehouseId })
  return api<AvailableBatch[]>(`/api/sales-issues/batches?${params.toString()}`)
}
