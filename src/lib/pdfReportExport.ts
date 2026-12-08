import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib"
import type {
  DailyReportTransaction,
  PharmaSupplierReportResponse,
  TransactionCategory,
} from "./dailyReportApi"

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

  const { dark, muted, lightBg, border, emerald, rose, white } = PDF_THEME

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

export interface ExportDailyReportPdfOptions {
  title: string
  periodLabel: string
  warehouseLabel: string
  transactions: DailyReportTransaction[]
  fileName: string
}

const PDF_THEME = {
  pageWidth: 841.89, // A4 Landscape
  pageHeight: 595.28,
  margin: 30,
  dark: rgb(0.08, 0.09, 0.11),
  muted: rgb(0.42, 0.45, 0.5),
  border: rgb(0.86, 0.88, 0.91),
  lightBg: rgb(0.96, 0.97, 0.98),
  tableHeaderBg: rgb(0.92, 0.93, 0.95),
  zebraBg: rgb(0.985, 0.988, 0.992),
  emerald: rgb(0.02, 0.47, 0.34),
  emeraldTint: rgb(0.92, 0.97, 0.95),
  subtotalBg: rgb(0.94, 0.95, 0.97),
  rose: rgb(0.75, 0.14, 0.22),
  white: rgb(1, 1, 1),
}

interface PdfColumnDef {
  key: string
  label: string
  width: number
  align: "left" | "center" | "right"
}

interface KpiBoxDef {
  label: string
  val: string
  sub: string
  accent: ReturnType<typeof rgb>
}

function drawLandscapeHeaderBand(
  page: PDFPage,
  font: PDFFont,
  fontBold: PDFFont,
  subtitle: string,
  metaRight: string
): number {
  const { pageWidth, pageHeight, margin, dark } = PDF_THEME
  const y = pageHeight - margin

  page.drawRectangle({ x: margin, y: y - 42, width: pageWidth - margin * 2, height: 42, color: dark })
  page.drawText("HABTOM KEBEDE TRADING", {
    x: margin + 14,
    y: y - 18,
    size: 11.5,
    font: fontBold,
    color: PDF_THEME.white,
  })
  page.drawText(cleanWinAnsi(subtitle.toUpperCase()), {
    x: margin + 14,
    y: y - 33,
    size: 8.5,
    font,
    color: rgb(0.78, 0.82, 0.86),
  })

  const safeMeta = cleanWinAnsi(metaRight)
  const metaW = fontBold.widthOfTextAtSize(safeMeta, 8)
  page.drawText(safeMeta, {
    x: pageWidth - margin - 14 - metaW,
    y: y - 20,
    size: 8,
    font: fontBold,
    color: PDF_THEME.white,
  })
  const genText = cleanWinAnsi(`Generated: ${new Date().toLocaleString()}`)
  const genW = font.widthOfTextAtSize(genText, 7.5)
  page.drawText(genText, {
    x: pageWidth - margin - 14 - genW,
    y: y - 33,
    size: 7.5,
    font,
    color: rgb(0.75, 0.78, 0.82),
  })

  return y - 54
}

function drawSummaryKpiBoxes(
  page: PDFPage,
  font: PDFFont,
  fontBold: PDFFont,
  y: number,
  boxes: KpiBoxDef[]
): number {
  const { pageWidth, margin, lightBg, border, muted } = PDF_THEME
  const boxGap = 10
  const boxW = (pageWidth - margin * 2 - boxGap * (boxes.length - 1)) / boxes.length

  boxes.forEach((b, idx) => {
    const bx = margin + idx * (boxW + boxGap)
    page.drawRectangle({
      x: bx,
      y: y - 46,
      width: boxW,
      height: 46,
      color: lightBg,
      borderColor: border,
      borderWidth: 0.75,
    })
    page.drawText(cleanWinAnsi(b.label), { x: bx + 10, y: y - 13, size: 6.8, font: fontBold, color: muted })
    page.drawText(truncateToFit(b.val, fontBold, 11, boxW - 20), {
      x: bx + 10,
      y: y - 27,
      size: 11,
      font: fontBold,
      color: b.accent,
    })
    page.drawText(truncateToFit(b.sub, font, 7, boxW - 18), {
      x: bx + 10,
      y: y - 40,
      size: 7,
      font,
      color: muted,
    })
  })
  return y - 58
}

function drawStandardTableHeader(
  page: PDFPage,
  fontBold: PDFFont,
  y: number,
  cols: PdfColumnDef[],
  height = 20,
  fontSize = 7.2
): number {
  const { pageWidth, margin, tableHeaderBg, border, dark } = PDF_THEME
  const tableWidth = pageWidth - margin * 2

  page.drawRectangle({
    x: margin,
    y: y - height,
    width: tableWidth,
    height,
    color: tableHeaderBg,
    borderColor: border,
    borderWidth: 0.5,
  })

  let cx = margin
  for (const col of cols) {
    const lbl = cleanWinAnsi(col.label.toUpperCase())
    const lw = fontBold.widthOfTextAtSize(lbl, fontSize)
    const txX =
      col.align === "center"
        ? cx + (col.width - lw) / 2
        : col.align === "right"
        ? cx + col.width - lw - 5
        : cx + 5
    page.drawText(lbl, { x: txX, y: y - height + 7, size: fontSize, font: fontBold, color: dark })
    cx += col.width
  }
  return y - height
}

function drawStandardFooters(pages: PDFPage[], font: PDFFont, footerLeft: string): void {
  const { pageWidth, margin, muted, border } = PDF_THEME
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: margin, y: 28 },
      end: { x: pageWidth - margin, y: 28 },
      thickness: 0.4,
      color: border,
    })
    const safeLeft = cleanWinAnsi(footerLeft)
    const footerRight = `Page ${idx + 1} of ${pages.length}`
    const rw = font.widthOfTextAtSize(footerRight, 7.5)
    p.drawText(safeLeft, { x: margin, y: 15, size: 7.5, font, color: muted })
    p.drawText(footerRight, { x: pageWidth - margin - rw, y: 15, size: 7.5, font, color: muted })
  })
}

export async function exportDailyReportPdf({
  title,
  periodLabel,
  warehouseLabel,
  transactions,
  fileName,
}: ExportDailyReportPdfOptions): Promise<void> {
  const pdfDoc = await PDFDocument.create()
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)

  const { pageWidth, pageHeight, margin, dark, muted, border, zebraBg, emerald, rose } = PDF_THEME

  // Summary calculations
  let totalAddedQty = 0
  let totalAddedVal = 0
  let totalAddedCount = 0
  let totalSoldQty = 0
  let totalSoldVal = 0
  let totalSoldCount = 0
  let otherCount = 0

  for (const tx of transactions) {
    if (tx.category === "ADDED") {
      totalAddedQty += Number(tx.quantity || 0)
      totalAddedVal += Number(tx.totalValue || 0)
      totalAddedCount += 1
    } else if (tx.category === "SOLD") {
      totalSoldQty += Number(tx.quantity || 0)
      totalSoldVal += Number(tx.totalValue || 0)
      totalSoldCount += 1
    } else {
      otherCount += 1
    }
  }

  const cols: PdfColumnDef[] = [
    { key: "date", label: "Date", width: 62, align: "left" },
    { key: "type", label: "Type", width: 78, align: "left" },
    { key: "item", label: "Item & Batch", width: 175, align: "left" },
    { key: "wh", label: "Warehouse", width: 82, align: "left" },
    { key: "qty", label: "Qty", width: 68, align: "right" },
    { key: "party", label: "Supplier / Customer", width: 145, align: "left" },
    { key: "ref", label: "Ref / FS#", width: 78, align: "left" },
    { key: "val", label: "Value (ETB)", width: 93.89, align: "right" },
  ]

  const drawHeader = (page: PDFPage, isFirstPage: boolean): number => {
    let y = drawLandscapeHeaderBand(
      page,
      font,
      fontBold,
      title,
      `Period: ${periodLabel}  |  Warehouse: ${warehouseLabel}`
    )

    if (isFirstPage) {
      y = drawSummaryKpiBoxes(page, font, fontBold, y, [
        {
          label: "ITEMS ADDED (STOCK IN)",
          val: `+${formatNum(totalAddedQty)} units`,
          sub: `${totalAddedCount} receipts | ETB ${formatMoney(totalAddedVal)}`,
          accent: emerald,
        },
        {
          label: "ITEMS SOLD (DISPATCHED)",
          val: `-${formatNum(totalSoldQty)} units`,
          sub: `${totalSoldCount} issues | ETB ${formatMoney(totalSoldVal)}`,
          accent: rose,
        },
        {
          label: "TRANSFERS & OTHER",
          val: `${otherCount} records`,
          sub: "Store transfers, QA & rejects",
          accent: dark,
        },
        {
          label: "TOTAL TRANSACTIONS",
          val: `${transactions.length}`,
          sub: periodLabel,
          accent: dark,
        },
      ])
    }

    return drawStandardTableHeader(page, fontBold, y, cols, 20, 7.2) - 2
  }

  let page = pdfDoc.addPage([pageWidth, pageHeight])
  const pages: PDFPage[] = [page]
  let y = drawHeader(page, true)
  const rowHeight = 20

  if (transactions.length === 0) {
    page.drawText("No transactions matched the selected report period or filters.", {
      x: margin + 12,
      y: y - 20,
      size: 9.5,
      font: fontBold,
      color: muted,
    })
  } else {
    transactions.forEach((tx, idx) => {
      if (y - rowHeight < 42) {
        page = pdfDoc.addPage([pageWidth, pageHeight])
        pages.push(page)
        y = drawHeader(page, false)
      }

      if (idx % 2 === 1) {
        page.drawRectangle({
          x: margin,
          y: y - rowHeight,
          width: pageWidth - margin * 2,
          height: rowHeight,
          color: zebraBg,
        })
      }
      page.drawLine({
        start: { x: margin, y: y - rowHeight },
        end: { x: pageWidth - margin, y: y - rowHeight },
        thickness: 0.4,
        color: border,
      })

      const rowColor =
        tx.category === "ADDED" || tx.category === "TRANSFER_IN"
          ? emerald
          : tx.category === "SOLD" || tx.category === "TRANSFER_OUT"
          ? rose
          : dark

      const cells: Record<string, string> = {
        date: tx.date,
        type: getCategoryLabel(tx.category),
        item: `${tx.productName}${tx.batchNo ? ` (${tx.batchNo})` : ""}`,
        wh: tx.warehouseCode,
        qty: `${tx.signedQuantity >= 0 ? "+" : ""}${formatNum(tx.signedQuantity)} ${tx.unit}`,
        party: tx.party || tx.supplierName || "-",
        ref: tx.fsNo ? `FS-${tx.fsNo}` : tx.referenceNo || tx.voucherNo || "-",
        val: formatMoney(tx.totalValue),
      }

      let cx = margin
      for (const col of cols) {
        const f = col.key === "qty" || col.key === "type" || col.key === "val" ? fontBold : font
        const val = truncateToFit(cells[col.key] || "-", f, 7.6, col.width - 10)
        const tw = f.widthOfTextAtSize(val, 7.6)
        const textX = col.align === "right" ? cx + col.width - tw - 5 : cx + 5
        const textColor = col.key === "qty" || col.key === "type" ? rowColor : dark
        page.drawText(val, { x: textX, y: y - 13, size: 7.6, font: f, color: textColor })
        cx += col.width
      }
      y -= rowHeight
    })
  }

  drawStandardFooters(pages, font, "HKC Trading ERP - Official Inventory & Sales Activity Report (PDF)")

  const pdfBytes = await pdfDoc.save()
  downloadPdfBytes(pdfBytes, fileName)
}

function formatSlashDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return cleanWinAnsi(isoDate) || "-"
  const [yyyy, mm, dd] = isoDate.slice(0, 10).split("-")
  return `${Number(dd)}/${Number(mm)}/${yyyy}`
}

export interface ExportPharmaSupplierPdfOptions {
  report: PharmaSupplierReportResponse
  warehouseLabel: string
  periodLabel: string
  supplierLabel: string
  fileName?: string
}

/**
 * Generates standardized executive PDF preserving the IMG_4511 pharma supplier categorization format:
 * - Same Supplier grouping, 11 columns (Date of sales, Item name, QTY, UOM, Cart, Unit Price, Total, Pay amnt, Customer, FS Number, Remark), subtotals & grand total
 * - Styled with HKC Trading ERP's unified zinc/slate/emerald visual theme
 */
export async function exportPharmaSupplierReportPdf({
  report,
  warehouseLabel,
  periodLabel,
  supplierLabel,
  fileName = `Pharma_Supplier_Report_${new Date().toISOString().slice(0, 10)}.pdf`,
}: ExportPharmaSupplierPdfOptions): Promise<void> {
  const pdfDoc = await PDFDocument.create()
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)

  const {
    pageWidth,
    pageHeight,
    margin,
    dark,
    muted,
    border,
    zebraBg,
    emerald,
    emeraldTint,
    subtotalBg,
    white,
  } = PDF_THEME
  const tableWidth = pageWidth - margin * 2 // 781.89

  const cols: PdfColumnDef[] = [
    { key: "date", label: "Date of sales", width: 58, align: "center" },
    { key: "item", label: "Item name", width: 118, align: "left" },
    { key: "qty", label: "QTY", width: 52, align: "right" },
    { key: "uom", label: "UOM", width: 44, align: "left" },
    { key: "cart", label: "Cart", width: 50, align: "right" },
    { key: "price", label: "Unit Price", width: 52, align: "right" },
    { key: "total", label: "Total", width: 68, align: "right" },
    { key: "paid", label: "Pay amnt", width: 66, align: "right" },
    { key: "customer", label: "Customer", width: 140, align: "left" },
    { key: "fs", label: "FS Number", width: 58, align: "center" },
    { key: "remark", label: "Remark", width: 75.89, align: "left" },
  ]

  const drawPageTop = (page: PDFPage, isFirstPage: boolean): number => {
    let y = drawLandscapeHeaderBand(
      page,
      font,
      fontBold,
      "PHARMA WAREHOUSE SUPPLIER CATEGORIZATION REPORT",
      `Warehouse: ${warehouseLabel}  |  Supplier: ${supplierLabel}  |  Period: ${periodLabel}`
    )

    if (isFirstPage) {
      y = drawSummaryKpiBoxes(page, font, fontBold, y, [
        {
          label: "SUPPLIER CATEGORIES",
          val: `${report.groups.length} ${report.groups.length === 1 ? "supplier" : "suppliers"}`,
          sub: cleanWinAnsi(`Filter: ${supplierLabel}`),
          accent: dark,
        },
        {
          label: "LINE ITEMS & CARTONS",
          val: `${formatNum(report.grandTotals.totalRows)} items`,
          sub: `${formatNum(report.grandTotals.totalCartons)} cart  |  ${formatNum(report.grandTotals.totalQty)} qty`,
          accent: dark,
        },
        {
          label: "TOTAL SALES VALUE",
          val: `ETB ${formatMoney(report.grandTotals.totalAmount)}`,
          sub: cleanWinAnsi(warehouseLabel),
          accent: dark,
        },
        {
          label: "TOTAL PAID AMOUNT",
          val: `ETB ${formatMoney(report.grandTotals.totalPaid)}`,
          sub: cleanWinAnsi(periodLabel),
          accent: report.grandTotals.totalPaid > 0 ? emerald : muted,
        },
      ])
    }

    return drawStandardTableHeader(page, fontBold, y, cols, 20, 6.8)
  }

  let page = pdfDoc.addPage([pageWidth, pageHeight])
  const pages: PDFPage[] = [page]
  let y = drawPageTop(page, true)

  const rowH = 18
  const groupBannerH = 20
  const subtotalH = 19
  const grandH = 22

  const ensureSpace = (neededHeight: number) => {
    if (y - neededHeight < 42) {
      page = pdfDoc.addPage([pageWidth, pageHeight])
      pages.push(page)
      y = drawPageTop(page, false)
    }
  }

  if (!report.groups || report.groups.length === 0) {
    ensureSpace(28)
    page.drawRectangle({
      x: margin,
      y: y - 26,
      width: tableWidth,
      height: 26,
      color: zebraBg,
      borderColor: border,
      borderWidth: 0.5,
    })
    page.drawText("No pharma warehouse sales records matched the selected supplier or period filters.", {
      x: margin + 12,
      y: y - 16,
      size: 8.5,
      font: fontBold,
      color: muted,
    })
    y -= 26
  } else {
    for (const group of report.groups) {
      // Keep group banner + at least the first data row together cleanly
      ensureSpace(groupBannerH + rowH)

      // 1. Standardized Supplier Category Banner (soft emerald tint + 3pt emerald accent bar)
      page.drawRectangle({
        x: margin,
        y: y - groupBannerH,
        width: tableWidth,
        height: groupBannerH,
        color: emeraldTint,
        borderColor: border,
        borderWidth: 0.5,
      })
      page.drawRectangle({
        x: margin,
        y: y - groupBannerH,
        width: 3,
        height: groupBannerH,
        color: emerald,
      })

      const groupMeta = cleanWinAnsi(
        `${group.rows.length} ${group.rows.length === 1 ? "item" : "items"}  |  ${formatNum(group.totalCartons)} cart  |  Subtotal: ETB ${formatMoney(group.totalAmount)}`
      )
      const groupMetaW = fontBold.widthOfTextAtSize(groupMeta, 7.2)
      const maxTitleW = Math.max(120, tableWidth - groupMetaW - 28)

      page.drawText(truncateToFit(group.supplierName.toUpperCase(), fontBold, 8.2, maxTitleW), {
        x: margin + 10,
        y: y - 13.5,
        size: 8.2,
        font: fontBold,
        color: emerald,
      })
      page.drawText(groupMeta, {
        x: pageWidth - margin - 8 - groupMetaW,
        y: y - 13,
        size: 7.2,
        font: fontBold,
        color: emerald,
      })
      y -= groupBannerH

      // 2. Clean Zebra-Striped Supplier Line Rows
      group.rows.forEach((row, idx) => {
        ensureSpace(rowH)

        if (idx % 2 === 1) {
          page.drawRectangle({
            x: margin,
            y: y - rowH,
            width: tableWidth,
            height: rowH,
            color: zebraBg,
          })
        }
        page.drawLine({
          start: { x: margin, y: y - rowH },
          end: { x: pageWidth - margin, y: y - rowH },
          thickness: 0.4,
          color: border,
        })

        const vals: Record<string, { text: string; bold?: boolean; color?: ReturnType<typeof rgb> }> = {
          date: { text: formatSlashDate(row.date), color: muted },
          item: { text: row.itemName, bold: true },
          qty: { text: formatNum(row.qty), bold: true },
          uom: { text: row.uom, color: muted },
          cart: { text: row.cartons > 0 ? formatNum(row.cartons) : "-" },
          price: { text: formatMoney(row.unitPrice) },
          total: { text: formatMoney(row.total), bold: true },
          paid: { text: row.payAmount > 0 ? formatMoney(row.payAmount) : "", bold: true, color: emerald },
          customer: { text: row.customer },
          fs: { text: row.fsNumber || "", color: muted },
          remark: { text: row.remark || "", color: muted },
        }

        let cx = margin
        for (const col of cols) {
          if (col.key === "cart") {
            if (row.cartons > 0) {
              const numStr = formatNum(row.cartons)
              const suffix = " cart"
              const numW = fontBold.widthOfTextAtSize(numStr, 7.4)
              const sufW = font.widthOfTextAtSize(suffix, 6.8)
              const rightEdge = cx + col.width - 5
              page.drawText(numStr, {
                x: rightEdge - sufW - numW,
                y: y - 12,
                size: 7.4,
                font: fontBold,
                color: dark,
              })
              page.drawText(suffix, {
                x: rightEdge - sufW,
                y: y - 12,
                size: 6.8,
                font,
                color: muted,
              })
            } else {
              const dashW = font.widthOfTextAtSize("-", 7.4)
              page.drawText("-", {
                x: cx + col.width - dashW - 5,
                y: y - 12,
                size: 7.4,
                font,
                color: muted,
              })
            }
          } else {
            const cell = vals[col.key] || { text: "" }
            const f = cell.bold ? fontBold : font
            const txt = cell.text ? truncateToFit(cell.text, f, 7.4, col.width - 8) : ""
            if (txt) {
              const tw = f.widthOfTextAtSize(txt, 7.4)
              const textX =
                col.align === "right"
                  ? cx + col.width - tw - 5
                  : col.align === "center"
                  ? cx + (col.width - tw) / 2
                  : cx + 4
              page.drawText(txt, {
                x: textX,
                y: y - 12,
                size: 7.4,
                font: f,
                color: cell.color || dark,
              })
            }
          }
          cx += col.width
        }
        y -= rowH
      })

      // 3. Supplier Subtotal Bar
      ensureSpace(subtotalH)
      page.drawRectangle({
        x: margin,
        y: y - subtotalH,
        width: tableWidth,
        height: subtotalH,
        color: subtotalBg,
        borderColor: border,
        borderWidth: 0.5,
      })

      let scx = margin
      for (const col of cols) {
        if (col.key === "item") {
          const lbl = truncateToFit(`SUBTOTAL (${group.supplierName.toUpperCase()})`, fontBold, 7.1, col.width - 6)
          page.drawText(lbl, { x: scx + 4, y: y - 12.5, size: 7.1, font: fontBold, color: muted })
        } else if (col.key === "qty") {
          const qs = formatNum(group.totalQty)
          const qw = fontBold.widthOfTextAtSize(qs, 7.4)
          page.drawText(qs, { x: scx + col.width - qw - 5, y: y - 12.5, size: 7.4, font: fontBold, color: dark })
        } else if (col.key === "cart") {
          const cs = `${formatNum(group.totalCartons)} cart`
          const cw = fontBold.widthOfTextAtSize(cs, 7.2)
          page.drawText(cs, { x: scx + col.width - cw - 5, y: y - 12.5, size: 7.2, font: fontBold, color: dark })
        } else if (col.key === "total") {
          const ts = formatMoney(group.totalAmount)
          const tw = fontBold.widthOfTextAtSize(ts, 7.5)
          page.drawText(ts, { x: scx + col.width - tw - 5, y: y - 12.5, size: 7.5, font: fontBold, color: dark })
        } else if (col.key === "paid") {
          const ps = group.totalPaid > 0 ? formatMoney(group.totalPaid) : "-"
          const pw = fontBold.widthOfTextAtSize(ps, 7.5)
          page.drawText(ps, {
            x: scx + col.width - pw - 5,
            y: y - 12.5,
            size: 7.5,
            font: fontBold,
            color: group.totalPaid > 0 ? emerald : muted,
          })
        }
        scx += col.width
      }
      y -= subtotalH + 4
    }

    // 4. Executive Dark Grand Total Footer Bar
    ensureSpace(grandH + 4)
    page.drawRectangle({
      x: margin,
      y: y - grandH,
      width: tableWidth,
      height: grandH,
      color: dark,
    })

    let gcx = margin
    for (const col of cols) {
      if (col.key === "item") {
        page.drawText("GRAND TOTAL", { x: gcx + 4, y: y - 14, size: 7.8, font: fontBold, color: white })
      } else if (col.key === "qty") {
        const gq = formatNum(report.grandTotals.totalQty)
        const qw = fontBold.widthOfTextAtSize(gq, 7.6)
        page.drawText(gq, { x: gcx + col.width - qw - 5, y: y - 14, size: 7.6, font: fontBold, color: white })
      } else if (col.key === "cart") {
        const gc = `${formatNum(report.grandTotals.totalCartons)} cart`
        const cw = fontBold.widthOfTextAtSize(gc, 7.4)
        page.drawText(gc, { x: gcx + col.width - cw - 5, y: y - 14, size: 7.4, font: fontBold, color: white })
      } else if (col.key === "total") {
        const gt = formatMoney(report.grandTotals.totalAmount)
        const tw = fontBold.widthOfTextAtSize(gt, 7.8)
        page.drawText(gt, { x: gcx + col.width - tw - 5, y: y - 14, size: 7.8, font: fontBold, color: white })
      } else if (col.key === "paid") {
        const gp = report.grandTotals.totalPaid > 0 ? formatMoney(report.grandTotals.totalPaid) : "-"
        const pw = fontBold.widthOfTextAtSize(gp, 7.8)
        page.drawText(gp, {
          x: gcx + col.width - pw - 5,
          y: y - 14,
          size: 7.8,
          font: fontBold,
          color: report.grandTotals.totalPaid > 0 ? rgb(0.45, 0.92, 0.72) : rgb(0.75, 0.78, 0.82),
        })
      }
      gcx += col.width
    }
  }

  drawStandardFooters(pages, font, "HKC Trading ERP - Pharma Warehouse Supplier Categorization Report (PDF)")

  const pdfBytes = await pdfDoc.save()
  downloadPdfBytes(pdfBytes, fileName)
}
