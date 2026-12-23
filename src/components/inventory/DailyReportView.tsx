import { Fragment, useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { ChevronDown, ChevronLeft, ChevronRight, Download } from "lucide-react"
import { GlassCard } from "@/components/GlassCard"
import { FinanceTableToolbar, financeTableActionClass } from "@/components/FinanceTableToolbar"
import { DailyReportTransactionDetail } from "@/components/inventory/DailyReportTransactionDetail"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useFeedback } from "@/context/FeedbackContext"
import {
  fetchDailyReportTransactions,
  fetchDailySalesReport,
  fetchSupplierStockReport,
  type DailyReportTransaction,
  type DailySalesDay,
  type SupplierStockGroup,
  type SupplierStockReport,
} from "@/lib/dailyReportApi"
import { dailySalesColumns, groupDailySalesByCustomer, reportDate, reportStockQuantity, reportQty, supplierStockColumns, supplierStockPeriodNote, supplierStockSections } from "@/lib/dailySalesReport"
import { getLocalDateString } from "@/lib/dateUtils"
import { exportDailyReportPdf, exportSupplierStockReportPdf, exportSingleTransactionPdf } from "@/lib/pdfReportExport"
import { cn } from "@/lib/utils"

type Report = "daily" | "supplier"

interface DailyReportViewProps {
  mode?: "admin" | "inventory"
  initialReportDate?: string | null
  initialSelectedTxId?: string | null
  onClearSelectedTxId?: () => void
}

const labels = { daily: "Daily Report", supplier: "Supplier Stock Report" }
const pageSize = 15
const rowActionClass = "inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-2.5 py-1.5 text-[10px] font-extrabold text-zinc-800 shadow-xs transition-all hover:bg-zinc-50 active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
const tableHeader = "border-b border-zinc-200/60 bg-black/[0.02] text-left text-[10px] font-black uppercase tracking-wider text-zinc-500"
const sheetCell = "px-3 py-2 text-xs"
const sheetNumber = cn(sheetCell, "whitespace-nowrap text-right font-mono tabular-nums")
const sheetRow = "border-b border-zinc-100 last:border-0 hover:bg-zinc-50"
const formatMoney = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function SupplierStockSheet({ group }: { group: SupplierStockGroup }) {
  return (
    <div className="grid gap-5">
      {supplierStockSections(group.rows).map((section) => (
        <div key={section.key} className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full min-w-[420px] table-fixed text-left text-zinc-900">
            <caption className="caption-top border-b border-zinc-100 px-3 py-2.5 text-left text-xs font-bold">
              {section.warehouse}
              <span className="ml-2 rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">Unit: {section.unit}</span>
            </caption>
            <colgroup>
              {["8%", "35%", "19%", "19%", "19%"].map((width, index) => <col key={index} style={{ width }} />)}
            </colgroup>
            <thead className={tableHeader}>
              <tr>
                {supplierStockColumns.map((label, index) => (
                  <th key={index} scope="col" className={cn("px-3 py-2", (index === 0 || index >= 2) && "text-right")} aria-label={index === 0 ? "Row" : undefined}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {section.rows.map((row, index) => (
                <tr key={row.id} className={sheetRow}>
                  <td className={cn(sheetNumber, "text-zinc-400")}>{index + 1}</td>
                  <th scope="row" className={cn(sheetCell, "text-left font-bold")}>{row.item}</th>
                  <td className={sheetNumber}>{reportStockQuantity(row.opening)}</td>
                  <td className={cn(sheetNumber, "font-bold text-rose-700")}>{reportStockQuantity(row.sold)}</td>
                  <td className={cn(sheetNumber, "font-bold")}>{reportStockQuantity(row.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}

function DailySheet({ day }: { day: DailySalesDay }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
      <table className="w-full min-w-[990px] table-fixed text-left text-zinc-900" aria-label={`Sales details for ${reportDate(day.date)}`}>
        <colgroup>
          {["10%", "15%", "7%", "6%", "7%", "8%", "9%", "9%", "13%", "8%", "8%"].map((width, index) => <col key={index} style={{ width }} />)}
        </colgroup>
        <thead className={tableHeader}>
          <tr>
            {dailySalesColumns.map((label, index) => <th key={label} scope="col" className={cn("px-3 py-2", [2, 4, 5, 6, 7].includes(index) && "text-right")}>{label}</th>)}
          </tr>
        </thead>
        {groupDailySalesByCustomer(day.rows).map((group) => (
          <tbody key={group.key}>
            <tr className="border-y border-emerald-700 bg-emerald-600 text-white">
              <th colSpan={dailySalesColumns.length} scope="rowgroup" className="px-3 py-2 text-left text-xs font-extrabold">{group.licenseHolder ? `Another customer: ${group.customer}` : group.customer}</th>
            </tr>
            {group.licenseHolder && (
              <tr className="border-b border-emerald-200 bg-emerald-50 text-zinc-700">
                <td colSpan={dailySalesColumns.length} className="px-3 py-2 text-xs">Trade-license holder: {group.licenseHolder}</td>
              </tr>
            )}
              {group.rows.map((row) => (
                <tr key={row.id} className={sheetRow}>
                  <td className={cn(sheetCell, "whitespace-nowrap font-mono text-zinc-600")}>{reportDate(row.date)}</td>
                  <th scope="row" className={cn(sheetCell, "text-left")}>{row.itemName}</th>
                  <td className={sheetNumber}>{reportQty(row.qty)}</td>
                  <td className={sheetCell}>{row.uom}</td>
                  <td className={cn(sheetNumber, "whitespace-nowrap")}>{row.cartons > 0 ? `${reportQty(row.cartons)} Cart` : "–"}</td>
                  <td className={sheetNumber}>{formatMoney(row.unitPrice)}</td>
                  <td className={cn(sheetNumber, "font-bold")}>{formatMoney(row.total)}</td>
                  <td className={sheetNumber}>{row.payAmount > 0 ? formatMoney(row.payAmount) : "–"}</td>
                  <td className={sheetCell}>{group.customer}</td>
                  <td className={cn(sheetCell, "break-words font-mono text-zinc-600")}>{row.fsNumber}</td>
                  <td className={cn(sheetCell, "break-words text-zinc-600")}>{row.remark}</td>
                </tr>
              ))}
            <tr className="border-t border-zinc-200 bg-zinc-50 font-bold">
              <th colSpan={4} scope="row" className={cn(sheetCell, "text-right")}>Customer subtotal</th>
              <td className={sheetNumber}>{reportQty(group.totalCartons)}</td>
              <td />
              <td className={cn(sheetNumber, "text-red-700")}>{formatMoney(group.totalAmount)}</td>
              <td className={cn(sheetNumber, "text-emerald-700")}>{formatMoney(group.totalPaid)}</td>
              <td colSpan={3} />
            </tr>
          </tbody>
        ))}
        <tfoot className="border-t border-zinc-200 bg-zinc-50">
          <tr className="font-bold">
            <th colSpan={4} scope="row" className={cn(sheetCell, "text-right")}>Daily total</th>
            <td className={sheetNumber}>{reportQty(day.totalCartons)}</td>
            <td className={sheetCell} />
            <td className={cn(sheetNumber, "text-red-700")}>{formatMoney(day.totalAmount)}</td>
            <td className={cn(sheetNumber, "text-emerald-700")}>{formatMoney(day.totalPaid)}</td>
            <td colSpan={3} className={sheetCell} />
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function DailyReportView({ mode = "inventory", initialReportDate, initialSelectedTxId, onClearSelectedTxId }: DailyReportViewProps) {
  const isAdmin = mode === "admin"
  const navigate = useNavigate()
  const { showToast } = useFeedback()
  const [report, setReport] = useState<Report>("daily")
  const [days, setDays] = useState<DailySalesDay[] | null>(null)
  const [supplierData, setSupplierData] = useState<SupplierStockReport | null>(null)
  const [selectedTransaction, setSelectedTransaction] = useState<DailyReportTransaction>()
  const [failedTransaction, setFailedTransaction] = useState<string>()
  const [request, setRequest] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [exporting, setExporting] = useState<string | null>(null)
  const [detailExporting, setDetailExporting] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [page, setPage] = useState(1)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")

    async function load() {
      try {
        if (report === "daily") {
          const data = await fetchDailySalesReport()
          if (active) setDays(data)
        } else {
          const data = await fetchSupplierStockReport()
          if (active) setSupplierData(data)
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : `Could not load the ${labels[report].toLowerCase()}.`)
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()
    return () => { active = false }
  }, [report, request])

  useEffect(() => {
    if (isAdmin && (initialReportDate || initialSelectedTxId)) setReport("daily")
  }, [initialReportDate, initialSelectedTxId, isAdmin])

  useEffect(() => {
    if (!isAdmin || report !== "daily" || !initialReportDate || !days) return
    const index = days.findIndex((day) => day.date === initialReportDate)
    if (index < 0) return
    setPage(Math.floor(index / pageSize) + 1)
    setExpanded(initialReportDate)
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`report-day-${initialReportDate}`)?.scrollIntoView({ block: "start" })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [days, initialReportDate, isAdmin, report])

  useEffect(() => {
    if (!isAdmin || !initialSelectedTxId) return
    let active = true
    void fetchDailyReportTransactions().then((rows) => {
      if (!active) return
      const transaction = rows.find((row) => row.id === initialSelectedTxId)
      setSelectedTransaction(transaction)
      setFailedTransaction(transaction ? undefined : initialSelectedTxId)
    }).catch(() => {
      if (active) setFailedTransaction(initialSelectedTxId)
    })
    return () => { active = false }
  }, [initialSelectedTxId, isAdmin])

  const detail = isAdmin && selectedTransaction?.id === initialSelectedTxId ? selectedTransaction : undefined
  const isDaily = report === "daily"
  const headers = isDaily
    ? ["Date", "Sale lines", "Total (ETB)", "Pay amnt (ETB)", "Actions"]
    : ["Supplier", "Items", "Warehouses", "Actions"]
  const columnWidths = isDaily ? ["21%", "17%", "21%", "22%", "19%"] : ["35%", "20%", "25%", "20%"]
  const total = isDaily ? days?.length ?? 0 : supplierData?.groups.length ?? 0
  const lastPage = Math.max(1, Math.ceil(total / pageSize))
  const displayedPage = Math.min(lastPage, page)
  const start = (displayedPage - 1) * pageSize
  const entries = isDaily
    ? (days ?? []).slice(start, start + pageSize).map((day) => ({
        key: day.date,
        label: reportDate(day.date),
        values: [reportQty(day.rows.length), formatMoney(day.totalAmount), formatMoney(day.totalPaid)],
        details: () => <DailySheet day={day} />,
      }))
    : (supplierData?.groups ?? []).slice(start, start + pageSize).map((group) => ({
        key: group.supplierName,
        label: group.supplierName,
        values: [reportQty(group.rows.length), [...new Set(group.rows.map((row) => row.warehouse))].join(", ")],
        details: () => <SupplierStockSheet group={group} />,
      }))

  function switchReport(value: Report) {
    if (value === report) return
    setReport(value)
    setPage(1)
    setExpanded(null)
  }

  async function downloadReport(kind: Report, parentKey?: string) {
    setExporting(parentKey ? `${kind}:${parentKey}` : kind)
    try {
      const today = getLocalDateString()
      if (kind === "daily") {
        const reportDays = days ?? await fetchDailySalesReport()
        const selectedDays = parentKey ? reportDays.filter((day) => day.date === parentKey) : reportDays
        if (!selectedDays.length) {
          showToast("No daily sales to export", "warning")
          return
        }
        await exportDailyReportPdf(selectedDays, `Daily_Report_${parentKey || today}.pdf`)
      } else {
        const data = await fetchSupplierStockReport()
        setSupplierData(data)
        const groups = parentKey ? data.groups.filter((group) => group.supplierName === parentKey) : data.groups
        if (!groups.length) {
          showToast("No supplier stock to export", "warning")
          return
        }
        const fileLabel = parentKey?.replace(/[^\p{L}\p{N}-]+/gu, "_").replace(/^_+|_+$/g, "") || today
        await exportSupplierStockReportPdf({ ...data, groups }, `Supplier_Stock_Report_${fileLabel}.pdf`)
      }
      showToast(`${labels[kind]} exported`, "success")
    } catch (err) {
      showToast("Export failed", "warning", err instanceof Error ? err.message : "Could not generate the PDF.")
    } finally {
      setExporting(null)
    }
  }

  async function downloadTransaction() {
    if (!detail) return
    setDetailExporting(true)
    try {
      await exportSingleTransactionPdf(detail)
      showToast("Record PDF exported", "success")
    } catch (err) {
      showToast("Export failed", "warning", err instanceof Error ? err.message : undefined)
    } finally {
      setDetailExporting(false)
    }
  }

  const exportLabel = exporting === "daily" || exporting === "supplier" ? "Exporting…" : "Export"
  const toolbarExportClass = cn(financeTableActionClass.emerald, "disabled:opacity-50 disabled:cursor-not-allowed")

  return (
    <>
      <GlassCard className="overflow-hidden p-0">
        <FinanceTableToolbar
          className="px-4 pt-4 sm:px-6"
          onReload={() => setRequest((current) => current + 1)}
          isReloading={loading}
          title={(
            <div role="group" aria-label="Report type" className="flex flex-wrap items-center gap-1.5">
              {(["daily", "supplier"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={report === kind}
                  onClick={() => switchReport(kind)}
                  className={cn("rounded-full px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer", report === kind ? "bg-zinc-950 text-white shadow-xs" : "bg-black/[0.03] text-zinc-600 hover:bg-black/[0.06]")}
                >
                  {labels[kind]}
                </button>
              ))}
            </div>
          )}
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" disabled={Boolean(exporting)} className={toolbarExportClass}>
                <Download className="size-4" /> {exportLabel} <ChevronDown className="size-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void downloadReport("daily")}>Daily Report (PDF)</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void downloadReport("supplier")}>Supplier Stock Report (PDF)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </FinanceTableToolbar>

        {!isDaily && supplierData && (
          <p className="px-4 pb-3 text-xs text-zinc-600 sm:px-6">
            As of {reportDate(supplierData.asOf)}. {supplierStockPeriodNote}
          </p>
        )}
        {failedTransaction && failedTransaction === initialSelectedTxId && (
          <p role="alert" className="border-b border-red-100 bg-red-50 px-6 py-3 text-sm text-red-800">Could not load the linked transaction.</p>
        )}
        {error && <p role="alert" className="border-b border-red-100 bg-red-50 px-6 py-3 text-sm text-red-800">{error}</p>}
        <div className="overflow-x-auto border-t border-zinc-200/60">
          <table className={cn("w-full table-fixed text-xs", isDaily ? "min-w-[560px]" : "min-w-[460px]")} aria-label={labels[report]}>
            <colgroup>
              {columnWidths.map((width, index) => <col key={index} style={{ width }} />)}
            </colgroup>
            <thead className={tableHeader}>
              <tr>
                {headers.map((header, index) => (
                  <th key={header} scope="col" className={cn("whitespace-nowrap px-4 py-3 sm:px-5", index === 0 ? "text-left" : "text-center")}>{header}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {entries.length ? entries.map((entry, index) => {
                const isExpanded = expanded === entry.key
                const panelId = `report-${report}-${start + index}`
                return (
                  <Fragment key={entry.key}>
                    <tr id={isDaily ? `report-day-${entry.key}` : undefined} className={cn("scroll-mt-24", isExpanded ? "bg-emerald-50/50" : "bg-white hover:bg-zinc-50")}>
                      <th scope="row" className="p-0 text-left font-bold text-zinc-950">
                        <button
                          type="button"
                          className="flex min-h-12 w-full items-center gap-2 px-4 py-2 text-left sm:px-5 cursor-pointer"
                          onClick={() => setExpanded(isExpanded ? null : entry.key)}
                          aria-expanded={isExpanded}
                          aria-controls={isExpanded ? panelId : undefined}
                        >
                          <ChevronRight className={cn("size-4 shrink-0 text-zinc-500 transition-transform", isExpanded && "rotate-90")} />
                          <span className="min-w-0 break-words">{entry.label}</span>
                        </button>
                      </th>
                      {entry.values.map((value, valueIndex) => <td key={valueIndex} className="whitespace-nowrap px-3 py-2 text-center font-mono font-semibold tabular-nums text-zinc-700">{value}</td>)}
                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => void downloadReport(report, entry.key)}
                          aria-label={`Export ${labels[report]} for ${entry.label}`}
                          disabled={Boolean(exporting)}
                          className={rowActionClass}
                        >
                          <Download className="size-3 text-zinc-500" />
                          {exporting === `${report}:${entry.key}` ? "Exporting…" : "Export"}
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr id={panelId} className="bg-zinc-50">
                        <td colSpan={headers.length} className="px-4 py-4 sm:px-6">
                          <div className="w-0 min-w-full">{entry.details()}</div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              }) : (
                <tr>
                  <td colSpan={headers.length} className="px-6 py-12 text-center text-zinc-500">
                    {loading ? "Loading report…" : error ? "Refresh to try again." : isDaily ? "No sales to show." : "No supplier stock to show."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {lastPage > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-zinc-200 px-4 py-3 sm:px-6">
            <span className="text-xs text-zinc-600">{start + 1}–{Math.min(start + pageSize, total)} of {total} {isDaily ? "days" : "suppliers"}</span>
            <div className="flex gap-2">
              <button type="button" className={rowActionClass} aria-label="Previous page" disabled={displayedPage === 1} onClick={() => setPage(displayedPage - 1)}><ChevronLeft className="size-4" /></button>
              <button type="button" className={rowActionClass} aria-label="Next page" disabled={displayedPage === lastPage} onClick={() => setPage(displayedPage + 1)}><ChevronRight className="size-4" /></button>
            </div>
          </div>
        )}
      </GlassCard>

      {detail && (
        <DailyReportTransactionDetail
          detailTx={detail}
          exporting={detailExporting}
          closeDetailModal={() => onClearSelectedTxId?.()}
          navigateToLinkedRecord={(path) => {
            onClearSelectedTxId?.()
            navigate(path)
          }}
          handleExportSinglePdf={() => void downloadTransaction()}
        />
      )}
    </>
  )
}
