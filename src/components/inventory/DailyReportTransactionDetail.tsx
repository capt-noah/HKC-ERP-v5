import { BookOpen, ExternalLink, FileText, Landmark, Package, Receipt, ShieldAlert, ShoppingCart, X } from "lucide-react"
import type { DailyReportTransaction } from "@/lib/dailyReportApi"
import { getCategoryLabel } from "@/lib/pdfReportExport"
import { cn } from "@/lib/utils"

const badgeClasses = {
  ADDED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  SOLD: "bg-rose-50 text-rose-800 border-rose-200",
  TRANSFER_IN: "bg-blue-50 text-blue-800 border-blue-200",
  TRANSFER_OUT: "bg-indigo-50 text-indigo-800 border-indigo-200",
  QUARANTINE: "bg-amber-50 text-amber-800 border-amber-200",
  RELEASE: "bg-teal-50 text-teal-800 border-teal-200",
  ADJUSTMENT: "bg-zinc-100 text-zinc-800 border-zinc-200",
}

function money(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

interface DailyReportTransactionDetailProps {
  detailTx: DailyReportTransaction
  exporting: boolean
  closeDetailModal: () => void
  navigateToLinkedRecord: (path: string) => void
  handleExportSinglePdf: () => void
}

export function DailyReportTransactionDetail({
  detailTx,
  exporting,
  closeDetailModal,
  navigateToLinkedRecord,
  handleExportSinglePdf,
}: DailyReportTransactionDetailProps) {
  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div role="dialog" aria-modal="true" aria-label="Stock transaction details" className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-zinc-200 overflow-hidden max-h-[90vh] flex flex-col">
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
                    badgeClasses[detailTx.category]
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
            aria-label="Close transaction details"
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
                detailTx.anotherCustomerName || detailTx.party || detailTx.supplierName || "—",
              ],
              ...(detailTx.anotherCustomerName ? [["Trade-license holder", detailTx.party]] : []),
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
              disabled={exporting}
              onClick={handleExportSinglePdf}
              className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="size-3.5" />
              {exporting ? "Generating PDF..." : "Export Record (PDF)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
