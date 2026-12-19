import { useEffect, useState } from "react"
import { loadResource } from "@/lib/apiPersistence"
import { computeCustomerPaymentRankings, RANK_TONE_CLASSES } from "@/lib/customerCreditRanking"
import type { Invoice, Payment } from "@/lib/financeStore"

const formatCredit = new Intl.NumberFormat("en-ET", { maximumFractionDigits: 2 })

export function CustomerCreditStatus({ customerId, customerName }: { customerId?: string | null; customerName?: string }) {
  const [history, setHistory] = useState<{ invoices: Invoice[]; payments: Payment[] }>()
  const [failed, setFailed] = useState(false)
  const hasCustomer = Boolean(customerId || customerName?.trim())

  useEffect(() => {
    if (!hasCustomer) return
    let active = true
    setFailed(false)
    Promise.all([
      loadResource<Invoice>("invoices"),
      loadResource<Payment>("payments"),
    ]).then(([invoices, payments]) => {
      if (active) setHistory({ invoices, payments })
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [hasCustomer])

  if (!hasCustomer) return null
  if (failed || !history) {
    return <span role="status" className="mt-1.5 block text-xs text-zinc-500">{failed ? "Payment history unavailable." : "Loading payment history…"}</span>
  }

  const customers = customerId ? [{ id: customerId, name: customerName || "" }] : [{ id: "unregistered", name: "" }]
  const [status] = computeCustomerPaymentRankings({ ...history, customers, config: { enabled: true } })
  if (!status) return null
  return (
    <span className="mt-1.5 block min-w-0 text-xs font-medium text-zinc-600">
      <span className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap">
        <span className={`shrink-0 rounded-full border px-2 py-0.5 font-bold ${RANK_TONE_CLASSES[status.tier.tone]}`}>{status.tier.label}</span>
        {customerId && (
          <span className="text-[11px] font-semibold tabular-nums">
            ETB {formatCredit.format(status.outstandingCredit)} open
            {status.overdueCredit > 0 && <span className="text-rose-700"> · {formatCredit.format(status.overdueCredit)} overdue</span>}
          </span>
        )}
      </span>
      <span className="mt-1 block truncate" title={status.tier.description}>{status.tier.description}</span>
    </span>
  )
}
