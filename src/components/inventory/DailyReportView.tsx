import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  BookOpen,
  Calendar,
  ExternalLink,
  FileText,
  Landmark,
  Package,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShoppingCart,
  TrendingUp,
  X,
} from "lucide-react"
import { GlassCard } from "@/components/GlassCard"
import { useFeedback } from "@/context/FeedbackContext"
import { useErpStore } from "@/lib/erpStore"
import { useAuthStore, normalizeRole } from "@/lib/authStore"
import {
  withOperatingWarehouses,
  resolveWarehouseScope,
  isWarehouseInScope,
  matchesWarehouse,
} from "@/lib/warehouses"
import {
  fetchDailyReportTransactions,
  type DailyReportTransaction,
} from "@/lib/dailyReportApi"
import {
  exportDailyReportPdf,
  exportSingleTransactionPdf,
  getCategoryLabel,
} from "@/lib/pdfReportExport"
import PharmaSupplierPdfModal from "@/components/stock/PharmaSupplierPdfModal"
import { getLocalDateString } from "@/lib/dateUtils"
import { cn } from "@/lib/utils"

type PeriodPreset = "ALL" | "TODAY" | "YESTERDAY" | "WEEK" | "MONTH" | "CUSTOM"
type TypeFilter = "ALL" | "ADDED" | "SOLD" | "TRANSFER" | "OTHER"

export interface DailyReportViewProps {
  mode?: "admin" | "inventory"
  initialSelectedTxId?: string | null
  onClearSelectedTxId?: () => void
}

function shiftDateStr(baseStr: string, offsetDays: number): string {
  const [y, m, d] = baseStr.split("-").map(Number)
  const dt = new Date(y, (m || 1) - 1, d || 1)
  dt.setDate(dt.getDate() + offsetDays)
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, "0")
  const dd = String(dt.getDate()).padStart(2, "0")
  return `${yyyy}-${mm}-${dd}`
}

function money(val: number): string {
  return Number(val || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function getBadgeClasses(category: DailyReportTransaction["category"]): string {
  switch (category) {
    case "ADDED":
      return "bg-emerald-50 text-emerald-800 border-emerald-200"
    case "SOLD":
      return "bg-rose-50 text-rose-800 border-rose-200"
    case "TRANSFER_IN":
      return "bg-blue-50 text-blue-800 border-blue-200"
    case "TRANSFER_OUT":
      return "bg-indigo-50 text-indigo-800 border-indigo-200"
    case "QUARANTINE":
      return "bg-amber-50 text-amber-800 border-amber-200"
    case "RELEASE":
      return "bg-teal-50 text-teal-800 border-teal-200"
    default:
      return "bg-zinc-100 text-zinc-800 border-zinc-200"
  }
}

export function DailyReportView({
  mode = "inventory",
  initialSelectedTxId,
  onClearSelectedTxId,
}: DailyReportViewProps) {
  const navigate = useNavigate()
  const { showToast } = useFeedback()
  const erp = useErpStore()
  const { user } = useAuthStore()

  const userRoles = (user?.roles || ((user as any)?.role ? [(user as any).role] : [])).map(normalizeRole)
  const isSuperAdmin = userRoles.includes("superadmin")
  const canViewAdminDetails = mode === "admin" && isSuperAdmin
  const userWarehouseIds = user?.warehouse_ids || ((user as any)?.warehouse_id ? [(user as any).warehouse_id] : [])
  const allWarehouses = withOperatingWarehouses(erp.getWarehouses())
  const resolvedWarehouseIds = useMemo(
    () => resolveWarehouseScope(userWarehouseIds, erp.getWarehouses()),
    [userWarehouseIds, erp]
  )

  const accessibleWarehouses = useMemo(() => {
    if (isSuperAdmin || resolvedWarehouseIds.length === 0) return allWarehouses
    return allWarehouses.filter(
      (w) => isWarehouseInScope(w.id, resolvedWarehouseIds) || isWarehouseInScope(w.code, resolvedWarehouseIds)
    )
  }, [allWarehouses, isSuperAdmin, resolvedWarehouseIds])

  const [transactions, setTransactions] = useState<DailyReportTransaction[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [exportingPdf, setExportingPdf] = useState<string | null>(null)

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("ALL")
  const [customFrom, setCustomFrom] = useState(() => getLocalDateString())
  const [customTo, setCustomTo] = useState(() => getLocalDateString())
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL")
  const [warehouseFilter, setWarehouseFilter] = useState<string>("ALL")
  const [searchQuery, setSearchQuery] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(15)
  const [detailTx, setDetailTx] = useState<DailyReportTransaction | null>(null)
  const [isExportModalOpen, setIsExportModalOpen] = useState(false)
  const [isSupplierPdfModalOpen, setIsSupplierPdfModalOpen] = useState(false)
  const [exportPeriod, setExportPeriod] = useState<PeriodPreset>("ALL")
  const [exportType, setExportType] = useState<TypeFilter>("ALL")
  const [exportWarehouse, setExportWarehouse] = useState<string>("ALL")
  const [exportCustomFrom, setExportCustomFrom] = useState(() => getLocalDateString())
  const [exportCustomTo, setExportCustomTo] = useState(() => getLocalDateString())

  const todayStr = getLocalDateString()
  const yesterdayStr = shiftDateStr(todayStr, -1)
  const weekAgoStr = shiftDateStr(todayStr, -6)
  const monthStartStr = `${todayStr.slice(0, 7)}-01`

  const loadReport = async (isManual = false) => {
    if (isManual) setRefreshing(true)
    else setLoading(true)
    try {
      const data = await fetchDailyReportTransactions()
      setTransactions(data)
    } catch (err: any) {
      showToast("Daily Report Error", "warning", err?.message || "Failed to load inventory transactions.")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    void loadReport(false)
    if (erp.getWarehouses().length === 0) {
      void erp.loadInventoryData()
    }
  }, [])

  // Deep-link from Super Admin notification -> open detail modal automatically
  useEffect(() => {
    if (initialSelectedTxId && transactions.length > 0) {
      const match = transactions.find((t) => t.id === initialSelectedTxId)
      if (match) {
        setDetailTx(match)
      }
    }
  }, [initialSelectedTxId, transactions])

  useEffect(() => {
    if (!isSuperAdmin && accessibleWarehouses.length === 1) {
      setWarehouseFilter(accessibleWarehouses[0].code || accessibleWarehouses[0].id)
    }
  }, [isSuperAdmin, accessibleWarehouses])

  const matchesTransactionCriteria = (
    tx: DailyReportTransaction,
    opts: {
      period: PeriodPreset
      type: TypeFilter
      warehouse: string
      from?: string
      to?: string
      search?: string
    }
  ) => {
    if (opts.period === "TODAY" && tx.date !== todayStr) return false
    if (opts.period === "YESTERDAY" && tx.date !== yesterdayStr) return false
    if (opts.period === "WEEK" && (tx.date < weekAgoStr || tx.date > todayStr)) return false
    if (opts.period === "MONTH" && (tx.date < monthStartStr || tx.date > todayStr)) return false
    if (opts.period === "CUSTOM") {
      if (opts.from && tx.date < opts.from) return false
      if (opts.to && tx.date > opts.to) return false
    }

    if (opts.type === "ADDED" && tx.category !== "ADDED") return false
    if (opts.type === "SOLD" && tx.category !== "SOLD") return false
    if (opts.type === "TRANSFER" && tx.category !== "TRANSFER_IN" && tx.category !== "TRANSFER_OUT") return false
    if (
      opts.type === "OTHER" &&
      tx.category !== "QUARANTINE" &&
      tx.category !== "RELEASE" &&
      tx.category !== "ADJUSTMENT"
    ) {
      return false
    }

    if (opts.warehouse !== "ALL") {
      if (!matchesWarehouse(tx.warehouseId, opts.warehouse) && !matchesWarehouse(tx.warehouseCode, opts.warehouse)) {
        return false
      }
    }

    const q = (opts.search || "").trim().toLowerCase()
    if (q) {
      const hay = [
        tx.id,
        tx.productName,
        tx.sku,
        tx.batchNo,
        tx.supplierName,
        tx.party,
        tx.referenceNo,
        tx.fsNo,
        tx.voucherNo,
        tx.warehouseCode,
        tx.warehouseName,
        tx.performedBy,
        tx.notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  }

  const formatPeriodLabel = (period: PeriodPreset, from?: string, to?: string) => {
    switch (period) {
      case "TODAY":
        return `Daily Report (${todayStr})`
      case "YESTERDAY":
        return `Daily Report (${yesterdayStr})`
      case "WEEK":
        return `Weekly Report (${weekAgoStr} to ${todayStr})`
      case "MONTH":
        return `Monthly Report (${monthStartStr} to ${todayStr})`
      case "CUSTOM":
        return `Custom Period (${from || "Start"} to ${to || "End"})`
      case "ALL":
      default:
        return "All Recorded Dates"
    }
  }

  const filteredTransactions = useMemo(
    () =>
      transactions.filter((tx) =>
        matchesTransactionCriteria(tx, {
          period: periodPreset,
          type: typeFilter,
          warehouse: warehouseFilter,
          from: customFrom,
          to: customTo,
          search: searchQuery,
        })
      ),
    [
      transactions,
      periodPreset,
      todayStr,
      yesterdayStr,
      weekAgoStr,
      monthStartStr,
      customFrom,
      customTo,
      typeFilter,
      warehouseFilter,
      searchQuery,
    ]
  )

  const exportPreviewRows = useMemo(
    () =>
      transactions.filter((tx) =>
        matchesTransactionCriteria(tx, {
          period: exportPeriod,
          type: exportType,
          warehouse: exportWarehouse,
          from: exportCustomFrom,
          to: exportCustomTo,
        })
      ),
    [
      transactions,
      exportPeriod,
      todayStr,
      yesterdayStr,
      weekAgoStr,
      monthStartStr,
      exportCustomFrom,
      exportCustomTo,
      exportType,
      exportWarehouse,
    ]
  )

  const exportPreviewStats = useMemo(() => {
    let addedQty = 0
    let soldQty = 0
    let totalVal = 0
    for (const tx of exportPreviewRows) {
      if (tx.category === "ADDED") addedQty += Number(tx.quantity || 0)
      else if (tx.category === "SOLD") soldQty += Number(tx.quantity || 0)
      totalVal += Number(tx.totalValue || 0)
    }
    return { count: exportPreviewRows.length, addedQty, soldQty, totalVal }
  }, [exportPreviewRows])

  useEffect(() => {
    setPage(1)
  }, [periodPreset, customFrom, customTo, typeFilter, warehouseFilter, searchQuery])

  const summary = useMemo(() => {
    let addedQty = 0
    let addedVal = 0
    let addedCount = 0
    let soldQty = 0
    let soldVal = 0
    let soldCount = 0
    let otherCount = 0

    for (const tx of filteredTransactions) {
      if (tx.category === "ADDED") {
        addedQty += Number(tx.quantity || 0)
        addedVal += Number(tx.totalValue || 0)
        addedCount += 1
      } else if (tx.category === "SOLD") {
        soldQty += Number(tx.quantity || 0)
        soldVal += Number(tx.totalValue || 0)
        soldCount += 1
      } else {
        otherCount += 1
      }
    }
    return {
      addedQty,
      addedVal,
      addedCount,
      soldQty,
      soldVal,
      soldCount,
      otherCount,
      totalCount: filteredTransactions.length,
    }
  }, [filteredTransactions])

  const todayCount = useMemo(
    () => transactions.filter((tx) => tx.date === todayStr).length,
    [transactions, todayStr]
  )

  const totalPages = Math.max(1, Math.ceil(filteredTransactions.length / pageSize))
  const paginatedRows = filteredTransactions.slice((page - 1) * pageSize, page * pageSize)

  const activePeriodLabel = useMemo(() => {
    switch (periodPreset) {
      case "TODAY":
        return `Daily Report (${todayStr})`
      case "YESTERDAY":
        return `Daily Report (${yesterdayStr})`
      case "WEEK":
        return `Weekly Report (${weekAgoStr} to ${todayStr})`
      case "MONTH":
        return `Monthly Report (${monthStartStr} to ${todayStr})`
      case "CUSTOM":
        return `Custom Period (${customFrom || "Start"} to ${customTo || "End"})`
      case "ALL":
      default:
        return "All Recorded Transactions"
    }
  }, [periodPreset, todayStr, yesterdayStr, weekAgoStr, monthStartStr, customFrom, customTo])

  const openExportModal = () => {
    setExportPeriod(periodPreset === "YESTERDAY" ? "TODAY" : periodPreset)
    setExportType(typeFilter)
    setExportWarehouse(warehouseFilter)
    setExportCustomFrom(customFrom)
    setExportCustomTo(customTo)
    setIsExportModalOpen(true)
  }

  const handleDownloadConfiguredPdf = async () => {
    if (exportPreviewRows.length === 0) return
    setExportingPdf("REPORT")
    try {
      const periodLabel = formatPeriodLabel(exportPeriod, exportCustomFrom, exportCustomTo)
      const whName =
        exportWarehouse === "ALL"
          ? "All Warehouses"
          : accessibleWarehouses.find((w) => w.code === exportWarehouse || w.id === exportWarehouse)?.name || exportWarehouse
      const reportTitle =
        exportPeriod === "TODAY"
          ? "Daily Inventory & Sales Report"
          : exportPeriod === "WEEK"
          ? "Weekly Inventory & Sales Report"
          : exportPeriod === "MONTH"
          ? "Monthly Inventory & Sales Report"
          : "Inventory & Sales Transaction Report"
      const fileName =
        exportPeriod === "WEEK"
          ? `Weekly_Report_${weekAgoStr}_to_${todayStr}.pdf`
          : `Daily_Report_${todayStr}.pdf`

      await exportDailyReportPdf({
        title: reportTitle,
        periodLabel,
        warehouseLabel: whName,
        transactions: exportPreviewRows,
        fileName,
      })
      showToast("PDF Exported", "success", `Downloaded ${fileName} (${exportPreviewRows.length} transactions).`)
      setIsExportModalOpen(false)
    } catch (err: any) {
      showToast("PDF Export Failed", "warning", err?.message || "Could not generate PDF report.")
    } finally {
      setExportingPdf(null)
    }
  }

  const handleExportSinglePdf = async (tx: DailyReportTransaction) => {
    setExportingPdf(tx.id)
    try {
      await exportSingleTransactionPdf(tx)
      showToast("Record PDF Exported", "success", `Downloaded PDF for ${tx.productName}.`)
    } catch (err: any) {
      showToast("Export Failed", "warning", err?.message || "Failed to generate PDF record.")
    } finally {
      setExportingPdf(null)
    }
  }

  const navigateToLinkedRecord = (targetPath: string) => {
    if (!canViewAdminDetails) return
    setDetailTx(null)
    if (onClearSelectedTxId) onClearSelectedTxId()
    navigate(targetPath)
  }

  const closeDetailModal = () => {
    setDetailTx(null)
    if (onClearSelectedTxId) onClearSelectedTxId()
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassCard className="p-4 flex items-center justify-between border-emerald-200 bg-emerald-50/50">
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
              Items Added (Stock In)
            </p>
            <p className="text-2xl font-black text-emerald-950 mt-1 font-mono">
              +{summary.addedQty.toLocaleString()}
            </p>
            <p className="text-[11px] font-bold text-emerald-800/80 mt-0.5">
              {summary.addedCount} receipts • ETB {money(summary.addedVal)}
            </p>
          </div>
          <div className="p-2.5 rounded-2xl bg-emerald-100 text-emerald-800">
            <ArrowDownLeft className="size-5" />
          </div>
        </GlassCard>

        <GlassCard className="p-4 flex items-center justify-between border-rose-200 bg-rose-50/50">
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-rose-700">
              Items Sold (Dispatched)
            </p>
            <p className="text-2xl font-black text-rose-950 mt-1 font-mono">
              -{summary.soldQty.toLocaleString()}
            </p>
            <p className="text-[11px] font-bold text-rose-800/80 mt-0.5">
              {summary.soldCount} issues • ETB {money(summary.soldVal)}
            </p>
          </div>
          <div className="p-2.5 rounded-2xl bg-rose-100 text-rose-800">
            <ArrowUpRight className="size-5" />
          </div>
        </GlassCard>

        <GlassCard className="p-4 flex items-center justify-between border-blue-200 bg-blue-50/50">
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-blue-700">
              Transfers & QA Holds
            </p>
            <p className="text-2xl font-black text-blue-950 mt-1 font-mono">
              {summary.otherCount.toLocaleString()}
            </p>
            <p className="text-[11px] font-bold text-blue-800/80 mt-0.5">
              Store transfers, quarantine & rejects
            </p>
          </div>
          <div className="p-2.5 rounded-2xl bg-blue-100 text-blue-800">
            <ArrowRightLeft className="size-5" />
          </div>
        </GlassCard>

        <GlassCard className="p-4 flex items-center justify-between border-black/5 bg-white/60">
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
              Listed Transactions
            </p>
            <p className="text-2xl font-black text-zinc-950 mt-1 font-mono">
              {summary.totalCount.toLocaleString()}
            </p>
            <p className="text-[11px] font-bold text-zinc-500 mt-0.5">
              {todayCount} recorded today ({todayStr})
            </p>
          </div>
          <div className="p-2.5 rounded-2xl bg-zinc-100 text-zinc-800">
            <TrendingUp className="size-5" />
          </div>
        </GlassCard>
      </div>

      {/* Unified Search, Reload, Filters & Export Toolbar */}
      <GlassCard className="p-4 border-black/5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Left: Search + Stock-style Reload */}
          <div className="flex items-center gap-2.5 flex-1">
            <div className="relative flex-1 lg:max-w-xs">
              <Search className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search item, batch, supplier, customer, FS#..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-[38px] pl-9 pr-3 rounded-xl bg-black/[0.04] border border-black/5 text-xs font-bold outline-none placeholder:text-zinc-400"
              />
            </div>

            <button
              type="button"
              onClick={() => void loadReport(true)}
              disabled={refreshing}
              title="Reload transactions from server"
              aria-label="Reload daily report"
              className="flex items-center gap-1.5 px-4 py-1.5 h-[38px] rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm shadow-emerald-700/20 hover:shadow-md hover:shadow-emerald-700/30 transition-all cursor-pointer shrink-0 disabled:opacity-50 active:scale-95"
            >
              <RefreshCw className={cn("size-3.5 text-white shrink-0", refreshing && "animate-spin")} />
              <span className="text-xs font-bold text-white tracking-tight">
                {refreshing ? "Reloading..." : "Reload"}
              </span>
            </button>
          </div>

          {/* Right: Filter Dropdowns & Single Export PDF Trigger */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by transaction period"
              value={periodPreset}
              onChange={(e) => setPeriodPreset(e.target.value as PeriodPreset)}
              className="h-[38px] px-3 rounded-xl bg-black/[0.03] border border-transparent hover:border-black/5 text-xs font-bold text-zinc-800 outline-none cursor-pointer"
            >
              <option value="ALL">All Transactions ({transactions.length})</option>
              <option value="TODAY">Today ({todayCount})</option>
              <option value="YESTERDAY">Yesterday</option>
              <option value="WEEK">Weekly (7d)</option>
              <option value="MONTH">This Month</option>
              <option value="CUSTOM">Custom Range</option>
            </select>

            <select
              aria-label="Filter by transaction type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
              className="h-[38px] px-3 rounded-xl bg-black/[0.03] border border-transparent hover:border-black/5 text-xs font-bold text-zinc-800 outline-none cursor-pointer"
            >
              <option value="ALL">All Transaction Types</option>
              <option value="ADDED">Added to Inventory (Stock In)</option>
              <option value="SOLD">Sold / Dispatched (Sales Issues)</option>
              <option value="TRANSFER">Store Transfers (In / Out)</option>
              <option value="OTHER">Quarantine & Rejects</option>
            </select>

            {accessibleWarehouses.length > 1 && (
              <select
                aria-label="Filter by warehouse"
                value={warehouseFilter}
                onChange={(e) => setWarehouseFilter(e.target.value)}
                className="h-[38px] px-3 rounded-xl bg-black/[0.03] border border-transparent hover:border-black/5 text-xs font-bold text-zinc-800 outline-none cursor-pointer"
              >
                <option value="ALL">All Warehouses</option>
                {accessibleWarehouses.map((w) => (
                  <option key={w.id} value={w.code || w.id}>
                    {w.name || w.code}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={openExportModal}
              className="h-[38px] px-4 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-95 cursor-pointer shrink-0"
            >
              <FileText className="size-3.5" />
              Export PDF
            </button>
          </div>
        </div>

        {periodPreset === "CUSTOM" && (
          <div className="flex flex-wrap items-center gap-2 pt-3 mt-3 border-t border-black/5 text-xs font-bold">
            <Calendar className="size-3.5 text-zinc-400" />
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="h-9 px-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-mono"
            />
            <span className="text-zinc-400">to</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="h-9 px-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-mono"
            />
          </div>
        )}
      </GlassCard>

      {/* Transactions Table */}
      <GlassCard className="p-0 overflow-hidden border-black/5 shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-black/5 bg-black/[0.02] text-[10px] text-zinc-400 font-black uppercase tracking-wider">
                <th className="py-3.5 px-4">Date</th>
                <th className="py-3.5 px-4">Transaction Type</th>
                <th className="py-3.5 px-4">Item & Batch</th>
                <th className="py-3.5 px-4">Warehouse</th>
                <th className="py-3.5 px-4 text-right">Qty</th>
                <th className="py-3.5 px-4">Supplier / Customer</th>
                <th className="py-3.5 px-4">Ref / FS#</th>
                <th className="py-3.5 px-4 text-right">Value (ETB)</th>
                <th className="py-3.5 px-4">Recorded By</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 text-xs font-semibold">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-16 text-center text-xs font-bold text-zinc-400">
                    Loading inventory and sales transactions...
                  </td>
                </tr>
              ) : paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-16 text-center text-xs font-bold text-zinc-400">
                    No transactions found for {activePeriodLabel}.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((tx) => {
                  const isInflow = tx.signedQuantity >= 0
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setDetailTx(tx)}
                      className="hover:bg-zinc-50/90 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap font-mono text-[11px] text-zinc-700">
                        <span className="font-bold block text-zinc-900">{tx.date}</span>
                        <span className="text-[10px] text-zinc-400">
                          {new Date(tx.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border",
                            getBadgeClasses(tx.category)
                          )}
                        >
                          {getCategoryLabel(tx.category)}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 max-w-[230px]">
                        <span className="font-black text-zinc-950 block truncate" title={tx.productName}>
                          {tx.productName}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 block truncate">
                          {tx.sku}
                          {tx.batchNo ? ` • Batch: ${tx.batchNo}` : ""}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-800 text-[10px] font-mono font-bold">
                          {tx.warehouseCode}
                        </span>
                      </td>

                      <td
                        className={cn(
                          "py-3.5 px-4 text-right whitespace-nowrap font-mono font-black",
                          isInflow ? "text-emerald-700" : "text-rose-700"
                        )}
                      >
                        {isInflow ? "+" : ""}
                        {tx.signedQuantity.toLocaleString()} {tx.unit}
                      </td>

                      <td className="py-3.5 px-4 max-w-[180px]">
                        <span className="font-bold text-zinc-800 block truncate" title={tx.party || tx.supplierName}>
                          {tx.party || tx.supplierName || "—"}
                        </span>
                        {tx.category !== "ADDED" && tx.supplierName && (
                          <span className="text-[10px] text-zinc-400 block truncate">
                            Supplier: {tx.supplierName}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap font-mono text-[11px] text-zinc-700">
                        {tx.fsNo ? (
                          <div>
                            <span className="font-bold text-zinc-900 block">FS-{tx.fsNo}</span>
                            {tx.referenceNo && tx.referenceNo !== tx.fsNo && (
                              <span className="text-[10px] text-zinc-400">{tx.referenceNo}</span>
                            )}
                          </div>
                        ) : (
                          tx.referenceNo || tx.voucherNo || "—"
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono font-black text-zinc-900">
                        {tx.totalValue > 0 ? `ETB ${money(tx.totalValue)}` : "—"}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap text-zinc-600 text-[11px]">
                        {tx.performedBy || "System"}
                      </td>

                      <td
                        className="py-3.5 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailTx(tx)}
                            className="px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-900 text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            View Details
                          </button>
                          <button
                            type="button"
                            disabled={exportingPdf === tx.id}
                            onClick={() => void handleExportSinglePdf(tx)}
                            className="px-2.5 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer"
                            title="Export this record as PDF"
                          >
                            <FileText className="size-3" />
                            PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!loading && filteredTransactions.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between border-t border-zinc-100 px-6 py-4 bg-white/40 gap-3">
            <div className="flex items-center gap-3 text-xs font-bold text-zinc-500">
              <span>
                Showing {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, filteredTransactions.length)} of{" "}
                {filteredTransactions.length} transactions
              </span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value))
                  setPage(1)
                }}
                className="bg-white border border-zinc-200 rounded-lg px-2 py-0.5 text-xs font-bold text-zinc-700 outline-none cursor-pointer"
              >
                <option value={15}>15</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-bold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <span className="text-xs font-black text-zinc-700 px-2 font-mono">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-bold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </GlassCard>

      {/* Transaction Detail Modal */}
      {detailTx && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-zinc-200 overflow-hidden max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="px-6 py-5 border-b border-zinc-100 flex items-start justify-between gap-4 bg-zinc-50/70">
              <div className="flex items-start gap-3">
                <div className="size-10 rounded-2xl bg-zinc-950 text-white flex items-center justify-center shrink-0">
                  {detailTx.category === "QUARANTINE" ? (
                    <ShieldAlert className="size-5" />
                  ) : (
                    <Package className="size-5" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={cn(
                        "inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border",
                        getBadgeClasses(detailTx.category)
                      )}
                    >
                      {getCategoryLabel(detailTx.category)}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-zinc-500">
                      {detailTx.id}
                    </span>
                  </div>
                  <h3 className="text-lg font-black text-zinc-950 mt-1">
                    {detailTx.productName}
                  </h3>
                  <p className="text-xs text-zinc-500 font-semibold">
                    {detailTx.warehouseName} ({detailTx.warehouseCode}) • {detailTx.date}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeDetailModal}
                className="p-2 rounded-full hover:bg-zinc-200/70 text-zinc-500 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-2xl bg-zinc-50 border border-zinc-200/70">
                  <span className="text-[10px] font-black uppercase text-zinc-400 block">Quantity Moved</span>
                  <span
                    className={cn(
                      "text-base font-black font-mono mt-0.5 block",
                      detailTx.signedQuantity >= 0 ? "text-emerald-700" : "text-rose-700"
                    )}
                  >
                    {detailTx.signedQuantity >= 0 ? "+" : ""}
                    {detailTx.signedQuantity.toLocaleString()} {detailTx.unit}
                  </span>
                </div>

                <div className="p-3 rounded-2xl bg-zinc-50 border border-zinc-200/70">
                  <span className="text-[10px] font-black uppercase text-zinc-400 block">Total Value</span>
                  <span className="text-base font-black font-mono text-zinc-950 mt-0.5 block">
                    ETB {money(detailTx.totalValue)}
                  </span>
                </div>

                <div className="p-3 rounded-2xl bg-zinc-50 border border-zinc-200/70">
                  <span className="text-[10px] font-black uppercase text-zinc-400 block">Balance After</span>
                  <span className="text-base font-black font-mono text-zinc-900 mt-0.5 block">
                    {detailTx.balanceAfter !== null && detailTx.balanceAfter !== undefined
                      ? `${detailTx.balanceAfter.toLocaleString()} ${detailTx.unit}`
                      : "—"}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-200/80 divide-y divide-zinc-100">
                {[
                  ["SKU / Card No", detailTx.sku || "—"],
                  ["Batch / Lot No", detailTx.batchNo || "—"],
                  ["Mfg / Expiry Date", `${detailTx.mfgDate || "—"} / ${detailTx.expiryDate || "—"}`],
                  [
                    detailTx.category === "SOLD" ? "Customer" : detailTx.category === "ADDED" ? "Supplier" : "Counterparty",
                    detailTx.party || detailTx.supplierName || "—",
                  ],
                  ["Item Supplier", detailTx.supplierName || "—"],
                  [
                    "Reference / FS No",
                    detailTx.fsNo
                      ? `FS-${detailTx.fsNo}${detailTx.referenceNo && detailTx.referenceNo !== detailTx.fsNo ? ` (${detailTx.referenceNo})` : ""}`
                      : detailTx.referenceNo || detailTx.voucherNo || "—",
                  ],
                  ["Unit Price / Cost", `ETB ${money(detailTx.unitPrice)}`],
                  ["Performed By", detailTx.performedBy || "—"],
                  ["Notes / Remarks", detailTx.notes || "—"],
                ].map(([label, value]) => (
                  <div key={label} className="px-4 py-2.5 flex items-start justify-between gap-4">
                    <span className="font-bold text-zinc-500 shrink-0">{label}</span>
                    <span className="font-bold text-zinc-900 text-right break-words">{value}</span>
                  </div>
                ))}
              </div>

              {/* Super Admin Only: Chart of Accounts (Credited From / Debited To) & Linked Cross-Module Records */}
              {canViewAdminDetails && (
                <div className="space-y-4 pt-2 border-t border-zinc-200/80">
                  {/* Chart of Accounts Accounting Flow */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                        <Landmark className="size-3.5 text-zinc-700" />
                        Chart of Accounts Breakdown (Credited From / Debited To)
                      </span>
                      {detailTx.accountingEntries && detailTx.accountingEntries.length > 0 && (
                        <button
                          type="button"
                          onClick={() => navigateToLinkedRecord(`/finance/ledger?tab=Chart`)}
                          className="text-[10px] font-black text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          Open Chart of Accounts <ExternalLink className="size-2.5" />
                        </button>
                      )}
                    </div>

                    {detailTx.accountingEntries && detailTx.accountingEntries.length > 0 ? (
                      <div className="space-y-3">
                        {/* Summary Badges: Credited From vs Debited To */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="p-3 rounded-2xl bg-rose-50/50 border border-rose-200/70 space-y-1.5">
                            <span className="text-[10px] font-black uppercase tracking-wider text-rose-800 block">
                              Credited From (COA)
                            </span>
                            {(detailTx.creditedFromAccounts || []).length > 0 ? (
                              <div className="space-y-1">
                                {(detailTx.creditedFromAccounts || []).map((acc, idx) => (
                                  <button
                                    key={`${acc.journalEntryId}-${acc.accountCode}-${idx}`}
                                    type="button"
                                    onClick={() =>
                                      navigateToLinkedRecord(`/finance/ledger?tab=Chart&search=${encodeURIComponent(acc.accountCode)}`)
                                    }
                                    className="w-full text-left px-2.5 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-rose-200/60 flex items-center justify-between gap-2 transition-colors cursor-pointer group"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-mono font-black text-[10px] text-rose-800 block">
                                        {acc.accountCode}
                                      </span>
                                      <span className="font-bold text-[11px] text-zinc-900 truncate block group-hover:underline">
                                        {acc.accountName || "Account"}
                                      </span>
                                    </div>
                                    <span className="font-mono font-black text-[11px] text-rose-700 shrink-0">
                                      ETB {money(acc.amount)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] text-zinc-500 font-semibold">—</span>
                            )}
                          </div>

                          <div className="p-3 rounded-2xl bg-emerald-50/50 border border-emerald-200/70 space-y-1.5">
                            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block">
                              Debited To (COA)
                            </span>
                            {(detailTx.debitedToAccounts || []).length > 0 ? (
                              <div className="space-y-1">
                                {(detailTx.debitedToAccounts || []).map((acc, idx) => (
                                  <button
                                    key={`${acc.journalEntryId}-${acc.accountCode}-${idx}`}
                                    type="button"
                                    onClick={() =>
                                      navigateToLinkedRecord(`/finance/ledger?tab=Chart&search=${encodeURIComponent(acc.accountCode)}`)
                                    }
                                    className="w-full text-left px-2.5 py-1.5 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-200/60 flex items-center justify-between gap-2 transition-colors cursor-pointer group"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-mono font-black text-[10px] text-emerald-800 block">
                                        {acc.accountCode}
                                      </span>
                                      <span className="font-bold text-[11px] text-zinc-900 truncate block group-hover:underline">
                                        {acc.accountName || "Account"}
                                      </span>
                                    </div>
                                    <span className="font-mono font-black text-[11px] text-emerald-700 shrink-0">
                                      ETB {money(acc.amount)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] text-zinc-500 font-semibold">—</span>
                            )}
                          </div>
                        </div>

                        {/* Journal Entries Table */}
                        <div className="space-y-2">
                          {detailTx.accountingEntries.map((je) => (
                            <div key={je.id} className="rounded-2xl border border-zinc-200 overflow-hidden bg-white">
                              <div className="px-3.5 py-2 bg-zinc-50 border-b border-zinc-200 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-mono font-black text-[11px] text-zinc-900">
                                    {je.id}
                                  </span>
                                  <span className="text-[10px] text-zinc-500 font-semibold ml-2">
                                    {je.entryDate} • {je.sourceType}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigateToLinkedRecord(`/finance/ledger?search=${encodeURIComponent(je.id)}`)
                                  }
                                  className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-[10px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer"
                                >
                                  View in Ledger <ExternalLink className="size-2.5" />
                                </button>
                              </div>
                              <table className="w-full text-left text-[11px]">
                                <thead className="bg-zinc-50/50 text-[9px] font-black uppercase text-zinc-400 border-b border-zinc-100">
                                  <tr>
                                    <th className="px-3 py-1.5">Code</th>
                                    <th className="px-3 py-1.5">Account Name (COA)</th>
                                    <th className="px-3 py-1.5">Type</th>
                                    <th className="px-3 py-1.5 text-right">Debit</th>
                                    <th className="px-3 py-1.5 text-right">Credit</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-zinc-100">
                                  {je.lines.map((line) => (
                                    <tr key={line.id} className="hover:bg-zinc-50">
                                      <td className="px-3 py-1.5 font-mono font-bold text-zinc-800">{line.accountCode}</td>
                                      <td className="px-3 py-1.5 font-bold text-zinc-900">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            navigateToLinkedRecord(
                                              `/finance/ledger?tab=Chart&search=${encodeURIComponent(line.accountCode)}`
                                            )
                                          }
                                          className="text-left hover:text-emerald-700 hover:underline cursor-pointer"
                                        >
                                          {line.accountName || "—"}
                                        </button>
                                      </td>
                                      <td className="px-3 py-1.5 text-[10px] text-zinc-500">{line.accountType || "—"}</td>
                                      <td className="px-3 py-1.5 text-right font-mono font-bold text-emerald-700">
                                        {line.debitAmount > 0 ? `ETB ${money(line.debitAmount)}` : "—"}
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono font-bold text-rose-700">
                                        {line.creditAmount > 0 ? `ETB ${money(line.creditAmount)}` : "—"}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 rounded-2xl bg-zinc-50 border border-zinc-200/70 text-[11px] font-semibold text-zinc-500">
                        {detailTx.category === "TRANSFER_IN" || detailTx.category === "TRANSFER_OUT"
                          ? "Internal store-to-store transfer — no General Ledger journal entry posted."
                          : "No General Ledger journal entry is linked to this movement."}
                      </div>
                    )}
                  </div>

                  {/* Direct Cross-Module Links to Inspect Related Transactions */}
                  <div className="space-y-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 block">
                      Navigate to Linked Records
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          navigateToLinkedRecord(`/inventory/stock?search=${encodeURIComponent(detailTx.sku || detailTx.productName)}`)
                        }
                        className="px-3 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Package className="size-3.5" />
                        Inventory Item ({detailTx.sku})
                        <ExternalLink className="size-3" />
                      </button>

                      {(detailTx.linkedRecords?.fsNo || detailTx.linkedRecords?.salesIssueId) && (
                        <button
                          type="button"
                          onClick={() =>
                            navigateToLinkedRecord(
                              `/sales/sales-issued?search=${encodeURIComponent(
                                detailTx.linkedRecords?.fsNo || detailTx.linkedRecords?.salesIssueId || ""
                              )}`
                            )
                          }
                          className="px-3 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ShoppingCart className="size-3.5" />
                          Sales Issue (FS-{detailTx.linkedRecords?.fsNo || detailTx.linkedRecords?.salesIssueId})
                          <ExternalLink className="size-3" />
                        </button>
                      )}

                      {detailTx.linkedRecords?.salesOrderId && (
                        <button
                          type="button"
                          onClick={() =>
                            navigateToLinkedRecord(
                              `/sales/sales-orders?search=${encodeURIComponent(detailTx.linkedRecords?.salesOrderId || "")}`
                            )
                          }
                          className="px-3 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="size-3.5" />
                          Sales Order ({detailTx.linkedRecords.salesOrderId})
                          <ExternalLink className="size-3" />
                        </button>
                      )}

                      {(detailTx.linkedRecords?.invoiceNumber || detailTx.linkedRecords?.invoiceId) && (
                        <button
                          type="button"
                          onClick={() =>
                            navigateToLinkedRecord(
                              `/finance/invoices?search=${encodeURIComponent(
                                detailTx.linkedRecords?.invoiceNumber || detailTx.linkedRecords?.invoiceId || ""
                              )}`
                            )
                          }
                          className="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Receipt className="size-3.5" />
                          Invoice ({detailTx.linkedRecords.invoiceNumber || detailTx.linkedRecords.invoiceId})
                          {detailTx.linkedRecords.invoiceStatus ? ` • ${detailTx.linkedRecords.invoiceStatus}` : ""}
                          <ExternalLink className="size-3" />
                        </button>
                      )}

                      {detailTx.linkedRecords?.journalEntryIds && detailTx.linkedRecords.journalEntryIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            navigateToLinkedRecord(
                              `/finance/ledger?search=${encodeURIComponent(detailTx.linkedRecords?.journalEntryIds[0] || "")}`
                            )
                          }
                          className="px-3 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 border border-zinc-300 text-zinc-900 text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <BookOpen className="size-3.5 text-zinc-700" />
                          Finance Ledger ({detailTx.linkedRecords.journalEntryIds[0]})
                          <ExternalLink className="size-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 border-t border-zinc-100 bg-zinc-50/70 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={closeDetailModal}
                className="px-4 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-bold text-zinc-700 cursor-pointer"
              >
                Close
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportingPdf === detailTx.id}
                  onClick={() => void handleExportSinglePdf(detailTx)}
                  className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="size-3.5" />
                  {exportingPdf === detailTx.id ? "Generating PDF..." : "Export Record (PDF)"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unified Report Export Modal (Matching Pharma Supplier Export Simplicity) */}
      {isExportModalOpen && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => {
            if (!exportingPdf) setIsExportModalOpen(false)
          }}
        >
          <div
            className="w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-zinc-200 overflow-hidden flex flex-col text-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4.5 border-b border-zinc-100 bg-zinc-50/70 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-2xl bg-zinc-950 text-white flex items-center justify-center shadow-2xs">
                  <FileText className="size-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-zinc-950 tracking-tight">
                    Export Inventory &amp; Sales Report (PDF)
                  </h3>
                  <p className="text-xs font-semibold text-zinc-500">
                    Choose warehouse, transaction type, and date range to download
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(exportingPdf)}
                onClick={() => setIsExportModalOpen(false)}
                className="size-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/70 cursor-pointer disabled:opacity-50"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4 text-xs font-semibold">
              {/* Report Type Switcher */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-zinc-100">
                <button
                  type="button"
                  className="py-2 px-3 rounded-xl bg-white text-zinc-950 font-black text-xs shadow-2xs cursor-default"
                >
                  Daily / Transactions Ledger
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingPdf)}
                  onClick={() => {
                    setIsExportModalOpen(false)
                    setIsSupplierPdfModalOpen(true)
                  }}
                  className="py-2 px-3 rounded-xl text-zinc-600 hover:text-emerald-900 hover:bg-emerald-50/70 font-bold text-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  Pharma Supplier Report
                </button>
              </div>

              {/* Warehouse & Type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 block">
                    Warehouse
                  </span>
                  <select
                    value={exportWarehouse}
                    onChange={(e) => setExportWarehouse(e.target.value)}
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-bold outline-none cursor-pointer"
                  >
                    {accessibleWarehouses.length > 1 && <option value="ALL">All Warehouses</option>}
                    {accessibleWarehouses.map((w) => (
                      <option key={w.id} value={w.code || w.id}>
                        {w.name || w.code}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 block">
                    Transaction Type
                  </span>
                  <select
                    value={exportType}
                    onChange={(e) => setExportType(e.target.value as TypeFilter)}
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-bold outline-none cursor-pointer"
                  >
                    <option value="ALL">All Transaction Types</option>
                    <option value="ADDED">Added to Inventory (Stock In)</option>
                    <option value="SOLD">Sold / Dispatched (Sales Issues)</option>
                    <option value="TRANSFER">Store Transfers (In / Out)</option>
                    <option value="OTHER">Quarantine &amp; Rejects</option>
                  </select>
                </label>
              </div>

              {/* Period Selector */}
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
                      onClick={() => setExportPeriod(p.id)}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                        exportPeriod === p.id
                          ? "bg-zinc-950 text-white border-zinc-950"
                          : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {exportPeriod === "CUSTOM" && (
                <div className="grid grid-cols-2 gap-3 p-3 rounded-2xl bg-zinc-50 border border-zinc-200">
                  <label className="space-y-1">
                    <span className="text-[10px] font-black uppercase text-zinc-500 flex items-center gap-1">
                      <Calendar className="size-3" /> From Date
                    </span>
                    <input
                      type="date"
                      value={exportCustomFrom}
                      onChange={(e) => setExportCustomFrom(e.target.value)}
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] font-black uppercase text-zinc-500 flex items-center gap-1">
                      <Calendar className="size-3" /> To Date
                    </span>
                    <input
                      type="date"
                      value={exportCustomTo}
                      onChange={(e) => setExportCustomTo(e.target.value)}
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-mono"
                    />
                  </label>
                </div>
              )}

              {/* Live Summary Preview */}
              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200/80 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="text-[10px] font-black uppercase text-zinc-500 block">Transactions</span>
                  <span className="text-base font-black font-mono text-zinc-950">
                    {exportPreviewStats.count.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase text-emerald-700 block">Stock In</span>
                  <span className="text-base font-black font-mono text-emerald-700">
                    +{exportPreviewStats.addedQty.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase text-rose-700 block">Sold Out</span>
                  <span className="text-base font-black font-mono text-rose-700">
                    -{exportPreviewStats.soldQty.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase text-zinc-500 block">Total Value</span>
                  <span className="text-sm font-black font-mono text-zinc-950">
                    ETB {money(exportPreviewStats.totalVal)}
                  </span>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-zinc-100 bg-zinc-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(exportingPdf)}
                onClick={() => setIsExportModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-bold text-zinc-700 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(exportingPdf) || exportPreviewRows.length === 0}
                onClick={() => void handleDownloadConfiguredPdf()}
                className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-black inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <FileText className="size-3.5" />
                {exportingPdf === "REPORT" ? "Generating PDF..." : "Export Report (PDF)"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pharma Supplier Categorized PDF Modal */}
      <PharmaSupplierPdfModal
        isOpen={isSupplierPdfModalOpen}
        onClose={() => setIsSupplierPdfModalOpen(false)}
        defaultWarehouse={warehouseFilter}
      />
    </div>
  )
}
