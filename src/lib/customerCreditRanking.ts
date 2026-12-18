/**
 * Customer Credit Payment Ranking
 * ────────────────────────────────────────────────────────────────────────────
 * Ranks customers by how quickly they settle credit sales, and derives an
 * "external fee" indication per customer from the tier configuration held in
 * Admin → System Settings.
 *
 * ⚠ NON-FINANCIAL BY DESIGN
 * The external fee produced here is a commercial / negotiation indicator only.
 * It is deliberately NOT posted to the general ledger, NOT added to invoice
 * totals, NOT included in receivables, revenue, tax or any finance report, and
 * is never written back to the `invoices`, `payments` or `journal_entries`
 * tables. Nothing in this module may be imported by financeStore posting logic.
 * If the business later wants the fee to hit the books it must be raised as an
 * explicit, separately approved charge document — not through this module.
 */

import type { CompanySettings, Invoice, Payment } from "./financeStore"

export type RankTierTone = "emerald" | "lime" | "amber" | "orange" | "rose" | "zinc"

export interface CustomerPaymentRankTier {
  id: string
  label: string
  /** Upper bound (inclusive) of the average days-to-pay for this tier. `null` = catch-all / slowest tier. */
  max_avg_days: number | null
  /** Indicative external fee percentage applied to the configured basis. */
  external_fee_percent: number
  tone: RankTierTone
  description?: string
}

export type ExternalFeeBasis = "invoice_total" | "outstanding_balance"

export interface CustomerCreditRankingConfig {
  enabled: boolean
  /** Only consider credit invoices issued within this many months. 0 = entire history. */
  lookback_months: number
  /** Minimum number of settled credit invoices before a customer is ranked (otherwise "Unrated"). */
  min_settled_invoices: number
  /** Count still-open credit invoices at their current age, so chronic non-payers are not hidden. */
  include_open_invoices: boolean
  /** Days past the invoice due date still treated as "on time" when computing the on-time rate. */
  on_time_grace_days: number
  external_fee_basis: ExternalFeeBasis
  external_fee_label: string
  tiers: CustomerPaymentRankTier[]
}

export const DEFAULT_CUSTOMER_CREDIT_RANKING_CONFIG: CustomerCreditRankingConfig = {
  enabled: true,
  lookback_months: 12,
  min_settled_invoices: 1,
  include_open_invoices: true,
  on_time_grace_days: 5,
  external_fee_basis: "invoice_total",
  external_fee_label: "External Service Fee",
  tiers: [
    { id: "tier-prime", label: "Prime Payer", max_avg_days: 15, external_fee_percent: 0, tone: "emerald", description: "Settles almost immediately" },
    { id: "tier-reliable", label: "Reliable", max_avg_days: 30, external_fee_percent: 1, tone: "lime", description: "Settles within standard terms" },
    { id: "tier-standard", label: "Standard", max_avg_days: 45, external_fee_percent: 2, tone: "amber", description: "Slightly beyond terms" },
    { id: "tier-slow", label: "Slow Payer", max_avg_days: 75, external_fee_percent: 3.5, tone: "orange", description: "Consistently late" },
    { id: "tier-risk", label: "High Risk", max_avg_days: null, external_fee_percent: 5, tone: "rose", description: "Severely delayed settlement" },
  ],
}

export const UNRATED_TIER: CustomerPaymentRankTier = {
  id: "tier-unrated",
  label: "Unrated",
  max_avg_days: null,
  external_fee_percent: 0,
  tone: "zinc",
  description: "Not enough settled credit history",
}

export interface CustomerPaymentRankMetrics {
  customer_id: string
  customer_name: string
  /** Simple mean of days between invoice issue date and settlement. */
  avg_days_to_pay: number | null
  /** Mean weighted by invoice value — big invoices matter more. */
  weighted_avg_days_to_pay: number | null
  settled_invoice_count: number
  open_invoice_count: number
  overdue_invoice_count: number
  /** Share of settled invoices paid on or before due date + grace, 0..1. */
  on_time_rate: number | null
  total_credit_invoiced: number
  total_outstanding: number
  oldest_open_days: number
  rated: boolean
  tier: CustomerPaymentRankTier
  /** 1-based position among rated customers (fastest first). `null` when unrated. */
  rank: number | null
  external_fee_percent: number
  external_fee_basis_amount: number
  /** Indicative only — never posted to the ledger. */
  external_fee_amount: number
}

// ── helpers ────────────────────────────────────────────────────────────────

function parseDate(value?: string | null): Date | null {
  if (!value) return null
  const raw = String(value).trim()
  if (!raw) return null
  const iso = raw.length >= 10 ? raw.slice(0, 10) : raw
  const parsed = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) {
    const fallback = new Date(raw)
    return Number.isNaN(fallback.getTime()) ? null : fallback
  }
  return parsed
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000)
}

function toNumber(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/** Normalises whatever is stored in company_settings into a usable config. */
export function resolveCreditRankingConfig(settings?: Partial<CompanySettings> | null): CustomerCreditRankingConfig {
  const stored = settings?.customer_credit_ranking
  if (!stored || typeof stored !== "object") return { ...DEFAULT_CUSTOMER_CREDIT_RANKING_CONFIG }

  const tiers = Array.isArray(stored.tiers) && stored.tiers.length > 0
    ? stored.tiers
        .map((tier, index) => ({
          id: tier?.id || `tier-${index + 1}`,
          label: String(tier?.label || `Tier ${index + 1}`),
          max_avg_days:
            tier?.max_avg_days === null || tier?.max_avg_days === undefined || tier?.max_avg_days === ("" as never)
              ? null
              : Math.max(0, toNumber(tier.max_avg_days)),
          external_fee_percent: Math.max(0, toNumber(tier?.external_fee_percent)),
          tone: (tier?.tone || "zinc") as RankTierTone,
          description: tier?.description,
        }))
        // Open-ended tier always last, otherwise ascending by threshold.
        .sort((a, b) => {
          if (a.max_avg_days === null) return 1
          if (b.max_avg_days === null) return -1
          return a.max_avg_days - b.max_avg_days
        })
    : DEFAULT_CUSTOMER_CREDIT_RANKING_CONFIG.tiers

  return {
    enabled: stored.enabled !== false,
    lookback_months: Math.max(0, toNumber(stored.lookback_months ?? DEFAULT_CUSTOMER_CREDIT_RANKING_CONFIG.lookback_months)),
    min_settled_invoices: Math.max(0, toNumber(stored.min_settled_invoices ?? DEFAULT_CUSTOMER_CREDIT_RANKING_CONFIG.min_settled_invoices)),
    include_open_invoices: stored.include_open_invoices !== false,
    on_time_grace_days: Math.max(0, toNumber(stored.on_time_grace_days ?? DEFAULT_CUSTOMER_CREDIT_RANKING_CONFIG.on_time_grace_days)),
    external_fee_basis: stored.external_fee_basis === "outstanding_balance" ? "outstanding_balance" : "invoice_total",
    external_fee_label: String(stored.external_fee_label || DEFAULT_CUSTOMER_CREDIT_RANKING_CONFIG.external_fee_label),
    tiers,
  }
}

export function resolveTier(avgDays: number | null, config: CustomerCreditRankingConfig): CustomerPaymentRankTier {
  if (avgDays === null) return UNRATED_TIER
  const tiers = config.tiers.length > 0 ? config.tiers : DEFAULT_CUSTOMER_CREDIT_RANKING_CONFIG.tiers
  for (const tier of tiers) {
    if (tier.max_avg_days === null) return tier
    if (avgDays <= tier.max_avg_days) return tier
  }
  return tiers[tiers.length - 1]
}

/** True when the invoice represents a credit sale to a customer. */
export function isCreditSalesInvoice(invoice: Invoice): boolean {
  if (!invoice) return false
  if (invoice.purchase_order_id) return false
  if (invoice.invoice_type === "Purchase" || invoice.party_type === "Supplier") return false
  const status = String(invoice.status || "").toLowerCase()
  if (status === "void" || status === "cancelled" || status === "draft") return false

  const terms = String(invoice.payment_terms || "").toLowerCase()
  if (terms.includes("cash")) return false
  if (terms.includes("credit") || terms.includes("net")) return true
  // No explicit terms: treat as credit only when it genuinely carried a balance.
  return toNumber(invoice.total ?? invoice.total_amount) > 0 && toNumber(invoice.amount_paid) < toNumber(invoice.total ?? invoice.total_amount)
}

function invoiceKeys(invoice: Invoice): string[] {
  return [invoice.id, invoice.sales_issue_id, invoice.fs_no, invoice.invoice_number]
    .filter(Boolean)
    .map((key) => String(key).toLowerCase())
}

// ── core computation ───────────────────────────────────────────────────────

export interface RankingInput {
  customers: { id: string; name: string }[]
  invoices: Invoice[]
  payments: Payment[]
  config: CustomerCreditRankingConfig
  /** Defaults to today; injectable for tests. */
  asOf?: Date
}

export function computeCustomerPaymentRankings(input: RankingInput): CustomerPaymentRankMetrics[] {
  const { customers, invoices, payments, config } = input
  const asOf = input.asOf ?? new Date()

  const cutoff = config.lookback_months > 0
    ? new Date(asOf.getFullYear(), asOf.getMonth() - config.lookback_months, asOf.getDate())
    : null

  // Index received payments by every identifier an invoice may be referenced by.
  const paymentsByKey = new Map<string, Payment[]>()
  for (const payment of payments) {
    if (payment.direction !== "Received") continue
    const keys = [payment.linked_invoice_id, payment.sales_issue_id]
      .filter(Boolean)
      .map((key) => String(key).toLowerCase())
    for (const key of new Set(keys)) {
      const bucket = paymentsByKey.get(key)
      if (bucket) bucket.push(payment)
      else paymentsByKey.set(key, [payment])
    }
  }

  const nameById = new Map(customers.map((c) => [String(c.id).toLowerCase(), c.name]))
  const idByName = new Map(customers.map((c) => [String(c.name || "").trim().toLowerCase(), c.id]))

  interface Accumulator {
    customer_id: string
    customer_name: string
    daysSamples: number[]
    weightedDaysNumerator: number
    weightedDaysDenominator: number
    settled: number
    open: number
    overdue: number
    onTime: number
    totalInvoiced: number
    totalOutstanding: number
    oldestOpenDays: number
  }

  const accumulators = new Map<string, Accumulator>()

  const accumulatorFor = (id: string, name: string): Accumulator => {
    const key = id.toLowerCase()
    let acc = accumulators.get(key)
    if (!acc) {
      acc = {
        customer_id: id,
        customer_name: name,
        daysSamples: [],
        weightedDaysNumerator: 0,
        weightedDaysDenominator: 0,
        settled: 0,
        open: 0,
        overdue: 0,
        onTime: 0,
        totalInvoiced: 0,
        totalOutstanding: 0,
        oldestOpenDays: 0,
      }
      accumulators.set(key, acc)
    }
    return acc
  }

  // Seed every known customer so the registry always has a row.
  for (const customer of customers) {
    if (customer?.id) accumulatorFor(customer.id, customer.name || customer.id)
  }

  for (const invoice of invoices) {
    if (!isCreditSalesInvoice(invoice)) continue

    const issueDate = parseDate(invoice.issue_date)
    if (!issueDate) continue
    if (cutoff && issueDate < cutoff) continue

    const resolvedId =
      invoice.customer_id ||
      idByName.get(String(invoice.customer_name || "").trim().toLowerCase()) ||
      ""
    if (!resolvedId) continue

    const customerName =
      nameById.get(String(resolvedId).toLowerCase()) || invoice.customer_name || String(resolvedId)
    const acc = accumulatorFor(String(resolvedId), customerName)

    const total = toNumber(invoice.total ?? invoice.total_amount)
    const amountPaid = toNumber(invoice.amount_paid)
    const balanceDue = Math.max(0, toNumber(invoice.balance_due ?? total - amountPaid))
    const isSettled = balanceDue <= 0.01 || invoice.settlement_status === "Fully Settled"

    acc.totalInvoiced += total
    acc.totalOutstanding += balanceDue

    // Beginning-balance rows carry no genuine settlement timeline.
    if (invoice.is_beginning_balance) continue

    const relatedPayments = invoiceKeys(invoice)
      .flatMap((key) => paymentsByKey.get(key) || [])
      .filter((payment, index, list) => list.findIndex((p) => p.id === payment.id) === index)

    const paymentDates = relatedPayments
      .map((payment) => parseDate(payment.date))
      .filter((date): date is Date => Boolean(date))

    const dueDate = parseDate(invoice.due_date)

    if (isSettled) {
      const settledOn = paymentDates.length > 0
        ? paymentDates.reduce((latest, date) => (date > latest ? date : latest))
        : null
      // No payment record (e.g. settled by credit note) — nothing reliable to measure.
      if (!settledOn) continue

      const days = Math.max(0, daysBetween(issueDate, settledOn))
      acc.settled += 1
      acc.daysSamples.push(days)
      if (total > 0) {
        acc.weightedDaysNumerator += days * total
        acc.weightedDaysDenominator += total
      }
      if (dueDate) {
        const graceDate = new Date(dueDate.getTime() + config.on_time_grace_days * 86_400_000)
        if (settledOn <= graceDate) acc.onTime += 1
      } else {
        acc.onTime += 1
      }
    } else {
      const ageDays = Math.max(0, daysBetween(issueDate, asOf))
      acc.open += 1
      acc.oldestOpenDays = Math.max(acc.oldestOpenDays, ageDays)
      if (dueDate && asOf > new Date(dueDate.getTime() + config.on_time_grace_days * 86_400_000)) {
        acc.overdue += 1
      }
      if (config.include_open_invoices) {
        acc.daysSamples.push(ageDays)
        if (total > 0) {
          acc.weightedDaysNumerator += ageDays * total
          acc.weightedDaysDenominator += total
        }
      }
    }
  }

  const metrics: CustomerPaymentRankMetrics[] = [...accumulators.values()].map((acc) => {
    const hasSamples = acc.daysSamples.length > 0
    const meetsMinimum = acc.settled >= config.min_settled_invoices
    // `min_settled_invoices` exists so one lucky early payment cannot crown a
    // customer a fast payer. It must NOT shelter customers who simply never pay:
    // an open, ageing credit invoice is evidence of slowness in its own right, so
    // open-invoice history qualifies a customer for ranking on that basis alone.
    const hasOpenEvidence = config.include_open_invoices && acc.open > 0
    const rated = config.enabled && hasSamples && (meetsMinimum || hasOpenEvidence)

    const avgDays = hasSamples
      ? Math.round(acc.daysSamples.reduce((sum, d) => sum + d, 0) / acc.daysSamples.length)
      : null
    const weightedAvg = acc.weightedDaysDenominator > 0
      ? Math.round(acc.weightedDaysNumerator / acc.weightedDaysDenominator)
      : avgDays

    const tier = rated ? resolveTier(weightedAvg ?? avgDays, config) : UNRATED_TIER
    const basisAmount = config.external_fee_basis === "outstanding_balance" ? acc.totalOutstanding : acc.totalInvoiced
    const feePercent = rated ? tier.external_fee_percent : 0

    return {
      customer_id: acc.customer_id,
      customer_name: acc.customer_name,
      avg_days_to_pay: avgDays,
      weighted_avg_days_to_pay: weightedAvg,
      settled_invoice_count: acc.settled,
      open_invoice_count: acc.open,
      overdue_invoice_count: acc.overdue,
      on_time_rate: acc.settled > 0 ? acc.onTime / acc.settled : null,
      total_credit_invoiced: acc.totalInvoiced,
      total_outstanding: acc.totalOutstanding,
      oldest_open_days: acc.oldestOpenDays,
      rated,
      tier,
      rank: null,
      external_fee_percent: feePercent,
      external_fee_basis_amount: basisAmount,
      external_fee_amount: Math.round(((basisAmount * feePercent) / 100 + Number.EPSILON) * 100) / 100,
    }
  })

  // Fastest payers first; ties broken by on-time reliability then by volume.
  const rankedOrder = metrics
    .filter((m) => m.rated)
    .sort((a, b) => {
      const aDays = a.weighted_avg_days_to_pay ?? a.avg_days_to_pay ?? Number.MAX_SAFE_INTEGER
      const bDays = b.weighted_avg_days_to_pay ?? b.avg_days_to_pay ?? Number.MAX_SAFE_INTEGER
      if (aDays !== bDays) return aDays - bDays
      const aOnTime = a.on_time_rate ?? 0
      const bOnTime = b.on_time_rate ?? 0
      if (aOnTime !== bOnTime) return bOnTime - aOnTime
      return b.total_credit_invoiced - a.total_credit_invoiced
    })

  rankedOrder.forEach((metric, index) => {
    metric.rank = index + 1
  })

  return metrics
}

export function buildRankingIndex(metrics: CustomerPaymentRankMetrics[]): Map<string, CustomerPaymentRankMetrics> {
  return new Map(metrics.map((metric) => [String(metric.customer_id).toLowerCase(), metric]))
}

export const RANK_TONE_CLASSES: Record<RankTierTone, string> = {
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
  lime: "bg-lime-50 text-lime-700 border-lime-200",
  amber: "bg-amber-50 text-amber-700 border-amber-200",
  orange: "bg-orange-50 text-orange-700 border-orange-200",
  rose: "bg-rose-50 text-rose-700 border-rose-200",
  zinc: "bg-zinc-100 text-zinc-600 border-zinc-200",
}

export const RANK_TONE_OPTIONS: { value: RankTierTone; label: string }[] = [
  { value: "emerald", label: "Emerald (best)" },
  { value: "lime", label: "Lime" },
  { value: "amber", label: "Amber" },
  { value: "orange", label: "Orange" },
  { value: "rose", label: "Rose (worst)" },
  { value: "zinc", label: "Neutral" },
]
