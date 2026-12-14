import type { DailyReportTransaction } from "./dailyReportApi"

export const dailyReportColumns = ["", "Item", "B. Stock", "Sold", "Balance"]
export const supplierReportColumns = ["Date of sales", "Item name", "QTY", "UOM", "Cart", "Unit Price", "Total", "Pay amnt", "Customer", "FS Number", "Remark"]

export interface DailySalesRow {
  id: string
  item: string
  opening: number
  sold: number
  balance: number
}

export interface DailySalesSection {
  key: string
  warehouse: string
  unit: string
  rows: DailySalesRow[]
}

export interface DailySalesDay {
  date: string
  sections: DailySalesSection[]
  saleCount: number
  itemCount: number
}

const movementDate = (movement: DailyReportTransaction) => movement.saleDate || movement.date

export function groupDailySales(transactions: DailyReportTransaction[]): DailySalesDay[] {
  const movementsByItem = new Map<string, DailyReportTransaction[]>()
  const seen = new Set<string>()
  for (const movement of transactions) {
    const movementKey = `${movement.sourceTable}:${movement.id}`
    if (seen.has(movementKey)) continue
    seen.add(movementKey)

    const key = JSON.stringify([movement.warehouseId, movement.productId || movement.sku, movement.unit])
    const movements = movementsByItem.get(key) ?? []
    movements.push(movement)
    movementsByItem.set(key, movements)
  }

  const days = new Map<string, DailySalesDay>()
  const sectionsByDay = new Map<string, DailySalesSection>()
  for (const [itemKey, movements] of movementsByItem) {
    movements.sort((a, b) => movementDate(a).localeCompare(movementDate(b)) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))

    let balance = 0

    let index = 0
    while (index < movements.length) {
      const first = movements[index]
      const date = movementDate(first)
      let opening = balance
      let dayMovement = 0
      let hasDailyBalance = false
      let sold = 0
      let saleCount = 0
      while (index < movements.length && movementDate(movements[index]) === date) {
        const movement = movements[index++]
        dayMovement += movement.signedQuantity
        balance += movement.signedQuantity
        if (movement.balanceAfter != null) {
          // Back out preceding movements when the register first records a balance that day.
          if (!hasDailyBalance) opening = movement.balanceAfter - dayMovement
          hasDailyBalance = true
          balance = movement.balanceAfter
        }
        if (movement.isSale ?? movement.category === "SOLD") {
          sold += movement.quantity
          saleCount++
        }
      }
      if (!saleCount) continue

      const pack = first.warehouseType === "PHARMA_WH" && first.packSize > 1 ? first.packSize : 1
      const unit = pack > 1 ? "Cart" : first.unit
      const sectionKey = JSON.stringify([first.warehouseId, unit])
      let day = days.get(date)
      if (!day) {
        day = { date, sections: [], saleCount: 0, itemCount: 0 }
        days.set(date, day)
      }

      const sectionDayKey = `${date}:${sectionKey}`
      let section = sectionsByDay.get(sectionDayKey)
      if (!section) {
        section = { key: sectionKey, warehouse: first.warehouseCode, unit, rows: [] }
        day.sections.push(section)
        sectionsByDay.set(sectionDayKey, section)
      }

      section.rows.push({ id: itemKey, item: first.productName, opening: opening / pack, sold: sold / pack, balance: balance / pack })
      day.saleCount += saleCount
      day.itemCount++
    }
  }

  for (const day of days.values()) {
    day.sections.sort((a, b) => a.warehouse.localeCompare(b.warehouse) || a.unit.localeCompare(b.unit))
    for (const section of day.sections) section.rows.sort((a, b) => a.item.localeCompare(b.item))
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date))
}

export function reportDate(date: string): string {
  const [year, month, day] = date.split("-")
  return day && month ? `${Number(day)}/${Number(month)}/${year}` : date
}

export function reportQty(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 })
}
