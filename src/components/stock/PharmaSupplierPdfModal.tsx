import { useEffect, useMemo, useState } from "react"
import { Calendar, FileText, Layers, X } from "lucide-react"
import { useFeedback } from "@/context/FeedbackContext"
import { useErpStore } from "@/lib/erpStore"
import { useAuthStore, normalizeRole } from "@/lib/authStore"
import {
  withOperatingWarehouses,
  resolveWarehouseScope,
  isWarehouseInScope,
  isPharmaWarehouse,
} from "@/lib/warehouses"
import {
  fetchPharmaSupplierReport,
  type PharmaSupplierReportResponse,
} from "@/lib/dailyReportApi"
import { exportPharmaSupplierReportPdf } from "@/lib/pdfReportExport"
import { getLocalDateString } from "@/lib/dateUtils"

export interface PharmaSupplierPdfModalProps {
  isOpen: boolean
  onClose: () => void
  defaultWarehouse?: string
}

type PeriodMode = "ALL" | "TODAY" | "WEEK" | "MONTH" | "CUSTOM"

function shiftDateStr(baseStr: string, offsetDays: number): string {
  const [y, m, d] = baseStr.split("-").map(Number)
  const dt = new Date(y, (m || 1) - 1, d || 1)
  dt.setDate(dt.getDate() + offsetDays)
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, "0")
  const dd = String(dt.getDate()).padStart(2, "0")
  return `${yyyy}-${mm}-${dd}`
}

export default function PharmaSupplierPdfModal({
  isOpen,
  onClose,
  defaultWarehouse = "ALL",
}: PharmaSupplierPdfModalProps) {
  const { showToast } = useFeedback()
  const erp = useErpStore()
  const { user } = useAuthStore()

  const userRoles = (user?.roles || ((user as any)?.role ? [(user as any).role] : [])).map(normalizeRole)
  const isSuperAdmin = userRoles.includes("superadmin")
  const userWarehouseIds = user?.warehouse_ids || ((user as any)?.warehouse_id ? [(user as any).warehouse_id] : [])
  const allWarehouses = withOperatingWarehouses(erp.getWarehouses())
  const resolvedIds = useMemo(
    () => resolveWarehouseScope(userWarehouseIds, erp.getWarehouses()),
    [userWarehouseIds, erp]
  )

  const pharmaWarehouses = useMemo(() => {
    const base = allWarehouses.filter((w) => isPharmaWarehouse(w, allWarehouses))
    if (isSuperAdmin || resolvedIds.length === 0) return base
    return base.filter((w) => isWarehouseInScope(w.id, resolvedIds) || isWarehouseInScope(w.code, resolvedIds))
  }, [allWarehouses, isSuperAdmin, resolvedIds])

  const [warehouse, setWarehouse] = useState<string>("ALL")
  const [supplier, setSupplier] = useState<string>("ALL")
  const [periodMode, setPeriodMode] = useState<PeriodMode>("ALL")
  const [customFrom, setCustomFrom] = useState(() => getLocalDateString())
  const [customTo, setCustomTo] = useState(() => getLocalDateString())

  const [report, setReport] = useState<PharmaSupplierReportResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)

  const todayStr = getLocalDateString()
  const weekAgoStr = shiftDateStr(todayStr, -6)
  const monthStartStr = `${todayStr.slice(0, 7)}-01`

  useEffect(() => {
    if (!isOpen) return
    if (pharmaWarehouses.length === 1) {
      setWarehouse(pharmaWarehouses[0].code || pharmaWarehouses[0].id)
    } else if (defaultWarehouse && defaultWarehouse !== "ALL") {
      const matched = pharmaWarehouses.find((w) => w.code === defaultWarehouse || w.id === defaultWarehouse)
      setWarehouse(matched ? (matched.code || matched.id) : "ALL")
    } else {
      setWarehouse("ALL")
    }
  }, [isOpen, defaultWarehouse, pharmaWarehouses])

  const dateRange = useMemo(() => {
    if (periodMode === "TODAY") return { dateFrom: todayStr, dateTo: todayStr }
    if (periodMode === "WEEK") return { dateFrom: weekAgoStr, dateTo: todayStr }
    if (periodMode === "MONTH") return { dateFrom: monthStartStr, dateTo: todayStr }
    if (periodMode === "CUSTOM") return { dateFrom: customFrom || undefined, dateTo: customTo || undefined }
    return { dateFrom: undefined, dateTo: undefined }
  }, [periodMode, todayStr, weekAgoStr, monthStartStr, customFrom, customTo])

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    setLoading(true)
    fetchPharmaSupplierReport({
      warehouse,
      supplier,
      dateFrom: dateRange.dateFrom,
      dateTo: dateRange.dateTo,
    })
      .then((res) => {
        if (!cancelled) setReport(res)
      })
      .catch((err: any) => {
        if (!cancelled) {
          showToast("Report Load Error", "warning", err?.message || "Failed to load supplier report.")
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isOpen, warehouse, supplier, dateRange.dateFrom, dateRange.dateTo])

  if (!isOpen) return null

  const supplierOptions = Array.from(
    new Set([
      ...(report?.availableSuppliers || []),
      ...erp.getSuppliers().map((s) => s.name),
      ...((report?.groups || []).map((g) => g.supplierName)),
    ].filter((s): s is string => Boolean(s && s.trim())))
  ).sort((a, b) => a.localeCompare(b))

  const warehouseLabel = warehouse === "ALL"
    ? "All Pharma Warehouses"
    : (pharmaWarehouses.find((w) => w.code === warehouse || w.id === warehouse)?.name || warehouse)

  const periodLabel = periodMode === "TODAY"
    ? `Today (${todayStr})`
    : periodMode === "WEEK"
    ? `Weekly (${weekAgoStr} to ${todayStr})`
    : periodMode === "MONTH"
    ? `Monthly (${monthStartStr} to ${todayStr})`
    : periodMode === "CUSTOM"
    ? `${customFrom || "Start"} to ${customTo || "End"}`
    : "All Recorded Dates"

  const handleDownloadPdf = async () => {
    if (!report) return
    setExporting(true)
    try {
      await exportPharmaSupplierReportPdf({
        report,
        warehouseLabel,
        periodLabel,
        supplierLabel: supplier === "ALL" ? "All Suppliers" : supplier,
        fileName: `Pharma_Supplier_Report_${todayStr}.pdf`,
      })
      showToast(
        "Supplier Report PDF Downloaded",
        "success",
        `Exported ${report.grandTotals.totalRows} rows across ${report.groups.length} supplier categories.`
      )
      onClose()
    } catch (err: any) {
      showToast("PDF Export Failed", "warning", err?.message || "Could not generate supplier PDF.")
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-zinc-200 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4.5 border-b border-zinc-100 bg-zinc-50/70 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shadow-2xs">
              <Layers className="size-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-zinc-950 tracking-tight">
                Pharma Supplier Report (PDF)
              </h3>
              <p className="text-xs font-semibold text-zinc-500">
                Categorized by supplier with cartons, sales totals, payments & FS numbers
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="size-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/70 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 text-xs font-semibold">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 block">
                Pharma Warehouse
              </span>
              <select
                value={warehouse}
                onChange={(e) => setWarehouse(e.target.value)}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-bold outline-none cursor-pointer"
              >
                {pharmaWarehouses.length > 1 && <option value="ALL">All Pharma Warehouses</option>}
                {pharmaWarehouses.map((w) => (
                  <option key={w.id} value={w.code || w.id}>
                    {w.name || w.code}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 block">
                Filter by Supplier
              </span>
              <select
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-bold outline-none cursor-pointer"
              >
                <option value="ALL">All Suppliers (Grouped)</option>
                {supplierOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 block">
              Report Period
            </span>
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  { id: "ALL", label: "All Dates" },
                  { id: "TODAY", label: "Today" },
                  { id: "WEEK", label: "7 Days" },
                  { id: "MONTH", label: "Month" },
                  { id: "CUSTOM", label: "Custom" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriodMode(p.id)}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                    periodMode === p.id
                      ? "bg-zinc-950 text-white border-zinc-950"
                      : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {periodMode === "CUSTOM" && (
            <div className="grid grid-cols-2 gap-3 p-3 rounded-2xl bg-zinc-50 border border-zinc-200">
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-zinc-500 flex items-center gap-1">
                  <Calendar className="size-3" /> From Date
                </span>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-zinc-500 flex items-center gap-1">
                  <Calendar className="size-3" /> To Date
                </span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-mono"
                />
              </label>
            </div>
          )}

          {/* Live Summary Preview */}
          <div className="p-4 rounded-2xl bg-emerald-50/50 border border-emerald-200/80 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <span className="text-[10px] font-black uppercase text-emerald-800/80 block">Suppliers</span>
              <span className="text-base font-black font-mono text-zinc-950">
                {loading ? "..." : (report?.groups.length ?? 0)}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-black uppercase text-emerald-800/80 block">Records / Cartons</span>
              <span className="text-base font-black font-mono text-zinc-950">
                {loading ? "..." : `${report?.grandTotals.totalRows ?? 0} / ${report?.grandTotals.totalCartons ?? 0}`}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-black uppercase text-rose-700 block">Total Sales</span>
              <span className="text-sm font-black font-mono text-rose-700">
                {loading ? "..." : `ETB ${Number(report?.grandTotals.totalAmount || 0).toLocaleString()}`}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-black uppercase text-emerald-700 block">Total Paid</span>
              <span className="text-sm font-black font-mono text-emerald-700">
                {loading ? "..." : `ETB ${Number(report?.grandTotals.totalPaid || 0).toLocaleString()}`}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-zinc-100 bg-zinc-50/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-bold text-zinc-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading || exporting || !report}
            onClick={() => void handleDownloadPdf()}
            className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-black inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <FileText className="size-3.5" />
            {exporting ? "Generating PDF..." : "Export Supplier Report (PDF)"}
          </button>
        </div>
      </div>
    </div>
  )
}
