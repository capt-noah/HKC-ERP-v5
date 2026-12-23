import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib"
import type {
  DailyReportTransaction,
  DailySalesDay,
  SupplierStockReport,
  TransactionCategory,
} from "./dailyReportApi"
import { dailySalesColumns, groupDailySalesByCustomer, reportDate, reportStockQuantity, reportQty, supplierStockColumns, supplierStockPeriodNote, supplierStockSections } from "./dailySalesReport"

const recordColors = {
  dark: rgb(0.08, 0.09, 0.11),
  muted: rgb(0.42, 0.45, 0.5),
  border: rgb(0.86, 0.88, 0.91),
  lightBg: rgb(0.96, 0.97, 0.98),
  emerald: rgb(0.02, 0.47, 0.34),
  rose: rgb(0.75, 0.14, 0.22),
  white: rgb(1, 1, 1),
}

function cleanWinAnsi(text: unknown): string {
  if (text === null || text === undefined) return ""
  return String(text)
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(/•/g, "|")
    .replace(/–|—/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .trim()
}

function formatNum(val: number): string {
  return Number(val || 0).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
}

function formatMoney(val: number): string {
  return Number(val || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function getCategoryLabel(category: TransactionCategory): string {
  switch (category) {
    case "ADDED":
      return "Stock In (Added)"
    case "SOLD":
      return "Sold (Issued)"
    case "TRANSFER_IN":
      return "Transfer In"
    case "TRANSFER_OUT":
      return "Transfer Out"
    case "QUARANTINE":
      return "Quarantine Hold"
    case "RELEASE":
      return "QA Release"
    case "ADJUSTMENT":
    default:
      return "Adjustment / Reject"
  }
}

function truncateToFit(text: string, font: PDFFont, size: number, maxWidth: number): string {
  const safe = cleanWinAnsi(text)
  if (!safe) return "-"
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return safe
  let out = safe
  while (out.length > 1 && font.widthOfTextAtSize(`${out}...`, size) > maxWidth) {
    out = out.slice(0, -1)
  }
  return `${out}...`
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = cleanWinAnsi(text)
  if (!safe) return ["-"]
  const words = safe.split(/\s+/)
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate
    } else {
      if (line) lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  return lines.length ? lines : ["-"]
}

function downloadPdfBytes(bytes: Uint8Array, fileName: string) {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy.buffer], { type: "application/pdf" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 2500)
}

export async function exportSingleTransactionPdf(tx: DailyReportTransaction): Promise<void> {
  const pdfDoc = await PDFDocument.create()
  const page = pdfDoc.addPage([595.28, 841.89]) // A4 Portrait
  const { width, height } = page.getSize()
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)

  const { dark, muted, lightBg, border, emerald, rose, white } = recordColors

  // Header band
  page.drawRectangle({ x: 36, y: height - 96, width: width - 72, height: 60, color: dark })
  page.drawText("HABTOM KEBEDE TRADING", {
    x: 52,
    y: height - 58,
    size: 14,
    font: fontBold,
    color: white,
  })
  page.drawText("INVENTORY & SALES TRANSACTION RECORD", {
    x: 52,
    y: height - 76,
    size: 9,
    font,
    color: rgb(0.78, 0.82, 0.86),
  })

  const badgeColor = tx.signedQuantity >= 0 ? emerald : rose
  const badgeText = cleanWinAnsi(getCategoryLabel(tx.category).toUpperCase())
  const bw = fontBold.widthOfTextAtSize(badgeText, 8.5) + 18
  page.drawRectangle({
    x: width - 52 - bw,
    y: height - 74,
    width: bw,
    height: 20,
    color: badgeColor,
  })
  page.drawText(badgeText, {
    x: width - 43 - bw,
    y: height - 67,
    size: 8.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  })

  // Record metadata box
  let y = height - 130
  page.drawText(`Transaction ID: ${cleanWinAnsi(tx.id)}`, { x: 40, y, size: 10, font: fontBold, color: dark })
  page.drawText(`Generated: ${new Date().toLocaleString()}`, {
    x: width - 220,
    y,
    size: 8.5,
    font,
    color: muted,
  })
  y -= 18

  const rows: Array<[string, string]> = [
    ["Transaction Date", cleanWinAnsi(tx.date)],
    ["Transaction Type", cleanWinAnsi(`${getCategoryLabel(tx.category)} (${tx.movementType})`)],
    ["Warehouse", cleanWinAnsi(`${tx.warehouseCode} - ${tx.warehouseName}`)],
    ["Product / Item", cleanWinAnsi(`${tx.productName} (${tx.sku})`)],
    ["Batch / Lot No.", cleanWinAnsi(tx.batchNo || "-")],
    ["Mfg / Expiry Date", cleanWinAnsi(`${tx.mfgDate || "-"} / ${tx.expiryDate || "-"}`)],
    [
      "Quantity Moved",
      cleanWinAnsi(`${tx.signedQuantity >= 0 ? "+" : ""}${formatNum(tx.signedQuantity)} ${tx.unit}`),
    ],
    [
      "Balance After",
      tx.balanceAfter !== null && tx.balanceAfter !== undefined
        ? cleanWinAnsi(`${formatNum(tx.balanceAfter)} ${tx.unit}`)
        : "-",
    ],
    [
      tx.category === "SOLD" ? "Customer" : tx.category === "ADDED" ? "Supplier / Source" : "Counterparty",
      cleanWinAnsi(tx.party || tx.supplierName || "-"),
    ],
    ["Supplier on Record", cleanWinAnsi(tx.supplierName || "-")],
    ["Reference / FS No.", cleanWinAnsi(tx.fsNo ? `FS-${tx.fsNo}${tx.referenceNo && tx.referenceNo !== tx.fsNo ? ` (${tx.referenceNo})` : ""}` : tx.referenceNo || tx.voucherNo || "-")],
    ["Unit Price / Cost", cleanWinAnsi(`ETB ${formatMoney(tx.unitPrice)}`)],
    ["Total Value", cleanWinAnsi(`ETB ${formatMoney(tx.totalValue)}`)],
    ["Performed By", cleanWinAnsi(tx.performedBy || "-")],
    ["Notes / Remarks", cleanWinAnsi(tx.notes || "-")],
  ]

  for (let i = 0; i < rows.length; i++) {
    const [label, val] = rows[i]
    const wrapped = wrapText(val, fontBold, 9.5, width - 245)
    const rowH = Math.max(24, wrapped.length * 13 + 10)

    if (i % 2 === 0) {
      page.drawRectangle({ x: 36, y: y - rowH + 6, width: width - 72, height: rowH, color: lightBg })
    }
    page.drawLine({
      start: { x: 36, y: y - rowH + 6 },
      end: { x: width - 36, y: y - rowH + 6 },
      thickness: 0.5,
      color: border,
    })

    page.drawText(cleanWinAnsi(label), { x: 48, y: y - 10, size: 9, font: fontBold, color: muted })
    wrapped.forEach((line, lIdx) => {
      page.drawText(line, {
        x: 205,
        y: y - 10 - lIdx * 13,
        size: 9.5,
        font: fontBold,
        color: dark,
      })
    })
    y -= rowH
  }

  page.drawText("HKC Trading ERP - Official Audit Record Export (PDF)", {
    x: 40,
    y: 28,
    size: 8,
    font,
    color: muted,
  })

  // Optional Chart of Accounts section (strictly present only when passed from Super Admin view)
  if (tx.accountingEntries && tx.accountingEntries.length > 0 && y > 130) {
    y -= 18
    page.drawText("CHART OF ACCOUNTS & JOURNAL BREAKDOWN", {
      x: 40,
      y,
      size: 9.5,
      font: fontBold,
      color: dark,
    })
    y -= 14

    for (const je of tx.accountingEntries) {
      if (y < 70) break
      page.drawText(truncateToFit(`${je.id}: ${je.description || je.sourceType}`, fontBold, 8, width - 80), {
        x: 40,
        y,
        size: 8,
        font: fontBold,
        color: muted,
      })
      y -= 12

      for (const line of je.lines) {
        if (y < 48) break
        const accLabel = truncateToFit(`${line.accountCode} - ${line.accountName}`, font, 8, 290)
        const drStr = line.debitAmount > 0 ? `Dr ETB ${formatMoney(line.debitAmount)}` : "-"
        const crStr = line.creditAmount > 0 ? `Cr ETB ${formatMoney(line.creditAmount)}` : "-"
        page.drawText(accLabel, { x: 48, y, size: 8, font, color: dark })
        page.drawText(drStr, { x: 350, y, size: 8, font: fontBold, color: line.debitAmount > 0 ? emerald : muted })
        page.drawText(crStr, { x: 455, y, size: 8, font: fontBold, color: line.creditAmount > 0 ? rose : muted })
        y -= 12
      }
      y -= 4
    }
  }

  const pdfBytes = await pdfDoc.save()
  const safeId = cleanWinAnsi(tx.id).replace(/[^a-zA-Z0-9_-]/g, "_")
  downloadPdfBytes(pdfBytes, `Transaction_${safeId}.pdf`)
}

const ink = rgb(0.09, 0.09, 0.09)
const soldInk = rgb(0.72, 0.05, 0.08)
const paidInk = rgb(0.02, 0.46, 0.25)
const peach = rgb(1, 0.93, 0.88)
const supplierGreen = rgb(0.04, 0.65, 0.30)
const totalPink = rgb(0.95, 0.88, 0.87)

type SheetCell = {
  text: string
  align?: "left" | "right" | "center"
  bold?: boolean
  color?: ReturnType<typeof rgb>
}

function prepareSheetRow(cells: SheetCell[], widths: number[], font: PDFFont, bold: PDFFont, size: number) {
  const content = cells.map((cell, index) => {
    const cellFont = cell.bold ? bold : font
    const text = cleanWinAnsi(cell.text).trim()
    const lines = text ? wrapText(text, cellFont, size, widths[index] - 10) : []
    return { ...cell, cellFont, lines: lines.length > 8 ? [...lines.slice(0, 7), "..."] : lines }
  })
  const lineHeight = size + 2
  const height = Math.max(1, ...content.map((cell) => cell.lines.length)) * lineHeight + 7
  return {
    height,
    draw(page: PDFPage, left: number, top: number, background?: ReturnType<typeof rgb>) {
      let x = left
      content.forEach((cell, index) => {
        const width = widths[index]
        page.drawRectangle({ x, y: top - height, width, height, color: background, borderWidth: 0.55, borderColor: ink })
        cell.lines.forEach((line, lineIndex) => {
          if (!line) return
          const textWidth = cell.cellFont.widthOfTextAtSize(line, size)
          const textX = cell.align === "right" ? x + width - textWidth - 5
            : cell.align === "center" ? x + (width - textWidth) / 2 : x + 5
          page.drawText(line, { x: textX, y: top - size - 3 - lineIndex * lineHeight, size, font: cell.cellFont, color: cell.color ?? ink })
        })
        x += width
      })
    },
  }
}

export async function exportSupplierStockReportPdf(report: SupplierStockReport, fileName: string): Promise<void> {
  const pdfDoc = await PDFDocument.create()
  const font = await pdfDoc.embedFont(StandardFonts.TimesRoman)
  const bold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold)
  const width = 595.28
  const height = 841.89
  const left = 35
  const columns = [34, 230, 85, 69, 107]
  const header = prepareSheetRow(supplierStockColumns.map((text) => ({ text, align: "center", bold: true })), columns, font, bold, 12)

  for (const group of report.groups) {
    let page = pdfDoc.addPage([width, height])
    let top = height - 40
    for (const section of supplierStockSections(group.rows)) {
      const title = prepareSheetRow([
        { text: `Supplier Stock Report - ${group.supplierName}`, align: "center", bold: true },
      ], [525], font, bold, 15)
      const unit = prepareSheetRow([
        { text: `${section.warehouse} | Unit: ${section.unit} | As of ${reportDate(report.asOf)}` },
      ], [525], font, bold, 10)
      const note = prepareSheetRow([{ text: supplierStockPeriodNote }], [525], font, bold, 9)
      const headingHeight = title.height + unit.height + note.height + header.height
      const drawHeading = () => {
        title.draw(page, left, top)
        unit.draw(page, left, top - title.height)
        note.draw(page, left, top - title.height - unit.height)
        header.draw(page, left, top - title.height - unit.height - note.height)
        top -= headingHeight
      }

      const lines = section.rows.map((row, index) => prepareSheetRow([
          { text: String(index + 1), align: "right" },
          { text: row.item },
          { text: reportStockQuantity(row.opening), align: "right" },
          { text: reportStockQuantity(row.sold), align: "right", bold: true, color: soldInk },
          { text: reportStockQuantity(row.balance), align: "right", bold: true },
      ], columns, font, bold, 11))
      if (top - headingHeight - (lines[0]?.height ?? 0) < 35) {
        page = pdfDoc.addPage([width, height])
        top = height - 40
      }
      drawHeading()
      for (const line of lines) {
        if (top - line.height < 35) {
          page = pdfDoc.addPage([width, height])
          top = height - 40
          drawHeading()
        }
        line.draw(page, left, top)
        top -= line.height
      }
      top -= 20
    }
  }

  downloadPdfBytes(await pdfDoc.save(), fileName)
}

export async function exportDailyReportPdf(days: DailySalesDay[], fileName: string): Promise<void> {
  const pdfDoc = await PDFDocument.create()
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
  const width = 841.89
  const height = 595.28
  const left = 26
  const columns = [66, 100, 56, 46, 46, 64, 70, 70, 105, 67, 99]
  const tableWidth = columns.reduce((sum, col) => sum + col, 0)
  const header = prepareSheetRow(dailySalesColumns.map((text) => ({ text, bold: true })), columns, font, bold, 8)
  const addPage = () => {
    const page = pdfDoc.addPage([width, height])
    page.drawText("Daily Report", { x: left, y: height - 36, font: bold, size: 16, color: ink })
    header.draw(page, left, height - 47, peach)
    return { page, top: height - 47 - header.height }
  }

  function totalsRow(label: string, cartons: number, total: number, paid: number) {
    return prepareSheetRow([
      { text: label, bold: true, align: "right" },
      { text: reportQty(cartons), align: "right", bold: true },
      { text: "" },
      { text: formatMoney(total), align: "right", bold: true, color: soldInk },
      { text: formatMoney(paid), align: "right", bold: true, color: paidInk },
      { text: "" },
    ], [268, 46, 64, 70, 70, 271], font, bold, 8)
  }

  let position = addPage()
  for (const day of days) {
    const dateBanner = prepareSheetRow([{ text: reportDate(day.date), bold: true }], [tableWidth], font, bold, 8)
    const groups = groupDailySalesByCustomer(day.rows)
    const dayTotal = totalsRow("Daily total", day.totalCartons, day.totalAmount, day.totalPaid)
    const draw = (row: ReturnType<typeof prepareSheetRow>, fill?: ReturnType<typeof rgb>) => {
      row.draw(position.page, left, position.top, fill)
      position.top -= row.height
    }
    const startDayPage = () => {
      position = addPage()
      draw(dateBanner, peach)
    }
    if (position.top - dateBanner.height - 45 < 26) startDayPage()
    else draw(dateBanner, peach)

    groups.forEach((group, groupIndex) => {
      const customerBanner = prepareSheetRow([{ text: group.licenseHolder ? `Another customer: ${group.customer}` : group.customer, bold: true }], [tableWidth], font, bold, 8)
      const licenseBanner = group.licenseHolder
        ? prepareSheetRow([{ text: `Trade-license holder: ${group.licenseHolder}` }], [tableWidth], font, bold, 8)
        : null
      const bannerHeight = customerBanner.height + (licenseBanner?.height ?? 0)
      const drawCustomer = () => {
        draw(customerBanner, supplierGreen)
        if (licenseBanner) draw(licenseBanner)
      }
      const subtotal = totalsRow("Customer subtotal", group.totalCartons, group.totalAmount, group.totalPaid)
      const lines = group.rows.map((row) => prepareSheetRow([
        { text: reportDate(row.date) },
        { text: row.itemName, bold: true },
        { text: reportQty(row.qty), align: "right" },
        { text: row.uom },
        { text: row.cartons > 0 ? `${reportQty(row.cartons)} Cart` : "-", align: "right" },
        { text: formatMoney(row.unitPrice), align: "right" },
        { text: formatMoney(row.total), align: "right", bold: true },
        { text: row.payAmount > 0 ? formatMoney(row.payAmount) : "-", align: "right" },
        { text: group.customer },
        { text: row.fsNumber },
        { text: row.remark },
      ], columns, font, bold, 8))
      const totalsHeight = subtotal.height + (groupIndex === groups.length - 1 ? dayTotal.height : 0)
      if (position.top - bannerHeight - lines[0].height - (lines.length === 1 ? totalsHeight : 0) < 26) startDayPage()
      drawCustomer()

      lines.forEach((line, index) => {
        const required = line.height + (index === lines.length - 1 ? totalsHeight : 0)
        if (position.top - required < 26) {
          startDayPage()
          drawCustomer()
        }
        draw(line)
      })
      draw(subtotal)
    })
    if (position.top - dayTotal.height < 26) startDayPage()
    draw(dayTotal, totalPink)
  }

  if (days.length > 1) {
    const grand = days.reduce((totals, day) => ({
      totalCartons: totals.totalCartons + day.totalCartons,
      totalAmount: totals.totalAmount + day.totalAmount,
      totalPaid: totals.totalPaid + day.totalPaid,
    }), { totalCartons: 0, totalAmount: 0, totalPaid: 0 })
    const total = totalsRow("Grand Total", grand.totalCartons, grand.totalAmount, grand.totalPaid)
    if (position.top - total.height < 26) position = addPage()
    total.draw(position.page, left, position.top, totalPink)
  }
  downloadPdfBytes(await pdfDoc.save(), fileName)
}
