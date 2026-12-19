import type { CompanySettings, Invoice, Payment } from "./financeStore"

const tiers = {
  onTime: { label: "Reliable", description: "Usually settles credit invoices on time.", tone: "emerald" },
  mixed: { label: "Mixed payment history", description: "Some invoices have been paid late.", tone: "amber" },
  overdue: { label: "High risk", description: "Review overdue credit before extending terms.", tone: "rose" },
  limited: { label: "Limited history", description: "Too few credit invoices to assess payment patterns.", tone: "zinc" },
} as const

export const RANK_TONE_CLASSES = {
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
  amber: "bg-amber-50 text-amber-700 border-amber-200",
  rose: "bg-rose-50 text-rose-700 border-rose-200",
  zinc: "bg-zinc-100 text-zinc-600 border-zinc-200",
}

export function resolveCreditRankingConfig(settings?: Partial<CompanySettings>) {
  return { enabled: settings?.customer_credit_ranking?.enabled !== false }
}

const dayMillis = 86_400_000
const key = (value?: string | null) => (value || "").trim().toLowerCase()
const dateDay = (value?: string) => {
  const date = value?.slice(0, 10)
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) / dayMillis : NaN
}

function effectiveDueDay(invoice: Invoice) {
  const issued = dateDay(invoice.issue_date)
  const due = dateDay(invoice.due_date)
  const netDays = Number(/\bnet\s*(\d+)\b/i.exec(invoice.payment_terms || "")?.[1])
  if (due > issued || (due === issued && !netDays)) return due
  return Number.isFinite(netDays) ? issued + netDays : NaN
}

export interface CustomerPaymentRankMetrics {
  customer_id: string
  tier: typeof tiers[keyof typeof tiers]
  rated: boolean
  rank: number | null
  avg_days_to_pay: number | null
  weighted_avg_days_to_pay: number | null
  settled_invoice_count: number
  open_invoice_count: number
  overdue_invoice_count: number
  outstandingCredit: number
  overdueCredit: number
  on_time_rate: number | null
}

export function computeCustomerPaymentRankings({ customers, invoices, payments, config, asOf = new Date() }: {
  customers: { id: string; name: string }[]
  invoices: Invoice[]
  payments: Payment[]
  config: { enabled: boolean }
  asOf?: Date
}): CustomerPaymentRankMetrics[] {
  if (!config.enabled) return []
  const today = Date.UTC(asOf.getFullYear(), asOf.getMonth(), asOf.getDate()) / dayMillis
  const cutoff = Date.UTC(asOf.getFullYear() - 1, asOf.getMonth(), asOf.getDate()) / dayMillis
  const names = new Map<string, string[]>()
  for (const customer of customers) {
    const name = key(customer.name)
    names.set(name, [...(names.get(name) ?? []), customer.id])
  }

  const creditInvoices = invoices.filter((invoice) => !invoice.purchase_order_id && !invoice.is_beginning_balance
    && invoice.invoice_type !== "Purchase" && invoice.party_type !== "Supplier"
    && !/^(void|cancelled|draft)$/i.test(invoice.status)
    && !/cash/i.test(invoice.payment_terms || "") && /credit|\bnet\b/i.test(invoice.payment_terms || ""))
  const groups = new Map<string, Invoice[]>()
  for (const invoice of creditInvoices) {
    const issue = key(invoice.fs_no || invoice.sales_issue_id || invoice.id)
    groups.set(issue, [...(groups.get(issue) ?? []), invoice])
  }
  const paymentsByKey = new Map<string, Payment[]>()
  for (const payment of payments) {
    if (payment.direction !== "Received" || !payment.id || !(Number(payment.amount) > 0)) continue
    for (const ref of new Set([key(payment.linked_invoice_id), key(payment.sales_issue_id)].filter(Boolean))) {
      const linked = paymentsByKey.get(ref) ?? []
      linked.push(payment)
      paymentsByKey.set(ref, linked)
    }
  }

  const history = new Map<string, {
    onTime: number; settled: number; open: number; overdue: number; serious: boolean; days: number
    outstandingCents: number; overdueCents: number
  }>()
  for (const copies of groups.values()) {
    const invoice = copies.find((copy) => key(copy.id) === `inv-si-${key(copy.fs_no || copy.sales_issue_id)}`) ?? copies[0]
    const issued = dateDay(invoice.issue_date)
    const due = effectiveDueDay(invoice)
    const total = Math.round(Number(invoice.net_receivable ?? invoice.total_amount ?? invoice.total) * 100)
    if (!(issued <= today && total > 0)) continue
    const matchingNames = names.get(key(invoice.customer_name))
    const id = key(invoice.customer_id || (matchingNames?.length === 1 ? matchingNames[0] : undefined))
    if (!id) continue

    const refs = new Set(copies.flatMap((copy) => [key(copy.id), key(copy.fs_no), key(copy.sales_issue_id)]).filter(Boolean))
    const receipts = new Map<string, Payment>()
    for (const ref of refs) {
      for (const payment of paymentsByKey.get(ref) ?? []) receipts.set(payment.id, payment)
    }
    const ordered = [...receipts.values()].map((receipt) => ({ day: dateDay(receipt.date), cents: Math.round(Number(receipt.amount) * 100) }))
      .filter((receipt) => receipt.day >= issued && receipt.day <= today).sort((a, b) => a.day - b.day)
    let paid = 0
    const settled = ordered.find((receipt) => (paid += receipt.cents) >= total)
    const sample = history.get(id) ?? {
      onTime: 0, settled: 0, open: 0, overdue: 0, serious: false, days: 0,
      outstandingCents: 0, overdueCents: 0,
    }
    const outstanding = Math.max(0, total - paid)
    sample.outstandingCents += outstanding
    if (due >= issued && today > due) sample.overdueCents += outstanding
    history.set(id, sample)

    if (issued < cutoff || !(due >= issued)) continue
    if (settled) {
      sample.settled++
      sample.days += settled.day - issued
      if (settled.day <= due) sample.onTime++
    } else {
      sample.open++
      if (today > due) sample.overdue++
      if (today - due > 30) sample.serious = true
    }
  }

  const results = customers.map((customer): CustomerPaymentRankMetrics => {
    const sample = history.get(key(customer.id))
    const assessed = (sample?.settled ?? 0) + (sample?.overdue ?? 0)
    const rate = sample && assessed > 0 ? sample.onTime / assessed : null
    const avg = sample?.settled ? Math.round(sample.days / sample.settled) : null
    const tier = sample?.serious ? tiers.overdue : assessed < 3 || rate === null ? tiers.limited
      : rate >= 0.9 ? tiers.onTime : rate >= 0.7 ? tiers.mixed : tiers.overdue
    return {
      customer_id: customer.id, tier, rated: tier !== tiers.limited, rank: null,
      avg_days_to_pay: avg, weighted_avg_days_to_pay: null,
      settled_invoice_count: sample?.settled ?? 0, open_invoice_count: sample?.open ?? 0,
      overdue_invoice_count: sample?.overdue ?? 0, on_time_rate: rate,
      outstandingCredit: (sample?.outstandingCents ?? 0) / 100,
      overdueCredit: (sample?.overdueCents ?? 0) / 100,
    }
  })
  results.filter((result) => result.rated).sort((a, b) => (b.on_time_rate ?? 0) - (a.on_time_rate ?? 0)
    || (a.avg_days_to_pay ?? Infinity) - (b.avg_days_to_pay ?? Infinity) || a.customer_id.localeCompare(b.customer_id))
    .forEach((result, index) => { result.rank = index + 1 })
  return results
}

export function buildRankingIndex(metrics: CustomerPaymentRankMetrics[]) {
  return new Map(metrics.map((metric) => [key(metric.customer_id), metric]))
}
