import { useEffect, useMemo, useState, useCallback } from "react"
import { DollarSign, PackageCheck, Truck, RotateCcw } from "lucide-react"
import { useNavigate } from "react-router-dom"
import { FloatingNav } from "@/components/FloatingNav"
import { GlassCard } from "@/components/GlassCard"
import { SubPageNav } from "@/components/SubPageNav"
import { navSections, getSectionChildren } from "@/lib/nav-config"
import { useErpStore } from "@/lib/erpStore"
import { financeStore } from "@/lib/financeStore"
import { listSalesIssues, type SalesIssue } from "@/lib/salesIssuesApi"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuthStore } from "@/lib/authStore"
import { getUserPermittedWarehouses } from "@/lib/warehouses"
import { CustomerReceivablesSection } from "@/components/receivables/CustomerReceivablesSection"

function money(value: number) {
  return Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function MetricSkeleton() {
  return (
    <GlassCard className="p-5">
      <div className="mb-3 flex items-center justify-between">
        <Skeleton className="h-3 w-24 bg-zinc-200/80" />
        <Skeleton className="size-9 rounded-xl bg-zinc-200/80" />
      </div>
      <Skeleton className="h-8 w-36 bg-zinc-200/80" />
      <div className="mt-3 border-t border-zinc-100 pt-2">
        <Skeleton className="h-3 w-28 bg-zinc-200/80" />
      </div>
    </GlassCard>
  )
}

function RowSkeleton() {
  return (
    <div className="flex items-center justify-between rounded-2xl border border-zinc-150/40 bg-zinc-50/60 p-3.5">
      <div className="space-y-2">
        <Skeleton className="h-3 w-40 bg-zinc-200/80" />
        <Skeleton className="h-3 w-28 bg-zinc-200/80" />
      </div>
      <div className="space-y-2">
        <Skeleton className="ml-auto h-3 w-24 bg-zinc-200/80" />
        <Skeleton className="ml-auto h-2.5 w-14 bg-zinc-200/80" />
      </div>
    </div>
  )
}

export default function SalesDashboard() {
  const navigate = useNavigate()
  const erp = useErpStore()
  const { user } = useAuthStore()
  const allWarehouses = erp.getWarehouses()
  const permittedWarehouses = useMemo(() => getUserPermittedWarehouses(user, allWarehouses), [user, allWarehouses])
  const isSuperAdmin = (user?.roles || []).includes("superadmin")
  const isScoped = !isSuperAdmin && (user?.warehouse_ids || []).length > 0

  const salesOrders = erp.getSalesOrders()
  const [salesIssues, setSalesIssues] = useState<SalesIssue[]>([])
  const [salesLoading, setSalesLoading] = useState(true)

  const loadDashboardData = useCallback(() => {
    const params = new URLSearchParams({ page: "1", pageSize: "100", sort: "sale_date.desc" })
    setSalesLoading(true)
    void erp.loadSalesData(true)
    void erp.loadInventoryData(true)
    void financeStore.loadFromApi()
    listSalesIssues(params)
      .then((result: any) => {
        const rows = Array.isArray(result) ? result : Array.isArray(result?.rows) ? result.rows : []
        setSalesIssues(rows)
      })
      .catch(() => setSalesIssues([]))
      .finally(() => setSalesLoading(false))
  }, [erp])

  useEffect(() => {
    loadDashboardData()
  }, [loadDashboardData])

  const scopedSalesOrders = useMemo(() => {
    if (!isScoped) return salesOrders
    const allowedKeys = new Set(permittedWarehouses.flatMap(w => [w.id, w.code, w.name].filter(Boolean).map(x => String(x).toLowerCase())))
    return salesOrders.filter(so => {
      const wh = String(so.warehouse || "").toLowerCase()
      if (!wh || allowedKeys.has(wh)) return true
      if (wh.includes("multi")) {
        if (Array.isArray(so.items) && so.items.length > 0) {
          const hasItemMatch = so.items.some(i => {
            const itemWh = String(i.warehouse || "").toLowerCase()
            return itemWh && allowedKeys.has(itemWh)
          })
          if (hasItemMatch) return true
        }
        return true
      }
      return false
    })
  }, [salesOrders, isScoped, permittedWarehouses])

  const safeIssues = useMemo(() => {
    const raw = Array.isArray(salesIssues) ? salesIssues : []
    if (!isScoped) return raw
    const allowedKeys = new Set(permittedWarehouses.flatMap(w => [w.id, w.code, w.name].filter(Boolean).map(x => String(x).toLowerCase())))
    return raw.filter(issue => {
      const wh = String(issue?.warehouse_id || (issue as any)?.warehouse || "").toLowerCase()
      if (!wh || allowedKeys.has(wh)) return true
      if (wh.includes("multi")) {
        if (Array.isArray(issue.items) && issue.items.length > 0) {
          const hasItemMatch = issue.items.some(i => {
            const itemWh = String(i.warehouse_id || i.warehouse || "").toLowerCase()
            return itemWh && allowedKeys.has(itemWh)
          })
          if (hasItemMatch) return true
        }
        return true
      }
      return false
    })
  }, [salesIssues, isScoped, permittedWarehouses])

  const postedIssues = safeIssues.filter((issue) => issue?.status === "Posted")
  const creditIssues = safeIssues.filter((issue) => (issue?.payment_type || "Cash").toLowerCase() === "credit")
  const totalCustomerCreditDue = creditIssues.reduce((sum, issue) => {
    const total = Number(issue?.total_amount || 0)
    const paid = Number(issue?.amount_paid || 0)
    const due = typeof issue?.balance_due === "number" ? Math.max(0, issue.balance_due) : Math.max(0, total - paid)
    return sum + due
  }, 0)

  const receivableItems = useMemo(() => {
    return safeIssues
      .filter((si) => si?.status !== "Cancelled")
      .map((si: any) => {
        const isCash = (si.payment_type || "Cash").toLowerCase() === "cash"
        const totalAmount = Number(si.total_amount || 0)
        const amountPaid = isCash ? totalAmount : Number(si.amount_paid || 0)
        const balanceDue = isCash ? 0 : (typeof si.balance_due === "number" ? Math.max(0, si.balance_due) : Math.max(0, totalAmount - amountPaid))
        const percentPaid = totalAmount > 0 ? Math.min(100, Math.round((amountPaid / totalAmount) * 100)) : (isCash ? 100 : 0)
        const isPaid = isCash || (totalAmount > 0 && amountPaid >= totalAmount) || balanceDue <= 0.01 || si.settlement_status === "Fully Settled"

        return {
          id: si.id,
          fs_no: si.fs_no || si.id,
          reference_no: si.reference_no || "",
          sale_date: si.sale_date || "",
          customer_name: si.customer_name || "Customer",
          payment_type: si.payment_type || "Credit",
          calculatedTotal: totalAmount,
          calculatedPaid: amountPaid,
          calculatedDue: balanceDue,
          percentPaid,
          effectiveSettlement: (isPaid ? "Paid" : amountPaid > 0 ? "Ongoing" : "Unpaid") as "Unpaid" | "Ongoing" | "Paid",
          sales_issue_id: si.id,
        }
      })
      .filter((si) => si.calculatedDue > 0.01 && si.effectiveSettlement !== "Paid")
  }, [safeIssues])
  const issuedAmount = postedIssues.reduce((sum, issue) => sum + Number(issue?.total_amount || 0), 0)
  const postedIssueCount = postedIssues.length
  const openSalesOrders = scopedSalesOrders.filter(
    (order) => order?.stage !== "Delivered" && order?.stage !== "Shipped" && order?.deliveryStatus !== "Fully Delivered"
  )
  const openOrderAmount = openSalesOrders.reduce((sum, order) => sum + Number(order?.amount || 0), 0)

  const recentActivity = useMemo(() => safeIssues.slice(0, 6), [safeIssues])
  const isLoading = erp.isLoading() || salesLoading

  return (
    <div className="min-h-screen page-gradient">
      <FloatingNav brand="HKC Trading ERP" sections={navSections} />
      <main className="mx-auto max-w-[98%] px-4 pb-12 pt-24 md:px-6 lg:px-8">
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="mt-1 text-3xl font-black tracking-tight text-black">Sales Dashboard</h1>
            <p className="mt-1 max-w-xl text-xs font-semibold leading-relaxed text-zinc-500">
              Live sales totals from sales issues, customer orders, and dispatch notes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 self-end md:self-start">
            <button
              onClick={loadDashboardData}
              disabled={salesLoading}
              title="Refresh live sales metrics from database"
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white/80 px-3.5 py-2 text-xs font-bold text-zinc-700 shadow-sm transition hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className={`size-3.5 ${salesLoading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <SubPageNav items={getSectionChildren("/sales")} />
          </div>
        </div>

        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {isLoading ? Array.from({ length: 4 }).map((_, index) => <MetricSkeleton key={index} />) : [
            { label: "Posted Sales", value: `ETB ${money(issuedAmount)}`, note: `${postedIssues.length.toLocaleString()} posted issues`, Icon: DollarSign },
            { label: "Receivables (AR Due)", value: `ETB ${money(totalCustomerCreditDue)}`, note: `${creditIssues.length.toLocaleString()} credit issues pending`, Icon: DollarSign },
            { label: "Issued Records", value: postedIssueCount.toLocaleString(), note: "Posted sales issue records", Icon: PackageCheck },
            { label: "Open Orders", value: `ETB ${money(openOrderAmount)}`, note: `${openSalesOrders.length.toLocaleString()} unfulfilled orders`, Icon: Truck },
          ].map((card) => {
            const Icon = card.Icon
            return (
              <GlassCard key={card.label} className="p-5">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[9px] font-black uppercase tracking-widest text-zinc-400">{card.label}</span>
                  <div className="flex size-9 items-center justify-center rounded-xl bg-black/5">
                    <Icon className="size-4 text-zinc-600" />
                  </div>
                </div>
                <p className="text-2xl font-black leading-none tracking-tight text-zinc-950">{card.value}</p>
                <div className="mt-3 border-t border-zinc-100 pt-2">
                  <span className="font-mono text-[9px] font-bold uppercase text-zinc-400">{card.note}</span>
                </div>
              </GlassCard>
            )
          })}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <GlassCard className="p-6 lg:col-span-8">
            <div className="mb-5 flex items-center justify-between border-b border-zinc-100 pb-3">
              <div>
                <h3 className="text-xs font-black uppercase tracking-tight text-zinc-900">Recent Sales Issues</h3>
                <p className="text-[11px] font-semibold text-zinc-400">Records from the sales issued register</p>
              </div>
              <button onClick={() => navigate("/sales/sales-issued")} className="rounded-xl bg-zinc-950 px-3 py-2 text-[10px] font-black uppercase text-white">
                Open Register
              </button>
            </div>

            <div className="space-y-3">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, index) => <RowSkeleton key={index} />)
              ) : recentActivity.length === 0 ? (
                <p className="py-16 text-center text-xs font-bold text-zinc-400">No sales issue records found.</p>
              ) : (
                recentActivity.map((issue) => (
                  <div key={issue.id} className="flex items-center justify-between rounded-2xl border border-zinc-150/40 bg-zinc-50/60 p-3.5">
                    <div>
                      <p className="text-xs font-black text-zinc-900">{issue.customer_name}</p>
                      <p className="mt-0.5 font-mono text-[10px] font-bold text-zinc-400">{issue.fs_no} · {issue.reference_no}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-xs font-black text-zinc-950">ETB {money(issue.total_amount)}</p>
                      <p className="mt-0.5 text-[9px] font-black uppercase text-zinc-400">{issue.status}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </GlassCard>

          <GlassCard className="p-6 lg:col-span-4 flex flex-col justify-between">
            <CustomerReceivablesSection
              items={receivableItems}
              isLoading={isLoading}
              showHeader={true}
              maxHeight="max-h-[320px]"
            />
          </GlassCard>
        </div>
      </main>
    </div>
  )
}
