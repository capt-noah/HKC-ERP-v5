import type { DailySalesRow, SupplierStockRow } from "./dailyReportApi"

export const supplierStockColumns = ["", "Item", "Initial Stock", "Sold", "Balance"]
export const dailySalesColumns = ["Date of sales", "Item name", "QTY", "UOM", "Cart", "Unit Price", "Total", "Pay amnt", "Customer", "FS Number", "Remark"]
export const supplierStockPeriodNote = "Initial Stock totals recorded receipts and transfers in. A dash means no intake was recorded. Quantities use the listed unit."

export function reportDate(date: string): string {
  const [year, month, day] = date.split("-")
  return day && month ? `${Number(day)}/${Number(month)}/${year}` : date
}

export function reportQty(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 })
}

export function supplierStockSections(rows: SupplierStockRow[]) {
  const sections = new Map<string, { key: string; warehouse: string; unit: string; rows: SupplierStockRow[] }>()
  for (const row of rows) {
    const key = JSON.stringify([row.warehouse, row.unit])
    const section = sections.get(key) ?? { key, warehouse: row.warehouse, unit: row.unit, rows: [] }
    section.rows.push(row)
    sections.set(key, section)
  }
  return [...sections.values()]
}

export function groupDailySalesByCustomer(rows: DailySalesRow[]) {
  const groups = new Map<string, { key: string; customer: string; licenseHolder?: string; rows: DailySalesRow[]; totalCartons: number; totalAmount: number; totalPaid: number }>()
  const add = (total: number, value: number) => (Math.round(total * 100) + Math.round(value * 100)) / 100
  for (const row of rows) {
    const name = row.customer.trim()
    const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim()
    const other = row.anotherCustomerName?.trim() || ""
    const anotherCustomer = other && normalize(other) !== normalize(name) ? other : ""
    const ownerKey = row.customerId || normalize(name) || row.fsNumber || row.id
    const key = JSON.stringify([ownerKey, normalize(anotherCustomer)])
    const group = groups.get(key) ?? {
      key, customer: anotherCustomer || name || "Customer not recorded",
      licenseHolder: anotherCustomer ? name : undefined, rows: [],
      totalCartons: 0, totalAmount: 0, totalPaid: 0,
    }
    group.rows.push(row)
    group.totalCartons = add(group.totalCartons, row.cartons)
    group.totalAmount = add(group.totalAmount, row.total)
    group.totalPaid = add(group.totalPaid, row.payAmount)
    groups.set(key, group)
  }
  return [...groups.values()]
}

export function reportStockQuantity(value: number | null) {
  return value === null ? "–" : reportQty(value)
}
