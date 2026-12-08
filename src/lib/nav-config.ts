import type { NavSection, NavChild } from "@/components/FloatingNav"

export const navSections: NavSection[] = [
  {
    label: "Sales",
    path: "/sales",
    children: [
      { label: "Dashboard", path: "/sales" },
      { label: "Stock", path: "/sales/stock" },
      { label: "Sales Issued", path: "/sales/sales-issued" },
      { label: "Sales Orders", path: "/sales/sales-orders" },
      { label: "Purchase Orders", path: "/sales/purchase-orders" },
    ],
  },
  {
    label: "HKC Docs",
    path: "/sales/hkc-docs",
  },
  {
    label: "Inventory",
    path: "/inventory",
    children: [
      { label: "Dashboard", path: "/inventory" },
      { label: "Stock", path: "/inventory/stock" },
      { label: "Daily Report", path: "/inventory/daily-report" },
      { label: "Processing Services", path: "/inventory/processing-services" },
    ],
  },
  {
    label: "Finance",
    path: "/finance",
    children: [
      { label: "Overview", path: "/finance" },
      { label: "Ledger", path: "/finance/ledger" },
      { label: "Invoices", path: "/finance/invoices" },
      { label: "Stock", path: "/finance/stock" },
      { label: "Taxes", path: "/finance/taxes" },
      { label: "Reports", path: "/finance/reports" },
      { label: "Export Center", path: "/finance/export" },
    ],
  },
  {
    label: "HR",
    path: "/hr",
    children: [
      { label: "Dashboard", path: "/hr" },
      { label: "Employees", path: "/hr/employees" },
      { label: "Leave", path: "/hr/leave" },
      { label: "Payroll", path: "/hr/payroll" },
    ],
  },
  {
    label: "Admin",
    path: "/admin",
    children: [
      { label: "Control Center", path: "/admin" },
      { label: "User Management", path: "/admin/users" },
      { label: "Partners Registry", path: "/admin/partners" },
      { label: "Settings", path: "/admin/settings" },
    ],
  },
]

export function getSectionChildren(sectionPathOrLabel: string): NavChild[] {
  const normalized = sectionPathOrLabel.toLowerCase()
  const section = navSections.find(
    (s) =>
      s.path.toLowerCase() === normalized ||
      s.label.toLowerCase() === normalized ||
      s.children?.some((c) => c.path.toLowerCase() === normalized)
  )
  return section?.children ?? []
}
