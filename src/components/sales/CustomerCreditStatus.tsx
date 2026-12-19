import { useEffect, useState } from "react"
import { loadResource } from "@/lib/apiPersistence"
import { computeCustomerPaymentRankings, RANK_TONE_CLASSES, resolveCreditRankingConfig } from "@/lib/customerCreditRanking"
import type { CompanySettings, Invoice, Payment } from "@/lib/financeStore"

export function CustomerCreditStatus({ customerId, customerName }: { customerId?: string | null; customerName?: string }) {
  const [history, setHistory] = useState<{ invoices: Invoice[]; payments: Payment[]; enabled: boolean }>()
  const [failed, setFailed] = useState(false)
  const hasCustomer = Boolean(customerId || customerName?.trim())

  useEffect(() => {
    if (!hasCustomer) return
    let active = true
    setFailed(false)
    Promise.all([
      loadResource<Invoice>("invoices"),
      loadResource<Payment>("payments"),
      loadResource<CompanySettings>("company_settings"),
    ]).then(([invoices, payments, settings]) => {
      if (active) setHistory({ invoices, payments, enabled: resolveCreditRankingConfig(settings[0]).enabled })
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [hasCustomer])

  if (!hasCustomer || history?.enabled === false) return null
  if (failed || !history) {
    return <span role="status" className="mt-1.5 block text-xs text-zinc-500">{failed ? "Payment history unavailable." : "Loading payment history…"}</span>
  }

  const customers = customerId ? [{ id: customerId, name: customerName || "" }] : [{ id: "unregistered", name: "" }]
  const [status] = computeCustomerPaymentRankings({ ...history, customers, config: { enabled: history.enabled } })
  if (!status) return null
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-zinc-600">
      <span className={`rounded-full border px-2 py-0.5 font-bold ${RANK_TONE_CLASSES[status.tier.tone]}`}>{status.tier.label}</span>
      <span>{status.tier.description}</span>
      {status.overdue_invoice_count > 0 && <span className="font-semibold text-rose-700">{status.overdue_invoice_count} overdue</span>}
    </span>
  )
}
