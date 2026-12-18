import { useState, useEffect } from "react"
import { createResource, deleteResource, loadResource, persistResources, updateResource, postInvoiceGLDistribution, postBeginningBalances } from "./apiPersistence"
import { useAuthStore, normalizeRole, registerLogoutHandler } from "./authStore"
import { erpStore, type PurchaseOrder } from "./erpStore"
import { validateJournalVoucher } from "../core/finance/ledgerEngine"
import { sortNewestFirst } from "./utils"
import { COMPANY_CHART_OF_ACCOUNTS, DEFAULT_COMPANY_SETTINGS_COA, type GlAccountMapping, DEFAULT_GL_ACCOUNT_MAPPINGS } from "./companyCOA"
import {
  type TaxRule,
  type TaxSchedule,
  type TaxLineDetail,
  type TaxCalculationResult,
  INITIAL_TAX_RULES,
  INITIAL_TAX_SCHEDULES,
  calculateMultiTax,
  resolveAutoTaxScheduleId,
} from "./taxEngine"

import { resolveCommodityAccounts } from "./commodityAccounts"

export type { TaxRule, TaxSchedule, TaxLineDetail, TaxCalculationResult, GlAccountMapping }
export { calculateMultiTax, resolveAutoTaxScheduleId, DEFAULT_GL_ACCOUNT_MAPPINGS, resolveCommodityAccounts }

export interface FinancialMetrics {
  totalRevenue: number
  totalCogs: number
  totalExpenses: number
  operatingExpenses: number
  grossProfit: number
  grossMargin: number
  netProfit: number
  netMargin: number
  cashPosition: number
  cashDebits: number
  cashCredits: number
  isCashNegative: boolean
}

export function isCogsAccount(account?: { code?: string | null; name?: string | null; peachtree_type?: string | null } | null): boolean {
  if (!account) return false
  if (account.code?.startsWith("5")) return true
  if (/cost of (goods|sales)|cogs/i.test(account.name || "") && !account.code?.startsWith("6") && !account.code?.startsWith("7")) return true
  if (account.peachtree_type === "Cost of Sales" && !account.code?.startsWith("6") && !account.code?.startsWith("7")) return true
  return false
}

export interface AccountItem {
  id: string
  code: string
  name: string
  account_type: "Asset" | "Liability" | "Equity" | "Revenue" | "Expense"
  peachtree_type?: string
  parent_account_id: string | null
  is_active: boolean
  is_group?: boolean
}

export interface JournalEntry {
  id: string
  entry_date: string
  description: string
  source_type:
    | "Beginning Balance"
    | "Sales Invoice"
    | "Sales Issue"
    | "Purchase Invoice"
    | "Payment Voucher"
    | "Payment"
    | "Payroll Run"
    | "Payroll Accrual"
    | "Payroll Payment"
    | "Exchange Revaluation"
    | "Warehouse Transfer"
    | "Manual Adjustment"
    | "Recurring Expense"
    | "Round Off"
    | "Reversal"
    | "Inventory"
    | "Inventory Intake"
    | "Stock Intake"
    | "Quarantine Loss"
  source_id: string | null
  created_by: string
  currency: string
  exchange_rate: number
  is_reversal_of: string | null
  auto_reverse?: boolean
  reversal_date?: string
  reversed_by_id?: string | null
  created_at?: string
  updated_at?: string
}

export interface JournalEntryLine {
  id: string
  journal_entry_id: string
  account_id: string
  account_code?: string
  account_name?: string
  debit_amount: number
  credit_amount: number
  currency: string
  exchange_rate_at_time: number
  warehouse_id: string | null
  party_type?: "Customer" | "Supplier" | "Employee" | "Warehouse" | null
  party_id?: string | null
  party_name?: string | null
  description?: string
  is_cleared?: boolean
  cleared_date?: string | null
}

export interface InvoiceLineItem {
  description: string
  quantity: number
  unit_price: number
  line_total: number
}

export interface InvoiceGLDistributionLine {
  id?: string
  account_id: string
  account_code?: string
  account_name?: string
  debit: number
  credit: number
  description?: string
  party_type?: "Customer" | "Supplier" | "Employee" | null
  party_id?: string | null
  party_name?: string | null
}

export interface InvoiceGLDistribution {
  revenue_lines?: InvoiceGLDistributionLine[]
  cogs_lines?: InvoiceGLDistributionLine[]
  notes?: string
  updated_at?: string
  updated_by?: string
}

export interface Invoice {
  id: string
  invoice_number: string
  invoice_type?: "Sales" | "Purchase"
  party_type?: "Customer" | "Supplier"
  sales_order_id?: string
  sales_issue_id?: string
  purchase_order_id?: string
  fs_no?: string
  voucher_no?: string
  customer_id?: string
  customer_name: string
  supplier_id?: string
  supplier_name?: string
  issue_date: string
  due_date: string
  currency: string
  line_items: InvoiceLineItem[]
  subtotal: number
  tax_amount: number
  tax_rate?: number
  wht_rate?: number
  wht_amount?: number
  net_receivable?: number
  discount_amount?: number
  payment_terms?: string
  notes?: string
  attachments?: any[]
  total: number
  total_amount?: number
  issue_type?: string
  amount_paid: number
  balance_due: number
  settlement_status?: "Unpaid" | "Ongoing" | "Fully Settled"
  status: "Draft" | "Sent" | "Paid" | "Partially Paid" | "Overdue" | "Void" | "Cancelled"
  is_beginning_balance?: boolean
  warehouse_id?: string
  gl_distribution?: InvoiceGLDistribution
}

export interface PartnerBeginningBalanceItem {
  partner_id: string
  partner_name: string
  partner_type: "Customer" | "Supplier"
  invoice_number: string
  invoice_date: string
  due_date: string
  amount: number
  terms?: string
  notes?: string
}

export interface BankReconciliationRecord {
  id: string
  account_id: string
  statement_date: string
  statement_balance: number
  gl_balance: number
  cleared_deposits_count: number
  cleared_deposits_total: number
  cleared_checks_count: number
  cleared_checks_total: number
  service_charges: number
  interest_earned: number
  cleared_balance: number
  unreconciled_difference: number
  reconciled_by: string
  created_at: string
}

export interface PeriodLockStatus {
  is_locked: boolean
  locked_until_date?: string
  locked_by?: string
  reason?: string
}

export interface Payment {
  id: string
  direction: "Received" | "Made"
  linked_invoice_id: string | null
  sales_issue_id?: string | null
  sales_order_id?: string | null
  purchase_order_id?: string | null
  customer_id?: string | null
  customer_name?: string | null
  supplier_id?: string | null
  supplier_name?: string | null
  amount: number
  currency: string
  date: string
  method: string
  bank_account_code?: string
  reference: string
  payment_advice_url?: string
  payment_advice_filename?: string
  installment_no?: number
  warehouse_id?: string | null
  ar_account_code?: string | null
  notes?: string
}

export interface RecurringExpenseSchedule {
  id: string
  expense_type: "Office Rent" | "Warehouse Rent" | "Petty Cash" | "Vehicle Cost" | "Software & SaaS" | "Other"
  amount: number
  currency: string
  frequency: "Monthly" | "Quarterly" | "Annually"
  next_due_date: string
  linked_resource_id: string | null
  cost_center?: string
  auto_generate: boolean
  status: "Active" | "Paused"
}

export interface OneOffExpense {
  id: string
  merchant: string
  category: string
  date: string
  employee: string
  amount: number
  currency: string
  status: "APPROVED" | "PENDING" | "REJECTED"
  cost_center?: string
  gl_account_id?: string
  payment_account_id?: string
  payment_method?: "Cash" | "Bank Transfer" | "Cheque" | "CPO" | "Telebirr"
  receipt_ref?: string
  cheque_no?: string
  apply_vat?: boolean
  tax_amount?: number
  apply_wht?: boolean
  wht_amount?: number
  wht_rate?: number
  net_disbursed?: number
  notes?: string
}

export interface VehicleMaintenance {
  date: string
  description: string
  amount: number
}

export interface Vehicle {
  id: string
  registration_number: string
  type: string
  assigned_warehouse: string
  driver_name: string
  maintenance_cost_history: VehicleMaintenance[]
  status: "Active" | "In Repair" | "Retired"
}

export interface AccountingPeriod {
  id: string
  period_label: string
  start_date: string
  end_date: string
  is_closed: boolean
}

export interface CompanySettings {
  company_name: string
  base_currency: string
  exchange_rates: Record<string, number>
  unrealized_exchange_gain_loss_account_id: string
  payroll_expense_account_id: string
  payroll_payable_account_id: string
  tax_payable_account_id: string
  cash_account_id?: string
  processing_rate_per_quintal?: number
  base_storage_rate_per_quintal_day?: number
  storage_increment_per_month?: number
  max_storage_month_cap?: number
  tin_number?: string
  address?: string
  contact_email?: string
  contact_phone?: string
  fiscal_year_start?: string
  storage_free_days?: number
  default_reorder_level?: number
  prevent_negative_stock?: boolean
  auto_delivery_notes?: boolean
  default_payment_terms?: string
  default_inventory_account_id?: string
  default_revenue_account_id?: string
  default_cogs_account_id?: string
  default_damage_account_id?: string
  default_cash_account_id?: string
  pension_employee_rate?: number
  pension_employer_rate?: number
  pension_expat_exempt?: boolean
  tax_brackets_config?: { min: number; max: number | null; ratePercent: number; deductible: number }[]
  fiscal_lock_date?: string
  fiscal_lock_reason?: string
  kpi_revenue_group_prefix?: string
  kpi_cogs_group_prefix?: string
  kpi_cash_group_code?: string
  kpi_excluded_account_ids?: string[]
  /**
   * Customer credit payment-speed ranking + indicative external fee tiers.
   * Configuration only — the resulting fee is never posted to the ledger.
   * See src/lib/customerCreditRanking.ts
   */
  customer_credit_ranking?: {
    enabled?: boolean
    lookback_months?: number
    min_settled_invoices?: number
    include_open_invoices?: boolean
    on_time_grace_days?: number
    external_fee_basis?: "invoice_total" | "outstanding_balance"
    external_fee_label?: string
    tiers?: {
      id?: string
      label?: string
      max_avg_days?: number | null
      external_fee_percent?: number
      tone?: string
      description?: string
    }[]
  }
}

const emptyCompanySettings: CompanySettings = {
  company_name: "HKC Trading PLC",
  base_currency: "ETB",
  exchange_rates: { USD: 58.50, EUR: 63.20 },
  unrealized_exchange_gain_loss_account_id: "",
  payroll_expense_account_id: DEFAULT_COMPANY_SETTINGS_COA.payroll_expense_account_id,
  payroll_payable_account_id: DEFAULT_COMPANY_SETTINGS_COA.income_tax_payable_account_id,
  tax_payable_account_id: DEFAULT_COMPANY_SETTINGS_COA.tax_payable_account_id,
  processing_rate_per_quintal: 150,
  base_storage_rate_per_quintal_day: 1.25,
  storage_increment_per_month: 0.25,
  max_storage_month_cap: 4,
  tin_number: "0012345678",
  address: "Bole Subcity, Woreda 03, Addis Ababa, Ethiopia",
  contact_email: "info@hkctrading.com",
  contact_phone: "+251 11 662 4580",
  fiscal_year_start: "July",
  storage_free_days: 7,
  default_reorder_level: 50,
  prevent_negative_stock: true,
  auto_delivery_notes: true,
  default_payment_terms: "Net 30 Days",
  default_inventory_account_id: DEFAULT_COMPANY_SETTINGS_COA.inventory_account_id,
  default_revenue_account_id: DEFAULT_COMPANY_SETTINGS_COA.sales_account_id,
  default_cogs_account_id: DEFAULT_COMPANY_SETTINGS_COA.cogs_account_id,
  default_damage_account_id: "6000-22",
  default_cash_account_id: DEFAULT_COMPANY_SETTINGS_COA.cash_account_id,
  pension_employee_rate: 7,
  pension_employer_rate: 11,
  pension_expat_exempt: true,
  customer_credit_ranking: {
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
  },
}

export interface PayrollDeduction {
  type: string
  amount: number
}

export interface PayrollEmployee {
  employee_id: string
  employee_name: string
  gross_pay: number
  deductions: PayrollDeduction[]
  net_pay: number
}

export interface PayrollRun {
  id: string
  period_label: string
  period_start: string
  period_end: string
  status: "Draft" | "Accrued" | "Paid"
  employees: PayrollEmployee[]
  total_gross: number
  total_deductions: number
  total_net: number
  accrual_journal_entry_id: string | null
  payment_journal_entry_id: string | null
}

export interface Revaluation {
  id: string
  revaluation_date: string
  currency: string
  target_account_id: string
  original_balance: number
  current_rate: number
  new_balance_in_base: number
  unrealized_gain_loss: number
  journal_entry_id: string | null
  status: "Draft" | "Posted" | "Cancelled"
}


export interface DepreciationScheduleItem {
  id: string
  depreciation_date: string
  depreciation_amount: number
  journal_entry_id: string | null
  status: "Pending" | "Posted"
}

export interface FixedAsset {
  id: string
  name: string
  category: "Vehicles" | "Machinery" | "IT Hardware" | "Buildings" | "Office Equipment"
  purchaseDate: string
  depreciationStartDate: string
  cost: number
  salvageValue: number
  usefulLifeYears: number
  accumulatedDepreciation: number
  status: "Draft" | "Active" | "Disposed" | "Fully Depreciated"
  depreciation_schedule: DepreciationScheduleItem[]
  asset_account_id: string
  depreciation_expense_account_id: string
  accumulated_depreciation_account_id: string
  location?: string
  serialNumber?: string
}

export function helperGenerateDeprSchedule(
  cost: number,
  salvage: number,
  lifeYears: number,
  startDateStr: string,
  accumulatedDepreciation: number
): DepreciationScheduleItem[] {
  const schedule: DepreciationScheduleItem[] = []
  const totalMonths = lifeYears * 12
  const deprPerMonth = Math.round(((cost - salvage) / totalMonths) * 100) / 100
  let currentDate = new Date(startDateStr)
  if (isNaN(currentDate.getTime())) {
    currentDate = new Date()
  }
  
  const postedCount = deprPerMonth > 0 ? Math.round(accumulatedDepreciation / deprPerMonth) : 0
  
  for (let i = 1; i <= totalMonths; i++) {
    const dateStr = currentDate.toISOString().split("T")[0]
    schedule.push({
      id: `DEP-SCH-${i}`,
      depreciation_date: dateStr,
      depreciation_amount: deprPerMonth,
      journal_entry_id: i <= postedCount ? "JE-SYSTEM-PREV" : null,
      status: i <= postedCount ? "Posted" : "Pending",
    })
    // Increment month safely
    currentDate.setMonth(currentDate.getMonth() + 1)
  }
  return schedule
}

export const INITIAL_EXPENSES: OneOffExpense[] = [
  {
    id: "EXP-2026-001",
    merchant: "Mega Printing & Stationery Enterprise",
    employee: "Finance Officer",
    category: "Stationery",
    cost_center: "CC-100 Corporate HQ",
    gl_account_id: "8000-07",
    payment_account_id: "1000-01-01",
    payment_method: "Cash",
    receipt_ref: "PV-2026-081",
    date: "2026-09-01",
    amount: 4500,
    currency: "ETB",
    status: "APPROVED",
    apply_vat: true,
    tax_amount: 675,
    apply_wht: true,
    wht_amount: 90,
    wht_rate: 0.02,
    net_disbursed: 5085,
    notes: "Office printing paper, voucher booklets and ledger registers.",
  },
  {
    id: "EXP-2026-002",
    merchant: "Ethio Telecom",
    employee: "Finance Officer",
    category: "Utilities & Comm",
    cost_center: "CC-100 Corporate HQ",
    gl_account_id: "8000-09",
    payment_account_id: "1000-02-26",
    payment_method: "Bank Transfer",
    receipt_ref: "CBE-TRF-90412",
    date: "2026-09-02",
    amount: 12800,
    currency: "ETB",
    status: "APPROVED",
    apply_vat: true,
    tax_amount: 1920,
    apply_wht: false,
    wht_amount: 0,
    wht_rate: 0,
    net_disbursed: 14720,
    notes: "HQ leased-line fiber internet and telephone communications.",
  },
  {
    id: "EXP-2026-003",
    merchant: "Getachew Transport Services",
    employee: "Operations Team",
    category: "Transportation",
    cost_center: "CC-200 Warehouse Logistics",
    gl_account_id: "6000-08",
    payment_account_id: "1000-01-01",
    payment_method: "Cash",
    receipt_ref: "PV-2026-094",
    date: "2026-09-03",
    amount: 8000,
    currency: "ETB",
    status: "PENDING",
    apply_vat: false,
    tax_amount: 0,
    apply_wht: true,
    wht_amount: 160,
    wht_rate: 0.02,
    net_disbursed: 7840,
    notes: "Inter-store coffee bag transfer logistics.",
  },
  {
    id: "EXP-2026-004",
    merchant: "Bole Tower Landlord Association",
    employee: "Finance Officer",
    category: "Office Rent",
    cost_center: "CC-100 Corporate HQ",
    gl_account_id: "8000-08",
    payment_account_id: "1000-02-13",
    payment_method: "Bank Transfer",
    receipt_ref: "AIB-CHK-4109",
    date: "2026-09-04",
    amount: 75000,
    currency: "ETB",
    status: "PENDING",
    apply_vat: true,
    tax_amount: 11250,
    apply_wht: true,
    wht_amount: 1500,
    wht_rate: 0.02,
    net_disbursed: 84750,
    notes: "Monthly headquarters office lease rental.",
  },
  {
    id: "EXP-2026-005",
    merchant: "Addis Loading & Unloading Association",
    employee: "Warehouse Supervisor",
    category: "Handling & Freight",
    cost_center: "CC-200 Warehouse Logistics",
    gl_account_id: "6000-10",
    payment_account_id: "1000-01-01",
    payment_method: "Cash",
    receipt_ref: "PV-2026-102",
    date: "2026-09-04",
    amount: 3200,
    currency: "ETB",
    status: "APPROVED",
    apply_vat: false,
    tax_amount: 0,
    apply_wht: false,
    wht_amount: 0,
    wht_rate: 0,
    net_disbursed: 3200,
    notes: "Casual day-labor loading and unloading at warehouse gate.",
  },
]

// Finance starts empty and is hydrated exclusively from the Finance API.
class FinanceStore {
  private accounts: AccountItem[] = []
  private entries: JournalEntry[] = []
  private lines: JournalEntryLine[] = []
  private invoices: Invoice[] = []
  private payments: Payment[] = []
  private recurringSchedules: RecurringExpenseSchedule[] = []
  private expenses: OneOffExpense[] = []
  private vehicles: Vehicle[] = []
  private periods: AccountingPeriod[] = []
  private companySettings: CompanySettings = emptyCompanySettings
  private payrollRuns: PayrollRun[] = []
  private revaluations: Revaluation[] = []
  private fixedAssets: FixedAsset[] = []
  private taxRules: TaxRule[] = []
  private taxSchedules: TaxSchedule[] = []
  private bankReconciliations: BankReconciliationRecord[] = []
  private glMappings: GlAccountMapping[] = [...DEFAULT_GL_ACCOUNT_MAPPINGS]

  private listeners = new Set<() => void>()
  private _isLoading = false
  private _loadError: string | null = null
  private _isLoaded = false
  private _loadInProgress = false
  private _persistDebounceTimer: any = null

  constructor() {
    // Eager constructor load removed to prevent firing 19+ requests on import/startup
  }

  public isLoaded(): boolean {
    return this._isLoaded
  }

  private clearFinanceState() {
    this.accounts = []
    this.entries = []
    this.lines = []
    this.invoices = []
    this.payments = []
    this.recurringSchedules = []
    this.expenses = []
    this.vehicles = []
    this.periods = []
    this.companySettings = emptyCompanySettings
    this.payrollRuns = []
    this.revaluations = []
    this.fixedAssets = []
    this.taxRules = []
    this.taxSchedules = []
    this.bankReconciliations = []
  }

  public async loadFromApi(force = false) {
    const user = useAuthStore.getState().user
    const rawRoles = user?.roles || ((user as any)?.role ? [(user as any).role] : [])
    const roles = rawRoles.map(normalizeRole)
    const isFullFinance = roles.some((r) => ["finance", "superadmin"].includes(r))
    const isOperationalFinance = roles.some((r) => ["sales", "hkc_docs", "inventory"].includes(r))
    const isAuthorized = isFullFinance || isOperationalFinance

    if (!useAuthStore.getState().token || !isAuthorized) {
      this._isLoading = false
      this._loadInProgress = false
      return
    }

    if (this._isLoaded && !force) return
    if (this._loadInProgress) return

    this._loadInProgress = true
    if (!this._isLoaded || force) {
      this._isLoading = true
      this._loadError = null
      this.listeners.forEach((l) => l())
    }
    try {
      const [
        accounts,
        entries,
        lines,
        invoices,
        payments,
        recurringSchedules,
        expenses,
        vehicles,
        companySettingsRows,
        taxRules,
        mappingsRows,
      ] = await Promise.all([
        loadResource<AccountItem>("chart_of_accounts").catch(() => []),
        isFullFinance ? loadResource<JournalEntry>("journal_entries").catch(() => []) : Promise.resolve([]),
        isFullFinance ? loadResource<JournalEntryLine>("journal_entry_lines").catch(() => []) : Promise.resolve([]),
        loadResource<Invoice>("invoices").catch(() => []),
        loadResource<Payment>("payments").catch(() => []),
        Promise.resolve([]),
        isFullFinance ? loadResource<OneOffExpense>("expenses").catch(() => []) : Promise.resolve([]),
        Promise.resolve([]),
        loadResource<CompanySettings & { id?: string }>("company_settings").catch(() => []),
        loadResource<TaxRule>("tax_rules").catch(() => []),
        loadResource<GlAccountMapping>("gl_account_mappings").catch(() => []),
      ])

      if (!Array.isArray(accounts) || accounts.length === 0) {
        this.accounts = COMPANY_CHART_OF_ACCOUNTS
      } else {
        this.accounts = accounts
      }

      this.entries = sortNewestFirst(entries.map((e: any) => ({
        ...e,
        entry_number: e.entry_number || e.id,
        posting_status: e.posting_status || "POSTED",
        source_type: e.source_type || "MANUAL",
        currency: e.currency || "ETB",
      })))
      this.lines = lines.map((l: any) => ({
        ...l,
        debit_amount: Number(l.debit_amount ?? l.debit ?? 0),
        credit_amount: Number(l.credit_amount ?? l.credit ?? 0),
        currency: l.currency || "ETB",
        exchange_rate_at_time: Number(l.exchange_rate_at_time || 1.0),
        is_cleared: Boolean(l.is_cleared),
        cleared_date: l.cleared_date || (l.is_cleared ? new Date().toISOString().slice(0, 10) : null),
      }))
      this.invoices = sortNewestFirst(invoices.map((inv: any) => {
        const rawItems = Array.isArray(inv.line_items) ? inv.line_items : []
        const line_items: InvoiceLineItem[] = rawItems.map((li: any) => {
          const qty = Number(li.quantity || li.qty || 1)
          const up = Number(li.unit_price ?? li.price ?? 0)
          const tot = Number(li.line_total ?? li.total ?? (qty * up))
          return {
            description: li.description || li.name || "Item",
            quantity: qty,
            unit_price: up,
            line_total: tot,
          }
        })
        const totalVal = Number(inv.total ?? inv.total_amount ?? inv.amount ?? (line_items.length > 0 ? line_items.reduce((s, i) => s + i.line_total, 0) : 0))
        const subtotalVal = Number(inv.subtotal ?? (line_items.length > 0 ? line_items.reduce((s, i) => s + i.line_total, 0) : totalVal))
        const whtAmount = Number(inv.wht_amount || 0)
        const netReceivable = Number(inv.net_receivable ?? Math.max(0, totalVal - whtAmount))
        const amountPaid = Number(inv.amount_paid || 0)
        const balanceDue = Number(inv.balance_due !== undefined && inv.balance_due !== null ? inv.balance_due : Math.max(0, netReceivable - amountPaid))
        const isPaid = (inv.status || "").toLowerCase() === "paid" || (netReceivable > 0 && balanceDue <= 0)
        return {
          ...inv,
          customer_name: inv.customer_name || inv.customer || "Customer",
          line_items: line_items.length > 0 ? line_items : [{ description: `Invoice ${inv.invoice_number || inv.id}`, quantity: 1, unit_price: totalVal, line_total: totalVal }],
          subtotal: subtotalVal,
          wht_rate: Number(inv.wht_rate || 0),
          wht_amount: whtAmount,
          net_receivable: netReceivable,
          total: totalVal,
          total_amount: totalVal,
          amount_paid: amountPaid,
          balance_due: balanceDue,
          status: isPaid ? "Paid" : (amountPaid > 0 ? "Partially Paid" : (inv.status || "Sent")),
          settlement_status: isPaid ? "Fully Settled" : (amountPaid > 0 ? "Ongoing" : "Unpaid"),
        }
      }))
      this.payments = sortNewestFirst(payments)
      this.recurringSchedules = sortNewestFirst(recurringSchedules)
      this.expenses = Array.isArray(expenses)
        ? sortNewestFirst(
            expenses.map((exp: any) => ({
              ...exp,
              amount: Number(exp.amount ?? 0),
              tax_amount: Number(exp.tax_amount ?? 0),
              wht_amount: Number(exp.wht_amount ?? 0),
              net_disbursed: Number(exp.net_disbursed ?? exp.amount ?? 0),
              status: exp.status || "PENDING",
            }))
          )
        : []
      this.vehicles = sortNewestFirst(vehicles)
      const { id: _settingsId, ...companySettings } = companySettingsRows[0] || { id: "default", ...emptyCompanySettings }
      this.companySettings = companySettings as CompanySettings
      if (Array.isArray(taxRules) && taxRules.length > 0) {
        // Filter out any legacy obsolete tax IDs (TAX-001, TAX-002, TAX-003)
        const validTaxRules = taxRules.filter((t: any) => !["TAX-001", "TAX-002", "TAX-003"].includes(t.id))
        this.taxRules = sortNewestFirst(validTaxRules.map((t: any) => ({
          ...t,
          id: t.id,
          name: t.name || "Tax Rule",
          ratePercent: Number(t.ratePercent ?? t.rate_percent ?? t.rate ?? 0),
          type: t.type || "VAT/GST",
          accountCode: t.accountCode ?? t.gl_account_code ?? "2000-05",
          isInclusive: Boolean(t.isInclusive ?? t.is_inclusive ?? false),
          isDeduction: Boolean(t.isDeduction ?? t.is_deduction ?? false),
          appliesTo: t.appliesTo || t.applies_to || "BOTH",
          description: t.description || "",
          is_active: t.is_active !== false,
        })))
      } else {
        this.taxRules = INITIAL_TAX_RULES
      }

      this.taxSchedules = INITIAL_TAX_SCHEDULES

      if (Array.isArray(mappingsRows) && mappingsRows.length > 0) {
        this.glMappings = mappingsRows.map((m: any) => ({
          id: m.id,
          label: m.label || m.id,
          category: m.category || "General",
          account_id: m.account_id || m.accountId || "",
          account_code: m.account_code || m.accountCode || "",
          account_name: m.account_name || m.accountName || "",
          normal_posting: (m.normal_posting || m.normalPosting || "Debit") as "Debit" | "Credit",
          is_system_default: Boolean(m.is_system_default ?? m.isSystemDefault),
          description: m.description || "",
          multi_accounts: Array.isArray(m.multi_accounts || m.multiAccounts)
            ? (m.multi_accounts || m.multiAccounts)
            : typeof (m.multi_accounts || m.multiAccounts) === "string"
            ? JSON.parse(m.multi_accounts || m.multiAccounts || "[]")
            : undefined,
          updated_by: m.updated_by || m.updatedBy || "System Initializer",
          created_at: m.created_at || m.createdAt,
          updated_at: m.updated_at || m.updatedAt,
        }))
        this.glMappings = this.glMappings.filter((m) => {
          if (m.id === "kpi_stat_net_operating_income") return false
          if (m.category === "Purchase" && (m.id.startsWith("purchase_export_") || m.id === "purchase_pharma_stock")) {
            return false
          }
          return true
        }).map((m) => {
          if (m.id === "ap_trade_payable" || m.id === "po_grni_clearing" || m.id === "ap_advance_prepayment") {
            return { ...m, category: "Payables & Clearing" }
          }
          if (m.id === "supplier_payment_bank") {
            return { ...m, category: "Cash & Bank Accounts" }
          }
          return m
        })

        const loadedIds = new Set(this.glMappings.map((m) => m.id))
        const missingDefaults = DEFAULT_GL_ACCOUNT_MAPPINGS.filter((d) => !loadedIds.has(d.id))
        if (missingDefaults.length > 0) {
          this.glMappings = [...this.glMappings, ...missingDefaults]
        }
      } else {
        this.glMappings = [...DEFAULT_GL_ACCOUNT_MAPPINGS]
      }
      this.glMappings = this.glMappings.filter((m) => {
        if (m.id === "kpi_stat_net_operating_income") return false
        if (m.category === "Purchase" && (m.id.startsWith("purchase_export_") || m.id === "purchase_pharma_stock")) {
          return false
        }
        return true
      }).map((m) => {
        if (m.id === "ap_trade_payable" || m.id === "po_grni_clearing" || m.id === "ap_advance_prepayment") {
          return { ...m, category: "Payables & Clearing" }
        }
        if (m.id === "supplier_payment_bank") {
          return { ...m, category: "Cash & Bank Accounts" }
        }
        return m
      })

      // Trigger cross-module live finance sync
      await this.syncCrossModule()

      this._isLoaded = true
      this._loadError = null
    } catch (error) {
      console.error("Failed to load finance data from Database.", error)
      this.clearFinanceState()
      const msg = error instanceof Error ? error.message : "Could not connect to the server. Finance data is unavailable."
      if (/token|expired|jwt/i.test(msg)) {
        this._loadError = null
      } else {
        this._loadError = msg
      }
      this._isLoaded = true
    } finally {
      this._isLoading = false
      this._loadInProgress = false
      this.notify(false)
    }
  }

  /**
   * Cross-Module Live Finance Sync Engine
   */
  public async syncCrossModule(customSalesIssues?: any[], customPurchaseOrders?: any[]) {
    try {
      const [fetchedSI, fetchedSO, fetchedPO, fetchedPR, fetchedCust, fetchedPS] = await Promise.all([
        loadResource<any>("sales_issues").catch(() => []),
        loadResource<any>("sales_orders").catch(() => []),
        loadResource<any>("purchase_orders").catch(() => []),
        loadResource<any>("payroll_records").catch(() => []),
        loadResource<any>("customers").catch(() => []),
        loadResource<any>("processing_services").catch(() => []),
      ])

      const salesIssues = customSalesIssues || fetchedSI
      const purchaseOrders = customPurchaseOrders || fetchedPO
      const payrollRecords = fetchedPR

      const custMap = new Map((fetchedCust || []).map((c: any) => [c.id, (c.payload ? c.payload.name : c.name) || c.id]))
      const soMap = new Map((fetchedSO || []).map((so: any) => [so.id, so.payload ? { ...so.payload, ...so } : so]))

      let hasNewSync = false

          // A. Sync Sales Issues → Sales Revenue & COGS GL Entries and Invoices
          salesIssues.forEach((si: any) => {
            const rawItems = Array.isArray(si.items) && si.items.length > 0 ? si.items : []
            const lineItems: InvoiceLineItem[] = rawItems.length > 0
              ? rawItems.map((i: any) => {
                  const qty = Number(i.quantity || i.qty || 1)
                  const unitPrice = Number(i.unit_price ?? i.price ?? 0)
                  const lineTotal = Number(i.amount || (qty * unitPrice))
                  return {
                    description: i.item_name || i.name || "Issued Item",
                    quantity: qty,
                    unit_price: unitPrice,
                    line_total: lineTotal,
                  }
                })
              : [{ description: `Sales Issue ${si.fs_no || si.id}`, quantity: 1, unit_price: Number(si.total_amount || 0), line_total: Number(si.total_amount || 0) }]

            const targetSoId = si.sales_order_id || (si.reference_no && String(si.reference_no).startsWith("SO-") ? si.reference_no : undefined)
            const matchedOrder = targetSoId ? soMap.get(targetSoId) : (si.reference_no ? soMap.get(si.reference_no) : undefined)
            const matchedCustName = custMap.get(si.customer_id) || matchedOrder?.customer || (si.customer_name && si.customer_name !== "Customer" ? si.customer_name : null) || si.customer || "Customer"

            const subtotal = Number(si.subtotal_amount || si.subtotal || lineItems.reduce((sum, item) => sum + item.line_total, 0))
            const taxRate = Number(si.vat_rate !== undefined ? si.vat_rate : (si.tax_rate !== undefined ? si.tax_rate : (si.vat_amount && subtotal > 0 ? Math.round((Number(si.vat_amount) / subtotal) * 100) : 0)))
            const vatAmount = Number(si.tax_amount !== undefined ? si.tax_amount : (si.vat_amount !== undefined ? si.vat_amount : (taxRate > 0 ? Math.round(subtotal * (taxRate / 100)) : 0)))
            const discountAmount = Number(si.discount_amount || 0)
            const whtAmount = Number(si.wht_amount || 0)
            const invoiceTotal = Number(si.total_amount || (subtotal + vatAmount - discountAmount))
            const netReceivableDue = Math.max(0, invoiceTotal - whtAmount)

            const isCredit = (si.payment_type || si.paymentType || si.payment_method || si.paymentMethod || "").toString().toLowerCase().includes("credit")
            const isCash = !isCredit
            const isPosted = (si.status || "").toLowerCase() === "posted"

            // ── GL journal entries (only for posted records with valid total) ──
            if (isPosted && invoiceTotal > 0) {
              const saleJeId = `JE-SALE-${si.fs_no || si.id}`
              const cogsJeId = `JE-COGS-${si.fs_no || si.id}`

              let rawAccEntries = si.account_entries || si.accountEntries
              if (typeof rawAccEntries === "string") {
                try { rawAccEntries = JSON.parse(rawAccEntries) } catch { rawAccEntries = null }
              }

              const customRevList: any[] = Array.isArray(rawAccEntries?.revenue_lines) && rawAccEntries.revenue_lines.length > 0
                ? rawAccEntries.revenue_lines
                : (Array.isArray(rawAccEntries?.debit_lines) || Array.isArray(rawAccEntries?.credit_lines))
                  ? [
                      ...(rawAccEntries?.debit_lines || []).map((l: any) => ({ ...l, debit: Number(l.amount || l.debit || 0), credit: 0 })),
                      ...(rawAccEntries?.credit_lines || []).map((l: any) => ({ ...l, debit: 0, credit: Number(l.amount || l.credit || 0) })),
                    ]
                  : []

              const customCogsList: any[] = Array.isArray(rawAccEntries?.cogs_lines) && rawAccEntries.cogs_lines.length > 0
                ? rawAccEntries.cogs_lines
                : (Array.isArray(rawAccEntries?.cogs_debit_lines) || Array.isArray(rawAccEntries?.cogs_credit_lines))
                  ? [
                      ...(rawAccEntries?.cogs_debit_lines || []).map((l: any) => ({ ...l, debit: Number(l.amount || l.debit || 0), credit: 0 })),
                      ...(rawAccEntries?.cogs_credit_lines || []).map((l: any) => ({ ...l, debit: 0, credit: Number(l.amount || l.credit || 0) })),
                    ]
                  : []

              const hasCustomRev = customRevList.length > 0
              const hasCustomCogs = customCogsList.length > 0

              // Sale Revenue entry
              const hasSaleEntry = this.entries.some((e) => e.id === saleJeId)
              const hasSaleLines = this.lines.some((l) => l.journal_entry_id === saleJeId)

              if (!hasSaleEntry || !hasSaleLines) {
                this.entries = this.entries.filter((e) => e.id !== saleJeId)
                this.lines = this.lines.filter((l) => l.journal_entry_id !== saleJeId)

                this.entries.push({
                  id: saleJeId,
                  entry_date: si.sale_date || new Date().toISOString().split("T")[0],
                  source_type: "Sales Invoice",
                  source_id: si.id,
                  created_by: "System Synced",
                  currency: "ETB",
                  exchange_rate: 1.0,
                  description: `Sales Issue ${si.fs_no || si.id} — ${si.customer_name || "Customer"}${whtAmount > 0 ? " (WHT applied)" : ""}`,
                  is_reversal_of: null,
                })

                const newSaleLines: JournalEntryLine[] = []
                let lineIdx = 1

                if (hasCustomRev) {
                  for (const cl of customRevList) {
                    const acc = this.accounts.find((a) => a.id === cl.accountId || a.id === cl.account_id || a.code === cl.accountCode || a.code === cl.account_code)
                    const d = Number(cl.debit || cl.debit_amount || (cl.amount && cl.id?.startsWith("dr-") ? cl.amount : 0))
                    const c = Number(cl.credit || cl.credit_amount || (cl.amount && cl.id?.startsWith("cr-") ? cl.amount : 0))
                    if (d <= 0 && c <= 0) continue
                    newSaleLines.push({
                      id: `${saleJeId}-${lineIdx++}`,
                      journal_entry_id: saleJeId,
                      account_id: acc?.id || cl.accountId || cl.account_id || cl.accountCode || cl.account_code,
                      debit_amount: d,
                      credit_amount: c,
                      currency: "ETB",
                      exchange_rate_at_time: 1.0,
                      warehouse_id: si.warehouse_id || null,
                      party_type: "Customer",
                      party_id: si.customer_id || null,
                      party_name: si.customer_name || null,
                    })
                  }
                } else {
                  const isExport =
                    String(si.warehouse_id || "").toUpperCase().startsWith("WH1") ||
                    String(si.warehouse_id || "").toUpperCase().includes("EXP") ||
                    String(si.warehouse_id || "").toUpperCase().includes("PROCESSING")

                  const debitAcc = isCredit
                    ? this.getMappedAccount(isExport ? "sales_credit_ar_export" : "sales_credit_ar", isExport ? "1300-01" : "1300-03", { warehouseId: si.warehouse_id })
                    : this.getMappedAccount("sales_cash_clearing", "1000-02-26", { warehouseId: si.warehouse_id })
                  const revenueAcc = this.getMappedAccount(
                    isExport ? "sales_revenue_export" : "sales_revenue_domestic",
                    isExport ? "4000-02-01" : "4000-01-01"
                  )
                  const vatAcc = this.getMappedAccount("sales_vat_output", "2000-05")
                  const whtAssetAcc = this.getMappedAccount("sales_wht_withheld", "1320-06-01")

                  if (debitAcc && revenueAcc) {
                    // 1. Debit Net Receivable or Cash
                    newSaleLines.push({
                      id: `${saleJeId}-${lineIdx++}`,
                      journal_entry_id: saleJeId,
                      account_id: debitAcc.id,
                      debit_amount: netReceivableDue,
                      credit_amount: 0,
                      currency: "ETB",
                      exchange_rate_at_time: 1.0,
                      warehouse_id: si.warehouse_id || null,
                      party_type: "Customer",
                      party_id: si.customer_id || null,
                      party_name: si.customer_name || null,
                    })

                    // 2. Debit Withholding Tax Asset (if client withheld tax)
                    if (whtAmount > 0 && whtAssetAcc) {
                      newSaleLines.push({
                        id: `${saleJeId}-${lineIdx++}`,
                        journal_entry_id: saleJeId,
                        account_id: whtAssetAcc.id,
                        debit_amount: whtAmount,
                        credit_amount: 0,
                        currency: "ETB",
                        exchange_rate_at_time: 1.0,
                        warehouse_id: si.warehouse_id || null,
                        party_type: "Customer",
                        party_id: si.customer_id || null,
                        party_name: si.customer_name || null,
                      })
                    }

                    // 3. Credit Base Sales Revenue (Subtotal net of discount)
                    const baseRevenue = Math.max(0, subtotal - discountAmount)
                    newSaleLines.push({
                      id: `${saleJeId}-${lineIdx++}`,
                      journal_entry_id: saleJeId,
                      account_id: revenueAcc.id,
                      debit_amount: 0,
                      credit_amount: baseRevenue,
                      currency: "ETB",
                      exchange_rate_at_time: 1.0,
                      warehouse_id: si.warehouse_id || null,
                      party_type: "Customer",
                      party_id: si.customer_id || null,
                      party_name: si.customer_name || null,
                    })

                    // 4. Credit Output VAT Payable (if VAT charged)
                    if (vatAmount > 0 && vatAcc) {
                      newSaleLines.push({
                        id: `${saleJeId}-${lineIdx++}`,
                        journal_entry_id: saleJeId,
                        account_id: vatAcc.id,
                        debit_amount: 0,
                        credit_amount: vatAmount,
                        currency: "ETB",
                        exchange_rate_at_time: 1.0,
                        warehouse_id: si.warehouse_id || null,
                        party_type: "Customer",
                        party_id: si.customer_id || null,
                        party_name: si.customer_name || null,
                      })
                    }
                  }
                }

                if (newSaleLines.length > 0) {
                  this.lines.push(...newSaleLines)
                  hasNewSync = true
                }
              }

              // COGS entry
              const hasCogsEntry = this.entries.some((e) => e.id === cogsJeId)
              const hasCogsLines = this.lines.some((l) => l.journal_entry_id === cogsJeId)

              if (!hasCogsEntry || !hasCogsLines) {
                this.entries = this.entries.filter((e) => e.id !== cogsJeId)
                this.lines = this.lines.filter((l) => l.journal_entry_id !== cogsJeId)

                this.entries.push({
                  id: cogsJeId,
                  entry_date: si.sale_date || new Date().toISOString().split("T")[0],
                  source_type: "Sales Invoice",
                  source_id: si.id,
                  created_by: "System Synced",
                  currency: "ETB",
                  exchange_rate: 1.0,
                  description: `COGS — Sales Issue ${si.fs_no || si.id}`,
                  is_reversal_of: null,
                })

                const newCogsLines: JournalEntryLine[] = []
                let cogsLineIdx = 1

                if (hasCustomCogs) {
                  for (const cl of customCogsList) {
                    const acc = this.accounts.find((a) => a.id === cl.accountId || a.id === cl.account_id || a.code === cl.accountCode || a.code === cl.account_code)
                    const d = Number(cl.debit || cl.debit_amount || (cl.amount && cl.id?.startsWith("dr-") ? cl.amount : 0))
                    const c = Number(cl.credit || cl.credit_amount || (cl.amount && cl.id?.startsWith("cr-") ? cl.amount : 0))
                    if (d <= 0 && c <= 0) continue
                    newCogsLines.push({
                      id: `${cogsJeId}-${cogsLineIdx++}`,
                      journal_entry_id: cogsJeId,
                      account_id: acc?.id || cl.accountId || cl.account_id || cl.accountCode || cl.account_code,
                      debit_amount: d,
                      credit_amount: c,
                      currency: "ETB",
                      exchange_rate_at_time: 1.0,
                      warehouse_id: si.warehouse_id || null,
                    })
                  }
                } else {
                  const debitAcc = this.getMappedAccount("cogs_stock_fulfillment", "5000-01")
                  const creditAcc = this.getMappedAccount("inventory_stock_in_hand", "1410-01")
                  const estimatedCost = Math.round(subtotal * 0.7)

                  if (debitAcc && creditAcc) {
                    newCogsLines.push(
                      { id: `${cogsJeId}-1`, journal_entry_id: cogsJeId, account_id: debitAcc.id, debit_amount: estimatedCost, credit_amount: 0, currency: "ETB", exchange_rate_at_time: 1.0, warehouse_id: si.warehouse_id || null },
                      { id: `${cogsJeId}-2`, journal_entry_id: cogsJeId, account_id: creditAcc.id, debit_amount: 0, credit_amount: estimatedCost, currency: "ETB", exchange_rate_at_time: 1.0, warehouse_id: si.warehouse_id || null }
                    )
                  }
                }

                if (newCogsLines.length > 0) {
                  this.lines.push(...newCogsLines)
                  hasNewSync = true
                }
              }
            }

            // ── Invoices record sync ──
            const invId = `INV-SI-${si.id}`
            const linkedSoId = si.sales_order_id || (si.reference_no && String(si.reference_no).startsWith("SO-") ? si.reference_no : undefined)
            const isMatchingInvoice = (inv: Invoice) => {
              if (inv.id === invId || inv.sales_issue_id === si.id || inv.id === si.id) return true
              if (si.fs_no && (inv.fs_no === si.fs_no || inv.invoice_number === `INV-${si.fs_no}`)) return true
              if (linkedSoId && (inv.sales_order_id === linkedSoId || inv.id === `INV-SO-${linkedSoId}`)) return true
              if (si.reference_no && (inv.invoice_number === si.reference_no || inv.id === `INV-PS-${si.reference_no}` || inv.sales_order_id === si.reference_no)) return true
              return false
            }

            const existingInvIdx = this.invoices.findIndex(isMatchingInvoice)

            const paymentsForThisIssue = this.getPaymentsForSalesIssue(si.id, si.fs_no)
            const received = paymentsForThisIssue.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
            const actualAmountPaid = isCash ? netReceivableDue : Math.round(Math.max(0, received) * 100) / 100
            const actualBalanceDue = isCash ? 0 : Math.round(Math.max(0, netReceivableDue - actualAmountPaid) * 100) / 100
            const isFullyPaid = netReceivableDue > 0 && actualBalanceDue === 0 && (isCash || actualAmountPaid > 0)
            const actualStatus: Invoice["status"] = isFullyPaid ? "Paid" : (actualAmountPaid > 0 ? "Partially Paid" : "Sent")
            const actualSettlement: Invoice["settlement_status"] = isFullyPaid ? "Fully Settled" : (actualAmountPaid > 0 ? "Ongoing" : "Unpaid")

            let rawAccEntries = si.account_entries || si.accountEntries
            if (typeof rawAccEntries === "string") {
              try { rawAccEntries = JSON.parse(rawAccEntries) } catch { rawAccEntries = null }
            }
            let siGlDist: any = undefined
            if (rawAccEntries) {
              if (Array.isArray(rawAccEntries.revenue_lines) || Array.isArray(rawAccEntries.cogs_lines)) {
                siGlDist = {
                  revenue_lines: rawAccEntries.revenue_lines || [],
                  cogs_lines: rawAccEntries.cogs_lines || [],
                }
              } else if (Array.isArray(rawAccEntries.debit_lines) || Array.isArray(rawAccEntries.credit_lines)) {
                siGlDist = {
                  revenue_lines: [
                    ...(rawAccEntries.debit_lines || []).map((l: any) => ({ ...l, debit: Number(l.amount || l.debit || 0), credit: 0 })),
                    ...(rawAccEntries.credit_lines || []).map((l: any) => ({ ...l, debit: 0, credit: Number(l.amount || l.credit || 0) })),
                  ],
                  cogs_lines: [],
                }
              } else if (Array.isArray(rawAccEntries)) {
                siGlDist = {
                  revenue_lines: rawAccEntries.filter((r: any) => !r.is_cogs && r.category !== "cogs"),
                  cogs_lines: rawAccEntries.filter((r: any) => r.is_cogs || r.category === "cogs"),
                }
              }
            }

            const isProcessingServiceIssue = si.warehouse_id === "EXP-WH Processing" || (si.items || []).some((i: any) => (i.item_id || "").includes("SRV-") || (i.item_name || "").toLowerCase().includes("processing"))

            const mappedInvoice: Invoice = {
              id: invId,
              invoice_number: `INV-${si.fs_no || si.reference_no || si.id}`,
              customer_name: matchedCustName,
              issue_date: si.sale_date || new Date().toISOString().split("T")[0],
              due_date: si.sale_date || new Date().toISOString().split("T")[0],
              currency: "ETB",
              warehouse_id: si.warehouse_id,
              issue_type: isProcessingServiceIssue ? "PROCESSING_SERVICE" : "GOODS",
              line_items: lineItems,
              subtotal: subtotal,
              tax_amount: vatAmount,
              tax_rate: taxRate,
              wht_rate: Number(si.wht_rate || 0),
              wht_amount: whtAmount,
              net_receivable: netReceivableDue,
              discount_amount: discountAmount,
              payment_terms: isCash ? "Cash" : "Credit (Net 30)",
              total: invoiceTotal,
              total_amount: invoiceTotal,
              amount_paid: actualAmountPaid,
              balance_due: actualBalanceDue,
              status: actualStatus,
              settlement_status: actualSettlement,
              sales_issue_id: si.id,
              sales_order_id: linkedSoId || (isProcessingServiceIssue ? si.reference_no : undefined),
              fs_no: si.fs_no,
              gl_distribution: siGlDist,
            }

            if (existingInvIdx >= 0) {
              const current = this.invoices[existingInvIdx]
              const merged: Invoice = {
                ...current,
                ...mappedInvoice,
                id: invId,
                invoice_number: `INV-${si.fs_no || si.reference_no || si.id}`,
                warehouse_id: si.warehouse_id || current.warehouse_id,
                issue_type: isProcessingServiceIssue ? "PROCESSING_SERVICE" : (current.issue_type || "GOODS"),
                subtotal: mappedInvoice.subtotal,
                tax_amount: mappedInvoice.tax_amount,
                tax_rate: mappedInvoice.tax_rate,
                discount_amount: mappedInvoice.discount_amount,
                total: mappedInvoice.total,
                total_amount: mappedInvoice.total_amount,
                amount_paid: actualAmountPaid,
                balance_due: actualBalanceDue,
                status: actualStatus,
                settlement_status: actualSettlement,
                payment_terms: mappedInvoice.payment_terms,
                sales_issue_id: si.id,
                sales_order_id: linkedSoId || current.sales_order_id,
                fs_no: si.fs_no,
                gl_distribution: siGlDist || current.gl_distribution,
              }
              // Update in place and remove any remaining stale duplicates for this issue
              this.invoices = this.invoices.filter((inv, idx) => idx === existingInvIdx || !isMatchingInvoice(inv))
              const updatedIdx = this.invoices.findIndex((inv) => inv.id === merged.id)
              if (updatedIdx >= 0) {
                this.invoices[updatedIdx] = merged
              } else {
                this.invoices.push(merged)
              }
            } else {
              this.invoices.push(mappedInvoice)
              hasNewSync = true
            }
          })

          // B. Sync Purchase Orders → Inventory & AP GL Entries
          purchaseOrders.forEach((po: any, idx: number) => {
            const jeId = `JE-PO-${po.id || idx + 1}`
            const poAmt = Number(po.amount || po.total_amount || 0)
            if (poAmt <= 0) return  // Skip zero or undefined amounts — never fabricate

            const hasPoEntry = this.entries.some((e) => e.id === jeId || e.source_id === po.id)
            const hasPoLines = this.lines.some((l) => l.journal_entry_id === jeId)
            const hasCustomPoEntries = Array.isArray(po.accountEntries) && po.accountEntries.length > 0

            if (!hasPoEntry || !hasPoLines || hasCustomPoEntries) {
              this.entries = this.entries.filter((e) => e.id !== jeId && e.source_id !== po.id)
              this.lines = this.lines.filter((l) => l.journal_entry_id !== jeId)

              const stockAcc = this.getMappedAccount("po_grni_inventory", "1410-01")
              const apAcc = this.getMappedAccount("po_grni_clearing", "2100-06")
              const isCash = (po.paymentType || po.payment_type || po.paymentTerms || "").toString().toLowerCase().includes("cash")

              // 1. If accountEntries is defined, use its distribution
              const rawPoAccEntries = po.accountEntries || po.account_entries
              let poAccountEntriesList = Array.isArray(rawPoAccEntries)
                ? rawPoAccEntries
                : typeof rawPoAccEntries === "string"
                ? (() => { try { return JSON.parse(rawPoAccEntries) } catch { return [] } })()
                : []

              if (Array.isArray(poAccountEntriesList) && poAccountEntriesList.length > 0) {
                const poLines: any[] = []
                poAccountEntriesList.forEach((entry: any, eIdx: number) => {
                  const debit = Number(entry.debit || 0)
                  const credit = Number(entry.credit || 0)
                  if (debit <= 0 && credit <= 0) return

                  const acc = this.accounts.find((a) => a.id === entry.accountId || a.id === entry.account_id || a.code === entry.accountCode || a.code === entry.account_code || a.code === entry.code) ||
                              (debit > 0 ? stockAcc : apAcc)
                  const accCode = acc?.code || ""
                  const isPartyReq = accCode.startsWith("2100") || accCode.startsWith("1300") || (acc?.name || "").toLowerCase().includes("payable")
                  poLines.push({
                    id: `${jeId}-${eIdx + 1}`,
                    journal_entry_id: jeId,
                    account_id: acc?.id || entry.accountId || entry.account_id || entry.accountCode || entry.account_code,
                    debit_amount: debit,
                    credit_amount: credit,
                    currency: "ETB",
                    exchange_rate_at_time: 1.0,
                    warehouse_id: null,
                    party_type: isPartyReq ? "Supplier" : null,
                    party_id: isPartyReq ? (po.supplierId || po.supplier_id || null) : null,
                    party_name: isPartyReq ? (po.supplier || po.paidTo || po.paid_to || null) : null,
                  })
                })

                if (poLines.length >= 2) {
                  this.entries.push({
                    id: jeId,
                    entry_date: po.date || new Date().toISOString().split("T")[0],
                    source_type: isCash ? "Payment Voucher" : "Purchase Invoice",
                    source_id: po.id,
                    created_by: po.preparedBy || po.prepared_by || "System Synced",
                    currency: po.currency || "ETB",
                    exchange_rate: 1.0,
                    description: `Purchase Order ${po.voucherNo || po.voucher_no || po.poNumber || po.po_number || po.id} — ${po.paidTo || po.paid_to || po.supplier || "Supplier"}: ${po.reasonForPayment || po.reason_for_payment || "Procurement"}`,
                    is_reversal_of: null,
                  })
                  this.lines.push(...poLines)
                  hasNewSync = true
                }
              } else {
                // 2. Default two-legged double entry with dynamic accounts
                let debitAcc = (po.targetAccountId && this.accounts.find((a) => a.id === po.targetAccountId))
                  || (po.targetAccountCode && this.accounts.find((a) => a.code === po.targetAccountCode))
                if (!debitAcc && po.category) {
                  debitAcc = this.getMappedAccount(po.category, "8101-004")
                }
                if (!debitAcc) {
                  debitAcc = this.getMappedAccount("purchase_freight_transport", "8101-004")
                }

                const creditRule = isCash ? "purchase_cash_bank" : "purchase_ap_credit"
                const creditFallback = isCash ? "1000-02-26" : "2100-06"

                const creditAcc = (po.creditAccountId && this.accounts.find((a) => a.id === po.creditAccountId))
                  || (po.creditAccountCode && this.accounts.find((a) => a.code === po.creditAccountCode))
                  || this.getMappedAccount(creditRule, creditFallback)
                  || (isCash
                    ? this.getMappedAccount("supplier_payment_bank", "1000-02-26")
                    : this.getMappedAccount("po_grni_clearing", "2100-06"))

                if (debitAcc && creditAcc) {
                  this.entries.push({
                    id: jeId,
                    entry_date: po.date || new Date().toISOString().split("T")[0],
                    source_type: isCash ? "Payment Voucher" : "Purchase Invoice",
                    source_id: po.id,
                    created_by: "System Synced",
                    currency: "ETB",
                    exchange_rate: 1.0,
                    description: `Purchase Order ${po.id} — ${po.supplier || po.paidTo || po.paid_to || "Supplier"}`,
                    is_reversal_of: null,
                  })
                  this.lines.push(
                    { id: `${jeId}-1`, journal_entry_id: jeId, account_id: debitAcc.id, debit_amount: poAmt, credit_amount: 0, currency: "ETB", exchange_rate_at_time: 1.0, warehouse_id: null },
                    { id: `${jeId}-2`, journal_entry_id: jeId, account_id: creditAcc.id, debit_amount: 0, credit_amount: poAmt, currency: "ETB", exchange_rate_at_time: 1.0, warehouse_id: null, party_type: "Supplier", party_id: po.supplierId || po.supplier_id || null, party_name: po.supplier || po.paidTo || po.paid_to || null }
                  )
                  hasNewSync = true
                }
              }
            }

            // Sync Purchase Orders (Cash & Credit) into Accounts Payable / Invoices
            const isCredit = (po.paymentType || po.payment_type) === "Credit"
            const totalAmt = Number(po.amount || po.total_amount || 0)
            if (totalAmt > 0) {
              const poInvId = `INV-PO-${po.id}`
              const vNumber = po.voucherNo || po.voucher_no || po.poNumber || po.po_number
              const existingPoInvIdx = this.invoices.findIndex((i) => i.id === poInvId || i.purchase_order_id === po.id || (vNumber && (i.voucher_no === vNumber || i.invoice_number === vNumber)))
              const paidAmt = isCredit ? Number(po.amountPaid ?? po.amount_paid ?? 0) : totalAmt
              const dueAmt = isCredit ? (typeof po.balanceDue === "number" ? po.balanceDue : (typeof po.balance_due === "number" ? po.balance_due : Math.max(0, totalAmt - paidAmt))) : 0
              const isPaid = !isCredit || dueAmt <= 0.01 || po.settlementStatus === "Fully Settled" || po.settlement_status === "Fully Settled"

              let poGlDist: any = undefined
              const rawEntries = po.accountEntries || po.account_entries
              let entriesList = Array.isArray(rawEntries)
                ? rawEntries
                : typeof rawEntries === "string"
                ? (() => { try { return JSON.parse(rawEntries) } catch { return [] } })()
                : []

              if (Array.isArray(entriesList) && entriesList.length > 0) {
                poGlDist = {
                  revenue_lines: entriesList.map((e: any, idx: number) => ({
                    id: e.id || `po-dist-${idx}`,
                    account_id: e.accountId || e.account_id || e.accountCode || e.account_code,
                    account_code: e.accountCode || e.account_code || e.accountId || e.account_id,
                    account_name: e.accountName || e.account_name,
                    description: e.description || (Number(e.debit) > 0 ? "Procurement Stock / Expense" : "Supplier Settlement / AP"),
                    debit: Number(e.debit) || 0,
                    credit: Number(e.credit) || 0,
                    party_type: "Supplier" as const,
                    party_id: po.supplierId || po.supplier_id || null,
                    party_name: po.supplier || po.paidTo || po.paid_to || null,
                  })),
                  notes: po.notes || po.reasonForPayment || po.reason_for_payment || "",
                  updated_at: new Date().toISOString(),
                  updated_by: "PO Sync",
                }
              }

              const invObj: Invoice = {
                id: poInvId,
                invoice_number: po.voucherNo || po.poNumber || `BILL-${po.id.slice(-6)}`,
                invoice_type: "Purchase",
                party_type: "Supplier",
                purchase_order_id: po.id,
                voucher_no: po.voucherNo || po.poNumber,
                customer_name: po.supplier || po.paidTo || "Supplier",
                supplier_name: po.supplier || po.paidTo || "Supplier",
                issue_date: po.date || new Date().toISOString().split("T")[0],
                due_date: po.dueDate || po.due_date || po.date || new Date().toISOString().split("T")[0],
                currency: "ETB",
                line_items: [
                  {
                    description: `Purchase Voucher: ${po.voucherNo || po.poNumber || po.id} - ${po.reasonForPayment || po.notes || "Stock & Supplies Purchase"}`,
                    quantity: 1,
                    unit_price: totalAmt,
                    line_total: totalAmt,
                  },
                ],
                subtotal: totalAmt,
                tax_amount: 0,
                total: totalAmt,
                amount_paid: paidAmt,
                balance_due: dueAmt,
                payment_terms: po.paymentTerms || po.payment_terms || (isCredit ? "Credit" : "Cash"),
                settlement_status: isPaid ? "Fully Settled" : paidAmt > 0 ? "Ongoing" : "Unpaid",
                status: isPaid ? "Paid" : paidAmt > 0 ? "Partially Paid" : "Sent",
                notes: po.notes || po.reasonForPayment || "",
                attachments: po.attachments || [],
                gl_distribution: poGlDist,
              }
              if (existingPoInvIdx >= 0) {
                const current = this.invoices[existingPoInvIdx]
                this.invoices[existingPoInvIdx] = {
                  ...current,
                  ...invObj,
                  gl_distribution: poGlDist || current.gl_distribution,
                }
              } else {
                this.invoices.push(invObj)
                hasNewSync = true
              }
            }
          })

          // C. Sync Expenses → ONLY for APPROVED expenses!
          // 1. Purge any orphan expense journal entries where the expense was deleted or wiped
          const activeApprovedExpenseIds = new Set(
            this.expenses
              .filter((ec: any) => ec.status === "APPROVED" && Number(ec.amount || 0) > 0)
              .map((ec: any, idx: number) => ec.id || `EXP-${idx + 1}`)
          )

          const orphanExpEntries = this.entries.filter(
            (e) => (e.id.startsWith("JE-EXP-") || (e.source_type === "Payment Voucher" && e.source_id?.startsWith("EXP-"))) &&
                   (!e.source_id || !activeApprovedExpenseIds.has(e.source_id))
          )

          if (orphanExpEntries.length > 0) {
            const orphanIds = new Set(orphanExpEntries.map((e) => e.id))
            this.entries = this.entries.filter((e) => !orphanIds.has(e.id))
            this.lines = this.lines.filter((l) => !orphanIds.has(l.journal_entry_id))
            hasNewSync = true
          }

          // 2. Sync approved expenses
          this.expenses.forEach((ec: any, idx: number) => {
            const expId = ec.id || `EXP-${idx + 1}`
            const jeId = `JE-EXP-${expId}`
            const expAmt = Number(ec.amount || 0)

            // STRICT RULE: Only APPROVED expenses may exist in GL / Journal Entries
            if (ec.status !== "APPROVED" || expAmt <= 0) {
              // If an unapproved / pending / rejected expense has an entry in GL, remove it
              if (this.entries.some((e) => e.id === jeId || e.source_id === expId)) {
                this.entries = this.entries.filter((e) => e.id !== jeId && e.source_id !== expId)
                this.lines = this.lines.filter((l) => l.journal_entry_id !== jeId)
                hasNewSync = true
              }
              return
            }

            const hasExpEntry = this.entries.some((e) => e.id === jeId || e.source_id === expId)
            const hasExpLines = this.lines.some((l) => l.journal_entry_id === jeId)

            if (!hasExpEntry || !hasExpLines) {
              this.entries = this.entries.filter((e) => e.id !== jeId && e.source_id !== expId)
              this.lines = this.lines.filter((l) => l.journal_entry_id !== jeId)

              // 1. Resolve Expense GL Account (Debit)
              let targetAcc = ec.gl_account_id ? this.accounts.find(a => a.id === ec.gl_account_id || a.code === ec.gl_account_id) : null
              if (!targetAcc) {
                targetAcc = this.accounts.find((a) => a.code === "8000-30") ||
                  this.accounts.find((a) => a.code === "8000-08") ||
                  this.accounts.find((a) => a.account_type === "Expense" && !a.is_group) ||
                  this.accounts[0]
              }

              // 2. Resolve Cash/Bank Account (Credit)
              let cashAcc = ec.payment_account_id ? this.accounts.find(a => a.id === ec.payment_account_id || a.code === ec.payment_account_id) : null
              if (!cashAcc) {
                cashAcc = this.accounts.find((a) => a.code === "1000-01-01") ||
                  this.accounts.find((a) => a.code === "1000-02-26") ||
                  this.accounts.find((a) => a.account_type === "Asset" && (a.peachtree_type === "Cash" || (a?.code || "").startsWith("1000")) && !a.is_group) ||
                  this.accounts[0]
              }

              // 3. Resolve VAT Receivable Account (Debit)
              const vatAcc = this.accounts.find((a) => a.code === "1320-06-02") ||
                this.accounts.find((a) => a.name.toLowerCase().includes("vat rec")) ||
                this.accounts[0]

              // 4. Resolve WHT Payable Account (Credit)
              const whtAcc = this.accounts.find((a) => a.code === "2000-04") ||
                this.accounts.find((a) => a.name.toLowerCase().includes("wht pay")) ||
                this.accounts[0]

              const baseAmt = expAmt
              const vatAmt = (ec.apply_vat && Number(ec.tax_amount) > 0) ? Number(ec.tax_amount) : 0
              const whtAmt = (ec.apply_wht && Number(ec.wht_amount) > 0) ? Number(ec.wht_amount) : 0
              const netDisbursed = Number(ec.net_disbursed ?? Math.round(Math.max(0, baseAmt + vatAmt - whtAmt) * 100) / 100)

              this.entries.push({
                id: jeId,
                entry_date: ec.date || new Date().toISOString().split("T")[0],
                source_type: "Payment Voucher",
                source_id: expId,
                created_by: ec.employee || ec.employee_name || "Finance Treasury",
                currency: ec.currency || "ETB",
                exchange_rate: 1.0,
                description: `Expense ${expId}: ${ec.merchant || "Vendor"} (${ec.category}${ec.cost_center ? " - " + ec.cost_center : ""}) [Ref: ${ec.receipt_ref || expId}]`,
                is_reversal_of: null,
              })

              let lineIdx = 1
              this.lines.push({
                id: `${jeId}-${lineIdx++}`,
                journal_entry_id: jeId,
                account_id: targetAcc.id,
                debit_amount: baseAmt,
                credit_amount: 0,
                currency: "ETB",
                exchange_rate_at_time: 1.0,
                warehouse_id: null,
              })

              if (vatAmt > 0) {
                this.lines.push({
                  id: `${jeId}-${lineIdx++}`,
                  journal_entry_id: jeId,
                  account_id: vatAcc.id,
                  debit_amount: vatAmt,
                  credit_amount: 0,
                  currency: "ETB",
                  exchange_rate_at_time: 1.0,
                  warehouse_id: null,
                })
              }

              if (whtAmt > 0) {
                this.lines.push({
                  id: `${jeId}-${lineIdx++}`,
                  journal_entry_id: jeId,
                  account_id: whtAcc.id,
                  debit_amount: 0,
                  credit_amount: whtAmt,
                  currency: "ETB",
                  exchange_rate_at_time: 1.0,
                  warehouse_id: null,
                })
              }

              this.lines.push({
                id: `${jeId}-${lineIdx++}`,
                journal_entry_id: jeId,
                account_id: cashAcc.id,
                debit_amount: 0,
                credit_amount: netDisbursed,
                currency: "ETB",
                exchange_rate_at_time: 1.0,
                warehouse_id: null,
                party_type: null,
                party_id: null,
                party_name: ec.merchant || null,
              })

              hasNewSync = true
            }
          })

          // D. Sync Payroll Records → Salary Expense & Cash GL Entries
          payrollRecords.forEach((pr: any, idx: number) => {
            const jeId = `JE-PAY-${pr.id || idx + 1}`
            const payAmt = Number(pr.net_salary || pr.net_pay || pr.amount || 0)
            const isPaid = (pr.payment_status || pr.status || "").toLowerCase() === "paid"

            // STRICT RULE: Only PAID payroll records may generate GL entries and deduct cash
            if (!isPaid || payAmt <= 0) {
              if (this.entries.some((e) => e.id === jeId || e.source_id === pr.id)) {
                this.entries = this.entries.filter((e) => e.id !== jeId && e.source_id !== pr.id)
                this.lines = this.lines.filter((l) => l.journal_entry_id !== jeId)
                hasNewSync = true
              }
              return
            }

            const hasPayEntry = this.entries.some((e) => e.id === jeId || e.source_id === pr.id)
            const hasPayLines = this.lines.some((l) => l.journal_entry_id === jeId)

            if (!hasPayEntry || !hasPayLines) {
              this.entries = this.entries.filter((e) => e.id !== jeId && e.source_id !== pr.id)
              this.lines = this.lines.filter((l) => l.journal_entry_id !== jeId)

              const salaryAcc = this.getMappedAccount("payroll_gross_salary_expense", "8000-01")
              const cashAcc = (pr.bank_account && this.accounts.find((a) => a.code === pr.bank_account || a.id === pr.bank_account)) ||
                this.getMappedAccount("payroll_cash_bank", "1000-02-26")

              if (!salaryAcc || !cashAcc) {
                console.warn(`[FinanceSync] Missing accounts for Payroll Record ${pr.id} — skipping.`)
              } else {
                this.entries.push({
                  id: jeId,
                  entry_date: pr.payment_date || new Date().toISOString().split("T")[0],
                  source_type: "Payroll Payment",
                  source_id: pr.id,
                  created_by: "System Synced",
                  currency: "ETB",
                  exchange_rate: 1.0,
                  description: `Payroll — ${pr.employee_name || "Employee"}`,
                  is_reversal_of: null,
                })
                this.lines.push(
                  { id: `${jeId}-1`, journal_entry_id: jeId, account_id: salaryAcc.id, debit_amount: payAmt, credit_amount: 0, currency: "ETB", exchange_rate_at_time: 1.0, warehouse_id: null },
                  { id: `${jeId}-2`, journal_entry_id: jeId, account_id: cashAcc.id, debit_amount: 0, credit_amount: payAmt, currency: "ETB", exchange_rate_at_time: 1.0, warehouse_id: null, party_type: "Employee", party_id: pr.employee_id || null, party_name: pr.employee_name || null }
                )
                hasNewSync = true
              }
            }
          });

          // E. Sync Processing Services → Invoices & Service Revenue
          (fetchedPS || []).forEach((ps: any) => {
            const agreedPrice = Number(ps.locked_total_fee || ps.agreed_price || 0)
            if (agreedPrice <= 0) return

            // If this processing service is already delivered via a Sales Issue, DO NOT generate or overwrite an invoice.
            // The Sales Issue in Section A is the single authoritative source of truth.
            const hasLinkedSalesIssue = (salesIssues || []).some((si: any) =>
              si.service_order_id === ps.id ||
              si.reference_no === ps.id ||
              (ps.reference_number && si.reference_no === ps.reference_number) ||
              si.sales_order_id === ps.id ||
              (ps.invoice_id && (si.id === ps.invoice_id || `INV-SI-${si.fs_no}` === ps.invoice_id || `INV-SI-${si.id}` === ps.invoice_id))
            )
            if (hasLinkedSalesIssue) {
              return
            }

            const isDelivered = (ps.status || "").toString().toLowerCase() === "delivered"
            const invId = ps.invoice_id || `INV-PS-${ps.id}`
            const clientName = ps.client_company_name || ps.clientName || custMap.get(ps.customer_id) || "Client Company"
            const refNum = ps.reference_number || ps.id

            const existingInvIdx = this.invoices.findIndex((inv) => inv.id === invId || inv.invoice_number === invId || inv.sales_order_id === ps.id)
            const current = existingInvIdx >= 0 ? this.invoices[existingInvIdx] : null

            const paymentsForThisPS = this.payments.filter((p) =>
              p.linked_invoice_id === invId ||
              (current && p.linked_invoice_id === current.id) ||
              p.sales_order_id === ps.id ||
              p.sales_issue_id === ps.id ||
              (p.reference && (p.reference.includes(refNum) || p.reference.includes(ps.id)))
            )
            const totalPaidFromPayments = paymentsForThisPS.reduce((s, p) => s + Number(p.amount || 0), 0)
            const subtotal = current?.subtotal ? Number(current.subtotal) : agreedPrice
            const taxAmount = current?.tax_amount ? Number(current.tax_amount) : 0
            const taxRate = current?.tax_rate ? Number(current.tax_rate) : 0
            const totalAmount = current?.total_amount ? Number(current.total_amount) : (current?.total ? Number(current.total) : (subtotal + taxAmount))
            const actualAmountPaid = Math.max(Number(current?.amount_paid || 0), totalPaidFromPayments)
            const actualBalanceDue = Math.max(0, totalAmount - actualAmountPaid)
            const isFullyPaid = totalAmount > 0 && actualBalanceDue <= 0 && (actualAmountPaid > 0)
            const actualStatus: Invoice["status"] = isFullyPaid ? "Paid" : (actualAmountPaid > 0 ? "Partially Paid" : (isDelivered ? "Sent" : "Draft"))
            const actualSettlement: Invoice["settlement_status"] = isFullyPaid ? "Fully Settled" : (actualAmountPaid > 0 ? "Ongoing" : "Unpaid")

            const mappedPSInvoice: Invoice = {
              id: invId,
              invoice_number: current?.invoice_number || invId,
              customer_name: clientName,
              issue_date: ps.delivered_at ? ps.delivered_at.split("T")[0] : (ps.entry_date || new Date().toISOString().split("T")[0]),
              due_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
              currency: ps.currency || "ETB",
              warehouse_id: "EXP-WH Processing",
              issue_type: "PROCESSING_SERVICE",
              line_items: current?.line_items || [
                {
                  description: `Toll processing & storage fee for ${ps.goods_description || "Agricultural Commodity"} (${ps.quantity || 1} ${ps.uom || "Quintal"})`,
                  quantity: Number(ps.quantity || 1),
                  unit_price: Number(agreedPrice) / Number(ps.quantity || 1),
                  line_total: Number(agreedPrice),
                }
              ],
              subtotal: subtotal,
              tax_amount: taxAmount,
              tax_rate: taxRate,
              discount_amount: current?.discount_amount || 0,
              total: totalAmount,
              total_amount: totalAmount,
              amount_paid: actualAmountPaid,
              balance_due: actualBalanceDue,
              status: actualStatus,
              settlement_status: actualSettlement,
              payment_terms: current?.payment_terms || "Credit (Net 30)",
              sales_order_id: ps.id,
              fs_no: refNum,
              gl_distribution: current?.gl_distribution,
            }

            if (existingInvIdx >= 0) {
              this.invoices[existingInvIdx] = {
                ...this.invoices[existingInvIdx],
                ...mappedPSInvoice,
              }
            } else {
              this.invoices.push(mappedPSInvoice)
              hasNewSync = true
            }
          })

          if (hasNewSync) {
            this.notify(false)
          }
      } catch (syncErr) {
        console.error("[FinanceSync] Cross-module sync error (GL not modified):", syncErr)
      }
    }

  private saveToApi() {
    return persistResources([
      { resource: "gl_account_mappings", items: this.glMappings },
      { resource: "journal_entries", items: this.entries },
      { resource: "journal_entry_lines", items: this.lines },
      { resource: "invoices", items: this.invoices },
      { resource: "payments", items: this.payments },
      { resource: "expenses", items: this.expenses },
      { resource: "company_settings", items: [{ id: "default", ...this.companySettings }] },
      { resource: "tax_rules", items: this.taxRules },
    ])
  }

  public async flushPersistence(): Promise<void> {
    if (this._persistDebounceTimer) {
      clearTimeout(this._persistDebounceTimer)
      this._persistDebounceTimer = null
    }
    await this.saveToApi().catch((error) => {
      console.error("[FinanceStore] Failed to flush finance data to Database:", error)
    })
  }

  public async persistJournal(): Promise<void> {
    try {
      await persistResources([
        { resource: "journal_entries", items: this.entries },
        { resource: "journal_entry_lines", items: this.lines },
      ])
    } catch (err) {
      console.error("[FinanceStore] Failed to persist journal entries to Database:", err)
      throw err
    }
  }

  public async reloadFromApi() {
    this._isLoaded = false
    this._loadInProgress = false
    await this.loadFromApi(true)
  }

  public isLoading(): boolean {
    return this._isLoading
  }

  public getLoadError(): string | null {
    return this._loadError
  }

  public subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private notify(persist = true) {
    if (persist) {
      if (this._persistDebounceTimer) {
        clearTimeout(this._persistDebounceTimer)
      }
      this._persistDebounceTimer = setTimeout(() => {
        this._persistDebounceTimer = null
        void this.saveToApi().catch((error) => {
          console.error("Failed to persist finance data to Database.", error)
        })
      }, 750)
    }
    this.listeners.forEach((l) => l())
  }

  // --- Getters ---
  public getAccounts(): AccountItem[] {
    return [...this.accounts]
  }

  // --- GL Transaction Mapping Engine ---
  public getGlMappings(): GlAccountMapping[] {
    return [...this.glMappings]
  }

  public getMappedAccount(
    ruleKey: string,
    fallbackCode?: string,
    options?: { warehouseId?: string; itemName?: string; paymentType?: string }
  ): AccountItem {
    const hasExplicitWarehouse = Boolean(options?.warehouseId)
    const cleanWh = String(options?.warehouseId || "").trim().toUpperCase()
    const isExport = hasExplicitWarehouse
      ? (cleanWh.startsWith("WH1") || cleanWh.includes("EXP") || cleanWh.includes("AGRI") || cleanWh.includes("PROCESSING"))
      : (ruleKey.includes("export") || ruleKey === "inventory_stock_in_hand")

    const itemName = (options?.itemName || "").toLowerCase()
    const commoditySet = isExport ? resolveCommodityAccounts(options?.itemName || "") : null

    // Dynamic rule key override based on warehouse / commodity
    let targetRuleKey = ruleKey

    if (ruleKey === "sales_credit_ar") {
      if (isExport) {
        targetRuleKey = "sales_credit_ar_export"
      }
    } else if (ruleKey === "sales_credit_ar_export") {
      if (hasExplicitWarehouse && !isExport) {
        targetRuleKey = "sales_credit_ar"
      }
    } else if (ruleKey === "sales_revenue_domestic") {
      if (isExport) {
        // First check custom mapping matching item name
        const customMatch = itemName ? this.glMappings.find(
          (m) => m.category === "Sales & Revenue" && m.label.toLowerCase().includes(itemName)
        ) : null
        if (customMatch) {
          targetRuleKey = customMatch.id
        } else if (commoditySet) {
          fallbackCode = commoditySet.revenueCode
          targetRuleKey = "sales_revenue_export"
        }
      }
    } else if (ruleKey === "sales_revenue_export") {
      if (hasExplicitWarehouse && !isExport) {
        targetRuleKey = "sales_revenue_domestic"
      } else {
        const customMatch = itemName ? this.glMappings.find(
          (m) => m.category === "Sales & Revenue" && m.label.toLowerCase().includes(itemName)
        ) : null
        if (customMatch) {
          targetRuleKey = customMatch.id
        } else if (commoditySet) {
          fallbackCode = commoditySet.revenueCode
        }
      }
    } else if (ruleKey === "inventory_stock_pharma" || ruleKey === "inventory_pharma_stock") {
      targetRuleKey = "inventory_pharma_stock"
      if (isExport) {
        const customMatch = itemName ? this.glMappings.find(
          (m) => (m.category === "Inventory & COGS" || m.category === "Inventory") &&
                 !m.label.toLowerCase().includes("cost") &&
                 !m.label.toLowerCase().includes("cogs") &&
                 m.label.toLowerCase().includes(itemName)
        ) : null
        if (customMatch) {
          targetRuleKey = customMatch.id
        } else if (commoditySet) {
          fallbackCode = commoditySet.inventoryCode
          targetRuleKey = "inventory_stock_in_hand"
        }
      }
    } else if (ruleKey === "inventory_stock_in_hand") {
      if (hasExplicitWarehouse && !isExport) {
        targetRuleKey = "inventory_pharma_stock"
      } else {
        const customMatch = itemName ? this.glMappings.find(
          (m) => (m.category === "Inventory & COGS" || m.category === "Inventory") &&
                 !m.label.toLowerCase().includes("cost") &&
                 !m.label.toLowerCase().includes("cogs") &&
                 m.label.toLowerCase().includes(itemName)
        ) : null
        if (customMatch) {
          targetRuleKey = customMatch.id
        } else if (commoditySet) {
          fallbackCode = commoditySet.inventoryCode
        }
      }
    } else if (ruleKey === "cogs_stock_fulfillment") {
      if (isExport) {
        const customMatch = itemName ? this.glMappings.find(
          (m) => (m.category === "Inventory & COGS" || m.category === "Inventory") &&
                 (m.label.toLowerCase().includes("cost") || m.label.toLowerCase().includes("cogs")) &&
                 m.label.toLowerCase().includes(itemName)
        ) : null
        if (customMatch) {
          targetRuleKey = customMatch.id
        } else if (commoditySet) {
          fallbackCode = commoditySet.cogsCode
          targetRuleKey = "cogs_export_fulfillment"
        }
      }
    } else if (ruleKey === "cogs_export_fulfillment") {
      if (hasExplicitWarehouse && !isExport) {
        targetRuleKey = "cogs_stock_fulfillment"
      } else {
        const customMatch = itemName ? this.glMappings.find(
          (m) => (m.category === "Inventory & COGS" || m.category === "Inventory") &&
                 (m.label.toLowerCase().includes("cost") || m.label.toLowerCase().includes("cogs")) &&
                 m.label.toLowerCase().includes(itemName)
        ) : null
        if (customMatch) {
          targetRuleKey = customMatch.id
        } else if (commoditySet) {
          fallbackCode = commoditySet.cogsCode
        }
      }
    }

    // 0. If an export commodity was resolved (commoditySet), and a specific fallbackCode exists,
    // and no custom rule mapping specifically overridden this rule:
    // Directly prioritize the commodity's specific account over the generic Green Mung rule mapping!
    if (
      commoditySet &&
      fallbackCode &&
      (targetRuleKey === ruleKey ||
        targetRuleKey === "inventory_stock_in_hand" ||
        targetRuleKey === "cogs_export_fulfillment" ||
        targetRuleKey === "sales_revenue_export")
    ) {
      const commAcc =
        this.accounts.find((a) => (a.code === fallbackCode || a.id === fallbackCode) && a.is_active) ||
        COMPANY_CHART_OF_ACCOUNTS.find((a) => (a.code === fallbackCode || a.id === fallbackCode) && a.is_active !== false)
      if (commAcc) return commAcc as AccountItem
    }

    // 1. Check if an active rule mapping exists in this.glMappings (with fallback to Green Mung if unmapped)
    let mapping = this.glMappings.find((m) => m.id === targetRuleKey)
    if (!mapping && targetRuleKey !== ruleKey) {
      mapping = this.glMappings.find((m) => m.id === ruleKey)
    }
    if (!mapping) {
      const cleanTarget = targetRuleKey.toLowerCase().replace(/[^a-z0-9]/g, "")
      const cleanRule = ruleKey.toLowerCase().replace(/[^a-z0-9]/g, "")
      mapping = this.glMappings.find((m) => {
        const mLabelClean = (m.label || "").toLowerCase().replace(/[^a-z0-9]/g, "")
        const mIdClean = (m.id || "").toLowerCase().replace(/[^a-z0-9]/g, "")
        return (
          mLabelClean === cleanTarget ||
          mLabelClean === cleanRule ||
          mIdClean === cleanTarget ||
          mIdClean === cleanRule ||
          (cleanTarget.length >= 5 && mLabelClean.includes(cleanTarget))
        )
      })
    }
    if (mapping) {
      const acc = this.accounts.find(
        (a) => (a.id === mapping.account_id || a.code === mapping.account_code || a.id === mapping.account_code) && a.is_active
      )
      if (acc) {
        // Guard: do not allow an asset account for a COGS rule or an expense account for an inventory rule
        const isInvRule = ruleKey.includes("inventory") || targetRuleKey.includes("inventory")
        const isCogsRule = ruleKey.includes("cogs") || targetRuleKey.includes("cogs")
        if (isInvRule && (acc.account_type === "Expense" || acc.code.startsWith("5000") || acc.code.startsWith("5010"))) {
          // Skip invalid cross-matched mapping
        } else if (isCogsRule && (acc.account_type === "Asset" || acc.code.startsWith("1400") || acc.code.startsWith("1410"))) {
          // Skip invalid cross-matched mapping
        } else {
          return acc
        }
      }
    }

    // 2. Check fallbackCode if provided
    if (fallbackCode) {
      const fallbackAcc = this.accounts.find(
        (a) => (a.code === fallbackCode || a.id === fallbackCode) && a.is_active
      )
      if (fallbackAcc) return fallbackAcc
    }

    // 2.5. Direct COA account name matching ("since we mapped it with the same name as the coa account")
    const cleanTargetKey = targetRuleKey.toLowerCase().replace(/[^a-z0-9]/g, "")
    const cleanBaseKey = ruleKey.toLowerCase().replace(/[^a-z0-9]/g, "")
    const nameMatchAcc = this.accounts.find((a) => {
      if (!a.is_active || a.is_group) return false
      const aNameClean = (a.name || "").toLowerCase().replace(/[^a-z0-9]/g, "")
      return (
        aNameClean === cleanTargetKey ||
        aNameClean === cleanBaseKey ||
        (cleanTargetKey.length >= 5 && (aNameClean.includes(cleanTargetKey) || cleanTargetKey.includes(aNameClean)))
      )
    })
    if (nameMatchAcc) return nameMatchAcc

    // 3. Check DEFAULT_GL_ACCOUNT_MAPPINGS for built-in rule default
    const defaultRule =
      DEFAULT_GL_ACCOUNT_MAPPINGS.find((r) => r.id === targetRuleKey) ||
      DEFAULT_GL_ACCOUNT_MAPPINGS.find((r) => r.id === ruleKey)

    if (defaultRule) {
      const defaultAcc = this.accounts.find(
        (a) => (a.code === defaultRule.account_code || a.id === defaultRule.account_id) && a.is_active
      )
      if (defaultAcc) return defaultAcc
    }

    // 4. Graceful type-based fallback (active, non-group)
    const normalSide = mapping?.normal_posting || defaultRule?.normal_posting || "Debit"
    const cat = mapping?.category || defaultRule?.category || ""

    let preferredType: AccountItem["account_type"] = "Asset"
    if (cat.includes("Revenue") || (normalSide === "Credit" && cat.includes("Sales"))) {
      preferredType = "Revenue"
    } else if (cat.includes("AP") || cat.includes("Tax") || cat.includes("Payable")) {
      preferredType = "Liability"
    } else if (cat.includes("COGS") || cat.includes("Expense")) {
      preferredType = "Expense"
    }

    const typeMatch = this.accounts.find((a) => a.account_type === preferredType && !a.is_group && a.is_active)
    if (typeMatch) return typeMatch

    // 5. Final fallback
    return (
      this.accounts.find((a) => !a.is_group && a.is_active) ||
      this.accounts[0] || {
        id: "1000",
        code: "1000",
        name: "General Operating Account",
        account_type: "Asset",
        parent_account_id: null,
        is_active: true,
        is_group: false,
      }
    )
  }

  public getMappedAccounts(ruleKey: string): AccountItem[] {
    const mapping =
      this.glMappings.find((m) => m.id === ruleKey) ||
      DEFAULT_GL_ACCOUNT_MAPPINGS.find((r) => r.id === ruleKey)

    if (!mapping) return [this.getMappedAccount(ruleKey)]

    if (mapping.multi_accounts && mapping.multi_accounts.length > 0) {
      const resolved: AccountItem[] = []
      mapping.multi_accounts.forEach((ma) => {
        const acc = this.accounts.find(
          (a) => (a.id === ma.account_id || a.code === ma.account_code || a.id === ma.account_code) && a.is_active
        )
        if (acc && !resolved.some((r) => r.id === acc.id)) {
          resolved.push(acc)
        }
      })
      if (resolved.length > 0) return resolved
    }

    return [this.getMappedAccount(ruleKey)]
  }

  public async updateGlMapping(
    ruleId: string,
    accountId: string,
    optionsOrUpdatedBy:
      | string
      | {
          label?: string
          description?: string
          updatedBy?: string
          warehouse_scope?: "ALL" | "IMPORT" | "EXPORT"
          item_type?: "GREEN_MUNG" | "SESAME" | "SOYA" | "VET_PHARMA" | "ALL"
          multi_accounts?: GlAccountMapping["multi_accounts"]
          account_code?: string
          account_name?: string
          is_kpi_stat?: boolean
        } = "Finance Officer"
  ): Promise<boolean> {
    const isOptionsObj = typeof optionsOrUpdatedBy === "object"
    const isGroupOrPrefix = accountId.includes("*") || accountId.includes(",") || (isOptionsObj && Boolean(optionsOrUpdatedBy.account_code?.includes("*") || optionsOrUpdatedBy.account_code?.includes(",")))

    let acc = this.accounts.find((a) => a.id === accountId || a.code === accountId)
    if (!acc && isGroupOrPrefix) {
      const code = isOptionsObj && optionsOrUpdatedBy.account_code ? optionsOrUpdatedBy.account_code : accountId
      const name = isOptionsObj && optionsOrUpdatedBy.account_name ? optionsOrUpdatedBy.account_name : `Group ${code}`
      acc = {
        id: accountId,
        code,
        name,
        account_type: "Revenue",
        parent_account_id: null,
        is_active: true,
      }
    }
    if (!acc) return false

    const updatedBy = isOptionsObj ? optionsOrUpdatedBy.updatedBy || "Finance Officer" : optionsOrUpdatedBy || "Finance Officer"
    const label = isOptionsObj ? optionsOrUpdatedBy.label : undefined
    const description = isOptionsObj ? optionsOrUpdatedBy.description : undefined
    const warehouse_scope = isOptionsObj ? optionsOrUpdatedBy.warehouse_scope : undefined
    const item_type = isOptionsObj ? optionsOrUpdatedBy.item_type : undefined
    const multi_accounts = isOptionsObj ? optionsOrUpdatedBy.multi_accounts : undefined
    const targetCode = isOptionsObj && optionsOrUpdatedBy.account_code ? optionsOrUpdatedBy.account_code : acc.code
    const targetName = isOptionsObj && optionsOrUpdatedBy.account_name ? optionsOrUpdatedBy.account_name : acc.name
    const isKpiStat = isOptionsObj && optionsOrUpdatedBy.is_kpi_stat !== undefined ? optionsOrUpdatedBy.is_kpi_stat : undefined

    const defaultRule = DEFAULT_GL_ACCOUNT_MAPPINGS.find((r) => r.id === ruleId)
    const existingIdx = this.glMappings.findIndex((m) => m.id === ruleId)
    if (existingIdx >= 0) {
      const current = this.glMappings[existingIdx]
      const updated: GlAccountMapping = {
        ...current,
        label: label !== undefined ? label : current.label,
        description: description !== undefined ? description : current.description,
        warehouse_scope: warehouse_scope !== undefined ? warehouse_scope : current.warehouse_scope,
        item_type: item_type !== undefined ? item_type : current.item_type,
        multi_accounts: multi_accounts !== undefined ? multi_accounts : current.multi_accounts,
        account_id: acc.id,
        account_code: targetCode,
        account_name: targetName,
        is_kpi_stat: isKpiStat !== undefined ? isKpiStat : (current.is_kpi_stat ?? defaultRule?.is_kpi_stat),
        updated_by: updatedBy,
        updated_at: new Date().toISOString(),
      }
      this.glMappings[existingIdx] = updated
    } else {
      const newMapping: GlAccountMapping = {
        id: ruleId,
        label: label !== undefined ? label : (defaultRule?.label || ruleId),
        category: defaultRule?.category || "Custom",
        transaction_type: defaultRule?.transaction_type || ruleId,
        warehouse_scope: warehouse_scope !== undefined ? warehouse_scope : defaultRule?.warehouse_scope,
        item_type: item_type !== undefined ? item_type : defaultRule?.item_type,
        multi_accounts: multi_accounts !== undefined ? multi_accounts : defaultRule?.multi_accounts,
        account_id: acc.id,
        account_code: targetCode,
        account_name: targetName,
        normal_posting: defaultRule?.normal_posting || "Debit",
        is_system_default: Boolean(defaultRule?.is_system_default),
        is_kpi_stat: isKpiStat !== undefined ? isKpiStat : Boolean(defaultRule?.is_kpi_stat),
        description: description !== undefined ? description : (defaultRule?.description || ""),
        updated_by: updatedBy,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      this.glMappings.push(newMapping)
    }

    // Bidirectional sync: If this GL rule corresponds to a Tax Rule, sync accountCode in taxRules
    const taxRuleMap: Record<string, string[]> = {
      sales_vat_output: ["TAX-VAT-15"],
      expense_vat_input: ["TAX-VAT-15"],
      sales_wht_withheld: ["TAX-WHT-2", "TAX-WHT-3"],
      expense_wht_payable: ["TAX-WHT-2", "TAX-WHT-3"],
      tax_tot_payable: ["TAX-TOT-2"],
    }
    const matchingTaxRuleIds = taxRuleMap[ruleId]
    if (matchingTaxRuleIds) {
      let taxModified = false
      this.taxRules = this.taxRules.map((tr) => {
        if (matchingTaxRuleIds.includes(tr.id)) {
          taxModified = true
          return {
            ...tr,
            accountCode: acc.code,
            gl_account_code: acc.code,
          } as any
        }
        return tr
      })
      if (taxModified) {
        void persistResources([{ resource: "tax_rules", items: this.taxRules }]).catch((err) =>
          console.error("[FinanceStore] Failed to sync tax rules from GL mapping:", err)
        )
      }
    }

    // Bidirectional sync: If this GL rule is a KPI Stat rule, sync to companySettings
    if (ruleId === "kpi_stat_operating_revenue") {
      this.companySettings.kpi_revenue_group_prefix = acc.code
    } else if (ruleId === "kpi_stat_cost_of_goods_sold") {
      this.companySettings.kpi_cogs_group_prefix = acc.code
    } else if (ruleId === "kpi_stat_cash_position") {
      this.companySettings.kpi_cash_group_code = acc.code
    }

    this.notify()
    void persistResources([{ resource: "gl_account_mappings", items: this.glMappings }]).catch((err) =>
      console.error("[FinanceStore] Failed to persist GL mappings:", err)
    )
    return true
  }

  public async addGlMapping(
    ruleData: {
      id?: string
      label: string
      category: string
      account_id: string
      normal_posting?: "Debit" | "Credit"
      warehouse_scope?: "ALL" | "IMPORT" | "EXPORT"
      item_type?: "GREEN_MUNG" | "SESAME" | "SOYA" | "VET_PHARMA" | "ALL"
      multi_accounts?: GlAccountMapping["multi_accounts"]
      description?: string
    },
    createdBy = "Finance Officer"
  ): Promise<GlAccountMapping | null> {
    const acc = this.accounts.find((a) => a.id === ruleData.account_id || a.code === ruleData.account_id)
    if (!acc) return null

    const ruleId = (
      ruleData.id || `custom_${ruleData.label.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${Date.now().toString().slice(-4)}`
    ).trim()

    const newRule: GlAccountMapping = {
      id: ruleId,
      label: ruleData.label.trim(),
      category: ruleData.category || "Custom",
      warehouse_scope: ruleData.warehouse_scope || "ALL",
      item_type: ruleData.item_type || "ALL",
      multi_accounts: ruleData.multi_accounts || [{
        account_id: acc.id,
        account_code: acc.code,
        account_name: acc.name,
        is_default: true,
      }],
      account_id: acc.id,
      account_code: acc.code,
      account_name: acc.name,
      normal_posting:
        ruleData.normal_posting || (acc.account_type === "Revenue" || acc.account_type === "Liability" ? "Credit" : "Debit"),
      is_system_default: false,
      description: ruleData.description?.trim() || "",
      updated_by: createdBy,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    this.glMappings = this.glMappings.filter((m) => m.id !== ruleId)
    this.glMappings.push(newRule)

    this.notify()
    void persistResources([{ resource: "gl_account_mappings", items: this.glMappings }]).catch((err) =>
      console.error("[FinanceStore] Failed to persist new GL mapping:", err)
    )
    return newRule
  }

  public async deleteGlMapping(ruleId: string): Promise<boolean> {
    const target = this.glMappings.find((m) => m.id === ruleId)
    if (!target) return false
    if (target.is_system_default) {
      console.warn(`[FinanceStore] Cannot delete core system default mapping rule "${ruleId}". Reset to default instead.`)
      return false
    }

    this.glMappings = this.glMappings.filter((m) => m.id !== ruleId)
    this.notify()
    void deleteResource("gl_account_mappings", ruleId).catch((err) =>
      console.error("[FinanceStore] Failed to delete GL mapping:", err)
    )
    return true
  }

  public async resetGlMappings(ruleKey?: string): Promise<void> {
    if (ruleKey) {
      const defaultRule = DEFAULT_GL_ACCOUNT_MAPPINGS.find((r) => r.id === ruleKey)
      if (defaultRule) {
        const acc = this.accounts.find((a) => a.code === defaultRule.account_code || a.id === defaultRule.account_id) || this.accounts[0]
        const idx = this.glMappings.findIndex((m) => m.id === ruleKey)
        const restored: GlAccountMapping = {
          ...defaultRule,
          account_id: acc.id,
          account_code: acc.code,
          account_name: acc.name,
          updated_by: "Reset to Default",
          updated_at: new Date().toISOString(),
        }
        if (idx >= 0) {
          this.glMappings[idx] = restored
        } else {
          this.glMappings.push(restored)
        }
      }
    } else {
      this.glMappings = DEFAULT_GL_ACCOUNT_MAPPINGS.map((defaultRule) => {
        const acc = this.accounts.find((a) => a.code === defaultRule.account_code || a.id === defaultRule.account_id) || this.accounts[0]
        return {
          ...defaultRule,
          account_id: acc.id,
          account_code: acc.code,
          account_name: acc.name,
          updated_by: "Reset to Default",
          updated_at: new Date().toISOString(),
        }
      })
    }

    this.notify()
    void persistResources([{ resource: "gl_account_mappings", items: this.glMappings }]).catch((err) =>
      console.error("[FinanceStore] Failed to persist reset GL mappings:", err)
    )
  }

  public getJournalEntries(): JournalEntry[] {
    return [...this.entries]
  }

  public getJournalEntryLines(): JournalEntryLine[] {
    return [...this.lines]
  }

  public setBankLineCleared(lineId: string, isCleared: boolean, clearedDate?: string) {
    let changed = false
    this.lines = this.lines.map((l) => {
      if (l.id === lineId) {
        changed = true
        return {
          ...l,
          is_cleared: isCleared,
          cleared_date: isCleared ? (clearedDate || new Date().toISOString().slice(0, 10)) : null,
        }
      }
      return l
    })

    if (changed) {
      void persistResources([{ resource: "journal_entry_lines", items: this.lines }]).catch((err) => {
        console.error("Failed to persist reconciled line to database:", err)
      })
      this.listeners.forEach((l) => l())
    }
  }

  public getInvoices(): Invoice[] {
    const seen = new Set<string>()
    const unique: Invoice[] = []

    // Prioritize authoritative Sales Issue invoices (INV-SI-) and paid invoices over stub PS invoices
    const sorted = [...this.invoices].sort((a, b) => {
      const aIsSi = a.id?.startsWith("INV-SI-") ? 2 : (Number(a.amount_paid || 0) > 0 ? 1 : 0)
      const bIsSi = b.id?.startsWith("INV-SI-") ? 2 : (Number(b.amount_paid || 0) > 0 ? 1 : 0)
      return bIsSi - aIsSi
    })

    for (const inv of sorted) {
      const key = (inv.sales_issue_id || inv.invoice_number || inv.id).trim().toLowerCase()
      if (!seen.has(key)) {
        seen.add(key)
        unique.push(inv)
      }
    }
    return unique
  }

  public getPayments(): Payment[] {
    return [...this.payments]
  }

  public getRecurringSchedules(): RecurringExpenseSchedule[] {
    return [...this.recurringSchedules]
  }

  public getOneOffExpenses(): OneOffExpense[] {
    return [...this.expenses]
  }

  public getVehicles(): Vehicle[] {
    return [...this.vehicles]
  }

  public getAccountingPeriods(): AccountingPeriod[] {
    return [...this.periods]
  }

  public getCompanySettings(): CompanySettings {
    return { ...this.companySettings }
  }

  public updateCompanySettings(partial: Partial<CompanySettings>) {
    this.companySettings = {
      ...this.companySettings,
      ...partial,
    }
    void updateResource("company_settings", "default", { id: "default", ...this.companySettings }).catch((err) =>
      console.warn("Failed persisting company settings:", err)
    )
    this.listeners.forEach((l) => l())
  }

  public getPayrollRuns(): PayrollRun[] {
    return [...this.payrollRuns]
  }

  public getRevaluations(): Revaluation[] {
    return [...this.revaluations]
  }

  // --- Company Settings Actions ---
  public updateExchangeRate(currency: string, rate: number) {
    this.companySettings = {
      ...this.companySettings,
      exchange_rates: {
        ...this.companySettings.exchange_rates,
        [currency]: rate,
      },
    }
    this.notify()
  }

  // --- Chart of Accounts Actions ---
  public getNextSuggestedAccountCode(parentCodeOrId?: string | null, accountType?: string): string {
    const parent = parentCodeOrId
      ? this.accounts.find((a) => a.id === parentCodeOrId || a.code === parentCodeOrId || `ACC-${a.code}` === parentCodeOrId)
      : null

    if (parent) {
      // Find all direct children
      const children = this.accounts.filter(
        (a) => a.parent_account_id === parent.id || a.parent_account_id === parent.code || a.parent_account_id === `ACC-${parent.code}`
      )

      if (children.length > 0) {
        // Check for hyphenated suffix pattern e.g. "6000-01", "6000-22", "8000-30"
        const suffixNumbers: number[] = []
        for (const child of children) {
          const parts = child.code.split("-")
          const lastPart = parts[parts.length - 1]
          const num = parseInt(lastPart, 10)
          if (!isNaN(num)) suffixNumbers.push(num)
        }

        if (suffixNumbers.length > 0) {
          const maxSuffix = Math.max(...suffixNumbers)
          const nextSuffix = String(maxSuffix + 1).padStart(2, "0")
          return `${parent.code}-${nextSuffix}`
        }
      }

      // Default first child suffix
      if (parent.code.includes("-")) {
        return `${parent.code}-01`
      }
      return `${parent.code}-01`
    }

    const type = accountType || "Asset"
    if (type === "COGS" || type === "Cost of Sales") {
      const existing = this.accounts.filter((a) => (a?.code || "").startsWith("6000-") || (a?.code || "").startsWith("6"))
      if (existing.length > 0) {
        const lastPartNums = existing.map((a) => parseInt((a?.code || "").split("-").pop() || "0", 10)).filter((n) => !isNaN(n))
        const maxNum = lastPartNums.length > 0 ? Math.max(...lastPartNums) : 0
        return `6000-${String(maxNum + 1).padStart(2, "0")}`
      }
      return "6000-01"
    }

    if (type === "AdminExpense" || type === "Expenses") {
      const existing = this.accounts.filter((a) => (a?.code || "").startsWith("8000-") || (a?.code || "").startsWith("8"))
      if (existing.length > 0) {
        const lastPartNums = existing.map((a) => parseInt((a?.code || "").split("-").pop() || "0", 10)).filter((n) => !isNaN(n))
        const maxNum = lastPartNums.length > 0 ? Math.max(...lastPartNums) : 0
        return `8000-${String(maxNum + 1).padStart(2, "0")}`
      }
      return "8000-01"
    }

    const typeRange: Record<string, { prefix: string; start: number }> = {
      Asset: { prefix: "1", start: 1900 },
      Liability: { prefix: "2", start: 2200 },
      Equity: { prefix: "3", start: 3300 },
      Revenue: { prefix: "4", start: 4300 },
      Expense: { prefix: "8", start: 8100 },
    }

    const range = typeRange[type] || { prefix: "1", start: 1900 }
    return String(range.start)
  }

  public getPostableAccounts(accountType?: AccountItem["account_type"]): AccountItem[] {
    return this.accounts.filter((a) => {
      if (a.is_active === false) return false
      if (a.is_group === true) return false
      if (accountType && a.account_type !== accountType) return false
      return true
    })
  }

  public async addAccount(account: Omit<AccountItem, "id">): Promise<{ success: boolean; error?: string; account?: AccountItem }> {
    const cleanCode = (account.code || "").trim()
    const cleanName = (account.name || "").trim()

    if (!cleanCode || !cleanName) {
      return { success: false, error: "Account code and name are required." }
    }

    if (this.accounts.some((a) => (a.code || "").toLowerCase() === cleanCode.toLowerCase() || a.id === cleanCode)) {
      return { success: false, error: `Account code "${cleanCode}" already exists in Chart of Accounts.` }
    }

    let normalizedParentId: string | null = null
    let parentToUpdate: AccountItem | null = null

    if (account.parent_account_id) {
      const parentAcc = this.accounts.find(
        (a) => a.id === account.parent_account_id || a.code === account.parent_account_id || (a.code && `ACC-${a.code}` === account.parent_account_id)
      )
      if (parentAcc) {
        normalizedParentId = parentAcc.code || parentAcc.id
        if (!parentAcc.is_group) {
          parentToUpdate = { ...parentAcc, is_group: true }
          this.accounts = this.accounts.map((a) => (a.id === parentAcc.id ? parentToUpdate! : a))
        }
      } else {
        normalizedParentId = account.parent_account_id
      }
    }

    const newAcc: AccountItem = {
      ...account,
      id: cleanCode,
      code: cleanCode,
      name: cleanName,
      parent_account_id: normalizedParentId,
      is_active: account.is_active !== false,
      is_group: !!account.is_group,
    }

    this.accounts = [newAcc, ...this.accounts]
    this.notify()

    try {
      if (parentToUpdate) {
        await updateResource<AccountItem>("chart_of_accounts", parentToUpdate.id, { is_group: true }).catch((err) =>
          console.warn("[FinanceStore] Failed to update parent is_group flag:", err)
        )
      }
      await createResource("chart_of_accounts", newAcc)
      return { success: true, account: newAcc }
    } catch (err: any) {
      console.error("[FinanceStore] Failed to create account in database:", err)
      this.accounts = this.accounts.filter((a) => a.id !== newAcc.id)
      this.notify()
      return { success: false, error: err?.message || "Failed to save account to database." }
    }
  }

  public async toggleAccountActive(id: string): Promise<void> {
    const target = this.accounts.find((acc) => acc.id === id || acc.code === id)
    if (target) {
      const nextActive = !target.is_active
      this.accounts = this.accounts.map((acc) =>
        acc.id === target.id || acc.code === target.code ? { ...acc, is_active: nextActive } : acc
      )
      this.notify()
      try {
        await updateResource<AccountItem>("chart_of_accounts", target.id, { is_active: nextActive })
      } catch (err) {
        console.error("[FinanceStore] Failed to update account active status:", err)
      }
    }
  }

  public toggleLockPeriod(periodId: string) {
    this.periods = this.periods.map((p) => (p.id === periodId ? { ...p, is_closed: !p.is_closed } : p))
    this.notify()
  }

  // --- Posting Journal Entry Rules ---
  public postJournalEntry(
    entryData: Omit<JournalEntry, "id" | "is_reversal_of"> & {
      is_reversal_of?: string | null
      auto_reverse?: boolean
      reversal_date?: string
    },
    rawLines: Array<{
      account_id: string
      debit_amount: number
      credit_amount: number
      warehouse_id?: string | null
      party_type?: "Customer" | "Supplier" | "Employee" | "Warehouse" | null
      party_id?: string | null
      party_name?: string | null
    }>
  ): { success: boolean; error?: string; entry?: JournalEntry; reversalEntry?: JournalEntry; autoRounded?: boolean; roundOffAmount?: number } {
    // 0a. Idempotency: Return existing journal entry if already recorded for this source_id
    if (entryData.source_id) {
      const existing = this.entries.find((e) => e.source_id === entryData.source_id)
      if (existing) {
        return { success: true, entry: existing }
      }
    }

    // 0. Locked Accounting Period Validation
    const entryDate = entryData.entry_date
    const closedPeriod = this.periods.find(
      (p) => p.is_closed && entryDate >= p.start_date && entryDate <= p.end_date
    )
    if (closedPeriod) {
      return {
        success: false,
        error: `Posting rejected: The transaction date (${entryDate}) falls inside a locked/closed accounting period (${closedPeriod.period_label}).`,
      }
    }

    if (this.companySettings.fiscal_lock_date && entryDate <= this.companySettings.fiscal_lock_date) {
      return {
        success: false,
        error: `Posting rejected: The transaction date (${entryDate}) falls inside a locked accounting period (Closed through ${this.companySettings.fiscal_lock_date}).`,
      }
    }

    // 1. Data-layer check: Reject if any selected account is inactive
    for (const line of rawLines) {
      const acc = this.accounts.find((a) => a.id === line.account_id || a.code === line.account_id)
      if (!acc) {
        return { success: false, error: `Account "${line.account_id}" does not exist in Chart of Accounts.` }
      }
      if (!acc.is_active) {
        return { success: false, error: `Posting rejected: Account "${acc.code} - ${acc.name}" is disabled.` }
      }

      // 2. HARD RULE ENFORCEMENT: Reject creating any line against Receivable, Payable, or Payroll Payable account without party reference
      const accCode = acc.code
      const accName = (acc.name || "").toLowerCase()
      const isReceivable = accCode === "1200" || accName.includes("receivable")
      const isPayable = accCode === "2000" || accName.includes("payable")
      const isPayrollPayable = accCode === "2100" || accCode === "2210" || accName.includes("payroll")

      if ((isReceivable || isPayable || isPayrollPayable) && !line.party_id && !line.party_name) {
        return {
          success: false,
          error: `Posting rejected: Account "${acc.code} - ${acc.name}" requires a Party Reference (Customer, Supplier, or Employee).`,
        }
      }
    }

    // 3. Round amounts to 2 decimal places before comparing
    let totalDebit = rawLines.reduce((sum, l) => sum + Math.round(l.debit_amount * 100) / 100, 0)
    let totalCredit = rawLines.reduce((sum, l) => sum + Math.round(l.credit_amount * 100) / 100, 0)

    totalDebit = Math.round(totalDebit * 100) / 100
    totalCredit = Math.round(totalCredit * 100) / 100

    const diff = Math.round(Math.abs(totalDebit - totalCredit) * 100) / 100
    let autoRounded = false
    let roundOffAmount = 0

    const finalLines = [...rawLines]

    // 4. Round off vs Imbalance tolerance
    if (diff > 0.01) {
      return {
        success: false,
        error: `Imbalance detected: Total Debits (${totalDebit.toFixed(2)} ${entryData.currency}) do not equal Total Credits (${totalCredit.toFixed(2)} ${entryData.currency}). Imbalance of ${diff.toFixed(2)} ${entryData.currency}.`,
      }
    } else if (diff > 0 && diff <= 0.01) {
      // Auto-add balancing line to Round Off account (acc-5990 / code 5990)
      autoRounded = true
      roundOffAmount = diff
      const roundOffAcc = this.accounts.find((a) => a.code === "5990" || a.id === "acc-5990") || this.accounts[0]
      if (totalDebit < totalCredit) {
        finalLines.push({
          account_id: roundOffAcc.id,
          debit_amount: diff,
          credit_amount: 0,
          warehouse_id: null,
        })
      } else {
        finalLines.push({
          account_id: roundOffAcc.id,
          debit_amount: 0,
          credit_amount: diff,
          warehouse_id: null,
        })
      }
    }

    // Generate Entry ID safely by checking max numeric suffix and avoiding duplicates
    let maxJeNum = 0
    const currentYear = new Date().getFullYear()
    for (const ent of this.entries) {
      if (ent.id) {
        const match = ent.id.match(/\bJE-\d{4}-(\d+)/) || ent.id.match(/\d+$/)
        if (match) {
          const val = parseInt(match[1] || match[0], 10)
          if (!isNaN(val) && val > maxJeNum && val < 9000000) {
            maxJeNum = val
          }
        }
      }
    }
    let nextJeNum = Math.max(maxJeNum + 1, this.entries.length + 1)
    const uniqueSuffix = Date.now().toString().slice(-4)
    let newEntryId = `JE-${currentYear}-${String(nextJeNum).padStart(3, "0")}-${uniqueSuffix}`
    while (this.entries.some((e) => e.id === newEntryId)) {
      nextJeNum++
      newEntryId = `JE-${currentYear}-${String(nextJeNum).padStart(3, "0")}-${Date.now().toString().slice(-4)}`
    }

    const newEntry: JournalEntry = {
      id: newEntryId,
      entry_date: entryData.entry_date,
      description: entryData.description,
      source_type: entryData.source_type,
      source_id: entryData.source_id ?? null,
      created_by: entryData.created_by,
      currency: entryData.currency,
      exchange_rate: entryData.exchange_rate,
      is_reversal_of: entryData.is_reversal_of ?? null,
    }

    const createdLines: JournalEntryLine[] = finalLines.map((fl, idx) => ({
      id: `JEL-${Date.now()}-${idx}`,
      journal_entry_id: newEntryId,
      account_id: fl.account_id,
      debit_amount: Math.round(fl.debit_amount * 100) / 100,
      credit_amount: Math.round(fl.credit_amount * 100) / 100,
      currency: entryData.currency,
      exchange_rate_at_time: entryData.exchange_rate,
      warehouse_id: fl.warehouse_id ?? null,
      party_type: fl.party_type ?? null,
      party_id: fl.party_id ?? null,
      party_name: fl.party_name ?? null,
    }))

    // Auto-Reversal Generation for Accruals
    let reversalEntry: JournalEntry | null = null
    let reversalLines: JournalEntryLine[] = []

    if (entryData.auto_reverse) {
      let revDate = entryData.reversal_date
      if (!revDate) {
        const [yStr, mStr] = entryData.entry_date.split("-")
        const y = parseInt(yStr, 10)
        const m = parseInt(mStr, 10)
        const nextM = m === 12 ? 1 : m + 1
        const nextY = m === 12 ? y + 1 : y
        revDate = `${nextY}-${String(nextM).padStart(2, "0")}-01`
      }

      nextJeNum++
      const revSuffix = (Date.now() + 1).toString().slice(-4)
      let revJeId = `JE-${currentYear}-${String(nextJeNum).padStart(3, "0")}-${revSuffix}`
      while (this.entries.some((e) => e.id === revJeId) || revJeId === newEntryId) {
        nextJeNum++
        revJeId = `JE-${currentYear}-${String(nextJeNum).padStart(3, "0")}-${(Date.now() + 2).toString().slice(-4)}`
      }

      reversalEntry = {
        id: revJeId,
        entry_date: revDate,
        description: `Auto-Reversal of ${newEntryId}: ${entryData.description}`,
        source_type: "Reversal",
        source_id: newEntryId,
        created_by: entryData.created_by,
        currency: entryData.currency,
        exchange_rate: entryData.exchange_rate,
        is_reversal_of: newEntryId,
      }

      newEntry.auto_reverse = true
      newEntry.reversal_date = revDate
      newEntry.reversed_by_id = revJeId

      reversalLines = finalLines.map((fl, idx) => ({
        id: `JEL-${Date.now()}-rev-${idx}`,
        journal_entry_id: revJeId,
        account_id: fl.account_id,
        debit_amount: Math.round(fl.credit_amount * 100) / 100,
        credit_amount: Math.round(fl.debit_amount * 100) / 100,
        currency: entryData.currency,
        exchange_rate_at_time: entryData.exchange_rate,
        warehouse_id: fl.warehouse_id ?? null,
        party_type: fl.party_type ?? null,
        party_id: fl.party_id ?? null,
        party_name: fl.party_name ?? null,
      }))
    }

    if (reversalEntry) {
      this.entries = [newEntry, reversalEntry, ...this.entries]
      this.lines = [...createdLines, ...reversalLines, ...this.lines]
    } else {
      this.entries = [newEntry, ...this.entries]
      this.lines = [...createdLines, ...this.lines]
    }

    this.notify(true)
    return { success: true, entry: newEntry, reversalEntry: reversalEntry || undefined, autoRounded, roundOffAmount }
  }

  public validateVoucher(lines: any[]) {
    return validateJournalVoucher(lines)
  }

  // --- Peachtree / Beginning Balances Cutover ---
  public getBeginningBalances(): {
    entry: JournalEntry | null
    asOfDate: string
    balances: Record<string, { debit: number; credit: number }>
    notes: string
  } {
    const openingEntry = this.entries.find(
      (e) =>
        e.source_type === "Beginning Balance" ||
        e.id === "JE-OPENING-BALANCES" ||
        e.description.toLowerCase().includes("beginning balance") ||
        e.description.toLowerCase().includes("peachtree cutover")
    )
    if (!openingEntry) {
      return {
        entry: null,
        asOfDate: `${new Date().getFullYear()}-01-01`,
        balances: {},
        notes: "",
      }
    }

    const openingLines = this.lines.filter((l) => l.journal_entry_id === openingEntry.id)
    const balances: Record<string, { debit: number; credit: number }> = {}
    for (const l of openingLines) {
      balances[l.account_id] = {
        debit: l.debit_amount || 0,
        credit: l.credit_amount || 0,
      }
    }

    return {
      entry: openingEntry,
      asOfDate: openingEntry.entry_date,
      balances,
      notes: openingEntry.description,
    }
  }

  public async saveBeginningBalances(params: {
    asOfDate: string
    balances: Array<{ account_id: string; debit_amount: number; credit_amount: number }>
    notes?: string
    created_by?: string
  }): Promise<{ success: boolean; entry?: JournalEntry; error?: string }> {
    const { asOfDate, balances, notes, created_by } = params

    // Filter non-zero lines
    const activeLines = balances.filter(
      (b) => (Number(b.debit_amount) > 0 || Number(b.credit_amount) > 0)
    )

    if (activeLines.length < 2) {
      return {
        success: false,
        error: "At least two non-zero accounts (Debit and Credit) are required to establish beginning balances.",
      }
    }

    const totalDebit = activeLines.reduce((sum, l) => sum + (Number(l.debit_amount) || 0), 0)
    const totalCredit = activeLines.reduce((sum, l) => sum + (Number(l.credit_amount) || 0), 0)
    const diff = Math.abs(totalDebit - totalCredit)

    if (diff > 0.01) {
      return {
        success: false,
        error: `Trial Balance Out of Balance: Total Debits (ETB ${totalDebit.toLocaleString(undefined, { minimumFractionDigits: 2 })}) does not equal Total Credits (ETB ${totalCredit.toLocaleString(undefined, { minimumFractionDigits: 2 })}). Difference: ETB ${diff.toFixed(2)}.`,
      }
    }

    const existingEntry = this.entries.find(
      (e) =>
        e.source_type === "Beginning Balance" ||
        e.id === "JE-OPENING-BALANCES" ||
        e.description.toLowerCase().includes("beginning balance")
    )

    const entryId = existingEntry ? existingEntry.id : "JE-OPENING-BALANCES"
    const entryDescription = notes || "Beginning Balances - Peachtree / Sage 50 Cutover"

    const openingEntry: JournalEntry = {
      id: entryId,
      entry_date: asOfDate,
      description: entryDescription,
      source_type: "Beginning Balance",
      source_id: "PEACHTREE-CUTOVER",
      created_by: created_by || "Finance Admin",
      currency: "ETB",
      exchange_rate: 1.0,
      is_reversal_of: null,
    }

    const newLines: JournalEntryLine[] = activeLines.map((b, idx) => ({
      id: `JEL-OPENING-${idx + 1}-${Date.now().toString().slice(-4)}`,
      journal_entry_id: entryId,
      account_id: b.account_id,
      debit_amount: Math.round(Number(b.debit_amount) * 100) / 100,
      credit_amount: Math.round(Number(b.credit_amount) * 100) / 100,
      currency: "ETB",
      exchange_rate_at_time: 1.0,
      warehouse_id: null,
      party_type: null,
      party_id: null,
      party_name: null,
    }))

    // Remove old opening entry lines and replace with new lines
    this.lines = this.lines.filter((l) => l.journal_entry_id !== entryId)
    this.lines = [...newLines, ...this.lines]

    // Update or insert opening entry
    if (existingEntry) {
      this.entries = this.entries.map((e) => (e.id === entryId ? openingEntry : e))
    } else {
      this.entries = [openingEntry, ...this.entries]
    }

    // Persist changes atomically to server
    try {
      await postBeginningBalances({
        asOfDate,
        balances: activeLines,
        notes: entryDescription,
        created_by: created_by || "Finance Admin",
      })
    } catch (saveErr: any) {
      console.error("[saveBeginningBalances] API persistence warning:", saveErr)
    }

    this.notify(false)
    return { success: true, entry: openingEntry }
  }

  // --- Peachtree Partner Beginning Balances (A/R & A/P Sub-Ledger) ---
  public getPartnerBeginningBalances(type: "Customer" | "Supplier"): PartnerBeginningBalanceItem[] {
    const openingInvoices = this.invoices.filter(
      (inv) =>
        inv.party_type === type &&
        (inv.is_beginning_balance ||
          inv.id.startsWith("INV-CUTOVER-") ||
          inv.id.startsWith("BILL-CUTOVER-") ||
          inv.notes?.toLowerCase().includes("beginning balance") ||
          inv.notes?.toLowerCase().includes("peachtree cutover"))
    )

    return openingInvoices.map((inv) => ({
      partner_id: (type === "Customer" ? inv.sales_order_id : inv.purchase_order_id) || inv.id,
      partner_name: (type === "Customer" ? inv.customer_name : inv.supplier_name) || "",
      partner_type: type,
      invoice_number: inv.invoice_number,
      invoice_date: inv.issue_date,
      due_date: inv.due_date,
      amount: inv.total,
      terms: inv.payment_terms || "Net 30 Days",
      notes: inv.notes || "",
    }))
  }

  public savePartnerBeginningBalances(
    type: "Customer" | "Supplier",
    items: PartnerBeginningBalanceItem[],
    cutoverDate: string
  ): { success: boolean; count: number; error?: string } {
    // 1. Remove existing opening invoices for this partner type
    this.invoices = this.invoices.filter(
      (inv) =>
        !(
          inv.party_type === type &&
          (inv.is_beginning_balance ||
            inv.id.startsWith("INV-CUTOVER-") ||
            inv.id.startsWith("BILL-CUTOVER-") ||
            inv.notes?.toLowerCase().includes("beginning balance") ||
            inv.notes?.toLowerCase().includes("peachtree cutover"))
        )
    )

    // 2. Map items to canonical invoices
    const newInvoices: Invoice[] = items
      .filter((it) => it.amount > 0 && it.invoice_number.trim() && it.partner_name.trim())
      .map((it, idx) => {
        const prefix = type === "Customer" ? "INV-CUTOVER" : "BILL-CUTOVER"
        const id = `${prefix}-${Date.now().toString().slice(-4)}-${idx + 1}`
        return {
          id,
          invoice_number: it.invoice_number.trim(),
          invoice_type: type === "Customer" ? "Sales" : "Purchase",
          party_type: type,
          customer_name: type === "Customer" ? it.partner_name.trim() : "",
          supplier_name: type === "Supplier" ? it.partner_name.trim() : "",
          issue_date: it.invoice_date || cutoverDate,
          due_date: it.due_date || it.invoice_date || cutoverDate,
          currency: "ETB",
          line_items: [
            {
              description: it.notes || `Peachtree Cutover ${type} Opening Balance (${it.invoice_number})`,
              quantity: 1,
              unit_price: it.amount,
              line_total: it.amount,
            },
          ],
          subtotal: it.amount,
          tax_amount: 0,
          discount_amount: 0,
          payment_terms: it.terms || "Net 30 Days",
          notes: it.notes || `Peachtree / Sage 50 Cutover ${type} Beginning Balance`,
          total: it.amount,
          amount_paid: 0,
          balance_due: it.amount,
          settlement_status: "Unpaid",
          status: "Sent",
          is_beginning_balance: true,
        }
      })

    this.invoices = [...newInvoices, ...this.invoices]
    void persistResources([{ resource: "invoices", items: this.invoices }])
    this.notify()
    return { success: true, count: newInvoices.length }
  }

  // --- Canonical Executive Financial Metrics Engine ---
  public getFinancialMetrics(): FinancialMetrics {
    const accountById = new Map<string, AccountItem>()
    for (const account of this.accounts) {
      if (account.id) {
        accountById.set(account.id, account)
        accountById.set(account.id.toLowerCase(), account)
        accountById.set(account.id.replace(/^ACC-/i, ""), account)
        accountById.set(account.id.replace(/^ACC-/i, "").toLowerCase(), account)
        accountById.set(`ACC-${account.id}`, account)
      }
      if (account.code) {
        accountById.set(account.code, account)
        accountById.set(account.code.toLowerCase(), account)
        accountById.set(account.code.replace(/^ACC-/i, ""), account)
        accountById.set(account.code.replace(/^ACC-/i, "").toLowerCase(), account)
        accountById.set(`ACC-${account.code}`, account)
      }
      if (account.name) {
        accountById.set(account.name.toLowerCase(), account)
      }
    }
    const excludedAccIds = new Set(this.companySettings.kpi_excluded_account_ids || [])

    // Priority 1: Check glMappings for KPI stat rules
    const revMapping = this.glMappings.find((m) => m.id === "kpi_stat_operating_revenue")
    const cogsMapping = this.glMappings.find((m) => m.id === "kpi_stat_cost_of_goods_sold")
    const cashMapping = this.glMappings.find((m) => m.id === "kpi_stat_cash_position")

    // Helper to parse comma/space/wildcard prefixes into clean match strings
    const parsePrefixes = (raw?: string | null, fallback: string = "") => {
      const src = (raw || fallback || "").trim()
      return src
        .split(/[,|\s]+/)
        .map((p) => p.replace(/\*$/, "").trim())
        .filter(Boolean)
    }

    // Extract prefixes or specific account codes
    const isRevMulti = Boolean(revMapping?.account_code && (revMapping.account_code.includes("*") || revMapping.account_code.includes(",")))
    const revPrefixes = parsePrefixes(revMapping?.account_code || this.companySettings.kpi_revenue_group_prefix, "4")
    const revSpecificAcc = !isRevMulti && revMapping && revMapping.account_code ? revMapping.account_code : null

    const isCogsMulti = Boolean(cogsMapping?.account_code && (cogsMapping.account_code.includes("*") || cogsMapping.account_code.includes(",")))
    const cogsPrefixes = parsePrefixes(cogsMapping?.account_code || this.companySettings.kpi_cogs_group_prefix, "5")
    const cogsSpecificAcc = !isCogsMulti && cogsMapping && cogsMapping.account_code ? cogsMapping.account_code : null

    const isCashMulti = Boolean(cashMapping?.account_code && (cashMapping.account_code.includes("*") || cashMapping.account_code.includes(",")))
    const cashPrefixes = parsePrefixes(cashMapping?.account_code || this.companySettings.kpi_cash_group_code, "1000")
    const cashSpecificAcc = !isCashMulti && cashMapping && cashMapping.account_code ? cashMapping.account_code : null

    let totalRevenue = 0
    let totalCogs = 0
    let totalExpenses = 0
    let operatingExpenses = 0
    let cashDebits = 0
    let cashCredits = 0

    if (this.lines.length > 0) {
      for (const line of this.lines) {
        const cleanAccountId = line.account_id ? String(line.account_id).trim() : ""
        let account = accountById.get(cleanAccountId) || 
                      accountById.get(cleanAccountId.toLowerCase()) || 
                      accountById.get(cleanAccountId.replace(/^ACC-/i, "")) || 
                      accountById.get(cleanAccountId.replace(/^ACC-/i, "").toLowerCase()) || 
                      accountById.get(`ACC-${cleanAccountId}`)
        
        // If not found in loaded chart of accounts, infer from code prefix
        if (!account && cleanAccountId) {
          const codeOnly = cleanAccountId.replace(/^ACC-/i, "")
          if (codeOnly.startsWith("4")) {
            account = { id: cleanAccountId, code: codeOnly, name: "Revenue", account_type: "Revenue", parent_account_id: null, is_active: true }
          } else if (codeOnly.startsWith("5")) {
            account = { id: cleanAccountId, code: codeOnly, name: "Cost of Goods Sold", account_type: "Expense", peachtree_type: "Cost of Sales", parent_account_id: null, is_active: true }
          } else if (codeOnly.startsWith("6") || codeOnly.startsWith("7") || codeOnly.startsWith("8")) {
            account = { id: cleanAccountId, code: codeOnly, name: "Operating Expense", account_type: "Expense", parent_account_id: null, is_active: true }
          } else if (codeOnly.startsWith("1000") || codeOnly.startsWith("10")) {
            account = { id: cleanAccountId, code: codeOnly, name: "Cash / Bank", account_type: "Asset", peachtree_type: "Cash", parent_account_id: null, is_active: true }
          }
        }

        if (!account) continue
        if (excludedAccIds.has(account.id) || excludedAccIds.has(account.code)) continue

        const code = account.code || ""
        const isRev = revSpecificAcc
          ? (account.id === revSpecificAcc || code === revSpecificAcc)
          : (account.account_type === "Revenue" || revPrefixes.some((p) => code.startsWith(p)))

        const isCogs = cogsSpecificAcc
          ? (account.id === cogsSpecificAcc || code === cogsSpecificAcc)
          : (cogsPrefixes.some((p) => code.startsWith(p)) || isCogsAccount(account))

        if (isRev) {
          totalRevenue += Number(line.credit_amount || 0) - Number(line.debit_amount || 0)
        } else if (account.account_type === "Expense" || code.startsWith("5") || code.startsWith("6") || code.startsWith("7") || code.startsWith("8")) {
          const amt = Number(line.debit_amount || 0) - Number(line.credit_amount || 0)
          totalExpenses += amt
          if (isCogs) {
            totalCogs += amt
          } else {
            operatingExpenses += amt
          }
        } else if (
          (account.account_type === "Asset" || code.startsWith("1")) &&
          (cashSpecificAcc
            ? (account.id === cashSpecificAcc || code === cashSpecificAcc)
            : (account.peachtree_type === "Cash" ||
                cashPrefixes.some((p) => code.startsWith(p)) ||
                /cash|bank|cbe|boa|aib|abay|unb|cbo|ahadu|oib/i.test(account.name || "")))
        ) {
          cashDebits += Number(line.debit_amount || 0)
          cashCredits += Number(line.credit_amount || 0)
        }
      }
    }

    // Granular Fallback for COGS if GL lines don't have COGS posted
    if (totalCogs === 0) {
      const activeIssues = (erpStore.getSalesIssues() || []).filter((si: any) => si.status !== "Cancelled")
      for (const si of activeIssues) {
        const entries = typeof si.account_entries === "string" ? JSON.parse(si.account_entries || "{}") : si.account_entries
        if (entries?.cogs_lines && entries.cogs_lines.length > 0) {
          totalCogs += entries.cogs_lines.reduce((s: number, l: any) => s + Number(l.debit || 0), 0)
        } else if (Array.isArray(si.items) && si.items.length > 0) {
          for (const it of si.items) {
            const qty = Number(it.quantity || it.qty || 0)
            const unitCost = Number(it.unit_cost ?? it.cost_price ?? (it.unit_price ? it.unit_price * 0.7 : 0))
            totalCogs += qty * unitCost
          }
        } else if (Number(si.total_amount || 0) > 0) {
          totalCogs += Number(si.total_amount) * 0.7
        }
      }
      totalExpenses += totalCogs
    }

    // Granular Fallback for Revenue if GL lines don't have Revenue posted
    if (totalRevenue === 0) {
      const activeIssues = (erpStore.getSalesIssues() || []).filter((si: any) => si.status !== "Cancelled")
      for (const si of activeIssues) {
        totalRevenue += Number(si.total_amount || 0)
      }
      if (totalRevenue === 0) {
        for (const inv of this.invoices) {
          if (inv.status !== "Void") {
            totalRevenue += Number(inv.total || inv.subtotal || 0)
          }
        }
      }
    }

    // Granular Fallback for Cash Position if GL lines don't have Cash lines posted
    if (cashDebits === 0 && cashCredits === 0) {
      const activeIssues = (erpStore.getSalesIssues() || []).filter((si: any) => si.status !== "Cancelled")
      for (const si of activeIssues) {
        const rev = Number(si.total_amount || 0)
        if (si.payment_type === "Cash" || si.payment_status === "Paid" || si.settlement_status === "Fully Settled" || !si.payment_type?.toLowerCase().includes("credit")) {
          cashDebits += rev
        }
      }
      // Operational Expenses
      for (const exp of this.expenses) {
        if (exp.status !== "REJECTED") {
          const amt = Number(exp.amount || exp.net_disbursed || 0)
          cashCredits += amt
        }
      }
      // Operational Payments
      for (const p of this.payments) {
        if (p.direction === "Received") {
          cashDebits += Number(p.amount || 0)
        } else if (p.direction === "Made") {
          cashCredits += Number(p.amount || 0)
        }
      }
    }

    // Granular Fallback for Operating Expenses if GL lines don't have Operating Expense lines posted
    if (operatingExpenses === 0) {
      for (const exp of this.expenses) {
        if (exp.status !== "REJECTED") {
          const amt = Number(exp.amount || exp.net_disbursed || 0)
          operatingExpenses += amt
          totalExpenses += amt
        }
      }
    }

    const grossProfit = Math.max(0, totalRevenue - totalCogs)
    const grossMargin = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0
    const netProfit = totalRevenue - (totalCogs + operatingExpenses)
    const netMargin = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0
    const cashPosition = cashDebits - cashCredits

    return {
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      totalCogs: Math.round(totalCogs * 100) / 100,
      totalExpenses: Math.round(totalExpenses * 100) / 100,
      operatingExpenses: Math.round(operatingExpenses * 100) / 100,
      grossProfit: Math.round(grossProfit * 100) / 100,
      grossMargin: Math.round(grossMargin * 10) / 10,
      netProfit: Math.round(netProfit * 100) / 100,
      netMargin: Math.round(netMargin * 10) / 10,
      cashPosition: Math.round(cashPosition * 100) / 100,
      cashDebits: Math.round(cashDebits * 100) / 100,
      cashCredits: Math.round(cashCredits * 100) / 100,
      isCashNegative: cashPosition < 0,
    }
  }

  // --- A/R and A/P Aging Engines ---
  public getArAging(asOfDate: string = new Date().toISOString().slice(0, 10)) {
    const asOfTime = new Date(asOfDate).getTime()
    const unpaidInvoices = this.invoices.filter(
      (inv) =>
        inv.party_type === "Customer" &&
        inv.status !== "Paid" &&
        inv.status !== "Void" &&
        (inv.balance_due || inv.total) > 0
    )

    let total = 0
    let current_0_30 = 0
    let past_31_60 = 0
    let past_61_90 = 0
    let past_90_plus = 0

    const customerMap: Record<
      string,
      {
        customer_name: string
        current_0_30: number
        past_31_60: number
        past_61_90: number
        past_90_plus: number
        total: number
      }
    > = {}

    for (const inv of unpaidInvoices) {
      const balance = inv.balance_due || inv.total || 0
      const invDate = inv.issue_date || inv.due_date || asOfDate
      const invTime = new Date(invDate).getTime()
      const diffDays = Math.max(0, Math.floor((asOfTime - invTime) / (1000 * 60 * 60 * 24)))

      total += balance
      const cName = inv.customer_name || "Unknown Customer"
      if (!customerMap[cName]) {
        customerMap[cName] = {
          customer_name: cName,
          current_0_30: 0,
          past_31_60: 0,
          past_61_90: 0,
          past_90_plus: 0,
          total: 0,
        }
      }
      customerMap[cName].total += balance

      if (diffDays <= 30) {
        current_0_30 += balance
        customerMap[cName].current_0_30 += balance
      } else if (diffDays <= 60) {
        past_31_60 += balance
        customerMap[cName].past_31_60 += balance
      } else if (diffDays <= 90) {
        past_61_90 += balance
        customerMap[cName].past_61_90 += balance
      } else {
        past_90_plus += balance
        customerMap[cName].past_90_plus += balance
      }
    }

    return {
      asOfDate,
      total: Math.round(total * 100) / 100,
      current_0_30: Math.round(current_0_30 * 100) / 100,
      past_31_60: Math.round(past_31_60 * 100) / 100,
      past_61_90: Math.round(past_61_90 * 100) / 100,
      past_90_plus: Math.round(past_90_plus * 100) / 100,
      customers: Object.values(customerMap),
    }
  }

  public getApAging(asOfDate: string = new Date().toISOString().slice(0, 10)) {
    const asOfTime = new Date(asOfDate).getTime()
    const unpaidBills = this.invoices.filter(
      (inv) =>
        inv.party_type === "Supplier" &&
        inv.status !== "Paid" &&
        inv.status !== "Void" &&
        (inv.balance_due || inv.total) > 0
    )

    let total = 0
    let current_0_30 = 0
    let past_31_60 = 0
    let past_61_90 = 0
    let past_90_plus = 0

    const supplierMap: Record<
      string,
      {
        supplier_name: string
        current_0_30: number
        past_31_60: number
        past_61_90: number
        past_90_plus: number
        total: number
      }
    > = {}

    for (const inv of unpaidBills) {
      const balance = inv.balance_due || inv.total || 0
      const invDate = inv.issue_date || inv.due_date || asOfDate
      const invTime = new Date(invDate).getTime()
      const diffDays = Math.max(0, Math.floor((asOfTime - invTime) / (1000 * 60 * 60 * 24)))

      total += balance
      const sName = inv.supplier_name || "Unknown Supplier"
      if (!supplierMap[sName]) {
        supplierMap[sName] = {
          supplier_name: sName,
          current_0_30: 0,
          past_31_60: 0,
          past_61_90: 0,
          past_90_plus: 0,
          total: 0,
        }
      }
      supplierMap[sName].total += balance

      if (diffDays <= 30) {
        current_0_30 += balance
        supplierMap[sName].current_0_30 += balance
      } else if (diffDays <= 60) {
        past_31_60 += balance
        supplierMap[sName].past_31_60 += balance
      } else if (diffDays <= 90) {
        past_61_90 += balance
        supplierMap[sName].past_61_90 += balance
      } else {
        past_90_plus += balance
        supplierMap[sName].past_90_plus += balance
      }
    }

    return {
      asOfDate,
      total: Math.round(total * 100) / 100,
      current_0_30: Math.round(current_0_30 * 100) / 100,
      past_31_60: Math.round(past_31_60 * 100) / 100,
      past_61_90: Math.round(past_61_90 * 100) / 100,
      past_90_plus: Math.round(past_90_plus * 100) / 100,
      suppliers: Object.values(supplierMap),
    }
  }

  // --- GL Control Account Balance Helper ---
  public getControlAccountBalance(accountCodePrefix: "1100" | "2000" | "1200" | string): number {
    const matchingAccounts = this.accounts.filter(
      (a) =>
        a.code === accountCodePrefix ||
        (a?.code || "").startsWith(`${accountCodePrefix}-`) ||
        (a?.code || "").startsWith(accountCodePrefix)
    )
    const matchingIds = new Set(
      matchingAccounts.map((a) => a.id).concat(matchingAccounts.map((a) => a.code))
    )

    let net = 0
    for (const line of this.lines) {
      if (matchingIds.has(line.account_id)) {
        if (accountCodePrefix === "2000") {
          // Liabilities (Accounts Payable) are normal Credit balance
          net += (Number(line.credit_amount) || 0) - (Number(line.debit_amount) || 0)
        } else {
          // Assets (AR 1100, Inventory 1200) are normal Debit balance
          net += (Number(line.debit_amount) || 0) - (Number(line.credit_amount) || 0)
        }
      }
    }
    return Math.round(net * 100) / 100
  }

  // --- Bank Account Reconciliation Engine ---
  public reconcileBankAccount(params: {
    account_id: string
    statement_date: string
    statement_balance: number
    cleared_line_ids: string[]
    gl_balance?: number
    cleared_deposits_count?: number
    cleared_deposits_total?: number
    cleared_checks_count?: number
    cleared_checks_total?: number
    cleared_balance?: number
    unreconciled_difference?: number
    service_charge?: { amount: number; date: string; account_id?: string }
    interest_income?: { amount: number; date: string; account_id?: string }
    reconciled_by?: string
  }): { success: boolean; record?: BankReconciliationRecord; error?: string } {
    const {
      account_id,
      statement_date,
      statement_balance,
      cleared_line_ids,
      gl_balance = 0,
      cleared_deposits_count = 0,
      cleared_deposits_total = 0,
      cleared_checks_count = cleared_line_ids.length,
      cleared_checks_total = 0,
      cleared_balance = statement_balance,
      unreconciled_difference = 0,
      service_charge,
      interest_income,
      reconciled_by = "Finance Admin",
    } = params

    const bankAcc = this.accounts.find((a) => a.id === account_id || a.code === account_id)
    if (!bankAcc) {
      return { success: false, error: "Selected Bank / Cash account does not exist in Chart of Accounts." }
    }

    // 1. Mark selected lines as cleared
    const clearedSet = new Set(cleared_line_ids)
    this.lines = this.lines.map((l) => {
      if (clearedSet.has(l.id)) {
        return {
          ...l,
          is_cleared: true,
          cleared_date: statement_date,
        }
      }
      return l
    })

    // 2. Post Bank Service Charge if specified > 0
    if (service_charge && service_charge.amount > 0) {
      const chargeExpAcc = this.getMappedAccount("bank_service_charge_expense", "8000-25")

      this.postJournalEntry(
        {
          entry_date: service_charge.date || statement_date,
          description: `Bank Service Charge - ${bankAcc.name} (${statement_date})`,
          source_type: "Manual Adjustment",
          source_id: `SC-${statement_date.replace(/-/g, "")}`,
          created_by: reconciled_by,
          currency: "ETB",
          exchange_rate: 1.0,
        },
        [
          { account_id: chargeExpAcc.id, debit_amount: service_charge.amount, credit_amount: 0 },
          { account_id: bankAcc.id, debit_amount: 0, credit_amount: service_charge.amount },
        ]
      )
      const latestJe = this.entries[0]
      if (latestJe) {
        this.lines = this.lines.map((l) =>
          l.journal_entry_id === latestJe.id && l.account_id === bankAcc.id
            ? { ...l, is_cleared: true, cleared_date: statement_date }
            : l
        )
      }
    }

    // 3. Post Interest Income if specified > 0
    if (interest_income && interest_income.amount > 0) {
      const interestRevAcc = this.getMappedAccount("bank_interest_income", "4200")

      this.postJournalEntry(
        {
          entry_date: interest_income.date || statement_date,
          description: `Interest Income - ${bankAcc.name} (${statement_date})`,
          source_type: "Manual Adjustment",
          source_id: `INT-${statement_date.replace(/-/g, "")}`,
          created_by: reconciled_by,
          currency: "ETB",
          exchange_rate: 1.0,
        },
        [
          { account_id: bankAcc.id, debit_amount: interest_income.amount, credit_amount: 0 },
          { account_id: interestRevAcc.id, debit_amount: 0, credit_amount: interest_income.amount },
        ]
      )
      const latestJe = this.entries[0]
      if (latestJe) {
        this.lines = this.lines.map((l) =>
          l.journal_entry_id === latestJe.id && l.account_id === bankAcc.id
            ? { ...l, is_cleared: true, cleared_date: statement_date }
            : l
        )
      }
    }

    // 4. Record Reconciliation History
    const record: BankReconciliationRecord = {
      id: `RECON-${bankAcc.code}-${statement_date.replace(/-/g, "")}-${Date.now().toString().slice(-4)}`,
      account_id: bankAcc.id,
      statement_date,
      statement_balance,
      gl_balance,
      cleared_deposits_count,
      cleared_deposits_total,
      cleared_checks_count,
      cleared_checks_total,
      service_charges: service_charge?.amount || 0,
      interest_earned: interest_income?.amount || 0,
      cleared_balance,
      unreconciled_difference,
      reconciled_by,
      created_at: new Date().toISOString(),
    }

    this.bankReconciliations = [record, ...this.bankReconciliations]
    try {
      localStorage.setItem("hkc_bank_reconciliations", JSON.stringify(this.bankReconciliations))
    } catch {}

    void persistResources([{ resource: "journal_entry_lines", items: this.lines }])
    this.notify()
    return { success: true, record }
  }

  public getBankReconciliationHistory(accountId?: string): BankReconciliationRecord[] {
    if (this.bankReconciliations.length === 0) {
      try {
        const saved = localStorage.getItem("hkc_bank_reconciliations")
        if (saved) {
          this.bankReconciliations = JSON.parse(saved)
        }
      } catch {}
    }
    if (!accountId || accountId === "ALL") {
      return [...this.bankReconciliations]
    }
    return this.bankReconciliations.filter((r) => r.account_id === accountId)
  }

  // --- Accounting Period Lock & Guard Methods ---
  public lockPeriod(lockedUntilDate: string, reason?: string) {
    this.companySettings = {
      ...this.companySettings,
      fiscal_lock_date: lockedUntilDate,
      fiscal_lock_reason: reason || `Accounting period locked through ${lockedUntilDate}`,
    }
    void updateResource("company_settings", "default", { id: "default", ...this.companySettings }).catch((err) =>
      console.warn("Failed persisting period lock:", err)
    )
    this.notify()
  }

  public unlockPeriod() {
    this.companySettings = {
      ...this.companySettings,
      fiscal_lock_date: undefined,
      fiscal_lock_reason: undefined,
    }
    void updateResource("company_settings", "default", { id: "default", ...this.companySettings }).catch((err) =>
      console.warn("Failed persisting period unlock:", err)
    )
    this.notify()
  }

  public getPeriodLockStatus(): PeriodLockStatus {
    return {
      is_locked: Boolean(this.companySettings.fiscal_lock_date),
      locked_until_date: this.companySettings.fiscal_lock_date,
      reason: this.companySettings.fiscal_lock_reason,
    }
  }

  // --- Reversal Action ---
  public reverseJournalEntry(
    targetEntryId: string,
    targetLineId?: string
  ): { success: boolean; reversalEntry?: JournalEntry; error?: string } {
    const originalEntry = this.entries.find((e) => e.id === targetEntryId)
    if (!originalEntry) {
      return { success: false, error: "Original journal entry not found." }
    }

    const originalLines = this.lines.filter((l) => l.journal_entry_id === targetEntryId)
    if (originalLines.length === 0) {
      return { success: false, error: "Original journal entry lines not found." }
    }

    let linesToReverse = originalLines
    if (targetLineId) {
      linesToReverse = originalLines.filter((l) => l.id === targetLineId)
      if (linesToReverse.length === 0) {
        return { success: false, error: "Target line not found for partial reversal." }
      }
    }

    // Build swapped lines preserving party references
    const reversedRawLines = linesToReverse.map((l) => ({
      account_id: l.account_id,
      debit_amount: l.credit_amount, // SWAPPED
      credit_amount: l.debit_amount, // SWAPPED
      warehouse_id: l.warehouse_id,
      party_type: l.party_type,
      party_id: l.party_id,
      party_name: l.party_name,
    }))

    const desc = targetLineId
      ? `Partial Reversal of ${originalEntry.id} line ${targetLineId}`
      : `Reversal of Entry ${originalEntry.id}: ${originalEntry.description}`

    const result = this.postJournalEntry(
      {
        entry_date: new Date().toISOString().split("T")[0],
        description: desc,
        source_type: "Reversal",
        source_id: originalEntry.id,
        created_by: "System Auditor",
        currency: originalEntry.currency,
        exchange_rate: originalEntry.exchange_rate,
        is_reversal_of: originalEntry.id,
      },
      reversedRawLines
    )

    if (result.success && result.entry) {
      return { success: true, reversalEntry: result.entry }
    }
    return { success: false, error: result.error || "Failed to post reversal entry." }
  }

  // --- Delete Journal Entry Action ---
  public async deleteJournalEntry(entryId: string): Promise<{ success: boolean }> {
    const entryLines = this.lines.filter((l) => l.journal_entry_id === entryId)
    this.entries = this.entries.filter((e) => e.id !== entryId)
    this.lines = this.lines.filter((l) => l.journal_entry_id !== entryId)
    this.notify()

    try {
      await deleteResource("journal_entries", entryId)
      for (const line of entryLines) {
        await deleteResource("journal_entry_lines", line.id)
      }
    } catch (err) {
      console.warn(`[FinanceStore] Could not delete journal entry ${entryId} from backend:`, err)
    }

    return { success: true }
  }

  public async deleteJournalEntriesBySource(sourceType: string, sourceId: string): Promise<{ success: boolean }> {
    const matchingEntries = this.entries.filter((e) => e.source_type === sourceType && e.source_id === sourceId)
    const matchingIds = new Set(matchingEntries.map((e) => e.id))
    const linesToDelete = this.lines.filter((l) => matchingIds.has(l.journal_entry_id))

    this.entries = this.entries.filter((e) => !matchingIds.has(e.id))
    this.lines = this.lines.filter((l) => !matchingIds.has(l.journal_entry_id))
    this.notify()

    try {
      for (const entry of matchingEntries) {
        await deleteResource("journal_entries", entry.id)
      }
      for (const line of linesToDelete) {
        await deleteResource("journal_entry_lines", line.id)
      }
    } catch (err) {
      console.warn(`[FinanceStore] Could not delete journal entries for source ${sourceId}:`, err)
    }

    return { success: true }
  }

  /**
   * Permanently purges all inventory valuation journal entries and lines associated with a deleted product, batch, or entry.
   * This automatically deducts the valuation from the Stock Asset COA account (1400-01 / 1410-01) and balances Trial Balance.
   */
  public async deleteStockTrackingEntries(params: {
    productId?: string
    productName?: string
    sku?: string
    batchNo?: string
    batchId?: string
    entryId?: string
    isChild?: boolean
    isProductDeletion?: boolean
  }): Promise<{ success: boolean; deletedCount: number }> {
    const { productId, productName, sku, batchNo, batchId, entryId, isChild, isProductDeletion } = params

    // Target Inventory & Intake type entries to ensure sales and customer receivables remain completely untouched
    const matchingEntries = this.entries.filter((e) => {
      const isInv =
        e.source_type === "Inventory" ||
        e.source_type === "Inventory Intake" ||
        e.source_type === "Stock Intake" ||
        e.source_type === "Quarantine Loss" ||
        (e.id && e.id.startsWith("JE-INTAKE")) ||
        (e.id && e.id.startsWith("JE-2026-"))
      if (!isInv) return false

      const src = e.source_id || ""
      const id = e.id || ""
      const desc = e.description || ""

      // Direct ID matches
      if (batchId && (src.includes(batchId) || id.includes(batchId) || desc.includes(batchId))) return true
      if (entryId && (src.includes(entryId) || id.includes(entryId) || desc.includes(entryId))) return true

      // Child / single-entry deletion: match ONLY this entry / batch
      if (!isProductDeletion && (isChild || entryId || batchNo || batchId)) {
        if (batchNo && (src.includes(batchNo) || id.includes(batchNo) || desc.includes(batchNo))) return true
        return false
      }

      // Parent product deletion: match product ID, SKU, product name, or batches
      if (batchNo && (src.includes(batchNo) || id.includes(batchNo) || desc.includes(batchNo))) return true
      if (productId && (src.includes(productId) || id.includes(productId))) return true
      if (sku && (src.includes(sku) || desc.includes(sku))) return true
      if (productName && desc.toLowerCase().includes(productName.toLowerCase())) {
        if (!isProductDeletion && batchNo && !desc.includes(batchNo)) return false
        return true
      }

      return false
    })

    if (matchingEntries.length === 0) {
      return { success: true, deletedCount: 0 }
    }

    const matchingIds = new Set(matchingEntries.map((e) => e.id))
    const linesToDelete = this.lines.filter((l) => matchingIds.has(l.journal_entry_id))

    // Remove from in-memory state immediately so UI and COA balances update in real-time
    this.entries = this.entries.filter((e) => !matchingIds.has(e.id))
    this.lines = this.lines.filter((l) => !matchingIds.has(l.journal_entry_id))
    this.notify()

    // Persist deletions to MySQL (delete child journal_entry_lines BEFORE parent journal_entries)
    try {
      for (const line of linesToDelete) {
        await deleteResource("journal_entry_lines", line.id).catch(() => {})
      }
      for (const entry of matchingEntries) {
        await deleteResource("journal_entries", entry.id).catch(() => {})
      }
    } catch (err) {
      console.warn("[FinanceStore] Error deleting stock journal tracing records from backend:", err)
    }

    return { success: true, deletedCount: matchingEntries.length }
  }

  // --- Initial & Batch Stock Intake GL Valuation ---
  public async recordStockIntake(params: {
    productId: string
    productName: string
    sku?: string
    warehouseId?: string
    quantity: number
    unitCost: number
    unit?: string
    entryDate?: string
    entryId?: string
    batchNo?: string
    isChild?: boolean
  }): Promise<{ success: boolean; error?: string; entry?: JournalEntry }> {
    const qty = Number(params.quantity || 0)
    const cost = Number(params.unitCost || 0)
    if (qty <= 0 || cost <= 0) {
      return { success: false, error: "Stock intake requires positive quantity and cost price." }
    }

    const totalValuation = Math.round(qty * cost * 100) / 100
    if (totalValuation <= 0) {
      return { success: false, error: "Total stock valuation is zero." }
    }

    const cleanWh = String(params.warehouseId || "").trim().toUpperCase()
    const isExport = cleanWh.startsWith("WH1") || cleanWh.includes("EXP") || cleanWh.includes("AGRI")
    const standardWhCode = isExport
      ? "WH1-AGRI-EXP"
      : cleanWh.includes("LEBU") || cleanWh === "WH3"
      ? "WH3-VET-LEBU"
      : "WH2-VET-ALEM"

    // Resolve Stock Asset Account
    let stockAccCode = isExport ? "1410-01" : "1400-01"
    if (isExport) {
      const commSet = resolveCommodityAccounts(params.productName || params.sku || "")
      stockAccCode = commSet.inventoryCode
    }
    const stockAcc = this.getMappedAccount(
      isExport ? "inventory_stock_in_hand" : "inventory_pharma_stock",
      stockAccCode,
      { warehouseId: standardWhCode, itemName: params.productName }
    )

    // Resolve Beginning Balance / Opening Equity Account (3200 Retained Earnings)
    const equityAcc =
      this.accounts.find((a) => a.code === "3200" || a.id === "3200") ||
      this.accounts.find((a) => a.account_type === "Equity" && a.is_active) ||
      stockAcc

    const labelPrefix = params.isChild
      ? `Child Batch Intake Valuation`
      : params.entryId || params.batchNo
      ? `Stock Inbound Intake Valuation`
      : `Initial Inventory Stock Intake Valuation`
    const batchPart = params.batchNo ? ` [Batch: ${params.batchNo}]` : params.entryId ? ` [Entry: ${params.entryId}]` : ""
    const desc = `${labelPrefix}: ${params.productName}${batchPart} (+${qty} ${params.unit || "Units"} @ ETB ${cost.toFixed(2)})`
    const entryDate = params.entryDate || new Date().toISOString().split("T")[0]
    const sourceId = params.entryId
      ? `STK-IN-${params.entryId}`
      : `STK-IN-${params.productId}-${params.batchNo || "BATCH"}-${Date.now()}`

    const postRes = this.postJournalEntry(
      {
        entry_date: entryDate,
        description: desc,
        source_type: "Inventory",
        source_id: sourceId,
        created_by: "System Inventory Manager",
        currency: "ETB",
        exchange_rate: 1,
        is_reversal_of: null,
      },
      [
        {
          account_id: stockAcc.id,
          debit_amount: totalValuation,
          credit_amount: 0,
          warehouse_id: standardWhCode,
          party_name: standardWhCode,
          party_type: "Warehouse",
        },
        {
          account_id: equityAcc.id,
          debit_amount: 0,
          credit_amount: totalValuation,
          warehouse_id: standardWhCode,
          party_name: standardWhCode,
          party_type: "Warehouse",
        },
      ]
    )

    if (postRes.success) {
      await this.persistJournal().catch((err) => {
        console.error("[FinanceStore] Failed to persist stock intake journal voucher to DB:", err)
      })
    }

    return postRes
  }

  public async recordInitialStockIntake(params: {
    productId: string
    productName: string
    sku?: string
    warehouseId?: string
    quantity: number
    unitCost: number
    unit?: string
    entryDate?: string
    batchNo?: string
    entryId?: string
  }): Promise<{ success: boolean; error?: string; entry?: JournalEntry }> {
    return this.recordStockIntake(params)
  }

  // --- Inventory Loss & Shrinkage GL Accounting (Quarantine, Rejection, Diff) ---
  public async recordStockLoss(params: {
    productId: string
    productName: string
    lossType: "quarantine" | "reject" | "diff"
    recordId: string
    warehouseId?: string
    quantity: number
    unitCost: number
    unit?: string
    lossDate?: string
    reason?: string
    batchNo?: string
  }): Promise<{ success: boolean; error?: string; entry?: JournalEntry }> {
    const qty = Number(params.quantity || 0)
    const cost = Number(params.unitCost || 0)
    if (qty <= 0 || cost <= 0) {
      return { success: false, error: "Loss record requires positive quantity and cost price." }
    }

    const totalValuation = Math.round(qty * cost * 100) / 100
    if (totalValuation <= 0) {
      return { success: false, error: "Total loss valuation is zero." }
    }

    const cleanWh = String(params.warehouseId || "").trim().toUpperCase()
    const isExport = cleanWh.startsWith("WH1") || cleanWh.includes("EXP") || cleanWh.includes("AGRI")
    const standardWhCode = isExport
      ? "WH1-AGRI-EXP"
      : cleanWh.includes("LEBU") || cleanWh === "WH3"
      ? "WH3-VET-LEBU"
      : "WH2-VET-ALEM"

    // 1. Resolve Stock Asset Account (To be Credited)
    let stockAccCode = isExport ? "1410-01" : "1400-01"
    if (isExport) {
      const commSet = resolveCommodityAccounts(params.productName || "")
      stockAccCode = commSet.inventoryCode
    }
    const stockAcc = this.getMappedAccount(
      isExport ? "inventory_stock_in_hand" : "inventory_pharma_stock",
      stockAccCode,
      { warehouseId: standardWhCode, itemName: params.productName }
    )

    // 2. Resolve Loss / Shrinkage Account (To be Debited)
    // stock_shrinkage_loss maps to 6000-22 (OTHER / Shrinkage Loss)
    const lossAcc = this.getMappedAccount(
      "stock_shrinkage_loss",
      "6000-22",
      { warehouseId: standardWhCode, itemName: params.productName }
    )

    const typeLabel =
      params.lossType === "quarantine"
        ? "Quarantine Hold Loss"
        : params.lossType === "reject"
        ? "Cleaning Rejection Loss"
        : "Sales Cleaning Difference / Shrinkage"

    const batchPart = params.batchNo ? ` [Batch: ${params.batchNo}]` : ""
    const reasonPart = params.reason ? ` - ${params.reason}` : ""
    const desc = `Inventory ${typeLabel}: ${params.productName}${batchPart} (-${qty} ${params.unit || "Units"} @ ETB ${cost.toFixed(2)})${reasonPart}`
    const entryDate = params.lossDate || new Date().toISOString().split("T")[0]
    const sourceId = `STK-LOSS-${params.lossType.toUpperCase()}-${params.recordId}`

    const postRes = this.postJournalEntry(
      {
        entry_date: entryDate,
        description: desc,
        source_type: "Inventory",
        source_id: sourceId,
        created_by: "System Inventory Quality Manager",
        currency: "ETB",
        exchange_rate: 1,
        is_reversal_of: null,
      },
      [
        {
          account_id: lossAcc.id,
          debit_amount: totalValuation,
          credit_amount: 0,
          warehouse_id: standardWhCode,
          party_name: standardWhCode,
          party_type: "Warehouse",
        },
        {
          account_id: stockAcc.id,
          debit_amount: 0,
          credit_amount: totalValuation,
          warehouse_id: standardWhCode,
          party_name: standardWhCode,
          party_type: "Warehouse",
        },
      ]
    )

    if (postRes.success) {
      await this.persistJournal().catch((err) => {
        console.error("[FinanceStore] Failed to persist stock loss journal voucher to DB:", err)
      })
    }

    return postRes
  }

  public async reverseStockLoss(
    lossType: "quarantine" | "reject" | "diff",
    recordId: string
  ): Promise<{ success: boolean }> {
    const sourceId = `STK-LOSS-${lossType.toUpperCase()}-${recordId}`
    return this.deleteJournalEntriesBySource("Inventory", sourceId)
  }

  // --- Invoice & Payment Actions ---
  public createInvoice(invoiceData: Omit<Invoice, "id" | "amount_paid" | "balance_due">): Invoice {
    const newId = `inv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const subtotal = invoiceData.line_items.reduce((s, item) => s + item.line_total, 0)
    const discount = invoiceData.discount_amount || 0
    const netSubtotal = Math.max(0, subtotal - discount)
    const tax = invoiceData.tax_amount || 0
    const total = netSubtotal + tax

    const newInv: Invoice = {
      id: newId,
      invoice_number: invoiceData.invoice_number,
      sales_order_id: invoiceData.sales_order_id,
      customer_name: invoiceData.customer_name,
      issue_date: invoiceData.issue_date,
      due_date: invoiceData.due_date,
      currency: invoiceData.currency,
      line_items: invoiceData.line_items,
      subtotal,
      tax_amount: tax,
      tax_rate: invoiceData.tax_rate !== undefined ? invoiceData.tax_rate : (netSubtotal > 0 && tax > 0 ? Math.round((tax / netSubtotal) * 100) : 0),
      discount_amount: discount,
      payment_terms: invoiceData.payment_terms || "Net 30",
      total,
      amount_paid: 0,
      balance_due: total,
      status: invoiceData.status || "Sent",
    }

    this.invoices = [newInv, ...this.invoices]

    // Post corresponding journal entry if not Draft
    if (newInv.status !== "Draft") {
      const isExportWh = String(newInv.warehouse_id || "").toUpperCase().startsWith("WH1") || String(newInv.warehouse_id || "").toUpperCase().includes("EXP")
      const firstItem = newInv.line_items?.[0]?.description?.toUpperCase() || ""
      const isExportCrop = firstItem.includes("MUNG") || firstItem.includes("SOYA") || firstItem.includes("SESAME") || firstItem.includes("BEAN")

      let arAcc = this.getMappedAccount("sales_credit_ar", "1300-03")
      let salesAcc = this.getMappedAccount("sales_revenue_domestic", "4000-01-01")

      if (isExportWh || isExportCrop) {
        arAcc = this.getMappedAccount("sales_credit_ar_export", "1300-01")
        if (firstItem.includes("SOYA") || firstItem.includes("SOY")) {
          salesAcc = this.accounts.find((a) => a.code === "4000-02-02") || this.getMappedAccount("sales_revenue_export", "4000-02-01")
        } else if (firstItem.includes("REDISH") || firstItem.includes("REDDISH") || firstItem.includes("RED")) {
          salesAcc = this.accounts.find((a) => a.code === "4000-02-03") || this.getMappedAccount("sales_revenue_export", "4000-02-01")
        } else if (firstItem.includes("SESAME")) {
          salesAcc = this.accounts.find((a) => a.code === "4000-02-04") || this.getMappedAccount("sales_revenue_export", "4000-02-01")
        } else {
          salesAcc = this.getMappedAccount("sales_revenue_export", "4000-02-01")
        }
      }

      const taxAcc = this.getMappedAccount("sales_vat_output", "2000-05")

      const arAccId = arAcc.id
      const salesAccId = salesAcc.id
      const taxAccId = taxAcc.id

      const rawLines: Array<{ account_id: string; debit_amount: number; credit_amount: number; party_type?: any; party_id?: string; party_name?: string }> = [
        {
          account_id: arAccId,
          debit_amount: total,
          credit_amount: 0,
          party_type: "Customer",
          party_id: `CUST-${invoiceData.customer_name.replace(/\s+/g, "").toUpperCase()}`,
          party_name: invoiceData.customer_name,
        },
        {
          account_id: salesAccId,
          debit_amount: 0,
          credit_amount: netSubtotal,
        },
      ]

      if (tax > 0) {
        rawLines.push({
          account_id: taxAccId,
          debit_amount: 0,
          credit_amount: tax,
        })
      }

      this.postJournalEntry(
        {
          entry_date: invoiceData.issue_date,
          description: `Sales Invoice ${invoiceData.invoice_number} for ${invoiceData.customer_name}`,
          source_type: "Sales Invoice",
          source_id: invoiceData.invoice_number,
          created_by: "Billing System",
          currency: invoiceData.currency,
          exchange_rate: 1.0,
        },
        rawLines
      )
    }

    this.notify()
    return newInv
  }

  public getInvoiceJournalEntries(invoice: Invoice): {
    salesEntry: JournalEntry | null
    salesLines: JournalEntryLine[]
    cogsEntry: JournalEntry | null
    cogsLines: JournalEntryLine[]
  } {
    const invId = invoice.id
    const invNum = invoice.invoice_number
    const siId = invoice.sales_issue_id
    const soId = invoice.sales_order_id
    const poId = invoice.purchase_order_id
    const vNo = invoice.voucher_no

    // Helper to identify COGS entries
    const isCogs = (e: JournalEntry) =>
      e.id.startsWith("JE-COGS-") ||
      e.description.toLowerCase().includes("inventory cost") ||
      e.description.toLowerCase().includes("cogs")

    // 1. Find Sales / Purchase Journal Entry (Section A) - MUST NOT match COGS
    const salesEntry = this.entries.find((e) => {
      if (isCogs(e)) return false
      if (poId && (e.id === `JE-PO-${poId}` || e.source_id === poId)) return true
      if (vNo && (e.id === `JE-PO-${vNo}` || e.source_id === vNo || (e as any).entry_number === vNo)) return true
      if (siId && (e.id === `JE-SALE-${siId}` || e.source_id === siId)) return true
      if (e.id === `JE-SALE-${invNum}` || e.id === `JE-INV-${invNum}` || e.id === `JE-PO-${invNum}`) return true
      if (e.source_id === invId || e.source_id === invNum) return true
      if (e.source_type === "Sales Invoice" && (e.description.includes(invNum) || (invId && e.description.includes(invId)))) return true
      if ((e.source_type === "Payment Voucher" || (e.source_type as string) === "Purchase Order" || e.source_type === "Purchase Invoice") && (e.description.includes(invNum) || (poId && e.description.includes(poId)))) return true
      if (soId && e.source_id === soId && (e.source_type === "Sales Invoice" || e.source_type === "Sales Issue")) return true
      return false
    }) || null

    let salesLines = salesEntry ? this.lines.filter((l) => l.journal_entry_id === salesEntry.id) : []

    // 2. Fallback: If no journal lines found for Purchase Order, check PO accountEntries from erpStore
    if (salesLines.length === 0 && (poId || invoice.invoice_type === "Purchase")) {
      const pos = erpStore.getPurchaseOrders()
      const matchedPo = pos.find((p: PurchaseOrder) => p.id === poId || (vNo && p.voucherNo === vNo) || p.voucherNo === invNum || p.poNumber === invNum)
      if (matchedPo?.accountEntries && matchedPo.accountEntries.length > 0) {
        salesLines = matchedPo.accountEntries.map((e: any, idx: number) => ({
          id: `${invoice.id}-po-line-${idx + 1}`,
          journal_entry_id: `JE-PO-${matchedPo.id}`,
          account_id: e.accountId || e.account_id || e.accountCode || e.account_code || e.code,
          debit_amount: Number(e.debit || e.debit_amount || 0),
          credit_amount: Number(e.credit || e.credit_amount || 0),
          currency: "ETB",
          exchange_rate_at_time: 1.0,
          warehouse_id: null,
          party_type: "Supplier",
          party_id: matchedPo.supplierId || null,
          party_name: matchedPo.supplier || matchedPo.paidTo || null,
        }))
      }
    }

    // 3. Fallback: If no journal lines found for Sales Issue, check SI accountEntries from erpStore or invoice.gl_distribution
    if (salesLines.length === 0 && (siId || invoice.sales_issue_id || invoice.invoice_type === "Sales" || !invoice.invoice_type)) {
      const salesIssues = erpStore.getSalesIssues()
      const matchedSi = (salesIssues as any[]).find((s) => s.id === siId || s.id === invoice.sales_issue_id || s.fs_no === invoice.fs_no || s.reference_no === invoice.fs_no)
      let rawAcc = matchedSi?.account_entries || matchedSi?.accountEntries || invoice.gl_distribution
      if (typeof rawAcc === "string") {
        try { rawAcc = JSON.parse(rawAcc) } catch { rawAcc = null }
      }
      let revList: any[] = []
      if (rawAcc) {
        if (Array.isArray(rawAcc.revenue_lines)) {
          revList = rawAcc.revenue_lines
        } else if (Array.isArray(rawAcc.debit_lines) || Array.isArray(rawAcc.credit_lines)) {
          revList = [
            ...(rawAcc.debit_lines || []).map((l: any) => ({ ...l, debit: Number(l.amount || l.debit || 0), credit: 0 })),
            ...(rawAcc.credit_lines || []).map((l: any) => ({ ...l, debit: 0, credit: Number(l.amount || l.credit || 0) })),
          ]
        } else if (Array.isArray(rawAcc)) {
          revList = rawAcc.filter((r: any) => !r.is_cogs && r.category !== "cogs")
        }
      }

      if (revList.length > 0) {
        salesLines = revList.map((e: any, idx: number) => ({
          id: `${invoice.id}-si-line-${idx + 1}`,
          journal_entry_id: `JE-SALE-${matchedSi?.id || siId || invoice.id}`,
          account_id: e.accountId || e.account_id || e.accountCode || e.account_code || e.code,
          debit_amount: Number(e.debit || e.debit_amount || (e.amount && (e.id?.startsWith("dr-") || e.debit) ? e.amount : 0)),
          credit_amount: Number(e.credit || e.credit_amount || (e.amount && (e.id?.startsWith("cr-") || e.credit) ? e.amount : 0)),
          currency: "ETB",
          exchange_rate_at_time: 1.0,
          warehouse_id: matchedSi?.warehouse_id || invoice.warehouse_id || null,
          party_type: "Customer",
          party_id: matchedSi?.customer_id || null,
          party_name: matchedSi?.customer_name || invoice.customer_name || null,
        }))
      }
    }

    // 4. Find COGS Journal Entry (Section B)
    const cogsEntry = this.entries.find((e) => {
      if (e.id.startsWith("JE-COGS-") && (e.id === `JE-COGS-${siId}` || e.source_id === siId || e.id === `JE-COGS-${invNum}` || (invId && e.id === `JE-COGS-${invId}`))) return true
      if (siId && (e.id === `JE-COGS-${siId}` || (e.source_id === siId && isCogs(e)))) return true
      if (e.id === `JE-COGS-${invNum}`) return true
      if ((e.source_id === invId || e.source_id === invNum) && isCogs(e)) return true
      return false
    }) || null

    let cogsLines = cogsEntry ? this.lines.filter((l) => l.journal_entry_id === cogsEntry.id) : []

    // 5. Fallback: If no journal lines found for COGS, check SI accountEntries or invoice.gl_distribution
    if (cogsLines.length === 0 && (siId || invoice.sales_issue_id)) {
      const salesIssues = erpStore.getSalesIssues()
      const matchedSi = (salesIssues as any[]).find((s) => s.id === siId || s.id === invoice.sales_issue_id || s.fs_no === invoice.fs_no)
      let rawAcc = matchedSi?.account_entries || matchedSi?.accountEntries || invoice.gl_distribution
      if (typeof rawAcc === "string") {
        try { rawAcc = JSON.parse(rawAcc) } catch { rawAcc = null }
      }
      let cogsList: any[] = []
      if (rawAcc) {
        if (Array.isArray(rawAcc.cogs_lines)) {
          cogsList = rawAcc.cogs_lines
        } else if (Array.isArray(rawAcc)) {
          cogsList = rawAcc.filter((r: any) => r.is_cogs || r.category === "cogs")
        }
      }
      if (cogsList.length > 0) {
        cogsLines = cogsList.map((e: any, idx: number) => ({
          id: `${invoice.id}-cogs-line-${idx + 1}`,
          journal_entry_id: `JE-COGS-${matchedSi?.id || siId || invoice.id}`,
          account_id: e.accountId || e.account_id || e.accountCode || e.account_code || e.code,
          debit_amount: Number(e.debit || e.debit_amount || 0),
          credit_amount: Number(e.credit || e.credit_amount || 0),
          currency: "ETB",
          exchange_rate_at_time: 1.0,
          warehouse_id: matchedSi?.warehouse_id || invoice.warehouse_id || null,
        }))
      }
    }

    return { salesEntry, salesLines, cogsEntry, cogsLines }
  }

  public async updateInvoiceGLDistribution(
    invoiceId: string,
    distribution: {
      revenueLines: InvoiceGLDistributionLine[]
      cogsLines?: InvoiceGLDistributionLine[]
      notes?: string
    }
  ): Promise<{ success: boolean; error?: string }> {
    const invIndex = this.invoices.findIndex((i) => i.id === invoiceId || i.invoice_number === invoiceId)
    if (invIndex === -1) {
      return { success: false, error: "Invoice not found" }
    }
    const inv = this.invoices[invIndex]

    // 1. Balance validation on revenueLines
    const revDebits = Math.round(distribution.revenueLines.reduce((s, l) => s + (Number(l.debit) || 0), 0) * 100) / 100
    const revCredits = Math.round(distribution.revenueLines.reduce((s, l) => s + (Number(l.credit) || 0), 0) * 100) / 100
    if (Math.abs(revDebits - revCredits) > 0.01) {
      return {
        success: false,
        error: `Revenue distribution is unbalanced: Debits (${revDebits.toFixed(2)}) != Credits (${revCredits.toFixed(2)})`,
      }
    }

    // 2. Balance validation on cogsLines (if provided)
    if (distribution.cogsLines && distribution.cogsLines.length > 0) {
      const cogsDebits = Math.round(distribution.cogsLines.reduce((s, l) => s + (Number(l.debit) || 0), 0) * 100) / 100
      const cogsCredits = Math.round(distribution.cogsLines.reduce((s, l) => s + (Number(l.credit) || 0), 0) * 100) / 100
      if (Math.abs(cogsDebits - cogsCredits) > 0.01) {
        return {
          success: false,
          error: `COGS distribution is unbalanced: Debits (${cogsDebits.toFixed(2)}) != Credits (${cogsCredits.toFixed(2)})`,
        }
      }
    }

    // 3. Identify Canonical & Existing Primary Journal Entries (Sales or Purchase)
    const isPurchase = inv.invoice_type === "Purchase" || Boolean(inv.purchase_order_id)
    const canonicalPrimaryJeId = isPurchase
      ? (inv.purchase_order_id ? `JE-PO-${inv.purchase_order_id}` : `JE-PO-${inv.invoice_number}`)
      : (inv.sales_issue_id ? `JE-SALE-${inv.sales_issue_id}` : `JE-SALE-${inv.invoice_number}`)

    const matchingPrimaryJeIds = new Set<string>()
    this.entries.forEach((e) => {
      if (
        e.id === canonicalPrimaryJeId ||
        e.id === `JE-SALE-${inv.id}` ||
        e.id === `JE-SALE-${inv.invoice_number}` ||
        e.id === `JE-PO-${inv.id}` ||
        e.id === `JE-PO-${inv.invoice_number}` ||
        (inv.purchase_order_id && (e.id === `JE-PO-${inv.purchase_order_id}` || e.source_id === inv.purchase_order_id)) ||
        (inv.sales_issue_id && (e.id === `JE-SALE-${inv.sales_issue_id}` || e.source_id === inv.sales_issue_id)) ||
        e.source_id === inv.id ||
        e.source_id === inv.invoice_number
      ) {
        if (!e.id.startsWith("JE-COGS-") && !/inventory cost|cogs/i.test(e.description || "")) {
          matchingPrimaryJeIds.add(e.id)
        }
      }
    })

    // Remove old lines for any matched primary JEs
    this.lines = this.lines.filter((line) => !matchingPrimaryJeIds.has(line.journal_entry_id) && line.journal_entry_id !== canonicalPrimaryJeId)

    // Remove any duplicate primary JEs from entries and add/update canonical
    this.entries = this.entries.filter((e) => !matchingPrimaryJeIds.has(e.id) && e.id !== canonicalPrimaryJeId)
    const primaryJe: JournalEntry = {
      id: canonicalPrimaryJeId,
      entry_date: inv.issue_date || new Date().toISOString().slice(0, 10),
      description: isPurchase
        ? `Purchase Invoice ${inv.invoice_number} for ${inv.customer_name || "Supplier"}`
        : `Sales Invoice ${inv.invoice_number} for ${inv.customer_name}`,
      source_type: isPurchase ? "Purchase Invoice" : "Sales Invoice",
      source_id: isPurchase ? (inv.purchase_order_id || inv.invoice_number) : (inv.sales_issue_id || inv.invoice_number),
      created_by: "Finance GL Split Tool",
      currency: inv.currency || "ETB",
      exchange_rate: 1.0,
      is_reversal_of: null,
    }
    this.entries = [primaryJe, ...this.entries]

    // Format new primary lines
    const newPrimaryLines: JournalEntryLine[] = distribution.revenueLines.map((l, idx) => ({
      id: l.id || `JEL-${canonicalPrimaryJeId}-${idx + 1}-${Date.now().toString().slice(-4)}`,
      journal_entry_id: canonicalPrimaryJeId,
      account_id: l.account_id || (l as any).accountId || l.account_code || (l as any).accountCode,
      debit_amount: Math.round((Number(l.debit) || 0) * 100) / 100,
      credit_amount: Math.round((Number(l.credit) || 0) * 100) / 100,
      currency: inv.currency || "ETB",
      exchange_rate_at_time: 1.0,
      warehouse_id: inv.warehouse_id || null,
      party_type: l.party_type ?? (isPurchase ? "Supplier" : "Customer"),
      party_id: l.party_id ?? null,
      party_name: l.party_name ?? inv.customer_name,
    }))
    this.lines = [...newPrimaryLines, ...this.lines]

    // 4. Identify Canonical & Existing COGS Journal Entries (prevent duplicate COGS accumulation)
    const canonicalCogsJeId = inv.sales_issue_id ? `JE-COGS-${inv.sales_issue_id}` : `JE-COGS-${inv.invoice_number}`
    const matchingCogsJeIds = new Set<string>()
    this.entries.forEach((e) => {
      if (
        e.id === canonicalCogsJeId ||
        e.id === `JE-COGS-${inv.id}` ||
        e.id === `JE-COGS-${inv.invoice_number}` ||
        (inv.sales_issue_id && (e.id === `JE-COGS-${inv.sales_issue_id}` || e.source_id === inv.sales_issue_id)) ||
        e.source_id === inv.id ||
        e.source_id === inv.invoice_number
      ) {
        if (e.id.startsWith("JE-COGS-") || /inventory cost|cogs/i.test(e.description || "")) {
          matchingCogsJeIds.add(e.id)
        }
      }
    })

    // Remove old lines for any matched COGS JEs
    this.lines = this.lines.filter((line) => !matchingCogsJeIds.has(line.journal_entry_id) && line.journal_entry_id !== canonicalCogsJeId)
    this.entries = this.entries.filter((e) => !matchingCogsJeIds.has(e.id) && e.id !== canonicalCogsJeId)

    if (distribution.cogsLines && distribution.cogsLines.length > 0) {
      const cogsJe: JournalEntry = {
        id: canonicalCogsJeId,
        entry_date: inv.issue_date || new Date().toISOString().slice(0, 10),
        description: `Inventory cost for sales invoice ${inv.invoice_number}`,
        source_type: "Sales Issue",
        source_id: inv.sales_issue_id || inv.invoice_number,
        created_by: "Finance GL Split Tool",
        currency: inv.currency || "ETB",
        exchange_rate: 1.0,
        is_reversal_of: null,
      }
      this.entries = [cogsJe, ...this.entries]

      const newCogsLines: JournalEntryLine[] = distribution.cogsLines.map((l, idx) => ({
        id: l.id || `JEL-${canonicalCogsJeId}-${idx + 1}-${Date.now().toString().slice(-4)}`,
        journal_entry_id: canonicalCogsJeId,
        account_id: l.account_id || (l as any).accountId || l.account_code || (l as any).accountCode,
        debit_amount: Math.round((Number(l.debit) || 0) * 100) / 100,
        credit_amount: Math.round((Number(l.credit) || 0) * 100) / 100,
        currency: inv.currency || "ETB",
        exchange_rate_at_time: 1.0,
        warehouse_id: inv.warehouse_id || null,
      }))
      this.lines = [...newCogsLines, ...this.lines]
    }

    // 5. Update Invoice object
    const updatedInvoice: Invoice = {
      ...inv,
      gl_distribution: {
        revenue_lines: distribution.revenueLines,
        cogs_lines: distribution.cogsLines,
        notes: distribution.notes,
        updated_at: new Date().toISOString(),
        updated_by: "Finance Team",
      },
    }
    this.invoices[invIndex] = updatedInvoice

    // 6. Bidirectional synchronization: Update linked sales_issues or purchase_orders
    if (inv.sales_issue_id) {
      try {
        const revDebits = distribution.revenueLines.filter((l) => Number(l.debit) > 0)
        const revCredits = distribution.revenueLines.filter((l) => Number(l.credit) > 0)
        const cogsDebits = (distribution.cogsLines || []).filter((l) => Number(l.debit) > 0)
        const cogsCredits = (distribution.cogsLines || []).filter((l) => Number(l.credit) > 0)

        const normalizedAccountEntries = {
          revenue_lines: distribution.revenueLines,
          cogs_lines: distribution.cogsLines || [],
          debit_lines: revDebits.map((l) => ({
            id: l.id,
            accountId: l.account_id || (l as any).accountId || l.account_code || (l as any).accountCode,
            accountCode: l.account_code || (l as any).accountCode || l.account_id || (l as any).accountId,
            accountName: l.account_name || (l as any).accountName,
            description: l.description,
            amount: Number(l.debit) || 0,
            debit: Number(l.debit) || 0,
            credit: 0,
          })),
          credit_lines: revCredits.map((l) => ({
            id: l.id,
            accountId: l.account_id || (l as any).accountId || l.account_code || (l as any).accountCode,
            accountCode: l.account_code || (l as any).accountCode || l.account_id || (l as any).accountId,
            accountName: l.account_name || (l as any).accountName,
            description: l.description,
            amount: Number(l.credit) || 0,
            debit: 0,
            credit: Number(l.credit) || 0,
          })),
          cogs_debit_lines: cogsDebits.map((l) => ({
            id: l.id,
            accountId: l.account_id || (l as any).accountId || l.account_code || (l as any).accountCode,
            accountCode: l.account_code || (l as any).accountCode || l.account_id || (l as any).accountId,
            accountName: l.account_name || (l as any).accountName,
            description: l.description,
            amount: Number(l.debit) || 0,
            debit: Number(l.debit) || 0,
            credit: 0,
          })),
          cogs_credit_lines: cogsCredits.map((l) => ({
            id: l.id,
            accountId: l.account_id || (l as any).accountId || l.account_code || (l as any).accountCode,
            accountCode: l.account_code || (l as any).accountCode || l.account_id || (l as any).accountId,
            accountName: l.account_name || (l as any).accountName,
            description: l.description,
            amount: Number(l.credit) || 0,
            debit: 0,
            credit: Number(l.credit) || 0,
          })),
          notes: distribution.notes,
        }

        await updateResource<any>("sales_issues", inv.sales_issue_id, {
          account_entries: normalizedAccountEntries,
        })
        await erpStore.loadSalesData()
      } catch (siErr: any) {
        console.warn("[updateInvoiceGLDistribution] Could not sync back to sales_issues:", siErr)
      }
    } else if (inv.purchase_order_id || isPurchase) {
      try {
        const poId = inv.purchase_order_id || (inv.invoice_number.startsWith("PO-") ? inv.invoice_number.replace(/^PO-/, "") : null)
        if (poId) {
          const poAccountEntries = distribution.revenueLines.map((l) => ({
            id: l.id || `entry-${Date.now()}`,
            accountId: l.account_id || (l as any).accountId || l.account_code || (l as any).accountCode || "",
            accountCode: l.account_code || (l as any).accountCode || l.account_id || (l as any).accountId || "",
            accountName: l.account_name || (l as any).accountName || "",
            description: l.description || "Purchase Split Allocation",
            debit: Number(l.debit) || 0,
            credit: Number(l.credit) || 0,
          }))

          erpStore.updatePurchaseOrder(poId, {
            accountEntries: poAccountEntries,
          })
        }
      } catch (poErr: any) {
        console.warn("[updateInvoiceGLDistribution] Could not sync back to purchase_orders:", poErr)
      }
    }

    // 7. Persist changes atomically to server
    try {
      await postInvoiceGLDistribution(inv.id, {
        revenueLines: distribution.revenueLines,
        cogsLines: distribution.cogsLines,
        notes: distribution.notes,
        salesIssueId: inv.sales_issue_id || null,
      })
    } catch (saveErr: any) {
      console.error("[updateInvoiceGLDistribution] API persistence warning:", saveErr)
    }

    this.notify(false)
    return { success: true }
  }

  public updateInvoiceFromSalesOrder(so: { id: string; customer: string; items: Array<{ name: string; qty: number; unit: string; unitPrice: number; total: number }>; amount: number; invoiceIds?: string[] }) {
    const lineItems = (so.items || []).map((i) => ({
      description: `${i.name} (${i.qty} ${i.unit})`,
      quantity: i.qty,
      unit_price: i.unitPrice,
      line_total: i.total,
    }))

    const subtotal = so.amount

    this.invoices = this.invoices.map((inv) => {
      const isMatch = (inv.sales_order_id && inv.sales_order_id === so.id) ||
                      (so.invoiceIds && (so.invoiceIds.includes(inv.id) || so.invoiceIds.includes(inv.invoice_number))) ||
                      inv.invoice_number.includes(so.id) || inv.id.includes(so.id)

      if (isMatch) {
        const taxRate = (inv.tax_amount && inv.subtotal > 0) ? (inv.tax_amount / inv.subtotal) : 0.15
        const tax = Math.round(subtotal * taxRate * 100) / 100
        const total = subtotal + tax
        const newBal = Math.max(0, total - inv.amount_paid)

        // Update corresponding Journal Entry lines if found
        const je = this.entries.find((e) => e.source_id === inv.invoice_number || e.source_id === inv.id || e.source_id === so.id)
        if (je) {
          this.lines = this.lines.map((l) => {
            if (l.journal_entry_id !== je.id) return l
            if (l.debit_amount > 0) return { ...l, debit_amount: total, party_name: so.customer }
            if (l.credit_amount === inv.subtotal) return { ...l, credit_amount: subtotal }
            if (l.credit_amount === inv.tax_amount) return { ...l, credit_amount: tax }
            return { ...l, credit_amount: subtotal }
          })
        }

        return {
          ...inv,
          sales_order_id: so.id,
          customer_name: so.customer,
          line_items: lineItems,
          subtotal,
          tax_amount: tax,
          total,
          balance_due: newBal,
        }
      }
      return inv
    })

    this.notify()
  }

  public cancelInvoice(invoiceId: string) {
    const inv = this.invoices.find((i) => i.id === invoiceId || i.invoice_number === invoiceId)
    if (!inv) return

    this.invoices = this.invoices.map((i) => (i.id === inv.id ? { ...i, status: "Cancelled" as const, balance_due: 0 } : i))

    // Reverse any posted entry for this invoice — pass only the entry ID (no targetLineId)
    const relatedEntry = this.entries.find((e) => e.source_id === inv.invoice_number || e.source_id === inv.id)
    if (relatedEntry) {
      this.reverseJournalEntry(relatedEntry.id)
    }

    this.notify()
  }

  public updateInvoice(id: string, updates: Partial<Invoice>): Invoice | null {
    let updated: Invoice | null = null
    this.invoices = this.invoices.map((inv) => {
      if (inv.id === id || inv.invoice_number === id) {
        updated = { ...inv, ...updates }
        return updated
      }
      return inv
    })
    if (updated) {
      const invToPersist: Invoice = updated
      void updateResource("invoices", invToPersist.id || id, invToPersist).catch(() => {
        void persistResources([{ resource: "invoices", items: this.invoices }]).catch((err) =>
          console.warn("Fallback persist invoices warning:", err)
        )
      })
      this.notify()
    }
    return updated
  }

  public deleteInvoice(id: string) {
    this.invoices = this.invoices.filter((i) => i.id !== id && i.invoice_number !== id)
    void deleteResource("invoices", id)
    this.notify()
  }

  public getPaymentsForInvoice(invoiceId: string, salesIssueId?: string, fsNo?: string): Payment[] {
    if (!invoiceId && !salesIssueId && !fsNo) return []
    return this.payments.filter((p) => {
      const matchInv = invoiceId && p.linked_invoice_id && (p.linked_invoice_id === invoiceId || p.linked_invoice_id === `INV-SI-${invoiceId}` || p.linked_invoice_id.includes(invoiceId))
      const matchSi = salesIssueId && (p.sales_issue_id === salesIssueId || p.linked_invoice_id === `INV-SI-${salesIssueId}` || p.reference?.includes(salesIssueId))
      const matchFs = fsNo && p.reference?.includes(fsNo)
      return Boolean(matchInv || matchSi || matchFs)
    })
  }

  public getPaymentsForSalesIssue(salesIssueId: string, fsNo?: string): Payment[] {
    const key = (id?: string | null) => (id || "").trim().toLowerCase()
    const issueIds = new Set([key(salesIssueId), key(fsNo)].filter(Boolean))
    if (!issueIds.size) return []
    const invoiceIds = new Set(this.invoices
      .filter((invoice) => issueIds.has(key(invoice.sales_issue_id)))
      .map((invoice) => key(invoice.id)))

    return this.payments.filter((payment) => {
      if (payment.direction !== "Received") return false
      const issueId = key(payment.sales_issue_id)
      return issueId ? issueIds.has(issueId) : invoiceIds.has(key(payment.linked_invoice_id))
    })
  }

  public getPaymentsForPurchaseOrder(purchaseOrderId: string, voucherNo?: string): Payment[] {
    if (!purchaseOrderId && !voucherNo) return []
    const cleanId = (purchaseOrderId || "").trim()
    const cleanVoucher = (voucherNo || "").trim()

    return this.payments.filter((p) => {
      if (cleanId && (p.purchase_order_id === cleanId || p.linked_invoice_id === cleanId || p.linked_invoice_id === `INV-PO-${cleanId}` || p.linked_invoice_id === `BILL-${cleanId}` || p.reference?.includes(cleanId))) {
        return true
      }
      if (cleanVoucher && (p.purchase_order_id === cleanVoucher || p.linked_invoice_id?.includes(cleanVoucher) || p.reference?.includes(cleanVoucher))) {
        return true
      }
      return false
    })
  }

  public getPaymentsForSalesOrder(salesOrderId: string): Payment[] {
    return this.payments.filter((p) => p.sales_order_id === salesOrderId || p.reference.includes(salesOrderId))
  }

  public syncPurchaseInvoice(po: {
    id: string
    poNumber?: string
    voucherNo?: string
    supplier?: string
    paidTo?: string
    date?: string
    dueDate?: string
    amount: number
    amountPaid?: number
    balanceDue?: number
    paymentTerms?: string
    settlementStatus?: "Unpaid" | "Ongoing" | "Fully Settled"
    notes?: string
    attachments?: any[]
    accountEntries?: any[]
  }): Invoice {
    const invId = `INV-PO-${po.id}`
    const invNo = po.voucherNo || po.poNumber || `BILL-${po.id.slice(-6)}`
    const suppName = po.supplier || po.paidTo || "Supplier"
    const total = Number(po.amount || 0)
    const paid = Number(po.amountPaid || 0)
    const due = typeof po.balanceDue === "number" ? po.balanceDue : Math.max(0, total - paid)
    const isPaid = due <= 0.01 || po.settlementStatus === "Fully Settled"

    const existingIdx = this.invoices.findIndex((i) => i.id === invId || i.purchase_order_id === po.id || (po.voucherNo && i.voucher_no === po.voucherNo))

    let poGlDist = existingIdx >= 0 ? this.invoices[existingIdx].gl_distribution : undefined
    if (Array.isArray(po.accountEntries) && po.accountEntries.length > 0) {
      const revLines: InvoiceGLDistributionLine[] = po.accountEntries.map((e: any, idx: number) => {
        const d = Number(e.debit || 0)
        const c = Number(e.credit || 0)
        return {
          id: e.id || `po-dist-${idx}-${Date.now()}`,
          account_id: e.accountId || e.account_id || e.accountCode || e.account_code,
          account_code: e.accountCode || e.account_code || e.accountId || e.account_id,
          account_name: e.accountName || e.account_name,
          description: e.description || (d > 0 ? "Procurement Goods / Stock Allocation" : "Supplier Settlement / AP"),
          debit: d,
          credit: c,
          party_type: "Supplier" as const,
          party_name: suppName,
        }
      })
      poGlDist = {
        revenue_lines: revLines,
        notes: po.notes || "",
        updated_at: new Date().toISOString(),
        updated_by: "PO Sync",
      }
    }

    const invObj: Invoice = {
      id: invId,
      invoice_number: invNo,
      invoice_type: "Purchase",
      party_type: "Supplier",
      purchase_order_id: po.id,
      voucher_no: po.voucherNo || po.poNumber,
      customer_name: suppName,
      supplier_name: suppName,
      issue_date: po.date || new Date().toISOString().split("T")[0],
      due_date: po.dueDate || po.date || new Date().toISOString().split("T")[0],
      currency: "ETB",
      line_items: [
        {
          description: `Purchase Voucher: ${po.voucherNo || po.poNumber || po.id} - ${po.notes || "Stock & Supplies Purchase"}`,
          quantity: 1,
          unit_price: total,
          line_total: total,
        },
      ],
      subtotal: total,
      tax_amount: 0,
      total,
      amount_paid: paid,
      balance_due: due,
      payment_terms: po.paymentTerms || "Credit",
      settlement_status: isPaid ? "Fully Settled" : paid > 0 ? "Ongoing" : "Unpaid",
      status: isPaid ? "Paid" : paid > 0 ? "Partially Paid" : "Sent",
      notes: po.notes || "",
      attachments: po.attachments || [],
      gl_distribution: poGlDist,
    }

    if (existingIdx >= 0) {
      this.invoices[existingIdx] = {
        ...this.invoices[existingIdx],
        ...invObj,
        gl_distribution: poGlDist || this.invoices[existingIdx].gl_distribution,
      }
    } else {
      this.invoices.unshift(invObj)
    }

    if (existingIdx >= 0) {
      void updateResource("invoices", invId, invObj).catch(() => {})
    } else {
      void createResource("invoices", invObj).catch(() => {})
    }
    this.notify(false)
    return invObj
  }

  public recordPayment(paymentData: {
    linked_invoice_id?: string | null
    sales_issue_id?: string | null
    sales_order_id?: string | null
    purchase_order_id?: string | null
    customer_id?: string | null
    customer_name?: string | null
    supplier_id?: string | null
    supplier_name?: string | null
    amount: number
    currency?: string
    date: string
    method?: string
    bank_account_code?: string
    ar_account_code?: string
    warehouse_id?: string
    reference: string
    payment_advice_url?: string
    payment_advice_filename?: string
    notes?: string
    direction?: "Received" | "Made"
  }): { payment: Payment; invoice?: Invoice; persisted: Promise<unknown> } {
    const payId = `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const isAP = paymentData.direction === "Made" || Boolean(paymentData.purchase_order_id) || Boolean(paymentData.supplier_name)
    const existingForInvoice = paymentData.linked_invoice_id
      ? this.payments.filter((p) => p.linked_invoice_id === paymentData.linked_invoice_id)
      : []
    const installmentNo = existingForInvoice.length + 1

    const newPayment: Payment = {
      id: payId,
      direction: isAP ? "Made" : (paymentData.direction || "Received"),
      linked_invoice_id: paymentData.linked_invoice_id || null,
      sales_issue_id: paymentData.sales_issue_id || null,
      sales_order_id: paymentData.sales_order_id || null,
      purchase_order_id: paymentData.purchase_order_id || null,
      customer_id: paymentData.customer_id || null,
      customer_name: paymentData.customer_name || null,
      supplier_id: paymentData.supplier_id || null,
      supplier_name: paymentData.supplier_name || null,
      amount: paymentData.amount,
      currency: paymentData.currency || "ETB",
      date: paymentData.date,
      method: paymentData.method || (isAP ? "Cheque" : "Bank Transfer"),
      bank_account_code: paymentData.bank_account_code || "1000-02-26",
      reference: paymentData.reference,
      payment_advice_url: paymentData.payment_advice_url,
      payment_advice_filename: paymentData.payment_advice_filename,
      installment_no: installmentNo,
      warehouse_id: paymentData.warehouse_id || null,
      ar_account_code: paymentData.ar_account_code || null,
      notes: paymentData.notes,
    }

    this.payments = [newPayment, ...this.payments]

    let updatedInv: Invoice | undefined

    if (paymentData.linked_invoice_id || paymentData.sales_issue_id || paymentData.sales_order_id || paymentData.purchase_order_id) {
      let partyName = isAP ? (paymentData.supplier_name || "Supplier") : (paymentData.customer_name || "Customer")
      this.invoices = this.invoices.map((inv) => {
        const matchesLinkedId = paymentData.linked_invoice_id && (
          inv.id === paymentData.linked_invoice_id ||
          inv.invoice_number === paymentData.linked_invoice_id ||
          (inv.fs_no && paymentData.linked_invoice_id.includes(inv.fs_no))
        )
        const matchesSalesIssue = paymentData.sales_issue_id && (
          inv.sales_issue_id === paymentData.sales_issue_id ||
          inv.id === `INV-SI-${paymentData.sales_issue_id}` ||
          (inv.fs_no && paymentData.sales_issue_id.includes(inv.fs_no))
        )
        const matchesSalesOrder = paymentData.sales_order_id && (
          inv.sales_order_id === paymentData.sales_order_id ||
          inv.invoice_number?.includes(paymentData.sales_order_id) ||
          inv.id?.includes(paymentData.sales_order_id)
        )
        const matchesPurchaseOrder = paymentData.purchase_order_id && (
          inv.purchase_order_id === paymentData.purchase_order_id ||
          inv.id === `INV-PO-${paymentData.purchase_order_id}` ||
          inv.voucher_no === paymentData.purchase_order_id
        )

        if (matchesLinkedId || matchesSalesIssue || matchesSalesOrder || matchesPurchaseOrder) {
          partyName = inv.supplier_name || inv.customer_name || partyName
          const invTotalVal = Number(inv.total_amount ?? inv.total ?? 0)
          const invWhtVal = Number(inv.wht_amount || 0)
          const netCollectible = Number(inv.net_receivable ?? Math.max(0, invTotalVal - invWhtVal))
          const newPaid = Number((inv.amount_paid + paymentData.amount).toFixed(2))
          const newBal = Number(Math.max(0, netCollectible - newPaid).toFixed(2))
          let newStatus: Invoice["status"] = inv.status
          let newSettlement: Invoice["settlement_status"] = "Ongoing"

          if (newBal <= 0) {
            newStatus = "Paid"
            newSettlement = "Fully Settled"
          } else if (newPaid > 0) {
            newStatus = "Partially Paid"
            newSettlement = "Ongoing"
          } else {
            newSettlement = "Unpaid"
          }

          const updated: Invoice = {
            ...inv,
            total: invTotalVal,
            total_amount: invTotalVal,
            amount_paid: newPaid,
            balance_due: newBal,
            status: newStatus,
            settlement_status: newSettlement,
          }
          updatedInv = updated
          return updated
        }
        return inv
      })

      // Post corresponding Journal Entry with accurate Bank and AR/AP accounts
      const defaultBankAcc = this.getMappedAccount(isAP ? "supplier_payment_bank" : "customer_receipt_bank", "1000-02-26")
      const bankCode = paymentData.bank_account_code || defaultBankAcc.code
      const bankAcc =
        this.accounts.find((a) => a.code === bankCode || a.id === bankCode) || defaultBankAcc

      const bankAccId = bankAcc.id

      if (isAP) {
        // Accounts Payable disbursement: Debit AP (2100-06), Credit Bank (1000s)
        const apAcc = this.getMappedAccount("supplier_payment_ap", "2100-06")
        const apAccId = apAcc.id

        this.postJournalEntry(
          {
            entry_date: paymentData.date,
            description: `Purchase credit payment installment #${installmentNo} (${paymentData.reference}) to ${partyName} [Bank: ${bankAcc?.name || bankCode}]`,
            source_type: "Payment Voucher",
            source_id: payId,
            created_by: "Cashier",
            currency: paymentData.currency || "ETB",
            exchange_rate: 1.0,
          },
          [
            {
              account_id: apAccId,
              debit_amount: paymentData.amount,
              credit_amount: 0,
              party_type: "Supplier",
              party_id: paymentData.supplier_id || `SUP-${partyName.replace(/\s+/g, "").toUpperCase()}`,
              party_name: partyName,
            },
            { account_id: bankAccId, debit_amount: 0, credit_amount: paymentData.amount },
          ]
        )
      } else {
        // Accounts Receivable collection: Debit Bank (1000s), Credit AR (1300-01 for Export, 1300-03 for Domestic/Import Vet)
        let resolvedArCode = paymentData.ar_account_code

        // Tier 2: Check original journal entries for this sales transaction to find what AR account was originally debited
        if (!resolvedArCode) {
          const matchingKeys = [
            paymentData.sales_issue_id,
            paymentData.linked_invoice_id,
            paymentData.sales_order_id,
            paymentData.sales_issue_id ? `JE-SALE-${paymentData.sales_issue_id}` : null,
            paymentData.linked_invoice_id ? `JE-SALE-${paymentData.linked_invoice_id}` : null,
          ].filter(Boolean) as string[]

          const matchingEntryIds = new Set<string>()
          for (const entry of this.entries) {
            for (const key of matchingKeys) {
              if (
                entry.id === key ||
                entry.source_id === key ||
                (entry.source_id && entry.source_id.includes(key)) ||
                (entry.id && entry.id.includes(key))
              ) {
                matchingEntryIds.add(entry.id)
              }
            }
          }

          const debitedArLine = this.lines.find((line) => {
            const matchesId = matchingEntryIds.has(line.journal_entry_id) || matchingKeys.some((k) => line.journal_entry_id.includes(k))
            if (!matchesId) return false
            const acc = this.accounts.find((a) => a.id === line.account_id || a.code === line.account_id)
            const code = acc?.code || line.account_id
            return (code.startsWith("1300-") || code.startsWith("1320-")) && Number(line.debit_amount) > 0
          })
          if (debitedArLine) {
            const acc = this.accounts.find((a) => a.id === debitedArLine.account_id || a.code === debitedArLine.account_id)
            resolvedArCode = acc?.code || debitedArLine.account_id
          }
        }

        // Tier 3: Warehouse Check across paymentData, updatedInv, linked sales issue, and linked sales order
        let effectiveWh = paymentData.warehouse_id || updatedInv?.warehouse_id || null
        if (!effectiveWh && paymentData.sales_issue_id) {
          const si = (erpStore.getSalesIssues() || []).find((s: any) => s.id === paymentData.sales_issue_id || s.fs_no === paymentData.sales_issue_id)
          if (si?.warehouse_id) effectiveWh = si.warehouse_id
        }
        if (!effectiveWh && paymentData.sales_order_id) {
          const so = (erpStore.getSalesOrders() || []).find((s: any) => s.id === paymentData.sales_order_id)
          if (so?.warehouse) effectiveWh = so.warehouse
        }

        const isExportScope =
          Boolean(resolvedArCode === "1300-01" || resolvedArCode === "1300-02") ||
          (effectiveWh && (
            String(effectiveWh).toUpperCase().startsWith("WH1") ||
            String(effectiveWh).toUpperCase().includes("EXP") ||
            String(effectiveWh).toUpperCase().includes("PROCESSING")
          )) ||
          (paymentData.sales_issue_id && (
            String(paymentData.sales_issue_id).toUpperCase().includes("EXP") ||
            String(paymentData.sales_issue_id).toUpperCase().includes("PROCESSING")
          ))

        // Tier 4: Commodity check if still not resolved
        if (!resolvedArCode) {
          resolvedArCode = isExportScope ? "1300-01" : "1300-03"
        }

        newPayment.ar_account_code = resolvedArCode
        newPayment.warehouse_id = effectiveWh

        const arAcc =
          this.accounts.find((a) => a.code === resolvedArCode || a.id === resolvedArCode) ||
          this.getMappedAccount(
            isExportScope ? "sales_credit_ar_export" : "sales_credit_ar",
            resolvedArCode,
            { warehouseId: effectiveWh || undefined }
          )
        const arAccId = arAcc.id

        // Format clean reference in description
        const invoiceRefDesc = paymentData.linked_invoice_id
          ? `Invoice ${paymentData.linked_invoice_id}`
          : paymentData.sales_issue_id
            ? `Sales Issue ${paymentData.sales_issue_id}`
            : paymentData.sales_order_id
              ? `Sales Order ${paymentData.sales_order_id}`
              : `Customer ${partyName}`

        const customerPartyId = paymentData.customer_id || (partyName ? `CUST-${partyName.replace(/\s+/g, "").toUpperCase()}` : "CUST-DEFAULT")

        this.postJournalEntry(
          {
            entry_date: paymentData.date,
            description: `Credit payment installment #${installmentNo} (${paymentData.reference}) for ${invoiceRefDesc} [Bank: ${bankAcc?.name || bankCode}]`,
            source_type: "Payment",
            source_id: payId,
            created_by: "Cashier",
            currency: paymentData.currency || "ETB",
            exchange_rate: 1.0,
          },
          [
            { account_id: bankAccId, debit_amount: paymentData.amount, credit_amount: 0 },
            {
              account_id: arAccId,
              debit_amount: 0,
              credit_amount: paymentData.amount,
              party_type: "Customer",
              party_id: customerPartyId,
              party_name: partyName,
            },
          ]
        )
      }
    }

    const persisted = createResource("payments", newPayment).then(async (payment) => {
      if (updatedInv) {
        await updateResource("invoices", updatedInv.id, updatedInv).catch((err) => console.warn("Notice: update invoice:", err))
      }
      return payment
    })
    void persisted.catch((err) => console.warn("Notice: persist payment:", err))
    this.notify()
    return { payment: newPayment, invoice: updatedInv, persisted }
  }

  // --- Expenses Actions ---
  public addOneOffExpense(exp: Omit<OneOffExpense, "id">): OneOffExpense {
    const baseAmt = Number(exp.amount) || 0
    const vatAmt = exp.apply_vat ? (Number(exp.tax_amount) || Math.round(baseAmt * 0.15 * 100) / 100) : 0
    const whtAmt = exp.apply_wht ? (Number(exp.wht_amount) || Math.round(baseAmt * (exp.wht_rate || 0.02) * 100) / 100) : 0
    const netDisbursed = exp.net_disbursed ?? Math.round(Math.max(0, baseAmt + vatAmt - whtAmt) * 100) / 100

    const newExp: OneOffExpense = {
      ...exp,
      id: `EXP-${Math.floor(1000 + Math.random() * 9000)}`,
      amount: baseAmt,
      apply_vat: exp.apply_vat ?? false,
      tax_amount: vatAmt,
      apply_wht: exp.apply_wht ?? false,
      wht_amount: whtAmt,
      net_disbursed: netDisbursed,
    }
    this.expenses = [newExp, ...this.expenses]
    void createResource("expenses", newExp).catch((err) => console.warn("Notice: persist expense:", err))
    this.notify()
    return newExp
  }

  public approveOneOffExpense(id: string) {
    this.expenses = this.expenses.map((e) => {
      if (e.id === id) {
        const baseAmt = Number(e.amount) || 0
        const vatAmt = (e.apply_vat && Number(e.tax_amount) > 0) ? Number(e.tax_amount) : 0
        const whtAmt = (e.apply_wht && Number(e.wht_amount) > 0) ? Number(e.wht_amount) : 0
        const netDisbursed = e.net_disbursed ?? Math.round(Math.max(0, baseAmt + vatAmt - whtAmt) * 100) / 100

        const approved: OneOffExpense = {
          ...e,
          status: "APPROVED" as const,
          net_disbursed: netDisbursed,
        }
        
        // 1. Resolve Expense GL Account (Debit)
        let targetAcc = e.gl_account_id ? this.accounts.find(a => a.id === e.gl_account_id || a.code === e.gl_account_id) : null
        if (!targetAcc) {
          targetAcc = this.getMappedAccount("expense_default_debit", "8000-30")
        }

        // 2. Resolve Cash/Bank Account (Credit)
        let cashAcc = e.payment_account_id ? this.accounts.find(a => a.id === e.payment_account_id || a.code === e.payment_account_id) : null
        if (!cashAcc) {
          cashAcc = this.getMappedAccount("expense_default_payment", "1000-01-01")
        }

        // 3. Resolve VAT Receivable Account (Debit)
        const vatAcc = this.getMappedAccount("expense_vat_input", "1320-06-02")

        // 4. Resolve WHT Payable Account (Credit)
        const whtAcc = this.getMappedAccount("expense_wht_payable", "2000-04")

        const rawLines: Array<{ account_id: string; debit_amount: number; credit_amount: number; party_type?: any; party_id?: string; party_name?: string }> = [
          { account_id: targetAcc.id, debit_amount: baseAmt, credit_amount: 0 },
        ]

        if (vatAmt > 0) {
          rawLines.push({ account_id: vatAcc.id, debit_amount: vatAmt, credit_amount: 0 })
        }

        if (whtAmt > 0) {
          rawLines.push({ account_id: whtAcc.id, debit_amount: 0, credit_amount: whtAmt })
        }

        rawLines.push({
          account_id: cashAcc.id,
          debit_amount: 0,
          credit_amount: netDisbursed,
          party_name: e.merchant || undefined,
        })

        this.postJournalEntry(
          {
            entry_date: e.date,
            description: `Expense approval: ${e.merchant} (${e.category}${e.cost_center ? " - " + e.cost_center : ""}) [Ref: ${e.receipt_ref || e.id}]`,
            source_type: "Payment Voucher",
            source_id: e.id,
            created_by: "Finance Treasury",
            currency: e.currency,
            exchange_rate: 1.0,
          },
          rawLines
        )
        return approved
      }
      return e
    })
    const approvedRec = this.expenses.find((e) => e.id === id)
    if (approvedRec) {
      void updateResource("expenses", id, approvedRec).catch((err) => console.warn("Notice: update expense:", err))
    }
    this.notify()
  }

  public rejectOneOffExpense(id: string) {
    const jeId = `JE-EXP-${id}`
    this.entries = this.entries.filter((e) => e.id !== jeId && e.source_id !== id)
    this.lines = this.lines.filter((l) => l.journal_entry_id !== jeId)
    this.expenses = this.expenses.map((e) => (e.id === id ? { ...e, status: "REJECTED" as const } : e))
    void updateResource("expenses", id, { status: "REJECTED" } as any).catch((err) => console.warn("Notice: update expense:", err))
    void deleteResource("journal_entries", jeId).catch((err) => console.warn("Notice: delete expense JE:", err))
    this.notify()
  }

  public addRecurringSchedule(sch: Omit<RecurringExpenseSchedule, "id">): RecurringExpenseSchedule {
    const newSch: RecurringExpenseSchedule = {
      ...sch,
      id: `SCH-${new Date().getFullYear()}-${String(this.recurringSchedules.length + 1).padStart(3, "0")}`,
    }
    this.recurringSchedules = [newSch, ...this.recurringSchedules]
    this.notify()
    return newSch
  }

  public toggleRecurringScheduleStatus(id: string) {
    this.recurringSchedules = this.recurringSchedules.map((s) =>
      s.id === id ? { ...s, status: s.status === "Active" ? "Paused" : "Active" } : s
    )
    this.notify()
  }

  public generateDueExpenses(): number {
    let count = 0
    this.recurringSchedules.forEach((sch) => {
      if (sch.status === "Active" && sch.auto_generate) {
        this.addOneOffExpense({
          merchant: `${sch.expense_type} (${sch.linked_resource_id || "Overhead"})`,
          category: sch.expense_type,
          date: sch.next_due_date,
          employee: "System Scheduler",
          amount: sch.amount,
          currency: sch.currency,
          cost_center: sch.cost_center || "CC-100 Corporate HQ",
          status: "PENDING",
        })
        count++
      }
    })
    this.notify()
    return count
  }

  // --- Payroll Actions ---
  public postPayrollAccrual(runId: string): { success: boolean; error?: string; entryId?: string } {
    const run = this.payrollRuns.find((r) => r.id === runId)
    if (!run) return { success: false, error: "Payroll run not found." }
    if (run.status !== "Draft") return { success: false, error: `Payroll run is already ${run.status}.` }

    const expenseAcc = this.getMappedAccount("payroll_gross_salary_expense", "8000-01")
    const taxAcc = this.getMappedAccount("payroll_income_tax_payable", "2000-02")
    const payableAcc = this.getMappedAccount("payroll_accrued_clearing", "2100-06")

    // Construct raw lines
    // 1. Debit Salaries & Wages Expense for total gross
    const rawLines: Array<{
      account_id: string
      debit_amount: number
      credit_amount: number
      party_type?: "Customer" | "Supplier" | "Employee" | null
      party_id?: string | null
      party_name?: string | null
    }> = [
      {
        account_id: expenseAcc.id,
        debit_amount: run.total_gross,
        credit_amount: 0,
      },
    ]

    // 2. Credit Tax Payable for total deductions
    if (run.total_deductions > 0) {
      rawLines.push({
        account_id: taxAcc.id,
        debit_amount: 0,
        credit_amount: run.total_deductions,
        party_type: "Supplier",
        party_id: "TAX-AUTHORITY",
        party_name: "Revenue Customs Authority",
      })
    }

    // 3. Credit Accrued Payroll for EACH employee individually (party tracking rule)
    run.employees.forEach((emp) => {
      rawLines.push({
        account_id: payableAcc.id,
        debit_amount: 0,
        credit_amount: emp.net_pay,
        party_type: "Employee",
        party_id: emp.employee_id,
        party_name: emp.employee_name,
      })
    })

    const postRes = this.postJournalEntry(
      {
        entry_date: run.period_end,
        description: `Payroll Accrual for ${run.period_label} (Gross: ETB ${run.total_gross.toLocaleString()})`,
        source_type: "Payroll Accrual",
        source_id: run.id,
        created_by: "HR Payroll Admin",
        currency: "ETB",
        exchange_rate: 1.0,
      },
      rawLines
    )

    if (!postRes.success || !postRes.entry) {
      return { success: false, error: postRes.error || "Failed to post payroll accrual journal entry." }
    }

    // Update payroll run status
    this.payrollRuns = this.payrollRuns.map((r) =>
      r.id === runId
        ? {
            ...r,
            status: "Accrued",
            accrual_journal_entry_id: postRes.entry!.id,
          }
        : r
    )

    this.notify()
    return { success: true, entryId: postRes.entry.id }
  }

  public postPayrollPayment(runId: string): { success: boolean; error?: string; entryId?: string } {
    const run = this.payrollRuns.find((r) => r.id === runId)
    if (!run) return { success: false, error: "Payroll run not found." }
    if (run.status !== "Accrued") return { success: false, error: "Payroll run must be in 'Accrued' status before payment disbursement." }

    const payableAcc = this.getMappedAccount("payroll_accrued_clearing", "2100-06")
    const cashAcc = this.getMappedAccount("supplier_payment_bank", "1000-02-26")

    // Construct raw lines:
    // Debit lines per employee against Accrued Payroll (2100)
    const rawLines: Array<{
      account_id: string
      debit_amount: number
      credit_amount: number
      party_type?: "Customer" | "Supplier" | "Employee" | null
      party_id?: string | null
      party_name?: string | null
    }> = []

    run.employees.forEach((emp) => {
      rawLines.push({
        account_id: payableAcc.id,
        debit_amount: emp.net_pay,
        credit_amount: 0,
        party_type: "Employee",
        party_id: emp.employee_id,
        party_name: emp.employee_name,
      })
    })

    // Credit Cash & Bank for total net pay
    rawLines.push({
      account_id: cashAcc.id,
      debit_amount: 0,
      credit_amount: run.total_net,
    })

    const postRes = this.postJournalEntry(
      {
        entry_date: new Date().toISOString().split("T")[0],
        description: `Payroll Payment Disbursement for ${run.period_label} (Net: ETB ${run.total_net.toLocaleString()})`,
        source_type: "Payroll Payment",
        source_id: run.id,
        created_by: "Finance Disburser",
        currency: "ETB",
        exchange_rate: 1.0,
      },
      rawLines
    )

    if (!postRes.success || !postRes.entry) {
      return { success: false, error: postRes.error || "Failed to post payroll payment journal entry." }
    }

    // Update payroll run status
    this.payrollRuns = this.payrollRuns.map((r) =>
      r.id === runId
        ? {
            ...r,
            status: "Paid",
            payment_journal_entry_id: postRes.entry!.id,
          }
        : r
    )

    this.notify()
    return { success: true, entryId: postRes.entry.id }
  }

  // --- Multi-Currency Revaluation Actions ---
  public createRevaluation(data: {
    currency: string
    target_account_id: string
    original_balance: number
    current_rate: number
    revaluation_date: string
  }): { success: boolean; error?: string; revaluation?: Revaluation } {
    // Check if unrealized exchange gain/loss account exists and is active
    const gainLossAccId = this.companySettings.unrealized_exchange_gain_loss_account_id
    const gainLossAcc = this.accounts.find((a) => a.id === gainLossAccId || a.code === "5995")
    if (!gainLossAcc) {
      return {
        success: false,
        error: "Unrealized Exchange Gain/Loss account is not defined in Company Settings or Chart of Accounts.",
      }
    }
    if (!gainLossAcc.is_active) {
      return {
        success: false,
        error: `Account "${gainLossAcc.code} - ${gainLossAcc.name}" is disabled. Revaluation cannot be initiated.`,
      }
    }

    const newBalanceInBase = Math.round(data.original_balance * data.current_rate * 100) / 100
    const oldRate = this.companySettings.exchange_rates[data.currency]
    if (!oldRate) {
      return { success: false, error: `No persisted exchange rate is configured for ${data.currency}.` }
    }
    const oldBalanceInBase = Math.round(data.original_balance * oldRate * 100) / 100
    const unrealizedGainLoss = Math.round((newBalanceInBase - oldBalanceInBase) * 100) / 100

    let maxRevNum = 0
    const currentYear = new Date().getFullYear()
    for (const r of this.revaluations) {
      if (r.id) {
        const match = r.id.match(/\d+$/)
        if (match) {
          const val = parseInt(match[0], 10)
          if (!isNaN(val) && val > maxRevNum) maxRevNum = val
        }
      }
    }
    let nextRevNum = Math.max(maxRevNum + 1, this.revaluations.length + 1)
    let revId = `REV-${currentYear}-${String(nextRevNum).padStart(3, "0")}`
    while (this.revaluations.some((r) => r.id === revId)) {
      nextRevNum++
      revId = `REV-${currentYear}-${String(nextRevNum).padStart(3, "0")}`
    }

    const newRev: Revaluation = {
      id: revId,
      revaluation_date: data.revaluation_date,
      currency: data.currency,
      target_account_id: data.target_account_id,
      original_balance: data.original_balance,
      current_rate: data.current_rate,
      new_balance_in_base: newBalanceInBase,
      unrealized_gain_loss: unrealizedGainLoss,
      journal_entry_id: null,
      status: "Draft", // Always starts as Draft!
    }

    this.revaluations = [newRev, ...this.revaluations]
    this.notify()

    return { success: true, revaluation: newRev }
  }

  public postRevaluation(revaluationId: string): { success: boolean; error?: string; entryId?: string } {
    const rev = this.revaluations.find((r) => r.id === revaluationId)
    if (!rev) return { success: false, error: "Revaluation record not found." }
    if (rev.status !== "Draft") return { success: false, error: `Revaluation is already ${rev.status}.` }

    // Check gain/loss account
    const gainLossAccId = this.companySettings.unrealized_exchange_gain_loss_account_id
    const gainLossAcc = this.accounts.find((a) => a.id === gainLossAccId || a.code === "5995")
    if (!gainLossAcc || !gainLossAcc.is_active) {
      return {
        success: false,
        error: "Unrealized Exchange Gain/Loss account is missing or disabled in Chart of Accounts.",
      }
    }

    const targetAcc = this.accounts.find((a) => a.id === rev.target_account_id || a.code === rev.target_account_id)
    if (!targetAcc || !targetAcc.is_active) {
      return { success: false, error: "Target asset/liability account is missing or disabled." }
    }

    const absAmount = Math.abs(rev.unrealized_gain_loss)
    if (absAmount === 0) {
      return { success: false, error: "Revaluation gain/loss amount is zero. Nothing to post." }
    }

    let rawLines: Array<{ account_id: string; debit_amount: number; credit_amount: number }> = []

    if (rev.unrealized_gain_loss > 0) {
      // Unrealized Gain: Debit Target Account, Credit Gain/Loss Account
      rawLines = [
        { account_id: targetAcc.id, debit_amount: absAmount, credit_amount: 0 },
        { account_id: gainLossAcc.id, debit_amount: 0, credit_amount: absAmount },
      ]
    } else {
      // Unrealized Loss: Credit Target Account, Debit Gain/Loss Account
      rawLines = [
        { account_id: gainLossAcc.id, debit_amount: absAmount, credit_amount: 0 },
        { account_id: targetAcc.id, debit_amount: 0, credit_amount: absAmount },
      ]
    }

    const postRes = this.postJournalEntry(
      {
        entry_date: rev.revaluation_date,
        description: `Multi-Currency Exchange Revaluation for ${rev.currency} (${rev.original_balance} @ ${rev.current_rate} ETB/${rev.currency})`,
        source_type: "Exchange Revaluation",
        source_id: rev.id,
        created_by: "Treasury Auditor",
        currency: "ETB",
        exchange_rate: 1.0,
      },
      rawLines
    )

    if (!postRes.success || !postRes.entry) {
      return { success: false, error: postRes.error || "Failed to post exchange revaluation entry." }
    }

    // Update revaluation status
    this.revaluations = this.revaluations.map((r) =>
      r.id === revaluationId
        ? {
            ...r,
            status: "Posted",
            journal_entry_id: postRes.entry!.id,
          }
        : r
    )

    // Also update exchange rate in company settings
    this.updateExchangeRate(rev.currency, rev.current_rate)

    this.notify()
    return { success: true, entryId: postRes.entry.id }
  }

  public cancelRevaluation(revaluationId: string) {
    this.revaluations = this.revaluations.map((r) => (r.id === revaluationId ? { ...r, status: "Cancelled" } : r))
    this.notify()
  }

  // --- Vehicle Actions ---
  public addVehicle(v: Omit<Vehicle, "id">): Vehicle {
    let maxVehNum = 0
    for (const veh of this.vehicles) {
      if (veh.id) {
        const match = veh.id.match(/\d+$/)
        if (match) {
          const val = parseInt(match[0], 10)
          if (!isNaN(val) && val > maxVehNum) maxVehNum = val
        }
      }
    }
    let nextVehNum = Math.max(maxVehNum + 1, this.vehicles.length + 1)
    let vehId = `VEH-${String(nextVehNum).padStart(3, "0")}`
    while (this.vehicles.some((veh) => veh.id === vehId)) {
      nextVehNum++
      vehId = `VEH-${String(nextVehNum).padStart(3, "0")}`
    }

    const newV: Vehicle = {
      ...v,
      id: vehId,
    }
    this.vehicles = [newV, ...this.vehicles]
    this.notify()
    return newV
  }

  public addVehicleMaintenance(vehicleId: string, maintenance: VehicleMaintenance) {
    const veh = this.vehicles.find((v) => v.id === vehicleId)
    this.vehicles = this.vehicles.map((v) => {
      if (v.id === vehicleId) {
        return {
          ...v,
          maintenance_cost_history: [maintenance, ...v.maintenance_cost_history],
        }
      }
      return v
    })

    // Post GL entry for vehicle repair & fleet expense
    const fleetAcc = this.accounts.find((a) => a.code === "5400") || this.accounts[0]
    const cashAcc = this.accounts.find((a) => a.code === "1000") || this.accounts[0]

    this.postJournalEntry(
      {
        entry_date: maintenance.date,
        description: `Fleet Vehicle Repair: ${veh?.registration_number || vehicleId} - ${maintenance.description}`,
        source_type: "Manual Adjustment",
        source_id: vehicleId,
        created_by: "Fleet Auditor",
        currency: "ETB",
        exchange_rate: 1.0,
      },
      [
        { account_id: fleetAcc.id, debit_amount: maintenance.amount, credit_amount: 0 },
        { account_id: cashAcc.id, debit_amount: 0, credit_amount: maintenance.amount },
      ]
    )

    this.notify()
  }

  // --- Trial Balance Calculation ---
  public getTrialBalance(): {
    rows: Array<{
      account_id: string
      code: string
      name: string
      account_type: string
      debit_sum: number
      credit_sum: number
      net_balance: number
    }>
    totalDebits: number
    totalCredits: number
    isBalanced: boolean
  } {
    const accountMap = new Map<
      string,
      { code: string; name: string; account_type: string; debit_sum: number; credit_sum: number }
    >()

    // Initialize map with active accounts
    this.accounts.forEach((acc) => {
      accountMap.set(acc.id, {
        code: acc.code,
        name: acc.name,
        account_type: acc.account_type,
        debit_sum: 0,
        credit_sum: 0,
      })
    })

    // Sum lines
    this.lines.forEach((line) => {
      let acc = accountMap.get(line.account_id)
      if (!acc) {
        const matched = this.accounts.find((a) => a.code === line.account_id || a.id === line.account_id)
        if (matched) {
          acc = accountMap.get(matched.id)
        }
      }
      if (acc) {
        acc.debit_sum += line.debit_amount
        acc.credit_sum += line.credit_amount
      }
    })

    const rows = Array.from(accountMap.entries()).map(([id, val]) => ({
      account_id: id,
      code: val.code,
      name: val.name,
      account_type: val.account_type,
      debit_sum: Math.round(val.debit_sum * 100) / 100,
      credit_sum: Math.round(val.credit_sum * 100) / 100,
      net_balance: Math.round((val.debit_sum - val.credit_sum) * 100) / 100,
    }))

    const totalDebits = Math.round(rows.reduce((sum, r) => sum + r.debit_sum, 0) * 100) / 100
    const totalCredits = Math.round(rows.reduce((sum, r) => sum + r.credit_sum, 0) * 100) / 100
    const isBalanced = Math.abs(totalDebits - totalCredits) < 0.01

    return { rows, totalDebits, totalCredits, isBalanced }
  }

  // --- Account Updates ---
  public async updateAccount(id: string, updated: Partial<AccountItem>): Promise<{ success: boolean; error?: string; account?: AccountItem }> {
    const existing = this.accounts.find((a) => a.id === id || a.code === id)
    if (!existing) return { success: false, error: "Account not found." }

    const oldCode = existing.code || existing.id
    const newCode = updated.code ? updated.code.trim() : oldCode

    // If changing code, verify uniqueness
    if (newCode.toLowerCase() !== oldCode.toLowerCase()) {
      if (this.accounts.some((a) => ((a.code || "").toLowerCase() === newCode.toLowerCase() || a.id === newCode) && a.id !== existing.id)) {
        return { success: false, error: `Account code "${newCode}" already exists.` }
      }
    }

    let normalizedParentId = updated.parent_account_id
    let parentToUpdate: AccountItem | null = null

    if (updated.parent_account_id !== undefined) {
      if (updated.parent_account_id) {
        const parentAcc = this.accounts.find(
          (a) => a.id === updated.parent_account_id || a.code === updated.parent_account_id || (a.code && `ACC-${a.code}` === updated.parent_account_id)
        )
        if (parentAcc) {
          normalizedParentId = parentAcc.code || parentAcc.id
          if (!parentAcc.is_group) {
            parentToUpdate = { ...parentAcc, is_group: true }
            this.accounts = this.accounts.map((a) => (a.id === parentAcc.id ? parentToUpdate! : a))
          }
        } else {
          normalizedParentId = updated.parent_account_id
        }
      } else {
        normalizedParentId = null
      }
    }

    const mergedAccount: AccountItem = {
      ...existing,
      ...updated,
      id: newCode,
      code: newCode,
      name: updated.name !== undefined ? updated.name.trim() : existing.name,
      ...(normalizedParentId !== undefined ? { parent_account_id: normalizedParentId } : {}),
      is_group: updated.is_group !== undefined ? !!updated.is_group : existing.is_group,
      is_active: updated.is_active !== undefined ? !!updated.is_active : existing.is_active,
    }

    // If code changed, cascade update parent_account_id on all child accounts
    const childAccountsToUpdate: AccountItem[] = []
    if (newCode !== oldCode) {
      this.accounts = this.accounts.map((a) => {
        if (a.parent_account_id === oldCode || a.parent_account_id === existing.id) {
          const childUpdated = { ...a, parent_account_id: newCode }
          childAccountsToUpdate.push(childUpdated)
          return childUpdated
        }
        return a
      })
    }

    const previousAccounts = [...this.accounts]
    this.accounts = this.accounts.map((a) => (a.id === existing.id || a.code === existing.code ? mergedAccount : a))
    this.notify()

    try {
      if (parentToUpdate) {
        await updateResource<AccountItem>("chart_of_accounts", parentToUpdate.id, { is_group: true }).catch((err) =>
          console.warn("[FinanceStore] Failed to update parent is_group flag:", err)
        )
      }

      // Update the target account on server
      await updateResource<AccountItem>("chart_of_accounts", existing.id, mergedAccount)

      // Cascade update children if code changed
      for (const child of childAccountsToUpdate) {
        await updateResource<AccountItem>("chart_of_accounts", child.id, { parent_account_id: newCode }).catch((err) =>
          console.warn("[FinanceStore] Failed to update child parent_account_id:", err)
        )
      }

      return { success: true, account: mergedAccount }
    } catch (err: any) {
      console.error("[FinanceStore] Failed to persist account update to server:", err)
      this.accounts = previousAccounts
      this.notify()
      return { success: false, error: err?.message || "Failed to save account changes to server." }
    }
  }

  public async deleteAccount(id: string): Promise<{ success: boolean; error?: string }> {
    const target = this.accounts.find((a) => a.id === id || a.code === id)
    if (!target) return { success: false, error: "Account not found." }

    const targetCode = target.code || target.id

    // Prevent deletion if account is referenced in journal entry lines
    const isReferenced = this.lines.some(
      (l) => l.account_id === target.id || l.account_id === targetCode || l.account_id === `ACC-${targetCode}`
    )
    if (isReferenced) {
      return { success: false, error: `Cannot delete account "${targetCode}": it has journal transactions posted against it.` }
    }

    // Prevent deletion if it has children
    const hasChildren = this.accounts.some(
      (a) => a.parent_account_id === target.id || a.parent_account_id === targetCode
    )
    if (hasChildren) {
      return { success: false, error: `Cannot delete folder/account "${targetCode}": it contains sub-accounts. Please delete or reassign sub-accounts first.` }
    }

    const previousAccounts = [...this.accounts]
    this.accounts = this.accounts.filter((a) => a.id !== target.id && a.code !== targetCode)
    this.notify()

    try {
      await deleteResource("chart_of_accounts", target.id)
      return { success: true }
    } catch (err: any) {
      console.error("[FinanceStore] Failed to delete account from server:", err)
      this.accounts = previousAccounts
      this.notify()
      return { success: false, error: err?.message || "Failed to delete account from server." }
    }
  }

  // --- Fixed Assets Actions ---
  public getFixedAssets(): FixedAsset[] {
    return [...this.fixedAssets]
  }

  public addFixedAsset(asset: Omit<FixedAsset, "id" | "depreciation_schedule" | "accumulatedDepreciation" | "status">): FixedAsset {
    const newId = `AST-${String(this.fixedAssets.length + 1).padStart(3, "0")}`
    const newAsset: FixedAsset = {
      ...asset,
      id: newId,
      status: "Draft",
      accumulatedDepreciation: 0,
      depreciation_schedule: helperGenerateDeprSchedule(
        asset.cost,
        asset.salvageValue,
        asset.usefulLifeYears,
        asset.depreciationStartDate,
        0
      ),
    }
    this.fixedAssets = [newAsset, ...this.fixedAssets]
    this.notify()
    return newAsset
  }

  public updateFixedAsset(id: string, updated: Partial<FixedAsset>) {
    this.fixedAssets = this.fixedAssets.map((asset) => {
      if (asset.id === id) {
        const merged = { ...asset, ...updated }
        // If cost, salvage, useful life, or start date changes, regenerate schedule
        if (
          (updated.cost !== undefined ||
            updated.salvageValue !== undefined ||
            updated.usefulLifeYears !== undefined ||
            updated.depreciationStartDate !== undefined) &&
          asset.status !== "Disposed"
        ) {
          merged.depreciation_schedule = helperGenerateDeprSchedule(
            merged.cost,
            merged.salvageValue,
            merged.usefulLifeYears,
            merged.depreciationStartDate,
            merged.accumulatedDepreciation
          )
        }
        return merged
      }
      return asset
    })
    this.notify()
  }

  public deleteFixedAsset(id: string): { success: boolean; error?: string } {
    const asset = this.fixedAssets.find((a) => a.id === id)
    if (!asset) return { success: false, error: "Asset not found." }
    if (asset.status === "Active" && asset.accumulatedDepreciation > 0) {
      return { success: false, error: "Cannot delete asset: it has posted depreciation history." }
    }
    this.fixedAssets = this.fixedAssets.filter((a) => a.id !== id)
    void deleteResource("fixed_assets", id)
    this.notify()
    return { success: true }
  }

  public postDepreciationEntry(assetId: string, scheduleItemId: string): { success: boolean; error?: string } {
    const assetIndex = this.fixedAssets.findIndex((a) => a.id === assetId)
    if (assetIndex === -1) return { success: false, error: "Asset not found." }

    const asset = this.fixedAssets[assetIndex]
    const schedItem = asset.depreciation_schedule.find((s) => s.id === scheduleItemId)
    if (!schedItem) return { success: false, error: "Schedule line not found." }
    if (schedItem.status === "Posted") return { success: false, error: "Depreciation is already posted." }

    // Find accounts
    const depExpenseAcc = this.accounts.find((a) => a.code === asset.depreciation_expense_account_id || a.id === asset.depreciation_expense_account_id || a.code === "6500")
    const accumDepAcc = this.accounts.find((a) => a.code === asset.accumulated_depreciation_account_id || a.id === asset.accumulated_depreciation_account_id || a.code === "1510")

    if (!depExpenseAcc || !depExpenseAcc.is_active) {
      return { success: false, error: "Depreciation expense account is missing or disabled." }
    }
    if (!accumDepAcc || !accumDepAcc.is_active) {
      return { success: false, error: "Accumulated depreciation account is missing or disabled." }
    }

    // Post Journal Entry
    const postRes = this.postJournalEntry(
      {
        entry_date: schedItem.depreciation_date,
        description: `Depreciation Posting for Asset: ${asset.name} (${asset.id})`,
        source_type: "Manual Adjustment",
        source_id: asset.id,
        created_by: "Asset Manager",
        currency: "ETB",
        exchange_rate: 1.0,
      },
      [
        { account_id: depExpenseAcc.id, debit_amount: schedItem.depreciation_amount, credit_amount: 0 },
        { account_id: accumDepAcc.id, debit_amount: 0, credit_amount: schedItem.depreciation_amount },
      ]
    )

    if (!postRes.success || !postRes.entry) {
      return { success: false, error: postRes.error || "Failed to post journal entry." }
    }

    // Update asset
    const newAccum = Math.round((asset.accumulatedDepreciation + schedItem.depreciation_amount) * 100) / 100
    const fullyDepr = newAccum >= asset.cost - asset.salvageValue

    this.fixedAssets = this.fixedAssets.map((ast) => {
      if (ast.id === assetId) {
        const updatedSchedule = ast.depreciation_schedule.map((item) =>
          item.id === scheduleItemId
            ? { ...item, status: "Posted" as const, journal_entry_id: postRes.entry!.id }
            : item
        )
        return {
          ...ast,
          accumulatedDepreciation: newAccum,
          status: fullyDepr ? ("Fully Depreciated" as const) : ("Active" as const),
          depreciation_schedule: updatedSchedule,
        }
      }
      return ast
    })

    this.notify()
    return { success: true }
  }

  public disposeFixedAsset(assetId: string, salesAmount: number, cashAccountCode: string): { success: boolean; error?: string } {
    const asset = this.fixedAssets.find((a) => a.id === assetId)
    if (!asset) return { success: false, error: "Asset not found." }
    if (asset.status === "Disposed") return { success: false, error: "Asset is already disposed." }

    const assetAcc = this.accounts.find((a) => a.code === asset.asset_account_id || a.id === asset.asset_account_id)
    const accumAcc = this.accounts.find((a) => a.code === asset.accumulated_depreciation_account_id || a.id === asset.accumulated_depreciation_account_id)
    const cashAcc = this.accounts.find((a) => a.code === cashAccountCode || a.id === cashAccountCode)
    const lossAcc = this.accounts.find((a) => a.code === "6550" || a.id === "acc-6550") || this.accounts[0]

    if (!assetAcc || !accumAcc || !cashAcc) {
      return { success: false, error: "Required accounts (Asset, Accumulated Depr, or Cash/Bank) are missing." }
    }

    const netBookValue = Math.round((asset.cost - asset.accumulatedDepreciation) * 100) / 100
    const gainLoss = Math.round((salesAmount - netBookValue) * 100) / 100

    const rawLines: any[] = [
      { account_id: cashAcc.id, debit_amount: salesAmount, credit_amount: 0 },
      { account_id: accumAcc.id, debit_amount: asset.accumulatedDepreciation, credit_amount: 0 },
      { account_id: assetAcc.id, debit_amount: 0, credit_amount: asset.cost },
    ]

    if (gainLoss > 0) {
      // Credit Gain/Loss account (Revenue)
      rawLines.push({ account_id: lossAcc.id, debit_amount: 0, credit_amount: gainLoss })
    } else if (gainLoss < 0) {
      // Debit Gain/Loss account (Expense)
      rawLines.push({ account_id: lossAcc.id, debit_amount: Math.abs(gainLoss), credit_amount: 0 })
    }

    const postRes = this.postJournalEntry(
      {
        entry_date: new Date().toISOString().split("T")[0],
        description: `Disposal of Fixed Asset: ${asset.name} (${asset.id}). Sold for ETB ${salesAmount.toLocaleString()}`,
        source_type: "Manual Adjustment",
        source_id: asset.id,
        created_by: "Asset Manager",
        currency: "ETB",
        exchange_rate: 1.0,
      },
      rawLines
    )

    if (!postRes.success) {
      return { success: false, error: postRes.error }
    }

    this.fixedAssets = this.fixedAssets.map((ast) =>
      ast.id === assetId ? { ...ast, status: "Disposed" as const } : ast
    )
    this.notify()
    return { success: true }
  }

  // --- Tax Rules Actions ---
  public getTaxRules(): TaxRule[] {
    return [...this.taxRules]
  }

  public getDefaultVatRate(): number {
    const vatRule = this.taxRules.find((t) => t.type === "VAT/GST" && Number(t.ratePercent || 0) > 0) || this.taxRules.find((t) => t.type === "VAT/GST")
    return vatRule ? Number(vatRule.ratePercent) : 15
  }

  public addTaxRule(rule: Partial<TaxRule> & { name: string; ratePercent: number }): TaxRule {
    let seq = this.taxRules.length + 1
    let newId = `TAX-${String(seq).padStart(2, "0")}-${Date.now().toString(36).toUpperCase().slice(-4)}`
    while (this.taxRules.some((r) => r.id === newId)) {
      seq += 1
      newId = `TAX-${String(seq).padStart(2, "0")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    }
    const ratePercent = Number(rule.ratePercent || 0)
    const newRule: TaxRule = {
      id: newId,
      name: rule.name,
      ratePercent,
      type: rule.type || "VAT/GST",
      accountCode: rule.accountCode || "2000-05",
      isInclusive: Boolean(rule.isInclusive),
      isDeduction: Boolean(rule.isDeduction),
      appliesTo: rule.appliesTo || "BOTH",
      description: rule.description || "",
      is_active: rule.is_active !== false,
    }
    this.taxRules = [newRule, ...this.taxRules]
    persistResources([{ resource: "tax_rules", items: this.taxRules }])
    this.notify()
    return newRule
  }

  public updateTaxRule(id: string, updated: Partial<TaxRule>) {
    this.taxRules = this.taxRules.map((t) => {
      if (t.id !== id) return t
      const ratePercent = updated.ratePercent !== undefined ? Number(updated.ratePercent) : t.ratePercent
      return {
        ...t,
        ...updated,
        ratePercent,
        rate_percent: ratePercent,
        rate: ratePercent,
        accountCode: updated.accountCode !== undefined ? updated.accountCode : t.accountCode,
        gl_account_code: updated.accountCode !== undefined ? updated.accountCode : t.accountCode,
        isInclusive: updated.isInclusive !== undefined ? updated.isInclusive : t.isInclusive,
        is_inclusive: updated.isInclusive !== undefined ? updated.isInclusive : t.isInclusive,
        isDeduction: updated.isDeduction !== undefined ? updated.isDeduction : t.isDeduction,
        is_deduction: updated.isDeduction !== undefined ? updated.isDeduction : t.isDeduction,
      } as any
    })
    persistResources([{ resource: "tax_rules", items: this.taxRules }])

    // Bidirectional sync: If updated accountCode, reflect in matching gl_account_mappings
    if (updated.accountCode) {
      const code = updated.accountCode
      const matchedAccount = this.accounts.find((a) => a.code === code || a.id === code)
      if (matchedAccount) {
        const glMappingKeys: string[] = []
        if (id === "TAX-VAT-15") glMappingKeys.push("sales_vat_output", "expense_vat_input")
        else if (id === "TAX-WHT-2" || id === "TAX-WHT-3") glMappingKeys.push("sales_wht_withheld", "expense_wht_payable")
        else if (id === "TAX-TOT-2") glMappingKeys.push("tax_tot_payable")

        let glModified = false
        this.glMappings = this.glMappings.map((m) => {
          if (glMappingKeys.includes(m.id)) {
            glModified = true
            return {
              ...m,
              account_id: matchedAccount.id,
              account_code: matchedAccount.code,
              account_name: matchedAccount.name,
              updated_at: new Date().toISOString(),
            }
          }
          return m
        })

        if (glModified) {
          void persistResources([{ resource: "gl_account_mappings", items: this.glMappings }]).catch((err) =>
            console.error("[FinanceStore] Failed to sync GL mappings from tax rule:", err)
          )
        }
      }
    }

    this.notify()
  }

  public deleteTaxRule(id: string): { success: boolean; error?: string } {
    this.taxRules = this.taxRules.filter((t) => t.id !== id)
    void deleteResource("tax_rules", id)
    persistResources([{ resource: "tax_rules", items: this.taxRules }])
    this.notify()
    return { success: true }
  }

  // --- Tax Schedules (Multi-Tax Bundles) Actions ---
  public getTaxSchedules(): TaxSchedule[] {
    return [...this.taxSchedules]
  }

  public addTaxSchedule(schedule: Omit<TaxSchedule, "id">): TaxSchedule {
    const newId = `SCH-${String(this.taxSchedules.length + 1).padStart(2, "0")}`
    const newSchedule: TaxSchedule = { ...schedule, id: newId }
    this.taxSchedules = [newSchedule, ...this.taxSchedules]
    persistResources([{ resource: "tax_schedules", items: this.taxSchedules }])
    this.notify()
    return newSchedule
  }

  public updateTaxSchedule(id: string, updated: Partial<TaxSchedule>) {
    this.taxSchedules = this.taxSchedules.map((s) => (s.id === id ? { ...s, ...updated } : s))
    persistResources([{ resource: "tax_schedules", items: this.taxSchedules }])
    this.notify()
  }

  public deleteTaxSchedule(id: string): { success: boolean; error?: string } {
    this.taxSchedules = this.taxSchedules.filter((s) => s.id !== id)
    void deleteResource("tax_schedules", id)
    persistResources([{ resource: "tax_schedules", items: this.taxSchedules }])
    this.notify()
    return { success: true }
  }

  // --- Accounting Periods Actions ---
  public addAccountingPeriod(p: Omit<AccountingPeriod, "id">): AccountingPeriod {
    const newId = `PRD-${String(this.periods.length + 1).padStart(3, "0")}`
    const newPeriod = { ...p, id: newId }
    this.periods = [newPeriod, ...this.periods]
    this.notify()
    return newPeriod
  }

  public updateAccountingPeriod(id: string, updated: Partial<AccountingPeriod>) {
    this.periods = this.periods.map((p) => (p.id === id ? { ...p, ...updated } : p))
    this.notify()
  }

  public deleteAccountingPeriod(id: string) {
    this.periods = this.periods.filter((p) => p.id !== id)
    void deleteResource("accounting_periods", id)
    this.notify()
  }

  // --- Fiscal Year / Period Closing Voucher ---
  public closeAccountingPeriod(periodId: string, retainedEarningsAccCode: string): { success: boolean; error?: string } {
    const period = this.periods.find((p) => p.id === periodId)
    if (!period) return { success: false, error: "Accounting period not found." }
    if (period.is_closed) return { success: false, error: "Period is already closed." }

    // 1. Calculate trial balance
    const tb = this.getTrialBalance().rows
    // 2. Filter for Revenue (4xxx) and Expense (5xxx, 6xxx) accounts
    const plRows = tb.filter((r) => r.account_type === "Revenue" || r.account_type === "Expense")
    const closingLines: any[] = []
    let totalClosingDebit = 0
    let totalClosingCredit = 0

    plRows.forEach((r) => {
      if (r.net_balance > 0) {
        // Debit is higher (typically expense). Credit it to zero out.
        closingLines.push({
          account_id: r.account_id,
          debit_amount: 0,
          credit_amount: r.net_balance,
        })
        totalClosingCredit += r.net_balance
      } else if (r.net_balance < 0) {
        // Credit is higher (typically revenue). Debit it to zero out.
        const amt = Math.abs(r.net_balance)
        closingLines.push({
          account_id: r.account_id,
          debit_amount: amt,
          credit_amount: 0,
        })
        totalClosingDebit += amt
      }
    })

    if (closingLines.length === 0) {
      // No revenues/expenses to roll over. Just lock the period.
      this.periods = this.periods.map((p) => (p.id === periodId ? { ...p, is_closed: true } : p))
      this.notify()
      return { success: true }
    }

    const diff = totalClosingDebit - totalClosingCredit
    const retainedEarningsAcc =
      this.accounts.find((a) => a.code === retainedEarningsAccCode || a.id === retainedEarningsAccCode) ||
      this.accounts.find((a) => a.code === "3000") ||
      this.accounts[0]

    if (Math.abs(diff) > 0.001) {
      if (diff > 0) {
        // Net Profit (Revenue > Expense): Credit Retained Earnings
        closingLines.push({
          account_id: retainedEarningsAcc.id,
          debit_amount: 0,
          credit_amount: Math.round(diff * 100) / 100,
        })
      } else {
        // Net Loss (Expense > Revenue): Debit Retained Earnings
        closingLines.push({
          account_id: retainedEarningsAcc.id,
          debit_amount: Math.round(Math.abs(diff) * 100) / 100,
          credit_amount: 0,
        })
      }
    }

    // Post Journal Entry (We temporarily skip locked check for this entry by posting it before we lock)
    const postRes = this.postJournalEntry(
      {
        entry_date: period.end_date,
        description: `Period Closing Voucher for ${period.period_label} - Retained Earnings Rollover`,
        source_type: "Manual Adjustment",
        source_id: period.id,
        created_by: "System Year-End Process",
        currency: "ETB",
        exchange_rate: 1.0,
      },
      closingLines
    )

    if (!postRes.success) {
      return { success: false, error: postRes.error }
    }

    // Lock the period now
    this.periods = this.periods.map((p) => (p.id === periodId ? { ...p, is_closed: true } : p))
    this.notify()
    return { success: true }
  }

  // --- Expense, Schedule, and Vehicle CRUD ---
  public updateOneOffExpense(id: string, updated: Partial<OneOffExpense>) {
    if (updated.status && updated.status !== "APPROVED") {
      const jeId = `JE-EXP-${id}`
      this.entries = this.entries.filter((e) => e.id !== jeId && e.source_id !== id)
      this.lines = this.lines.filter((l) => l.journal_entry_id !== jeId)
    }
    this.expenses = this.expenses.map((e) => (e.id === id ? { ...e, ...updated } : e))
    persistResources([
      { resource: "expenses", items: this.expenses },
      { resource: "journal_entries", items: this.entries },
      { resource: "journal_entry_lines", items: this.lines },
    ])
    this.notify()
  }

  public deleteOneOffExpense(id: string) {
    const jeId = `JE-EXP-${id}`
    this.entries = this.entries.filter((e) => e.id !== jeId && e.source_id !== id)
    this.lines = this.lines.filter((l) => l.journal_entry_id !== jeId)
    this.expenses = this.expenses.filter((e) => e.id !== id)
    void deleteResource("expenses", id)
    persistResources([
      { resource: "expenses", items: this.expenses },
      { resource: "journal_entries", items: this.entries },
      { resource: "journal_entry_lines", items: this.lines },
    ])
    this.notify()
  }

  public updateRecurringSchedule(id: string, updated: Partial<RecurringExpenseSchedule>) {
    this.recurringSchedules = this.recurringSchedules.map((s) => (s.id === id ? { ...s, ...updated } : s))
    this.notify()
  }

  public deleteRecurringSchedule(id: string) {
    this.recurringSchedules = this.recurringSchedules.filter((s) => s.id !== id)
    void deleteResource("recurring_expense_schedules", id)
    this.notify()
  }

  public updateVehicle(id: string, updated: Partial<Vehicle>) {
    this.vehicles = this.vehicles.map((v) => (v.id === id ? { ...v, ...updated } : v))
    this.notify()
  }

  public deleteVehicle(id: string) {
    this.vehicles = this.vehicles.filter((v) => v.id !== id)
    void deleteResource("vehicles", id)
    this.notify()
  }

  public clearAllTestingData() {
    this.invoices = []
    this.entries = []
    this.lines = []
    this.payments = []
    this.recurringSchedules = []
    this.expenses = []
    this.notify()
  }
}

export const financeStore = new FinanceStore()
registerLogoutHandler(() => { void financeStore.reloadFromApi() })

export function useFinanceStore() {
  const [, setTick] = useState(0)

  useEffect(() => {
    const unsubscribe = financeStore.subscribe(() => {
      setTick((t) => t + 1)
    })
    return () => {
      unsubscribe()
    }
  }, [])

  // Return the store directly — pages call store.isLoading() / store.getLoadError()
  // for error-state awareness without requiring call-site changes.
  return financeStore
}
