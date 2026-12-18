import React, { useState, useEffect, useMemo } from "react"
import {
  Users,
  Building2,
  Search,
  Plus,
  Edit,
  Upload,
  CheckCircle2,
  ShieldCheck,
  AlertCircle,
  AlertTriangle,
  Phone,
  Mail,
  Globe,
  FileText,
  Eye,
  Gauge,
  TrendingUp,
} from "lucide-react"
import { EditModalHeader } from "@/components/EditModalHeader"
import { RecordDeleteModal } from "@/components/RecordDeleteModal"
import { FloatingNav } from "@/components/FloatingNav"
import { GlassCard } from "@/components/GlassCard"
import { SubPageNav } from "@/components/SubPageNav"
import { navSections, getSectionChildren } from "@/lib/nav-config"
import { useErpStore, getTradeLicenseStatus, type Customer, type Supplier } from "@/lib/erpStore"
import { isWH1 } from "@/lib/warehouses"
import { useFeedback } from "@/context/FeedbackContext"
import { Skeleton } from "@/components/ui/skeleton"
import { uploadFile } from "@/lib/fileUpload"
import { DocumentPreviewModal } from "@/components/DocumentPreviewModal"
import { LoadingDots } from "@/components/ui/LoadingDots"
import { TableScrollWrapper } from "@/components/TableScrollWrapper"
import { saveTradeLicense } from "@/lib/tradeDocumentService"
import { useFinanceStore } from "@/lib/financeStore"
import {
  computeCustomerPaymentRankings,
  buildRankingIndex,
  resolveCreditRankingConfig,
  RANK_TONE_CLASSES,
  type CustomerPaymentRankMetrics,
} from "@/lib/customerCreditRanking"

export default function PartnersRegistry() {
  const erp = useErpStore()
  const finance = useFinanceStore()
  const isLoading = erp.isLoading()
  const { showToast } = useFeedback()

  const customers = erp.getCustomers()
  const suppliers = erp.getSuppliers()
  const warehouses = erp.getWarehouses()

  const [activeTab, setActiveTab] = useState<"customers" | "suppliers">("customers")
  const [search, setSearch] = useState("")

  // ── Customer credit payment ranking (commercial indicator; never posted to finance) ──
  const invoices = finance.getInvoices()
  const payments = finance.getPayments()
  const rankingConfig = useMemo(
    () => resolveCreditRankingConfig(finance.getCompanySettings()),
    // Recompute whenever the finance store emits (settings arrive with it).
    [invoices.length, payments.length, customers.length]
  )
  const rankingIndex = useMemo(() => {
    if (!rankingConfig.enabled) return new Map<string, CustomerPaymentRankMetrics>()
    return buildRankingIndex(
      computeCustomerPaymentRankings({
        customers: customers.map((c) => ({ id: c.id, name: c.name })),
        invoices,
        payments,
        config: rankingConfig,
      })
    )
  }, [customers, invoices, payments, rankingConfig])

  const ratedCustomerCount = useMemo(
    () => [...rankingIndex.values()].filter((m) => m.rated).length,
    [rankingIndex]
  )

  useEffect(() => {
    // Finance data powers the ranking column; the store guards this by role.
    void finance.loadFromApi()
  }, [])

  // Modals & Deleting states
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)
  const [deletingCustomer, setDeletingCustomer] = useState<Customer | null>(null)
  const [isSubmittingCustomer, setIsSubmittingCustomer] = useState(false)
  const [isUploadingCustFile, setIsUploadingCustFile] = useState(false)

  const [showAddSupplierModal, setShowAddSupplierModal] = useState(false)
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null)
  const [deletingSupplier, setDeletingSupplier] = useState<Supplier | null>(null)
  const [isSubmittingSupplier, setIsSubmittingSupplier] = useState(false)

  // Customer Form State
  const [custName, setCustName] = useState("")
  const [custTin, setCustTin] = useState("")
  const [custCountry, setCustCountry] = useState("Ethiopia")
  const [custRegion, setCustRegion] = useState("")
  const [custContactPerson, setCustContactPerson] = useState("")
  const [custPhone, setCustPhone] = useState("")
  const [custEmail, setCustEmail] = useState("")
  const [custAddress, setCustAddress] = useState("")
  const [custCategory, setCustCategory] = useState("Commercial Union")
  const [custWarehouseTarget, setCustWarehouseTarget] = useState(warehouses[0]?.id || "WH1")
  const [custTradePaperName, setCustTradePaperName] = useState("")
  const [custTradePaperUrl, setCustTradePaperUrl] = useState("")
  const [isNewlyUploadedCustLicense, setIsNewlyUploadedCustLicense] = useState(false)

  // Preview states
  const [previewUrl, setPreviewUrl] = useState("")
  const [previewName, setPreviewName] = useState("")

  // Supplier Form State
  const [suppName, setSuppName] = useState("")
  const [suppCity, setSuppCity] = useState("")
  const [suppContactPerson, setSuppContactPerson] = useState("")
  const [suppPhone, setSuppPhone] = useState("")
  const [suppEmail, setSuppEmail] = useState("")
  const [suppAddress, setSuppAddress] = useState("")
  const [suppTaxId, setSuppTaxId] = useState("")

  const openAddCustomer = () => {
    setCustName("")
    setCustTin("")
    setCustCountry("Ethiopia")
    setCustRegion("")
    setCustContactPerson("")
    setCustPhone("")
    setCustEmail("")
    setCustAddress("")
    setCustCategory("Commercial Union")
    setCustWarehouseTarget(warehouses[0]?.id || "WH1")
    setCustTradePaperName("")
    setCustTradePaperUrl("")
    setIsNewlyUploadedCustLicense(false)
    setEditingCustomer(null)
    setShowAddCustomerModal(true)
  }

  const openEditCustomer = (c: Customer) => {
    setEditingCustomer(c)
    setCustName(c.name || "")
    setCustTin(c.tin || "")
    setCustCountry(c.country || "Ethiopia")
    setCustRegion(c.region || "")
    setCustContactPerson(c.contactPerson || "")
    setCustPhone(c.phone || "")
    setCustEmail(c.email || "")
    setCustAddress(c.address || "")
    setCustCategory(c.category || "Commercial Union")
    setCustWarehouseTarget(c.warehouseTarget || "WH1")
    setCustTradePaperName(c.tradePaperFileName || "")
    setCustTradePaperUrl(c.tradePaperUrl || "")
    setIsNewlyUploadedCustLicense(false)
    setShowAddCustomerModal(true)
  }

  const openAddSupplier = () => {
    setSuppName("")
    setSuppCity("")
    setSuppContactPerson("")
    setSuppPhone("")
    setSuppEmail("")
    setSuppAddress("")
    setSuppTaxId("")
    setEditingSupplier(null)
    setShowAddSupplierModal(true)
  }

  const openEditSupplier = (s: Supplier) => {
    setEditingSupplier(s)
    setSuppName(s.name || "")
    setSuppCity(s.city || "")
    setSuppContactPerson(s.contactPerson || "")
    setSuppPhone(s.phone || "")
    setSuppEmail(s.email || "")
    setSuppAddress(s.address || "")
    setSuppTaxId(s.taxId || "")
    setShowAddSupplierModal(true)
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setIsUploadingCustFile(true)
    try {
      const res = await uploadFile(file, "customers")
      setCustTradePaperName(res.originalName)
      setCustTradePaperUrl(res.url)
      setIsNewlyUploadedCustLicense(true)
    } catch (err: any) {
      console.error("File upload failed:", err)
      showToast("Upload Failed", "warning", err.message || "Failed to upload file")
    } finally {
      setIsUploadingCustFile(false)
      e.target.value = ""
    }
  }

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!custName.trim()) {
      showToast("Validation Error", "warning", "Customer name is required.")
      return
    }

    try {
      setIsSubmittingCustomer(true)
      const isWh1 = isWH1(custWarehouseTarget)
      if (editingCustomer) {
        const isNewFile = custTradePaperUrl !== (editingCustomer.tradePaperUrl || "")
        const uploadedAt = isNewFile ? new Date().toISOString() : editingCustomer.tradePaperUploadedAt

        await erp.updateCustomer(editingCustomer.id, {
          name: custName.trim(),
          country: custCountry,
          region: custRegion,
          contactPerson: custContactPerson,
          phone: custPhone,
          email: custEmail,
          address: custAddress,
          category: custCategory,
          tin: custTin.trim(),
          warehouseTarget: custWarehouseTarget,
          tradePaperFileName: custTradePaperName,
          tradePaperUrl: custTradePaperUrl,
          tradePaperUploadedAt: uploadedAt,
        })

        if (custTradePaperUrl && custTradePaperName) {
          await saveTradeLicense({
            customerId: editingCustomer.id,
            customerName: custName.trim(),
            fileName: custTradePaperName,
            fileUrl: custTradePaperUrl,
            documentType: isWh1 ? "Bank Permit" : "Trade License",
            uploadedBy: "Admin / Registry",
          })
        }

        showToast("Customer Updated", "success", `Customer ${custName} successfully updated in registry.`)
      } else {
        const hasFile = !!custTradePaperUrl
        const newCustId = `CUST-${Date.now().toString().slice(-4)}`
        const newCust: Customer = {
          id: newCustId,
          name: custName.trim(),
          country: custCountry,
          region: custRegion,
          contactPerson: custContactPerson,
          phone: custPhone,
          email: custEmail,
          address: custAddress,
          category: custCategory,
          tin: custTin.trim(),
          warehouseTarget: custWarehouseTarget,
          tradePaperFileName: custTradePaperName,
          tradePaperUrl: custTradePaperUrl,
          tradePaperUploadedAt: hasFile ? new Date().toISOString() : undefined,
        }
        await erp.addCustomer(newCust)

        if (custTradePaperUrl && custTradePaperName) {
          await saveTradeLicense({
            customerId: newCustId,
            customerName: custName.trim(),
            fileName: custTradePaperName,
            fileUrl: custTradePaperUrl,
            documentType: isWh1 ? "Bank Permit" : "Trade License",
            uploadedBy: "Admin / Registry",
          })
        }

        showToast("Customer Added", "success", `New customer ${custName} added to registry.`)
      }
      setShowAddCustomerModal(false)
    } catch (err: any) {
      showToast("Save Error", "warning", err.message || "Failed to save customer.")
    } finally {
      setIsSubmittingCustomer(false)
    }
  }

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!suppName.trim()) {
      showToast("Validation Error", "warning", "Supplier name is required.")
      return
    }

    try {
      setIsSubmittingSupplier(true)
      if (editingSupplier) {
        await erp.updateSupplier(editingSupplier.id, {
          name: suppName.trim(),
          country: "Ethiopia",
          city: suppCity.trim(),
          contactPerson: suppContactPerson.trim(),
          phone: suppPhone.trim(),
          email: suppEmail.trim(),
          address: suppAddress.trim(),
          category: "Agricultural Producer / Union",
          taxId: suppTaxId.trim(),
          tin: suppTaxId.trim(),
        })
        showToast("Supplier Updated", "success", `Supplier ${suppName} successfully updated in registry.`)
      } else {
        const newSupp: Supplier = {
          id: `SUPP-${Date.now().toString().slice(-4)}`,
          name: suppName.trim(),
          country: "Ethiopia",
          city: suppCity.trim(),
          contactPerson: suppContactPerson.trim(),
          phone: suppPhone.trim(),
          email: suppEmail.trim(),
          address: suppAddress.trim(),
          category: "Agricultural Producer / Union",
          taxId: suppTaxId.trim(),
          tin: suppTaxId.trim(),
          warehouseTarget: "WH1",
          rating: "A",
          status: "Active",
        }
        await erp.addSupplier(newSupp)
        showToast("Supplier Added", "success", `New supplier ${suppName} added to registry.`)
      }
      setShowAddSupplierModal(false)
    } catch (err: any) {
      showToast("Save Error", "warning", err.message || "Failed to save supplier.")
    } finally {
      setIsSubmittingSupplier(false)
    }
  }

  const handleDeleteCustomer = (c: Customer) => {
    setDeletingCustomer(c)
  }

  const handleDeleteSupplier = (s: Supplier) => {
    setDeletingSupplier(s)
  }

  // Filtered lists
  const filteredCustomers = customers.filter((c) => {
    const q = search.toLowerCase()
    return (
      (c.name || "").toLowerCase().includes(q) ||
      (c.contactPerson || "").toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q) ||
      (c.email || "").toLowerCase().includes(q) ||
      (c.tin || "").toLowerCase().includes(q)
    )
  })

  const filteredSuppliers = suppliers.filter((s) => {
    const q = search.toLowerCase()
    return (
      (s.name || "").toLowerCase().includes(q) ||
      (s.contactPerson || "").toLowerCase().includes(q) ||
      (s.phone || "").toLowerCase().includes(q) ||
      (s.email || "").toLowerCase().includes(q)
    )
  })
  const [custPage, setCustPage] = useState(1)
  const [custPageSize, setCustPageSize] = useState(10)
  const [suppPage, setSuppPage] = useState(1)
  const [suppPageSize, setSuppPageSize] = useState(10)

  useEffect(() => {
    setCustPage(1)
  }, [search, filteredCustomers.length])

  useEffect(() => {
    setSuppPage(1)
  }, [search, filteredSuppliers.length])

  const totalCustPages = Math.max(1, Math.ceil(filteredCustomers.length / custPageSize))
  const displayedCustomers = filteredCustomers.slice((custPage - 1) * custPageSize, custPage * custPageSize)

  const totalSuppPages = Math.max(1, Math.ceil(filteredSuppliers.length / suppPageSize))
  const displayedSuppliers = filteredSuppliers.slice((suppPage - 1) * suppPageSize, suppPage * suppPageSize)

  return (
    <div className="min-h-screen page-gradient">
      <FloatingNav brand="HKC Trading ERP" sections={navSections} />

      <div className="max-w-[98%] mx-auto px-3 sm:px-6 lg:px-8 pt-20 sm:pt-24 pb-12">
        {/* Header */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-6 sm:mb-8">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-black tracking-tight">Partners Registry</h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-1">Manage enterprise Customers, Suppliers, contact directories, and default Trade Licenses.</p>
          </div>
          <div className="shrink-0">
            <SubPageNav items={getSectionChildren("/admin")} />
          </div>
        </div>

        {/* Tab Switcher & Quick Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <GlassCard className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-zinc-400">Total Registered Customers</span>
              <p className="text-xl sm:text-2xl font-black font-mono text-emerald-700 mt-0.5">{customers.length}</p>
            </div>
            <div className="p-2.5 sm:p-3 rounded-2xl bg-emerald-100 text-emerald-700">
              <Users className="size-4 sm:size-5" />
            </div>
          </GlassCard>

          <GlassCard className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-zinc-400">Total Registered Suppliers</span>
              <p className="text-xl sm:text-2xl font-black font-mono text-zinc-900 mt-0.5">{suppliers.length}</p>
            </div>
            <div className="p-2.5 sm:p-3 rounded-2xl bg-zinc-100 text-zinc-800">
              <Building2 className="size-4 sm:size-5" />
            </div>
          </GlassCard>

          <GlassCard className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-zinc-400">Active Trade Licenses</span>
              <p className="text-xl sm:text-2xl font-black font-mono text-purple-700 mt-0.5">
                {customers.filter((c) => c.tradePaperFileName).length + suppliers.filter((s) => s.tradePaperFileName).length}
              </p>
            </div>
            <div className="p-2.5 sm:p-3 rounded-2xl bg-purple-100 text-purple-700">
              <ShieldCheck className="size-4 sm:size-5" />
            </div>
          </GlassCard>

          <GlassCard className="flex items-center justify-between">
            <div className="min-w-0">
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-zinc-400">Credit-Ranked Customers</span>
              <p className="text-xl sm:text-2xl font-black font-mono text-sky-700 mt-0.5">
                {rankingConfig.enabled ? ratedCustomerCount : "Off"}
              </p>
              <p className="text-[10px] font-semibold text-zinc-400 mt-0.5 truncate">
                {rankingConfig.enabled ? "Ranked by settlement speed" : "Enable in System Settings"}
              </p>
            </div>
            <div className="p-2.5 sm:p-3 rounded-2xl bg-sky-100 text-sky-700">
              <Gauge className="size-4 sm:size-5" />
            </div>
          </GlassCard>
        </div>

        {/* Master Registry Table Card */}
        <GlassCard className="p-0 border border-white/65 shadow-md overflow-hidden">
          {/* Header Toolbar */}
          <div className="p-3.5 sm:p-4 border-b border-zinc-200/80 bg-white/40 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-4">
            {/* Left Dual Tab Switcher */}
            <div className="flex items-center gap-1 p-1 bg-zinc-200/70 rounded-2xl w-full sm:w-auto">
              <button
                onClick={() => setActiveTab("customers")}
                className={`flex-1 sm:flex-none justify-center flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                  activeTab === "customers"
                    ? "bg-white text-zinc-950 shadow-sm"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                <Users className="size-3.5 text-emerald-600" /> Customers ({customers.length})
              </button>
              <button
                onClick={() => setActiveTab("suppliers")}
                className={`flex-1 sm:flex-none justify-center flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                  activeTab === "suppliers"
                    ? "bg-white text-zinc-950 shadow-sm"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                <Building2 className="size-3.5 text-zinc-700" /> Suppliers ({suppliers.length})
              </button>
            </div>

            {/* Right Search & Action Trigger */}
            <div className="flex items-center gap-2 sm:gap-3 w-full md:w-auto flex-wrap sm:flex-nowrap">
              <div className="relative flex-1 min-w-[140px] md:w-64">
                <Search className="size-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={`Search ${activeTab}...`}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-zinc-200 text-xs font-semibold outline-none focus:border-zinc-400"
                />
              </div>

              {activeTab === "customers" ? (
                <button
                  onClick={openAddCustomer}
                  className="px-3.5 sm:px-4 py-2 rounded-xl bg-emerald-700 text-white font-bold text-xs hover:bg-emerald-800 shadow-sm flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 transition-transform"
                >
                  <Plus className="size-3.5" /> Add Customer
                </button>
              ) : (
                <button
                  onClick={openAddSupplier}
                  className="px-3.5 sm:px-4 py-2 rounded-xl bg-zinc-900 text-white font-bold text-xs hover:bg-zinc-800 shadow-sm flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 transition-transform"
                >
                  <Plus className="size-3.5" /> Add Supplier
                </button>
              )}
            </div>
          </div>
          {/* Table Content */}
          <TableScrollWrapper>
            {activeTab === "customers" ? (
              <table className="w-full text-left text-xs">
                <thead className="bg-black/[0.02] border-b border-zinc-200/40 text-[10px] font-black tracking-wider text-zinc-400 uppercase">
                  <tr>
                    <th className="px-4 py-3">Customer ID / Name</th>
                    <th className="px-4 py-3">Category & Region</th>
                    <th className="px-4 py-3">Contact Details</th>
                    <th className="px-4 py-3">TIN / Tax ID</th>
                    <th className="px-4 py-3">Payment Rank</th>
                    <th className="px-4 py-3 text-right">{rankingConfig.external_fee_label}</th>
                    <th className="px-4 py-3 text-center">Trade License</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/60 font-semibold text-zinc-800">
                  {isLoading ? (
                    <>
                      {Array.from({ length: 6 }).map((_, index) => (
                        <tr key={index} className="border-b border-zinc-150/40">
                          <td className="px-4 py-4">
                            <Skeleton className="h-3.5 w-24 bg-zinc-200/80 rounded-md" />
                            <Skeleton className="h-4 w-40 bg-zinc-200/90 rounded-md mt-1.5" />
                          </td>
                          <td className="px-4 py-4">
                            <Skeleton className="h-5 w-28 bg-zinc-200/70 rounded-full" />
                            <Skeleton className="h-3 w-32 bg-zinc-150/60 rounded-md mt-1.5" />
                          </td>
                          <td className="px-4 py-4">
                            <Skeleton className="h-4 w-32 bg-zinc-200/80 rounded-md" />
                            <Skeleton className="h-3 w-40 bg-zinc-150/60 rounded-md mt-1.5" />
                          </td>
                          <td className="px-4 py-4">
                            <Skeleton className="h-6 w-24 bg-zinc-200/70 rounded-lg" />
                          </td>
                          <td className="px-4 py-4">
                            <Skeleton className="h-5 w-24 bg-zinc-200/70 rounded-full" />
                            <Skeleton className="h-3 w-20 bg-zinc-150/60 rounded-md mt-1.5" />
                          </td>
                          <td className="px-4 py-4 text-right">
                            <Skeleton className="h-4 w-20 bg-zinc-200/80 rounded-md ml-auto" />
                          </td>
                          <td className="px-4 py-4 text-center">
                            <Skeleton className="h-6 w-32 bg-zinc-200/70 rounded-full mx-auto" />
                          </td>
                          <td className="px-4 py-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Skeleton className="h-7 w-16 bg-zinc-200/80 rounded-xl" />
                              <Skeleton className="h-7 w-16 bg-zinc-200/80 rounded-xl" />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </>
                  ) : filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-zinc-400 font-medium">No customers found in registry.</td>
                    </tr>
                  ) : (
                    displayedCustomers.map((c) => (
                      <tr key={c.id} className="hover:bg-white/80 transition-colors">
                        <td className="px-4 py-3.5">
                          <div className="font-mono font-black text-zinc-950">{c.id}</div>
                          <div className="font-bold text-zinc-900 text-sm mt-0.5">{c.name}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100/80 text-emerald-800 border border-emerald-200/80">
                            {c.category || "General Client"}
                          </span>
                          <div className="text-[11px] text-zinc-500 font-medium mt-1 flex items-center gap-1">
                            <Globe className="size-3 text-zinc-400" /> {c.country} {c.region ? `(${c.region})` : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-bold text-zinc-900">{c.contactPerson || "N/A"}</div>
                          <div className="text-[11px] text-zinc-500 flex items-center gap-3 mt-1">
                            {c.phone && <span className="flex items-center gap-1"><Phone className="size-3 text-zinc-400" /> {c.phone}</span>}
                            {c.email && <span className="flex items-center gap-1"><Mail className="size-3 text-zinc-400" /> {c.email}</span>}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          {c.tin ? (
                            <span className="font-mono text-xs font-bold text-zinc-800 bg-zinc-100 px-2 py-1 rounded-lg border border-zinc-200/80">
                              {c.tin}
                            </span>
                          ) : (
                            <span className="text-[11px] text-zinc-400 font-medium italic">Not Set</span>
                          )}
                        </td>
                        {(() => {
                          const rank = rankingIndex.get(String(c.id).toLowerCase())
                          if (!rankingConfig.enabled) {
                            return (
                              <>
                                <td className="px-4 py-3.5">
                                  <span className="text-[11px] text-zinc-400 font-medium italic">Ranking disabled</span>
                                </td>
                                <td className="px-4 py-3.5 text-right">
                                  <span className="text-[11px] text-zinc-400 font-medium italic">—</span>
                                </td>
                              </>
                            )
                          }
                          const avgDays = rank?.weighted_avg_days_to_pay ?? rank?.avg_days_to_pay ?? null
                          const toneClass = RANK_TONE_CLASSES[rank?.tier.tone || "zinc"] || RANK_TONE_CLASSES.zinc
                          const tooltip = rank
                            ? [
                                rank.tier.description,
                                avgDays !== null ? `Avg ${avgDays} days to settle` : "No settled credit history",
                                `${rank.settled_invoice_count} settled · ${rank.open_invoice_count} open · ${rank.overdue_invoice_count} overdue`,
                                rank.on_time_rate !== null ? `${Math.round(rank.on_time_rate * 100)}% paid on time` : null,
                              ].filter(Boolean).join("\n")
                            : "No credit history"
                          return (
                            <>
                              <td className="px-4 py-3.5" title={tooltip}>
                                <div className="flex flex-col items-start gap-1">
                                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${toneClass}`}>
                                    <Gauge className="size-3" />
                                    {rank?.tier.label || "Unrated"}
                                    {rank?.rank ? <span className="font-mono">#{rank.rank}</span> : null}
                                  </span>
                                  <span className="text-[10px] font-bold text-zinc-500 flex items-center gap-1">
                                    <TrendingUp className="size-3 text-zinc-400" />
                                    {avgDays !== null ? `${avgDays}d avg` : "No history"}
                                    {rank && rank.overdue_invoice_count > 0 ? (
                                      <span className="text-rose-600">· {rank.overdue_invoice_count} overdue</span>
                                    ) : null}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                {rank?.rated ? (
                                  <div className="flex flex-col items-end gap-0.5">
                                    <span className="font-mono font-black text-zinc-900">{rank.external_fee_percent}%</span>
                                    <span className="text-[10px] font-bold text-zinc-500 font-mono">
                                      {rank.external_fee_amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
                                    </span>
                                    <span className="text-[9px] font-semibold text-zinc-400 uppercase tracking-wide">Not posted to finance</span>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-zinc-400 font-medium italic">—</span>
                                )}
                              </td>
                            </>
                          )
                        })()}
                        <td className="px-4 py-3.5 text-center">
                          <div className="flex flex-col items-center gap-1">
                            {c.tradePaperFileName || c.tradePaperUrl ? (
                              (() => {
                                const evaluation = getTradeLicenseStatus(c)
                                const isExpired = evaluation.status === "expired"
                                const isWh1 = evaluation.docType === "Bank Permit" || isWH1(c.warehouseTarget)
                                const docTitle = isWh1 ? "Bank Permit" : "Trade License"
                                return (
                                  <div className="flex flex-col items-center gap-1">
                                    {c.tradePaperUrl ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPreviewUrl(c.tradePaperUrl || "")
                                          setPreviewName(c.tradePaperFileName || docTitle)
                                        }}
                                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold transition-colors border ${
                                          isExpired 
                                            ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100" 
                                            : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                        }`}
                                        title={isExpired ? `${docTitle} Expired! Click to view` : `View ${docTitle}`}
                                      >
                                        <FileText className="size-3 text-emerald-600" />
                                        <span className="max-w-[130px] truncate">{c.tradePaperFileName || docTitle}</span>
                                        <Eye className="size-3 text-emerald-500" />
                                      </button>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        <CheckCircle2 className="size-3 text-emerald-600" /> {c.tradePaperFileName || "On File"}
                                      </span>
                                    )}
                                    {isWh1 ? (
                                      <span className="text-[9px] font-black text-emerald-800 bg-emerald-100/90 border border-emerald-200 px-1.5 py-0.2 rounded-md">
                                        Bank Permit • Attached (Permanent)
                                      </span>
                                    ) : isExpired ? (
                                      <span className="text-[9px] font-black text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.2 rounded-md">
                                        Expired ({evaluation.daysRemaining}d ago)
                                      </span>
                                    ) : (
                                      <span className="text-[9px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded-md">
                                        Valid ({evaluation.daysRemaining}d left)
                                      </span>
                                    )}
                                  </div>
                                )
                              })()
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                <AlertCircle className="size-3 text-amber-500" /> Missing {isWH1(c.warehouseTarget) ? "Bank Permit" : "Trade License"}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap overflow-hidden">
                          <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => openEditCustomer(c)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-extrabold text-[11px] transition-all border border-zinc-200/80 active:scale-95 shadow-2xs cursor-pointer"
                              title="Edit Customer"
                            >
                              <Edit className="size-3 text-zinc-700" /> Edit
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-black/[0.02] border-b border-zinc-200/40 text-[10px] font-black tracking-wider text-zinc-400 uppercase">
                  <tr>
                    <th className="px-4 py-3">Supplier ID / Name</th>
                    <th className="px-4 py-3">Location & Region</th>
                    <th className="px-4 py-3">Contact Details</th>
                    <th className="px-4 py-3">Tax ID / TIN</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/60 font-semibold text-zinc-800">
                  {isLoading ? (
                    <>
                      {Array.from({ length: 6 }).map((_, index) => (
                        <tr key={index} className="border-b border-zinc-150/40">
                          <td className="px-4 py-4">
                            <Skeleton className="h-3.5 w-24 bg-zinc-200/80 rounded-md" />
                            <Skeleton className="h-4 w-40 bg-zinc-200/90 rounded-md mt-1.5" />
                          </td>
                          <td className="px-4 py-4">
                            <Skeleton className="h-5 w-28 bg-zinc-200/70 rounded-full" />
                            <Skeleton className="h-3 w-32 bg-zinc-150/60 rounded-md mt-1.5" />
                          </td>
                          <td className="px-4 py-4">
                            <Skeleton className="h-4 w-32 bg-zinc-200/80 rounded-md" />
                            <Skeleton className="h-3 w-40 bg-zinc-150/60 rounded-md mt-1.5" />
                          </td>
                          <td className="px-4 py-4">
                            <Skeleton className="h-6 w-24 bg-zinc-200/70 rounded-lg" />
                          </td>
                          <td className="px-4 py-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Skeleton className="h-7 w-16 bg-zinc-200/80 rounded-xl" />
                              <Skeleton className="h-7 w-16 bg-zinc-200/80 rounded-xl" />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </>
                  ) : filteredSuppliers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-zinc-400 font-medium">No suppliers found in registry.</td>
                    </tr>
                  ) : (
                    displayedSuppliers.map((s) => (
                      <tr key={s.id} className="hover:bg-white/80 transition-colors">
                        <td className="px-4 py-3.5">
                          <div className="font-mono font-black text-zinc-950">{s.id}</div>
                          <div className="font-bold text-zinc-900 text-sm mt-0.5">{s.name}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="text-xs font-bold text-zinc-800">{s.city || s.address || "Ethiopia"}</div>
                          {s.address && s.city && (
                            <div className="text-[11px] text-zinc-500 font-medium mt-0.5">{s.address}</div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-bold text-zinc-900">{s.contactPerson || "N/A"}</div>
                          <div className="text-[11px] text-zinc-500 flex items-center gap-3 mt-1">
                            {s.phone && <span className="flex items-center gap-1"><Phone className="size-3 text-zinc-400" /> {s.phone}</span>}
                            {s.email && <span className="flex items-center gap-1"><Mail className="size-3 text-zinc-400" /> {s.email}</span>}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="font-mono font-bold text-xs text-zinc-700 bg-zinc-100 px-2 py-1 rounded-lg">
                            {s.taxId || "—"}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap overflow-hidden">
                          <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => openEditSupplier(s)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-extrabold text-[11px] transition-all border border-zinc-200/80 active:scale-95 shadow-2xs cursor-pointer"
                              title="Edit Supplier"
                            >
                              <Edit className="size-3 text-zinc-700" /> Edit
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </TableScrollWrapper>

          {/* Pagination Footer */}
          {!isLoading && (
            <div className="flex flex-col sm:flex-row items-center justify-between border-t border-zinc-100 dark:border-zinc-800/60 px-6 py-4 bg-white/40 dark:bg-white/[0.02] gap-3">
              {activeTab === "customers" ? (
                <>
                  <div className="flex items-center gap-3 text-xs font-bold text-zinc-500">
                    <span>
                      Showing {filteredCustomers.length === 0 ? 0 : (custPage - 1) * custPageSize + 1} to {Math.min(custPage * custPageSize, filteredCustomers.length)} of {filteredCustomers.length} entries
                    </span>
                    <div className="flex items-center gap-1.5 pl-2 border-l border-zinc-200 dark:border-zinc-700">
                      <span className="text-[11px] font-semibold text-zinc-400">Rows:</span>
                      <select
                        value={custPageSize}
                        onChange={(e) => {
                          setCustPageSize(Number(e.target.value))
                          setCustPage(1)
                        }}
                        className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-0.5 text-xs font-bold text-zinc-700 dark:text-zinc-300 outline-none cursor-pointer"
                      >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={custPage === 1}
                      onClick={() => setCustPage((p) => Math.max(1, p - 1))}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all"
                    >
                      Previous
                    </button>
                    <span className="text-xs font-black text-zinc-700 dark:text-zinc-300 px-2 font-mono">
                      Page {custPage} of {totalCustPages}
                    </span>
                    <button
                      type="button"
                      disabled={custPage >= totalCustPages}
                      onClick={() => setCustPage((p) => p + 1)}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all"
                    >
                      Next
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-3 text-xs font-bold text-zinc-500">
                    <span>
                      Showing {filteredSuppliers.length === 0 ? 0 : (suppPage - 1) * suppPageSize + 1} to {Math.min(suppPage * suppPageSize, filteredSuppliers.length)} of {filteredSuppliers.length} entries
                    </span>
                    <div className="flex items-center gap-1.5 pl-2 border-l border-zinc-200 dark:border-zinc-700">
                      <span className="text-[11px] font-semibold text-zinc-400">Rows:</span>
                      <select
                        value={suppPageSize}
                        onChange={(e) => {
                          setSuppPageSize(Number(e.target.value))
                          setSuppPage(1)
                        }}
                        className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-0.5 text-xs font-bold text-zinc-700 dark:text-zinc-300 outline-none cursor-pointer"
                      >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={suppPage === 1}
                      onClick={() => setSuppPage((p) => Math.max(1, p - 1))}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all"
                    >
                      Previous
                    </button>
                    <span className="text-xs font-black text-zinc-700 dark:text-zinc-300 px-2 font-mono">
                      Page {suppPage} of {totalSuppPages}
                    </span>
                    <button
                      type="button"
                      disabled={suppPage >= totalSuppPages}
                      onClick={() => setSuppPage((p) => p + 1)}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all"
                    >
                      Next
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </GlassCard>
      </div>

      {/* MODAL: ADD/EDIT CUSTOMER */}
      {showAddCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 max-w-xl w-full shadow-2xl border border-zinc-200 overflow-y-auto no-scrollbar max-h-[90vh]">
            <EditModalHeader
              title={editingCustomer ? `Edit Customer: ${editingCustomer.name}` : "Onboard New Customer"}
              subtitle={editingCustomer ? `ID: ${editingCustomer.id} • ${editingCustomer.category}` : "Register customer profile and default Trade License for future orders."}
              onClose={() => setShowAddCustomerModal(false)}
              onRequestDelete={editingCustomer ? () => handleDeleteCustomer(editingCustomer) : undefined}
              deleteLabel="Delete Customer Profile"
            />

            <form onSubmit={handleSaveCustomer} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Customer / Union Name *</label>
                  <input
                    type="text"
                    required
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                    placeholder="e.g. Mekelle Agro-Vet Union"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Primary Operating Hub *</label>
                  <select
                    value={custWarehouseTarget}
                    onChange={(e) => setCustWarehouseTarget(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none cursor-pointer"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name || w.code || w.id}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Country</label>
                  <input
                    type="text"
                    value={custCountry}
                    onChange={(e) => setCustCountry(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Region / City</label>
                  <input
                    type="text"
                    value={custRegion}
                    onChange={(e) => setCustRegion(e.target.value)}
                    placeholder="e.g. Tigray / Mekelle"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                    placeholder="+251 ..."
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">TIN / Tax ID</label>
                  <input
                    type="text"
                    value={custTin}
                    onChange={(e) => setCustTin(e.target.value)}
                    placeholder="e.g. 0012345678"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Contact Person</label>
                  <input
                    type="text"
                    value={custContactPerson}
                    onChange={(e) => setCustContactPerson(e.target.value)}
                    placeholder="Officer Name"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    value={custEmail}
                    onChange={(e) => setCustEmail(e.target.value)}
                    placeholder="contact@domain.com"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">Physical / Business Address</label>
                <input
                  type="text"
                  value={custAddress}
                  onChange={(e) => setCustAddress(e.target.value)}
                  placeholder="e.g. Subcity, Woreda, Building"
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                />
              </div>

              {/* Customer Documents Section */}
              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-3">
                {(() => {
                  const isWh1 = isWH1(custWarehouseTarget)
                  const docTitle = isWh1 ? "Customer Bank Permit" : "Trade License / Business Permit"
                  return (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase text-zinc-900 tracking-wider block">Customer Compliance Document</span>
                        {isWh1 && (
                          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full border border-emerald-200">
                            WH1 Bank Permit (Permanent • No Expiration)
                          </span>
                        )}
                      </div>
                      
                      <div className="p-3 bg-white rounded-xl border border-zinc-200 shadow-sm space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-zinc-800">{docTitle}</span>
                          {(() => {
                            if (!custTradePaperName) {
                              return (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-zinc-500 bg-zinc-100 px-2 py-0.5 rounded-full">
                                  Not Attached
                                </span>
                              )
                            }

                            if (isNewlyUploadedCustLicense) {
                              return (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">
                                  <CheckCircle2 className="size-3 text-emerald-600" /> Valid & Attached (New)
                                </span>
                              )
                            }

                            if (isWh1) {
                              return (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">
                                  <CheckCircle2 className="size-3 text-emerald-600" /> Bank Permit Attached (Permanent)
                                </span>
                              )
                            }

                            if (editingCustomer) {
                              const evaluation = getTradeLicenseStatus(editingCustomer, custWarehouseTarget)
                              if (evaluation.status === "expired") {
                                return (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 bg-rose-100 border border-rose-200 px-2 py-0.5 rounded-full">
                                    <AlertTriangle className="size-3 text-rose-600" /> Expired License
                                  </span>
                                )
                              }
                              if (evaluation.status === "valid") {
                                return (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">
                                    <CheckCircle2 className="size-3 text-emerald-600" /> Valid ({evaluation.daysRemaining}d left)
                                  </span>
                                )
                              }
                            }

                            return (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                                <CheckCircle2 className="size-3" /> Attached
                              </span>
                            )
                          })()}
                        </div>
                        {!isWh1 && editingCustomer && getTradeLicenseStatus(editingCustomer, custWarehouseTarget).status === "expired" && !isNewlyUploadedCustLicense && custTradePaperName && (
                          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold flex items-center gap-2">
                            <AlertTriangle className="size-3.5 text-rose-600 shrink-0" />
                            <span>This trade license has expired (&gt;6 months). Please select a renewed file to upload.</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 pt-1">
                          <label className={`cursor-pointer px-3 py-1 rounded-lg text-white font-bold text-[11px] flex items-center gap-1 shrink-0 ${isUploadingCustFile ? "bg-zinc-400 cursor-not-allowed" : "bg-zinc-900 hover:bg-zinc-800"}`}>
                            {isUploadingCustFile ? <LoadingDots color="bg-white" size="sm" /> : <Upload className="size-3" />}
                            <span>{isUploadingCustFile ? "Uploading..." : "Select File"}</span>
                            <input type="file" className="hidden" disabled={isUploadingCustFile} onChange={handleFileUpload} />
                          </label>
                          <span className="text-[11px] font-mono text-zinc-600 truncate flex-1">{custTradePaperName || "No file chosen"}</span>
                          {custTradePaperUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewUrl(custTradePaperUrl)
                                setPreviewName(custTradePaperName || docTitle)
                              }}
                              className="px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 border border-emerald-200 rounded-md inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              View Doc ↗
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )
                })()}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-100">
                <button
                  type="button"
                  disabled={isSubmittingCustomer || isUploadingCustFile}
                  onClick={() => setShowAddCustomerModal(false)}
                  className="px-4 py-2 rounded-full border border-zinc-200 text-xs font-bold text-zinc-600 hover:bg-zinc-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCustomer || isUploadingCustFile}
                  className="min-w-[130px] inline-flex items-center justify-center px-5 py-2 rounded-full bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {isSubmittingCustomer ? (
                    <LoadingDots color="bg-white" size="sm" />
                  ) : isUploadingCustFile ? (
                    "Uploading File..."
                  ) : editingCustomer ? (
                    "Save Changes"
                  ) : (
                    "Create Customer"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD/EDIT SUPPLIER */}
      {showAddSupplierModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 max-w-xl w-full shadow-2xl border border-zinc-200 overflow-y-auto no-scrollbar max-h-[90vh]">
            <EditModalHeader
              title={editingSupplier ? `Edit Supplier: ${editingSupplier.name}` : "Onboard New Supplier"}
              subtitle={editingSupplier ? `ID: ${editingSupplier.id} • ${editingSupplier.city || "Domestic"}` : "Register domestic supplier / union details and contact profile."}
              onClose={() => setShowAddSupplierModal(false)}
              onRequestDelete={editingSupplier ? () => handleDeleteSupplier(editingSupplier) : undefined}
              deleteLabel="Delete Supplier Profile"
            />

            <form onSubmit={handleSaveSupplier} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Supplier / Farm / Union Name *</label>
                  <input
                    type="text"
                    required
                    value={suppName}
                    onChange={(e) => setSuppName(e.target.value)}
                    placeholder="e.g. Oromia Coffee Farmers Coop / Abyssinia Agro"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Tax ID / TIN</label>
                  <input
                    type="text"
                    value={suppTaxId}
                    onChange={(e) => setSuppTaxId(e.target.value)}
                    placeholder="e.g. 0012345678"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Contact Person</label>
                  <input
                    type="text"
                    value={suppContactPerson}
                    onChange={(e) => setSuppContactPerson(e.target.value)}
                    placeholder="e.g. Ato Bekele Tadesse"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={suppPhone}
                    onChange={(e) => setSuppPhone(e.target.value)}
                    placeholder="+251 91 123 4567"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    value={suppEmail}
                    onChange={(e) => setSuppEmail(e.target.value)}
                    placeholder="supplier@trade.et"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">City / Region / Zone</label>
                  <input
                    type="text"
                    value={suppCity}
                    onChange={(e) => setSuppCity(e.target.value)}
                    placeholder="e.g. Jimma / Sidama / Addis Ababa"
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">Physical Address / Farm Location</label>
                <input
                  type="text"
                  value={suppAddress}
                  onChange={(e) => setSuppAddress(e.target.value)}
                  placeholder="e.g. Woreda 04, Kebele 12 / Warehouse Depot 2"
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-100">
                <button
                  type="button"
                  disabled={isSubmittingSupplier}
                  onClick={() => setShowAddSupplierModal(false)}
                  className="px-4 py-2 rounded-full border border-zinc-200 text-xs font-bold text-zinc-600 hover:bg-zinc-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingSupplier}
                  className="min-w-[130px] inline-flex items-center justify-center px-5 py-2 rounded-full bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {isSubmittingSupplier ? <LoadingDots color="bg-white" size="sm" /> : (editingSupplier ? "Save Changes" : "Create Supplier")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REUSABLE DELETE CONFIRMATION MODALS */}
      <RecordDeleteModal
        isOpen={!!deletingCustomer}
        title="Delete Customer Profile?"
        recordId={deletingCustomer?.id}
        recordName={deletingCustomer?.name}
        description="This will permanently delete this customer profile from system registry."
        onClose={() => setDeletingCustomer(null)}
        onConfirmDelete={async () => {
          if (!deletingCustomer) return
          try {
            await erp.deleteCustomer(deletingCustomer.id)
            showToast("Customer Removed", "info", `Customer ${deletingCustomer.name} deleted.`)
          } catch (err: any) {
            showToast("Delete Failed", "warning", err.message || "Failed to delete customer.")
          }
          setDeletingCustomer(null)
          setShowAddCustomerModal(false)
          setEditingCustomer(null)
        }}
      />

      <RecordDeleteModal
        isOpen={!!deletingSupplier}
        title="Delete Supplier Profile?"
        recordId={deletingSupplier?.id}
        recordName={deletingSupplier?.name}
        description="This will permanently delete this supplier profile from system registry."
        onClose={() => setDeletingSupplier(null)}
        onConfirmDelete={async () => {
          if (!deletingSupplier) return
          try {
            await erp.deleteSupplier(deletingSupplier.id)
            showToast("Supplier Removed", "info", `Supplier ${deletingSupplier.name} deleted.`)
          } catch (err: any) {
            showToast("Delete Failed", "warning", err.message || "Failed to delete supplier.")
          }
          setDeletingSupplier(null)
          setShowAddSupplierModal(false)
          setEditingSupplier(null)
        }}
      />

      {/* Document Preview Modal */}
      <DocumentPreviewModal
        isOpen={!!previewUrl}
        onClose={() => {
          setPreviewUrl("")
          setPreviewName("")
        }}
        fileUrl={previewUrl}
        fileName={previewName}
      />
    </div>
  )
}
