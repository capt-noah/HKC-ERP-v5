import { FloatingNav } from "@/components/FloatingNav"
import { SubPageNav } from "@/components/SubPageNav"
import { navSections, getSectionChildren } from "@/lib/nav-config"
import { DailyReportView } from "@/components/inventory/DailyReportView"

export default function InventoryDailyReport() {
  return (
    <div className="min-h-screen page-gradient">
      <FloatingNav brand="HKC Trading" sections={navSections} />

      <div className="max-w-[98%] mx-auto px-3 sm:px-6 lg:px-8 pt-20 sm:pt-24 pb-12">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between mb-6 gap-3 sm:gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-black tracking-tight">Daily Report</h1>
            <p className="text-xs sm:text-sm text-gray-500 max-w-xl leading-relaxed mt-1">
              Complete record of items added to inventory, items sold, store transfers, and PDF exports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 self-end md:self-start">
            <SubPageNav items={getSectionChildren("/inventory")} />
          </div>
        </div>

        <DailyReportView mode="inventory" />
      </div>
    </div>
  )
}
