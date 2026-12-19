import type { SupplierStockRow } from "./dailyReportApi"

export const supplierStockColumns = ["", "Item", "Initial Stock", "Sold", "Balance"]
export const dailySalesColumns = ["Date of sales", "Item name", "QTY", "UOM", "Cart", "Unit Price", "Total", "Pay amnt", "Customer", "FS Number", "Remark"]
export const supplierStockPeriodNote = "Initial Stock is the first recorded intake for each lot. Balance is current available stock. A dash indicates missing intake history."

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
