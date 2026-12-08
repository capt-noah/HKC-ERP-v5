import { useState, useEffect, useRef, useMemo } from "react"
import { useSearchParams } from "react-router-dom"
import { 
  Plus, 
  CheckCircle2, 
  FileText, 
  X, 
  Pencil,
  Trash2,
  AlertTriangle,
  FileCheck,
  ChevronDown,
  ChevronUp,
  Phone,
  ExternalLink,
  Clock,
  AlertCircle,
  Eye,
} from "lucide-react"
import { FloatingNav } from "@/components/FloatingNav"
import { SubPageNav } from "@/components/SubPageNav"
import { navSections, getSectionChildren } from "@/lib/nav-config"
import { useErpStore, getTradeLicenseStatus, type SalesOrder, type Quotation, type SalesOrderItem, type Customer, type Product } from "@/lib/erpStore"
import { useFinanceStore, calculateMultiTax, resolveAutoTaxScheduleId } from "@/lib/financeStore"
import { useAuthStore } from "@/lib/authStore"
import { withOperatingWarehouses, isWH1, matchesWarehouse, getUserPermittedWarehouses, resolveWarehouseFullName } from "@/lib/warehouses"
import { useFeedback } from "@/context/FeedbackContext"
import { type TableColumn } from "@/components/ResizableTable"
import { EditModalHeader } from "@/components/EditModalHeader"
import { RecordDeleteModal } from "@/components/RecordDeleteModal"
import { DataTable } from "@/components/DataTable"
import { DocumentPreviewModal } from "@/components/DocumentPreviewModal"
import { LoadingDots } from "@/components/ui/LoadingDots"

import {
  type ShipmentDocAttachment,
  saveTradeLicense,
  savePaymentAdvices,
  fetchDocumentsForRecord,
  fetchAllShipmentDocs,
} from "@/lib/tradeDocumentService"
import { uploadFile } from "@/lib/fileUpload"
import { getLocalDateString } from "@/lib/dateUtils"

const COMMODITY_UNITS = ["Quintal", "Ton"]
const CONTAINER_UNITS = ["Box", "Bottle", "Vial", "Sachet", "Pack", "Carton"]

function resolveSalesOrderDocs(
  soId: string,
  customerName: string,
  tradePaperUrl: string | undefined,
  tradePaperFileName: string | undefined,
  attachments: ShipmentDocAttachment[],
  warehouse?: string
) {
  const docsList = [...(attachments || [])]
  const isWh1Order = isWH1(warehouse)
  const defaultDocType = isWh1Order ? "Bank Permit" : "Trade License"

  let tradeLicense = docsList.find(
    (d) =>
      d.document_type === "Bank Permit" ||
      d.document_type === "Trade License" ||
      d.document_type === "Trade Paper" ||
      d.document_type?.toLowerCase().includes("permit")
  )
  const paymentAdvices = docsList.filter((d) => d.document_type === "Payment Advice" || d.document_type?.toLowerCase().includes("advice"))
  const paymentAdvice = paymentAdvices[0] || null

  if (!tradeLicense && tradePaperUrl) {
    tradeLicense = {
      id: `CUST-DOC-${soId}`,
      record_id: soId,
      record_type: "sales_order",
      document_type: defaultDocType,
      file_name: tradePaperFileName || (isWh1Order ? "Bank Permit.pdf" : "Trade License.pdf"),
      file_size: 102400,
      file_url: tradePaperUrl,
      uploaded_at: new Date().toISOString(),
      uploaded_by: customerName,
    }
    docsList.push(tradeLicense)
  }

  return {
    docsList,
    tradeLicense,
    paymentAdvice,
    paymentAdvices,
  }
}

function resolveItemSellingPrice(prod: Product | undefined): number {
  if (!prod) return 0
  if (prod.sellingPrice != null && Number(prod.sellingPrice) > 0) return Number(prod.sellingPrice)
  if ((prod as any).selling_price != null && Number((prod as any).selling_price) > 0) return Number((prod as any).selling_price)
  if (prod.wh1Entries && prod.wh1Entries.length > 0) {
    for (const e of prod.wh1Entries) {
      if (e.sellingPrice != null && Number(e.sellingPrice) > 0) return Number(e.sellingPrice)
    }
  }
  if (prod.binCardEntries && prod.binCardEntries.length > 0) {
    for (const b of prod.binCardEntries) {
      if (b.sellingPrice != null && Number(b.sellingPrice) > 0) return Number(b.sellingPrice)
    }
  }
  if (prod.batches && prod.batches.length > 0) {
    for (const b of prod.batches) {
      if (b.sellingPrice != null && Number(b.sellingPrice) > 0) return Number(b.sellingPrice)
    }
  }
  if (prod.unitCost != null && Number(prod.unitCost) > 0) return Number(prod.unitCost)
  if (prod.valuationRate != null && Number(prod.valuationRate) > 0) return Number(prod.valuationRate)
  return 0
}

export default function SalesOrders() {
  const { showToast } = useFeedback()
  const erp = useErpStore()
  const { user } = useAuthStore()
  const isLoading = erp.isLoading() && !erp.isSalesLoaded()
  
  const salesOrders = erp.getSalesOrders()
  const customers = erp.getCustomers()
  const products = erp.getProducts()
  const allWarehouses = erp.getWarehouses()
  const warehouses = withOperatingWarehouses(allWarehouses)
  const permittedWarehouses = useMemo(() => getUserPermittedWarehouses(user, allWarehouses), [user, allWarehouses])
  const warehouseOptions = useMemo(
    () => permittedWarehouses.map((warehouse) => ({ value: warehouse.code || warehouse.id, label: warehouse.name || warehouse.code || warehouse.id })),
    [permittedWarehouses]
  )

  // Search & Filter states for Sales Orders
  const [searchParams] = useSearchParams()
  const [soSearch, setSoSearch] = useState(() => searchParams.get("search") || "")
  useEffect(() => {
    const q = searchParams.get("search")
    if (q !== null && q !== soSearch) {
      setSoSearch(q)
    }
  }, [searchParams])
  const [soWhFilter, setSoWhFilter] = useState("ALL")
  const [soApprovalFilter, setSoApprovalFilter] = useState("ALL")

  // Selected Sales Order for Inspection / Fulfillment / Invoicing
  const [selectedOrder, setSelectedOrder] = useState<SalesOrder | null>(null)

  const [soAttachmentsMap, setSoAttachmentsMap] = useState<Record<string, ShipmentDocAttachment[]>>({})
  const [soAttachmentsLoaded, setSoAttachmentsLoaded] = useState(false)

  // Hydrate sales & inventory data on mount
  useEffect(() => {
    void erp.loadSalesData()
    void erp.loadInventoryData()
  }, [erp])

  // Batch load all shipment documents on mount to eliminate N separate async calls
  useEffect(() => {
    let cancelled = false
    fetchAllShipmentDocs()
      .then((docs) => {
        if (!cancelled && Array.isArray(docs)) {
          const map: Record<string, ShipmentDocAttachment[]> = {}
          docs.forEach((d) => {
            if (!map[d.record_id]) map[d.record_id] = []
            map[d.record_id].push(d)
          })
          setSoAttachmentsMap(map)
          setSoAttachmentsLoaded(true)
        }
      })
      .catch(() => {
        if (!cancelled) setSoAttachmentsLoaded(true)
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (selectedOrder?.id) {
      fetchDocumentsForRecord(selectedOrder.id, "sales_order").then((docs) => {
        setSoAttachmentsMap((prev) => ({ ...prev, [selectedOrder.id]: docs }))
      })
    }
  }, [selectedOrder?.id])

  const customerComboboxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (customerComboboxRef.current && !customerComboboxRef.current.contains(event.target as Node)) {
        setShowCustomerDropdown(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [])

  // Modals
  const [isNewOrderOpen, setIsNewOrderOpen] = useState(false)
  const [isEditOrderOpen, setIsEditOrderOpen] = useState(false)
  const [editingOrder, setEditingOrder] = useState<SalesOrder | null>(null)
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false)
  const [isSavingEditOrder, setIsSavingEditOrder] = useState(false)
  const [isUploadingTradePaper, setIsUploadingTradePaper] = useState(false)
  const [isUploadingPaymentAdvice, setIsUploadingPaymentAdvice] = useState(false)
  const [isSubmittingQuotation, setIsSubmittingQuotation] = useState(false)
  const [deletingOrder, setDeletingOrder] = useState<SalesOrder | null>(null)
  const [isDeletingOrder, setIsDeletingOrder] = useState(false)
  const [isNewQuotationOpen, setIsNewQuotationOpen] = useState(false)
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false)
  const financeStore = useFinanceStore()
  const taxRules = financeStore.getTaxRules()
  const taxSchedules = financeStore.getTaxSchedules()



  // Billing form state
  const [selectedTaxScheduleId, setSelectedTaxScheduleId] = useState<string>("SCH-DOM-VAT")
  const [paymentTerms, setPaymentTerms] = useState("Net 30")

  // Auto-resolve tax schedule whenever selectedOrder opens
  useEffect(() => {
    if (selectedOrder) {
      const customers = erp.getCustomers()
      const cust = customers.find((c) => c.name === selectedOrder.customer || c.id === selectedOrder.customer)
      const firstItem = selectedOrder.items?.[0]
      const autoId = resolveAutoTaxScheduleId(cust, { name: firstItem?.name }, "SALES")
      setSelectedTaxScheduleId(autoId)
    }
  }, [selectedOrder, erp])

  const orderTaxCalc = useMemo(() => {
    if (!selectedOrder) return { subtotal: 0, taxLines: [], totalTaxAdded: 0, totalTaxDeducted: 0, netTotal: 0 }
    return calculateMultiTax(selectedOrder.amount, taxRules, selectedTaxScheduleId)
  }, [selectedOrder, taxRules, selectedTaxScheduleId])

  // New Sales Order Form State
  const [newCustomerId, setNewCustomerId] = useState("")
  const [customerSearchInput, setCustomerSearchInput] = useState("")
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false)
  const [saveCustomerToRegistry, setSaveCustomerToRegistry] = useState(true)
  const [custPhone, setCustPhone] = useState("")
  const [custTin, setCustTin] = useState("")
  const [custEmail, setCustEmail] = useState("")
  const [custAddress, setCustAddress] = useState("")
  const [newPaymentType, setNewPaymentType] = useState<"Cash" | "Credit">("Credit")

  // Staged Attachments
  const [stagedTradePaperName, setStagedTradePaperName] = useState("")
  const [stagedTradePaperUrl, setStagedTradePaperUrl] = useState("")
  const [isNewlyUploadedTradeLicense, setIsNewlyUploadedTradeLicense] = useState(false)
  const [stagedPaymentAdvices, setStagedPaymentAdvices] = useState<Array<{ id?: string; name: string; url: string; size?: number }>>([])

  // Document Preview Modal States
  const [previewUrl, setPreviewUrl] = useState("")
  const [previewName, setPreviewName] = useState("")

  const [newWarehouse, setNewWarehouse] = useState("")
  const [newDesc, setNewDesc] = useState("")
  const [orderItems, setOrderItems] = useState<SalesOrderItem[]>([])

  // Inline Form Validation Errors
  const [createFormErrors, setCreateFormErrors] = useState<Record<string, string>>({})
  const [editFormErrors, setEditFormErrors] = useState<Record<string, string>>({})

  // New Quotation Form State
  const [quoteCustomerId, setQuoteCustomerId] = useState("")
  const [quoteWarehouse, setQuoteWarehouse] = useState("")
  const [quoteValidDays, setQuoteValidDays] = useState("")
  const [quoteDesc, setQuoteDesc] = useState("")
  const [quoteItems] = useState<SalesOrderItem[]>([])

  // Filtered data for tables
  const filteredOrders = salesOrders.filter((so) => {
    const cust = (so.customer || (so as any).customer_name || "").toLowerCase()
    const id = (so.id || "").toLowerCase()
    const desc = (so.desc || (so as any).description || "").toLowerCase()
    const q = (soSearch || "").toLowerCase()

    const matchesItem = Array.isArray(so.items) && so.items.some((i) =>
      ((i.name || (i as any).item_name || (i as any).productName || "").toLowerCase().includes(q))
    )
    const matchesSearch = cust.includes(q) || id.includes(q) || desc.includes(q) || matchesItem
    if (!matchesSearch) return false

    // Warehouse filter from dropdown
    if (soWhFilter !== "ALL") {
      const whMatchesHeader = matchesWarehouse(so.warehouse, soWhFilter)
      const whMatchesItem = Array.isArray(so.items) && so.items.some((i) => matchesWarehouse(i.warehouse, soWhFilter))
      if (!whMatchesHeader && !whMatchesItem) return false
    }

    // Role-based warehouse scoping
    const isSuperAdmin = Boolean(user?.roles?.includes("superadmin") || (user as any)?.role === "superadmin")
    if (!isSuperAdmin && permittedWarehouses.length > 0) {
      const hasHeaderMatch = permittedWarehouses.some((pw) => matchesWarehouse(so.warehouse, pw.id) || matchesWarehouse(so.warehouse, pw.code))
      const hasItemMatch = Array.isArray(so.items) && so.items.some((i) => permittedWarehouses.some((pw) => matchesWarehouse(i.warehouse, pw.id) || matchesWarehouse(i.warehouse, pw.code)))
      if (!hasHeaderMatch && !hasItemMatch) return false
    }

    if (soApprovalFilter !== "ALL") {
      const currentApproval = so.approvalStatus || "Pending"
      if (currentApproval !== soApprovalFilter) return false
    }
    return true
  })

  // Table Columns setup
  const salesOrderColumns: TableColumn[] = [
    { key: "id", label: "Order ID", align: "left" },
    { key: "customer", label: "Customer", align: "left" },
    { key: "items", label: "Item(s)", align: "left" },
    { key: "warehouse", label: "Warehouse", align: "left" },
    { key: "paymentType", label: "Payment Method", align: "left" },
    { key: "approvalStatus", label: "Approval Status", align: "center" },
    { key: "docsStatus", label: "Required Docs", align: "left" },
    { key: "amount", label: "Amount (ETB)", align: "right" },
    { key: "_actions", label: "Action", align: "center", noSort: true },
  ]

function resolveWarehouseCode(rawWh: string | undefined, warehousesList: Array<{ id: string; code?: string; name?: string }>): string {
  if (!warehousesList || warehousesList.length === 0) return "WH1"
  if (!rawWh) return warehousesList[0].code || warehousesList[0].id
  const clean = rawWh.trim().toLowerCase()
  const match = warehousesList.find((w) => 
    (w.code && w.code.toLowerCase() === clean) ||
    (w.id && w.id.toLowerCase() === clean) ||
    (w.name && w.name.toLowerCase() === clean) ||
    (w.code && clean.includes(w.code.toLowerCase())) ||
    (w.id && clean.includes(w.id.toLowerCase()))
  )
  return match ? (match.code || match.id) : (warehousesList[0].code || warehousesList[0].id)
}

  const getProductsForWarehouse = (targetWh: string) => {
    if (!targetWh || targetWh === "ALL") return products
    const cleanTarget = targetWh.trim()
    const targetIsWh1 = isWH1(cleanTarget)

    const matched = products.filter((p) => {
      // 1. Stock breakdown match with qty > 0
      const sbMatch = (p.stockBreakdown || []).some((sb) => {
        if (!sb.warehouse) return false
        return matchesWarehouse(sb.warehouse, cleanTarget) && Number(sb.qty || 0) > 0
      })
      if (sbMatch) return true

      // 2. Primary warehouse match
      if (p.warehouse && matchesWarehouse(p.warehouse, cleanTarget)) {
        return true
      }

      // 3. WH1 commodities match
      if (targetIsWh1 && isWH1(p.warehouse)) {
        return true
      }

      return false
    })

    if (matched.length > 0) return matched
    return products.filter((p) => (targetIsWh1 ? isWH1(p.warehouse) : !isWH1(p.warehouse)))
  }

  // Open New Order modal prefilled with default line item and product warehouse
  const handleOpenNewOrderModal = () => {
    const defaultWh = permittedWarehouses[0]?.code || permittedWarehouses[0]?.id || "WH2-VET-ALEM"
    const targetWh = (soWhFilter !== "ALL" && permittedWarehouses.some(pw => matchesWarehouse(pw.id, soWhFilter) || matchesWarehouse(pw.code, soWhFilter)))
      ? soWhFilter 
      : defaultWh
    const isWh1Target = isWH1(targetWh)
    const matchingProducts = getProductsForWarehouse(targetWh)
    const defaultProduct = matchingProducts[0] || (isWh1Target 
      ? { id: "PRD-001", name: "Sesame Seed", sku: "SES-001", valuationRate: 1500, unit: "Quintal", sellingPrice: 1500, warehouse: "WH1" }
      : { id: "PRD-002", name: "Oxytetracycline 20%", sku: "OXY-002", valuationRate: 850, unit: "Box", sellingPrice: 850, warehouse: "WH2" }
    )
    const loadedPrice = resolveItemSellingPrice(defaultProduct) || 1500
    const defaultUnit = isWh1Target ? (defaultProduct.unit === "Ton" ? "Ton" : "Quintal") : (defaultProduct.unit || "Box")

    setNewWarehouse(targetWh)
    setNewPaymentType(isWh1Target ? "Credit" : "Cash")
    setNewCustomerId("")
    setCustomerSearchInput("")
    setShowCustomerDropdown(false)
    setCustPhone("")
    setCustTin("")
    setCustEmail("")
    setCustAddress("")
    setNewDesc("")
    setStagedTradePaperName("")
    setStagedTradePaperUrl("")
    setStagedPaymentAdvices([])
    setIsNewlyUploadedTradeLicense(false)

    const defaultBatches = defaultProduct?.batches && defaultProduct.batches.length > 0 ? defaultProduct.batches : []
    const defaultBatchNo = isWh1Target ? "N/A" : (defaultBatches[0]?.batchNo || defaultProduct?.batch || "")

    setOrderItems([
      {
        warehouse: targetWh,
        productId: defaultProduct.id,
        name: defaultProduct.name,
        batch_no: defaultBatchNo,
        batch: defaultBatchNo,
        batch_id: defaultBatches[0]?.id || defaultBatchNo,
        expiry: defaultBatches[0]?.expiry || defaultProduct?.expiry || "",
        qty: 10,
        unit: defaultUnit,
        unitPrice: loadedPrice,
        total: loadedPrice * 10,
      },
    ])
    setIsNewOrderOpen(true)
  }

  // Item Row Handlers for New/Edit Order
  const handleOrderItemChange = (index: number, field: keyof SalesOrderItem, value: any, isEditing = false) => {
    const setter = isEditing ? setEditingOrderItems : setOrderItems
    setter((prev) => {
      const next = [...prev]
      const current = { ...next[index] }

      if (field === "warehouse") {
        const rowWh = String(value || "")
        current.warehouse = rowWh
        const isWh1Row = isWH1(rowWh)
        const availableForWh = getProductsForWarehouse(rowWh)
        const nextProd = availableForWh.find((p) => p.id === current.productId) || availableForWh[0] || (isWh1Row 
          ? { id: "PRD-001", name: "Sesame Seed", unit: "Quintal", sellingPrice: 1500, valuationRate: 1500 }
          : { id: "PRD-002", name: "Oxytetracycline 20%", unit: "Box", sellingPrice: 850, valuationRate: 850 }
        )
        const loadedPrice = resolveItemSellingPrice(nextProd) || 1500
        const prodUnit = isWh1Row ? (nextProd.unit === "Ton" ? "Ton" : "Quintal") : (nextProd.unit || "Box")
        const nextBatches = nextProd.batches && nextProd.batches.length > 0 ? nextProd.batches : []
        const nextBatchNo = isWh1Row ? "N/A" : (nextBatches[0]?.batchNo || nextProd.batch || "")

        current.productId = nextProd.id
        current.name = nextProd.name
        current.unit = prodUnit
        current.unitPrice = loadedPrice
        current.batch_no = nextBatchNo
        current.batch = nextBatchNo
        current.batch_id = nextBatches[0]?.id || nextBatchNo
        current.expiry = nextBatches[0]?.expiry || nextProd.expiry || ""
        current.total = (Number(current.qty) || 1) * loadedPrice
      } else if (field === "productId") {
        const currentWh = current.warehouse || (isEditing ? editingOrder?.warehouse : newWarehouse) || permittedWarehouses[0]?.code || "WH1"
        const availableForWh = getProductsForWarehouse(currentWh)
        const prod = availableForWh.find((p) => p.id === value) || products.find((p) => p.id === value)
        if (prod) {
          const loadedPrice = resolveItemSellingPrice(prod) || 1500
          const targetWh = current.warehouse || resolveWarehouseCode(prod.warehouse, warehouses)
          const targetIsWh1 = isWH1(targetWh)
          const prodUnit = targetIsWh1 ? (prod.unit === "Ton" ? "Ton" : "Quintal") : (prod.unit || "Box")
          const prodBatches = prod.batches && prod.batches.length > 0 ? prod.batches : []
          const defaultBatchNo = targetIsWh1 ? "N/A" : (prodBatches[0]?.batchNo || prod.batch || "")

          current.productId = prod.id
          current.name = prod.name
          current.unit = prodUnit
          current.unitPrice = loadedPrice
          current.batch_no = defaultBatchNo
          current.batch = defaultBatchNo
          current.batch_id = prodBatches[0]?.id || defaultBatchNo
          current.expiry = prodBatches[0]?.expiry || prod.expiry || ""
          current.total = (Number(current.qty) || 1) * current.unitPrice
        }
      } else if (field === "batch_no" || (field as string) === "batch") {
        const batchVal = String(value || "")
        current.batch_no = batchVal
        current.batch = batchVal
        const currentWh = current.warehouse || (isEditing ? editingOrder?.warehouse : newWarehouse) || permittedWarehouses[0]?.code || "WH1"
        const availableForWh = getProductsForWarehouse(currentWh)
        const prod = availableForWh.find((p) => p.id === current.productId) || products.find((p) => p.id === current.productId)
        const matchingBatch = prod?.batches?.find((b) => b.batchNo === batchVal)
        if (matchingBatch) {
          current.batch_id = matchingBatch.id || batchVal
          current.expiry = matchingBatch.expiry || ""
        } else {
          current.batch_id = batchVal
        }
      } else if (field === "qty") {
        const parsed = Math.max(0, Number(value) || 0)
        current.qty = parsed
        current.total = current.qty * current.unitPrice
      } else if (field === "unitPrice") {
        const parsed = Math.max(0, Number(value) || 0)
        current.unitPrice = parsed
        current.total = current.qty * current.unitPrice
      } else if (field === "unit") {
        current.unit = String(value)
      }

      next[index] = current
      return next
    })
    if (isEditing) {
      setEditFormErrors((prev) => {
        if (!prev.items) return prev
        const next = { ...prev }
        delete next.items
        return next
      })
    } else {
      setCreateFormErrors((prev) => {
        if (!prev.items) return prev
        const next = { ...prev }
        delete next.items
        return next
      })
    }
  }

  const handleWarehouseChange = (whCode: string, isEditing = false) => {
    const isWh1 = isWH1(whCode)
    if (isEditing && editingOrder) {
      setEditingOrder({ ...editingOrder, warehouse: whCode })
      if (isWh1) {
        setEditingPaymentType("Credit")
      }
      // Update ONLY the active (last) row for edit modal
      setEditingOrderItems((prev) => {
        if (prev.length === 0) return prev
        const next = [...prev]
        const lastIdx = next.length - 1
        const lastItem = { ...next[lastIdx] }
        const availableForWh = getProductsForWarehouse(whCode)
        const p = availableForWh.find((prod) => prod.id === lastItem.productId) || availableForWh[0] || (isWh1
          ? { id: "PRD-001", name: "Sesame Seed", unit: "Quintal", valuationRate: 1500, sellingPrice: 1500 }
          : { id: "PRD-002", name: "Oxytetracycline 20%", unit: "Box", valuationRate: 850, sellingPrice: 850 }
        )
        const loadedPrice = resolveItemSellingPrice(p) || 1500
        const defaultUnit = isWh1 ? (p.unit === "Ton" ? "Ton" : "Quintal") : (p.unit || "Box")
        lastItem.warehouse = whCode
        lastItem.productId = p.id
        lastItem.name = p.name
        lastItem.unit = defaultUnit
        lastItem.unitPrice = loadedPrice
        lastItem.total = (Number(lastItem.qty) || 1) * loadedPrice
        next[lastIdx] = lastItem
        return next
      })
    } else {
      setNewWarehouse(whCode)
      if (isWh1) {
        setNewPaymentType("Credit")
      } else {
        setNewPaymentType("Cash")
      }
      // Update ONLY the active (last) row for create modal
      setOrderItems((prev) => {
        if (prev.length === 0) return prev
        const next = [...prev]
        const lastIdx = next.length - 1
        const lastItem = { ...next[lastIdx] }
        const availableForWh = getProductsForWarehouse(whCode)
        const p = availableForWh.find((prod) => prod.id === lastItem.productId) || availableForWh[0] || (isWh1
          ? { id: "PRD-001", name: "Sesame Seed", unit: "Quintal", valuationRate: 1500, sellingPrice: 1500 }
          : { id: "PRD-002", name: "Oxytetracycline 20%", unit: "Box", valuationRate: 850, sellingPrice: 850 }
        )
        const loadedPrice = resolveItemSellingPrice(p) || 1500
        const defaultUnit = isWh1 ? (p.unit === "Ton" ? "Ton" : "Quintal") : (p.unit || "Box")
        lastItem.warehouse = whCode
        lastItem.productId = p.id
        lastItem.name = p.name
        lastItem.unit = defaultUnit
        lastItem.unitPrice = loadedPrice
        lastItem.total = (Number(lastItem.qty) || 1) * loadedPrice
        next[lastIdx] = lastItem
        return next
      })
    }
  }

  const handleAddOrderItemRow = (isEditing = false) => {
    const activeTopWh = (isEditing ? editingOrder?.warehouse : newWarehouse) || permittedWarehouses[0]?.code || "WH1"
    const targetIsWh1 = isWH1(activeTopWh || "")
    const availableForWh = getProductsForWarehouse(activeTopWh || "")
    const p = availableForWh[0] || (targetIsWh1 
      ? { id: "PRD-001", name: "Sesame Seed", unit: "Quintal", valuationRate: 1500, sellingPrice: 1500 }
      : { id: "PRD-002", name: "Oxytetracycline 20%", unit: "Box", valuationRate: 850, sellingPrice: 850 }
    )
    const loadedPrice = resolveItemSellingPrice(p) || 1500
    const defaultUnit = targetIsWh1 ? (p.unit === "Ton" ? "Ton" : "Quintal") : (p.unit || "Box")
    const pBatches = p?.batches && p.batches.length > 0 ? p.batches : []
    const defaultBatchNo = targetIsWh1 ? "N/A" : (pBatches[0]?.batchNo || p?.batch || "")
    const setter = isEditing ? setEditingOrderItems : setOrderItems

    setter((prev) => [
      ...prev,
      {
        warehouse: activeTopWh,
        productId: p.id,
        name: p.name,
        batch_no: defaultBatchNo,
        batch: defaultBatchNo,
        batch_id: pBatches[0]?.id || defaultBatchNo,
        expiry: pBatches[0]?.expiry || p?.expiry || "",
        qty: 10,
        unit: defaultUnit,
        unitPrice: loadedPrice,
        total: loadedPrice * 10,
      },
    ])
  }

  const handleRemoveOrderItemRow = (index: number, isEditing = false) => {
    const setter = isEditing ? setEditingOrderItems : setOrderItems
    setter((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev))
  }

  // State for Editing Sales Order
  const [editingOrderItems, setEditingOrderItems] = useState<SalesOrderItem[]>([])
  const [editingCustPhone, setEditingCustPhone] = useState("")
  const [editingPaymentType, setEditingPaymentType] = useState<"Cash" | "Credit">("Credit")

  const handleOpenEditModal = async (so: SalesOrder) => {
    const isWh1 = isWH1(so.warehouse)
    setEditingOrder(so)
    setEditingCustPhone(so.customerPhone || "")
    setCustomerSearchInput(so.customer)
    setEditingPaymentType(so.paymentType || (isWh1 ? "Credit" : "Cash"))
    setEditingOrderItems(
      so.items.length > 0
        ? so.items.map((i) => {
            const itemWh = i.warehouse || so.warehouse || permittedWarehouses[0]?.code || "WH1"
            const isWh1Item = isWH1(itemWh)
            const prod = products.find((p) => p.id === i.productId)
            const prodBatches = prod?.batches && prod.batches.length > 0 ? prod.batches : []
            const defaultBatchNo = isWh1Item ? "N/A" : (i.batch_no || i.batch || prodBatches[0]?.batchNo || prod?.batch || "")
            return {
              ...i,
              warehouse: itemWh,
              batch_no: defaultBatchNo,
              batch: defaultBatchNo,
              batch_id: i.batch_id || prodBatches.find((b) => b.batchNo === defaultBatchNo)?.id || defaultBatchNo,
              expiry: i.expiry || prodBatches.find((b) => b.batchNo === defaultBatchNo)?.expiry || prod?.expiry || "",
            }
          })
        : [
            {
              warehouse: so.warehouse || permittedWarehouses[0]?.code || "WH1",
              productId: products[0]?.id || "PRD-001",
              name: products[0]?.name || (isWh1 ? "Sesame Seed" : "Amoxicillin 500mg"),
              batch_no: isWh1 ? "N/A" : (products[0]?.batches?.[0]?.batchNo || products[0]?.batch || ""),
              batch: isWh1 ? "N/A" : (products[0]?.batches?.[0]?.batchNo || products[0]?.batch || ""),
              batch_id: isWh1 ? "N/A" : (products[0]?.batches?.[0]?.id || products[0]?.batches?.[0]?.batchNo || products[0]?.batch || ""),
              expiry: isWh1 ? "" : (products[0]?.batches?.[0]?.expiry || products[0]?.expiry || ""),
              qty: 10,
              unit: isWh1 ? "Quintal" : (products[0]?.unit || "Box"),
              unitPrice: products[0]?.valuationRate || 1500,
              total: (products[0]?.valuationRate || 1500) * 10,
            },
          ]
    )

    // 1. Instant resolution from in-memory cache and customer profile for 0ms delay
    const cachedDocs = soAttachmentsMap[so.id] || []
    const cust = customers.find((c) => c.id === so.customerId || c.name === so.customer)

    const resolved = resolveSalesOrderDocs(
      so.id,
      so.customer,
      cust?.tradePaperUrl,
      cust?.tradePaperFileName,
      cachedDocs,
      so.warehouse
    )

    setStagedTradePaperName(resolved.tradeLicense?.file_name || "")
    setStagedTradePaperUrl(resolved.tradeLicense?.file_url || "")
    const directSoAdvices = Array.isArray(so.paymentAdvices)
      ? so.paymentAdvices
      : (Array.isArray((so as any).payment_advices) ? (so as any).payment_advices : [])
    const combinedAdvices = [...(resolved.paymentAdvices || []).map((a) => ({
      id: a.id,
      name: a.file_name,
      url: a.file_url,
      size: a.file_size,
    }))]
    directSoAdvices.forEach((da: any, idx: number) => {
      const url = da.url || da.fileUrl
      if (url && !combinedAdvices.some((ca) => ca.url === url)) {
        combinedAdvices.push({
          id: da.id || `so-adv-${idx}`,
          name: da.name || da.fileName || `Payment Advice ${idx + 1}`,
          url,
          size: da.size || da.fileSize || 102400,
        })
      }
    })
    setStagedPaymentAdvices(combinedAdvices)

    // Open modal immediately without waiting on network
    setIsEditOrderOpen(true)

    // 2. Refresh attachments in background
    fetchDocumentsForRecord(so.id, "sales_order").then((freshDocs) => {
      if (Array.isArray(freshDocs) && freshDocs.length > 0) {
        setSoAttachmentsMap((prev) => ({ ...prev, [so.id]: freshDocs }))
        const updatedResolved = resolveSalesOrderDocs(
          so.id,
          so.customer,
          cust?.tradePaperUrl,
          cust?.tradePaperFileName,
          freshDocs,
          so.warehouse
        )
        if (updatedResolved.tradeLicense) {
          setStagedTradePaperName(updatedResolved.tradeLicense.file_name || "")
          setStagedTradePaperUrl(updatedResolved.tradeLicense.file_url || "")
        }
        if (updatedResolved.paymentAdvices && updatedResolved.paymentAdvices.length > 0) {
          setStagedPaymentAdvices(
            updatedResolved.paymentAdvices.map((a) => ({
              id: a.id,
              name: a.file_name,
              url: a.file_url,
              size: a.file_size,
            }))
          )
        }
      }
    }).catch(() => {})
  }

  const handleSaveEditOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingOrder || isSavingEditOrder) return

    const isWh1Order = isWH1(editingOrder.warehouse)
    const matchedCust = customers.find((c) => c.id === editingOrder.customerId || c.name === editingOrder.customer)

    const errors: Record<string, string> = {}
    if (!isWh1Order && !editingCustPhone.trim()) {
      errors.phone = "Customer phone number is required for WH2/WH3 orders."
    }

    if (matchedCust) {
      const evaluation = getTradeLicenseStatus(matchedCust, editingOrder.warehouse)
      if (evaluation.status !== "valid" && (!stagedTradePaperUrl || !stagedTradePaperName)) {
        errors.tradePaper = isWh1Order 
          ? "A valid Customer Bank Permit file must be attached." 
          : "An active (unexpired) Trade License file must be attached."
      }
    }

    if (editingPaymentType === "Cash" && stagedPaymentAdvices.length === 0) {
      errors.paymentAdvice = "Payment Advice deposit receipt is mandatory when saving or converting to a Cash order."
    }

    const targetEditWh = editingOrder.warehouse
    if (editingOrderItems.length === 0 || editingOrderItems.some((i) => !i.productId || Number(i.qty) <= 0)) {
      errors.items = "Order must contain at least one valid item with a quantity greater than 0."
    } else {
      const overStockItems = editingOrderItems.filter((i) => {
        const itemWh = i.warehouse || targetEditWh
        const p = products.find((prod) => prod.id === i.productId)
        const avail = p ? (itemWh && itemWh !== "ALL" ? (p.stockBreakdown?.find((sb) => matchesWarehouse(sb.warehouse, itemWh))?.qty ?? p.quantity) : p.quantity) : 0
        return Number(i.qty) > avail
      })
      if (overStockItems.length > 0) {
        const details = overStockItems.map((i) => {
          const itemWh = i.warehouse || targetEditWh
          const p = products.find((prod) => prod.id === i.productId)
          const avail = p ? (itemWh && itemWh !== "ALL" ? (p.stockBreakdown?.find((sb) => matchesWarehouse(sb.warehouse, itemWh))?.qty ?? p.quantity) : p.quantity) : 0
          return `${p?.name || i.productId} [${itemWh}] (Ordered: ${i.qty}, Available: ${avail})`
        }).join("; ")
        errors.items = `Cannot save Sales Order: Insufficient warehouse stock for: ${details}.`
      }
    }

    if (Object.keys(errors).length > 0) {
      setEditFormErrors(errors)
      return
    }
    setEditFormErrors({})
    setIsSavingEditOrder(true)

    const sanitizedItems: SalesOrderItem[] = editingOrderItems.map((i) => {
      const q = Math.max(1, Number(i.qty) || 1)
      const p = Math.max(0, Number(i.unitPrice) || 0)
      return { ...i, warehouse: i.warehouse || targetEditWh, qty: q, unitPrice: p, total: q * p }
    })

    const totalAmt = sanitizedItems.reduce((sum, i) => sum + i.total, 0)
    const distinctWhs = Array.from(new Set(sanitizedItems.map((i) => i.warehouse).filter(Boolean))) as string[]
    const finalHeaderWh = distinctWhs.length === 1 ? distinctWhs[0] : (distinctWhs.length > 1 ? "WH-MULTI" : editingOrder.warehouse)
    const whObj = warehouses.find((w) => w.code === finalHeaderWh || w.id === finalHeaderWh)
    const finalHeaderWhName = distinctWhs.length > 1
      ? `Multi-Warehouse (${distinctWhs.join(", ")})`
      : (whObj ? `${whObj.code} - ${whObj.name}` : finalHeaderWh)

    const updatedSo: SalesOrder = {
      ...editingOrder,
      warehouse: finalHeaderWh,
      warehouseName: finalHeaderWhName,
      customerPhone: isWh1Order ? "" : editingCustPhone.trim(),
      items: sanitizedItems,
      amount: totalAmt,
      paymentType: editingPaymentType,
      paymentAdvices: stagedPaymentAdvices,
      payment_advices: stagedPaymentAdvices,
    }

    erp.updateSalesOrder(updatedSo)

    // Save/Upload staged files using unified synchronizer
    if (stagedTradePaperUrl && stagedTradePaperName) {
      try {
        await saveTradeLicense({
          customerId: matchedCust?.id,
          customerName: matchedCust?.name || editingOrder.customer,
          salesOrderId: editingOrder.id,
          fileName: stagedTradePaperName,
          fileUrl: stagedTradePaperUrl,
          documentType: isWh1Order ? "Bank Permit" : "Trade License",
          uploadedBy: "Sales Officer",
        })
      } catch (err) {
        console.error(`Failed uploading document:`, err)
      }
    }

    if (stagedPaymentAdvices.length > 0) {
      try {
        await savePaymentAdvices({
          salesOrderId: editingOrder.id,
          advices: stagedPaymentAdvices.map((a) => ({
            fileName: a.name,
            fileUrl: a.url,
            fileSize: a.size,
          })),
          uploadedBy: "Sales Officer",
        })
      } catch (err) {
        console.error("Failed uploading Payment Advices:", err)
      }
    }

    try {
      setIsSavingEditOrder(true)
      // Refresh attachments map for order
      const updatedDocs = await fetchDocumentsForRecord(editingOrder.id, "sales_order")
      setSoAttachmentsMap((prev) => ({ ...prev, [editingOrder.id]: updatedDocs }))

      setIsEditOrderOpen(false)
      setEditingOrder(null)
      showToast("Sales Order Updated", "success", `Sales Order contract ${updatedSo.id} updated successfully.`)
    } catch (err) {
      showToast("Update Error", "warning", "Failed to update sales order.")
    } finally {
      setIsSavingEditOrder(false)
    }
  }



  // Handle Create Sales Order
  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    const targetWh = newWarehouse || (warehouses[0]?.code || "WH1")
    const isWh1Order = isWH1(targetWh)

    let finalCustName = customerSearchInput.trim()
    if (!finalCustName && newCustomerId) {
      const found = customers.find((c) => c.id === newCustomerId)
      if (found) finalCustName = found.name
    }

    let selectedCust = customers.find(
      (c) => (c.name || "").toLowerCase() === finalCustName.toLowerCase() || c.id === newCustomerId
    )

    const errors: Record<string, string> = {}
    if (!finalCustName) {
      errors.customer = "Customer selection or customer name is required."
    }

    if (!isWh1Order && !custTin.trim()) {
      errors.tin = "Customer TIN number is required for import warehouse orders."
    }

    if (!isWh1Order && !custPhone.trim()) {
      errors.phone = "Customer phone number is required for WH2/WH3 orders."
    }

    if (selectedCust) {
      const evaluation = getTradeLicenseStatus(selectedCust, targetWh)
      if (evaluation.status !== "valid" && (!stagedTradePaperUrl || !stagedTradePaperName)) {
        errors.tradePaper = isWh1Order 
          ? "Customer Bank Permit file is required before submitting this order." 
          : "An active (unexpired) Trade License file is required before submitting this order."
      }
    } else if (!stagedTradePaperUrl || !stagedTradePaperName) {
      errors.tradePaper = isWh1Order 
        ? "Customer Bank Permit file is required for new customer orders." 
        : "Trade License file is required for new customer orders."
    }

    if (newPaymentType === "Cash" && stagedPaymentAdvices.length === 0) {
      errors.paymentAdvice = "Payment Advice (bank deposit receipt) is mandatory for Cash orders."
    }

    if (orderItems.length === 0) {
      errors.items = "Please add at least one line item."
    } else {
      const hasInvalidItem = orderItems.some((i) => !i.productId || Number(i.qty) <= 0)
      if (hasInvalidItem) {
        errors.items = "All line items must have a selected product and quantity greater than 0."
      } else {
        const overStockItems = orderItems.filter((i) => {
          const itemWh = i.warehouse || targetWh
          const p = products.find((prod) => prod.id === i.productId)
          const avail = p ? (itemWh && itemWh !== "ALL" ? (p.stockBreakdown?.find((sb) => matchesWarehouse(sb.warehouse, itemWh))?.qty ?? p.quantity) : p.quantity) : 0
          return Number(i.qty) > avail
        })
        if (overStockItems.length > 0) {
          const details = overStockItems.map((i) => {
            const itemWh = i.warehouse || targetWh
            const p = products.find((prod) => prod.id === i.productId)
            const avail = p ? (itemWh && itemWh !== "ALL" ? (p.stockBreakdown?.find((sb) => matchesWarehouse(sb.warehouse, itemWh))?.qty ?? p.quantity) : p.quantity) : 0
            return `${p?.name || i.productId} [${itemWh}] (Ordered: ${i.qty}, Available: ${avail})`
          }).join("; ")
          errors.items = `Cannot create Sales Order: Insufficient warehouse stock for: ${details}.`
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      setCreateFormErrors(errors)
      return
    }
    setCreateFormErrors({})
    setIsSubmittingOrder(true)

    try {
      if (!selectedCust) {
        if (saveCustomerToRegistry) {
          const newCustId = `CUST-${Date.now().toString().slice(-4)}`
          selectedCust = {
            id: newCustId,
            name: finalCustName,
            country: "Ethiopia",
            region: "Addis Ababa",
            contactPerson: finalCustName,
            phone: custPhone.trim(),
            tin: custTin.trim() || undefined,
            email: custEmail.trim() || `${finalCustName.toLowerCase().replace(/\s+/g, "")}@example.com`,
            address: custAddress.trim() || "Addis Ababa, Ethiopia",
            category: isWh1Order ? "Commodities Exporter / Union" : "Pharmaceutical Distributor",
            warehouseTarget: targetWh,
            tradePaperFileName: stagedTradePaperName || (isWh1Order ? "Bank Permit.pdf" : "Trade License.pdf"),
            tradePaperUrl: stagedTradePaperUrl,
            tradePaperUploadedAt: stagedTradePaperUrl ? new Date().toISOString() : undefined,
            status: "Active",
          }
          await erp.addCustomer(selectedCust)
        }
      } else if (saveCustomerToRegistry) {
        const custUpdates: Partial<Customer> = {}
        if (custPhone.trim() && custPhone.trim() !== selectedCust.phone) custUpdates.phone = custPhone.trim()
        if (custTin.trim() && custTin.trim() !== selectedCust.tin) custUpdates.tin = custTin.trim()
        if (custAddress.trim() && custAddress.trim() !== selectedCust.address) custUpdates.address = custAddress.trim()
        if (custEmail.trim() && custEmail.trim() !== selectedCust.email) custUpdates.email = custEmail.trim()
        if (targetWh && targetWh !== selectedCust.warehouseTarget) custUpdates.warehouseTarget = targetWh
        if (stagedTradePaperUrl && stagedTradePaperUrl !== selectedCust.tradePaperUrl) {
          custUpdates.tradePaperFileName = stagedTradePaperName || selectedCust.tradePaperFileName
          custUpdates.tradePaperUrl = stagedTradePaperUrl
          custUpdates.tradePaperUploadedAt = new Date().toISOString()
        }
        if (Object.keys(custUpdates).length > 0) {
          await erp.updateCustomer(selectedCust.id, custUpdates)
          selectedCust = { ...selectedCust, ...custUpdates }
        }
      }

    const soId = `SO-${Date.now().toString().slice(-6)}`
    const finalItems = orderItems.map((i) => ({
      ...i,
      warehouse: i.warehouse || targetWh,
      total: i.qty * i.unitPrice,
    }))
    const totalAmt = finalItems.reduce((sum, i) => sum + i.total, 0)

    const distinctWhs = Array.from(new Set(finalItems.map((i) => i.warehouse).filter(Boolean))) as string[]
    const finalHeaderWh = distinctWhs.length === 1 ? distinctWhs[0] : (distinctWhs.length > 1 ? "WH-MULTI" : targetWh)
    const whObj = warehouses.find((w) => w.code === finalHeaderWh || w.id === finalHeaderWh)
    const finalHeaderWhName = distinctWhs.length > 1
      ? `Multi-Warehouse (${distinctWhs.join(", ")})`
      : (whObj ? `${whObj.code} - ${whObj.name}` : finalHeaderWh)

    const newSo: SalesOrder = {
      id: soId,
      customerId: selectedCust?.id || undefined,
      customer: selectedCust?.name || finalCustName,
      customerPhone: custPhone.trim() || selectedCust?.phone || "",
      customerGroup: selectedCust?.category || (isWh1Order ? "Commodities Exporter / Union" : "Pharmaceutical Distributor"),
      warehouse: finalHeaderWh,
      warehouseName: finalHeaderWhName,
      date: getLocalDateString(),
      amount: totalAmt,
      currency: "ETB",
      stage: "Quote",
      desc: newDesc.trim() || "",
      description: newDesc.trim() || "",
      initials: (selectedCust?.name || finalCustName).slice(0, 2).toUpperCase(),
      label: selectedCust?.contactPerson || selectedCust?.name || finalCustName,
      avatarBg: "bg-emerald-100 text-emerald-800",
      urgent: false,
      attachment: Boolean(stagedTradePaperUrl || stagedPaymentAdvices.length > 0),
      items: finalItems,
      deliveredAmount: 0,
      billedAmount: 0,
      deliveryStatus: "Not Delivered",
      billingStatus: "Not Billed",
      paymentTerms,
      paymentType: newPaymentType,
      approvalStatus: "Pending",
      paymentAdvices: stagedPaymentAdvices,
      payment_advices: stagedPaymentAdvices,
    }

    // Persist Trade License / Bank Permit and Payment Advice via unified tradeDocumentService
    const activeTradeName = stagedTradePaperName || selectedCust?.tradePaperFileName || (isWh1Order ? "Bank Permit.pdf" : "Trade License.pdf")
    const activeTradeUrl = stagedTradePaperUrl || selectedCust?.tradePaperUrl || ""

    if (activeTradeUrl && activeTradeName) {
      try {
        await saveTradeLicense({
          customerId: saveCustomerToRegistry ? selectedCust?.id : undefined,
          customerName: selectedCust?.name || finalCustName,
          salesOrderId: soId,
          fileName: activeTradeName,
          fileUrl: activeTradeUrl,
          documentType: isWh1Order ? "Bank Permit" : "Trade License",
          uploadedBy: "Sales Officer",
        })
      } catch (err) {
        console.error(`Failed uploading ${isWh1Order ? "Bank Permit" : "Trade License"}:`, err)
      }
    }

    if (stagedPaymentAdvices.length > 0) {
      try {
        await savePaymentAdvices({
          salesOrderId: soId,
          advices: stagedPaymentAdvices.map((a) => ({
            fileName: a.name,
            fileUrl: a.url,
            fileSize: a.size,
          })),
          uploadedBy: "Sales Officer",
        })
      } catch (err) {
        console.error("Failed uploading Payment Advices:", err)
      }
    }

    const docs = await fetchDocumentsForRecord(soId, "sales_order")
    setSoAttachmentsMap((prev) => ({ ...prev, [soId]: docs }))

    erp.addSalesOrder(newSo)

    showToast("Sales Order Created", "success", `Contract ${newSo.id} created under Quote stage for ${selectedCust?.name || finalCustName}.`)
    setIsNewOrderOpen(false)
    setNewDesc("")
    setCustomerSearchInput("")
    setNewCustomerId("")
    setStagedTradePaperName("")
    setStagedTradePaperUrl("")
    setStagedPaymentAdvices([])
  } catch (err) {
    showToast("Create Error", "warning", "Failed to create sales order.")
  } finally {
    setIsSubmittingOrder(false)
  }
  }

  // Handle Create Quotation
  const handleCreateQuotation = (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingQuotation) return
    const selectedCust = customers.find((c) => c.id === quoteCustomerId)
    if (!selectedCust || !quoteWarehouse || !quoteValidDays) {
      showToast("Validation Error", "warning", "Please select a customer, warehouse, and valid-until period.")
      return
    }

    const defaultItemProduct = products[0] || { id: "PRD-001", name: "Amoxicillin 500mg", sku: "AMX-500", valuationRate: 150 }
    const finalItems: SalesOrderItem[] = quoteItems.length > 0 ? quoteItems : [
      {
        productId: defaultItemProduct.id,
        name: defaultItemProduct.name,
        qty: 100,
        unit: "Pcs",
        unitPrice: defaultItemProduct.valuationRate || 150,
        total: (defaultItemProduct.valuationRate || 150) * 100,
      }
    ]

    const totalAmt = finalItems.reduce((sum, item) => sum + item.total, 0)
    const wh = warehouses.find((w) => w.code === quoteWarehouse)
    const validTillDate = new Date()
    validTillDate.setDate(validTillDate.getDate() + Number(quoteValidDays))

    const newQt: Quotation = {
      id: `QT-${Date.now().toString().slice(-4)}`,
      customer: selectedCust.name,
      customerId: selectedCust.id,
      customerGroup: selectedCust.category,
      warehouse: quoteWarehouse,
      warehouseName: wh ? `${wh.code} - ${wh.name}` : quoteWarehouse,
      date: getLocalDateString(),
      validTill: getLocalDateString(validTillDate),
      amount: totalAmt,
      currency: "ETB",
      status: "Draft",
      desc: quoteDesc || `Pro-forma Quotation for ${selectedCust.name}`,
      paymentTerms,
      items: finalItems,
    }

    try {
      setIsSubmittingQuotation(true)
      erp.addQuotation(newQt)
      showToast("Quotation Generated", "success", `Pro-Forma ${newQt.id} created for ${selectedCust.name}.`)
      setIsNewQuotationOpen(false)
      setQuoteDesc("")
    } catch (err) {
      showToast("Quotation Error", "warning", "Failed to generate quotation.")
    } finally {
      setIsSubmittingQuotation(false)
    }
  }

  // Confirm Sales Invoice Creation
  const handleConfirmInvoice = () => {
    if (!selectedOrder) return

    const res = erp.createSalesInvoiceForSalesOrder(selectedOrder.id, selectedTaxScheduleId, paymentTerms)
    if (res.success && res.invoiceId) {
      showToast(
        "Sales Invoice Generated",
        "success",
        `Invoice ${res.invoiceId} created with multi-tax automation! Net due: ETB ${orderTaxCalc.netTotal.toLocaleString()}.`
      )
      setIsInvoiceModalOpen(false)
      const updated = erp.getSalesOrderById(selectedOrder.id)
      if (updated) setSelectedOrder(updated)
    } else {
      showToast("Billing Error", "warning", res.error || "Could not generate Sales Invoice.")
    }
  }

  return (
    <div className="min-h-screen page-gradient">
      <FloatingNav brand="HKC Trading ERP" sections={navSections} />

      <div className="max-w-[98%] mx-auto px-4 md:px-6 lg:px-8 pt-24 pb-12">
        {/* Top Header */}
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-3xl font-black text-black tracking-tight">Sales Orders & Contracts</h1>
            </div>
            <p className="text-xs font-semibold text-zinc-500 max-w-xl leading-relaxed mt-1">
              Manage sales contracts, fulfillment, and invoicing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <SubPageNav items={getSectionChildren("/sales")} />
          </div>
        </div>

        {/* SALES ORDERS REGISTER */}
        <DataTable
          title="Sales Orders Register"
          subtitle={`Total: ${filteredOrders.length} sales contracts`}
          columns={salesOrderColumns}
          data={filteredOrders}
          isLoading={isLoading || !soAttachmentsLoaded}
          searchQuery={soSearch}
          onSearchChange={setSoSearch}
          searchPlaceholder="Search order ID, client..."
          filters={[
            {
              value: soWhFilter,
              onChange: setSoWhFilter,
              ariaLabel: "Filter by Warehouse",
              options: [{ value: "ALL", label: "All Warehouses" }, ...warehouseOptions],
            },
            {
              value: soApprovalFilter,
              onChange: setSoApprovalFilter,
              ariaLabel: "Filter by Approval Status",
              options: [
                { value: "ALL", label: "All Approvals" },
                { value: "Pending", label: "Pending Approval" },
                { value: "Approved", label: "Approved" },
                { value: "Declined", label: "Declined" },
              ],
            },
          ]}
          actions={[
            {
              label: "New Order",
              onClick: handleOpenNewOrderModal,
              icon: <Plus className="size-4" />,
              variant: "primary",
            },
          ]}
          onReload={async () => {
            await erp.loadSalesData(true)
          }}
          isReloading={isLoading}
          reloadTooltip="Reload sales orders from server"
          defaultWidths={{
            id: 110,
            customer: 200,
            items: 210,
            warehouse: 100,
            paymentType: 120,
            approvalStatus: 140,
            docsStatus: 170,
            amount: 140,
            _actions: 190,
          }}
          keyExtractor={(so) => so.id}
          renderRow={(so, colWidths) => (
            <>
              <td style={{ width: `${colWidths.id}px` }} className="py-4 px-6 overflow-hidden">
                <div className="flex flex-col">
                  <span className="font-black text-zinc-950 text-xs tracking-tight leading-tight mb-0.5 truncate font-mono">
                    {so.id}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400 font-bold uppercase">
                    {so.date}
                  </span>
                </div>
              </td>

              <td style={{ width: `${colWidths.customer}px` }} className="py-4 px-4 overflow-hidden">
                <div className="flex flex-col">
                  <span className="font-black text-zinc-950 text-xs tracking-tight leading-tight mb-0.5 truncate">
                    {so.customer}
                  </span>
                  <span className="text-[10px] text-zinc-500 font-bold tracking-tight truncate">
                    {so.customerPhone ? `📞 ${so.customerPhone} • ` : ""}{so.customerGroup || "Client"}
                  </span>
                </div>
              </td>

              <td style={{ width: `${colWidths.items}px` }} className="py-4 px-4 overflow-hidden text-xs">
                {Array.isArray(so.items) && so.items.length > 0 ? (
                  <div className="flex flex-col gap-1 max-w-full">
                    {so.items.map((itm: any, idx: number) => {
                      const name = itm.name || itm.item_name || itm.productName || "Item"
                      const qty = Number(itm.qty ?? itm.quantity ?? 0)
                      const unit = itm.unit || itm.packaging_unit || ""
                      const batchVal = itm.batch_no || itm.batch || ""
                      return (
                        <div key={idx} className="flex items-center gap-1.5 leading-snug">
                          <span className="font-black text-zinc-950 truncate" title={name}>
                            {name}
                          </span>
                          {batchVal && batchVal !== "N/A" && (
                            <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0">
                              Lot: {batchVal}
                            </span>
                          )}
                          {qty > 0 && (
                            <span className="text-[10px] font-bold text-zinc-500 shrink-0">
                              ({qty.toLocaleString()} {unit})
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <span className="text-zinc-400 font-bold italic text-xs">No items</span>
                )}
              </td>

              <td style={{ width: `${colWidths.warehouse}px` }} className="py-4 px-4 overflow-hidden">
                {so.warehouse === "WH-MULTI" ? (
                  <span className="text-[10px] font-extrabold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full inline-block truncate max-w-full" title={so.warehouseName || "Multi-Warehouse"}>
                    {so.warehouseName || "Multi-Warehouse"}
                  </span>
                ) : (
                  <span className="text-[10px] font-bold text-zinc-600 uppercase tracking-tight bg-zinc-100 border border-zinc-200/50 px-2 py-0.5 rounded-full inline-block truncate max-w-full" title={resolveWarehouseFullName(so.warehouse, warehouses)}>
                    {resolveWarehouseFullName(so.warehouse, warehouses) || so.warehouse}
                  </span>
                )}
              </td>

              <td style={{ width: `${colWidths.paymentType}px` }} className="py-4 px-4 overflow-hidden">
                {(() => {
                  const isCredit = so.paymentType === "Credit"
                  if (!isCredit) {
                    return (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                        Cash
                      </span>
                    )
                  }
                  const totalAmt = Number(so.amount || 0)
                  const paidAmt = Number(so.paidAmount || 0)
                  const dueAmt = Number(so.remainingBalance ?? Math.max(0, totalAmt - paidAmt))
                  const pct = totalAmt > 0 ? Math.min(100, Math.round((paidAmt / totalAmt) * 100)) : 0

                  if (dueAmt <= 0 && paidAmt > 0) {
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                        <CheckCircle2 className="size-3 text-emerald-600" /> Credit • Settled
                      </span>
                    )
                  }
                  if (paidAmt > 0) {
                    return (
                      <div className="flex flex-col gap-0.5">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-200 self-start">
                          Credit • Ongoing ({pct}%)
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500">
                          Paid: ETB {paidAmt.toLocaleString()}
                        </span>
                      </div>
                    )
                  }
                  return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black bg-zinc-100 text-zinc-800 border border-zinc-200">
                      Credit (Unpaid)
                    </span>
                  )
                })()}
              </td>

              {/* Approval Status */}
              <td style={{ width: `${colWidths.approvalStatus}px` }} className="py-4 px-4 text-center overflow-hidden">
                {(() => {
                  const status = so.approvalStatus || "Pending"
                  if (status === "Approved") {
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200" title={so.approvedBy ? `Approved by ${so.approvedBy}` : "Approved by Super Admin"}>
                        <CheckCircle2 className="size-3 text-emerald-600" /> Approved
                      </span>
                    )
                  }
                  if (status === "Declined") {
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-900 border border-rose-200" title={so.declineReason || "Declined by Super Admin"}>
                        <X className="size-3 text-rose-600" /> Declined
                      </span>
                    )
                  }
                  return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200" title="Pending Superadmin Approval before stock fulfillment">
                      <Clock className="size-3 text-amber-600" /> Pending Approval
                    </span>
                  )
                })()}
              </td>

              <td style={{ width: `${colWidths.docsStatus}px` }} className="py-4 px-4 overflow-hidden">
                {(() => {
                  const docs = soAttachmentsMap[so.id] || []
                  const cust = customers.find((c) => (so.customerId && c.id === so.customerId) || (c.name && so.customer && c.name.trim().toLowerCase() === so.customer.trim().toLowerCase()))
                  const linkedIssue = (erp.getSalesIssues() || []).find((si) => si.sales_order_id === so.id)
                  const linkedInvoice = (financeStore.getInvoices() || []).find(
                    (inv) => inv.sales_order_id === so.id || (linkedIssue && (inv.sales_issue_id === linkedIssue.id || inv.fs_no === linkedIssue.fs_no))
                  )
                  const issueDocs = linkedIssue ? (soAttachmentsMap[linkedIssue.id] || (linkedIssue.fs_no ? soAttachmentsMap[linkedIssue.fs_no] : []) || []) : []
                  const invoiceDocs = linkedInvoice ? (soAttachmentsMap[linkedInvoice.id] || []) : []
                  const custDocs = cust ? (soAttachmentsMap[cust.id] || []) : []
                  const allDocs = [...docs, ...issueDocs, ...invoiceDocs, ...custDocs]

                  // Add direct so.paymentAdvices / so.payment_advices
                  const soAdvices = Array.isArray(so.paymentAdvices)
                    ? so.paymentAdvices
                    : (Array.isArray((so as any).payment_advices) ? (so as any).payment_advices : [])

                  const isWh1 = isWH1(so.warehouse)
                  const docName = isWh1 ? "Bank Permit" : "Trade License"

                  let tradeDoc = allDocs.find((d) =>
                    isWh1
                      ? d.document_type === "Bank Permit" || d.document_type === "Trade Paper" || d.document_type === "Trade License" || d.document_type?.toLowerCase().includes("permit")
                      : d.document_type === "Trade License" || d.document_type === "Trade Paper" || d.document_type?.toLowerCase().includes("license")
                  )

                  const tradeUrl = tradeDoc?.file_url || cust?.tradePaperUrl
                  const tradeFileName = tradeDoc?.file_name || cust?.tradePaperFileName || (isWh1 ? "Bank Permit.pdf" : "Trade License.pdf")

                  // Aggregate all advice docs uniquely
                  const adviceMap = new Map<string, { name: string; url: string }>()
                  allDocs.forEach((d) => {
                    if ((d.document_type === "Payment Advice" || d.document_type?.toLowerCase().includes("advice")) && d.file_url) {
                      adviceMap.set(d.file_url.trim(), { name: d.file_name || "Payment Slip", url: d.file_url })
                    }
                  })
                  soAdvices.forEach((a: any, idx: number) => {
                    const u = a?.url || a?.fileUrl
                    if (u) {
                      adviceMap.set(u.trim(), { name: a?.name || a?.fileName || `Payment Slip ${idx + 1}`, url: u })
                    }
                  })
                  const resolvedAdvices = Array.from(adviceMap.values())
                  const isCredit = so.paymentType === "Credit"

                  return (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {tradeUrl ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setPreviewUrl(tradeUrl)
                            setPreviewName(tradeFileName)
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 hover:bg-emerald-200 transition-colors cursor-pointer shadow-2xs"
                          title={`Preview ${tradeFileName}`}
                        >
                          <FileCheck className="size-3 text-emerald-700" />
                          <span>{isWh1 ? "Permit" : "License"}</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                          <AlertTriangle className="size-3 text-amber-600" /> {docName} Missing
                        </span>
                      )}

                      {resolvedAdvices.length > 0 ? (
                        resolvedAdvices.map((slip, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setPreviewUrl(slip.url)
                              setPreviewName(slip.name)
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200 hover:bg-blue-200 transition-colors cursor-pointer shadow-2xs"
                            title={`Preview ${slip.name}`}
                          >
                            <FileText className="size-3 text-blue-700" />
                            <span>{resolvedAdvices.length === 1 ? "Advice Slip" : `Advice #${idx + 1}`}</span>
                          </button>
                        ))
                      ) : isCredit ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 text-zinc-500 border border-zinc-200">
                          Credit Sale
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                          <AlertTriangle className="size-3 text-amber-600" /> Advice Missing
                        </span>
                      )}
                    </div>
                  )
                })()}
              </td>

              <td style={{ width: `${colWidths.amount}px` }} className="py-4 px-4 text-right font-mono text-xs overflow-hidden">
                <div className="font-black text-zinc-950">ETB {Number(so.amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</div>
                <div className="mt-0.5 text-[9px] font-bold uppercase text-zinc-400">{so.items?.length || 0} items</div>
              </td>

              <td style={{ width: `${colWidths._actions}px` }} className="py-4 px-4 text-center whitespace-nowrap overflow-hidden">
                <div className="flex items-center justify-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <button 
                    onClick={() => handleOpenEditModal(so)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-extrabold text-[11px] transition-all border border-zinc-200/80 active:scale-95 shadow-2xs"
                    title="Edit Sales Order"
                  >
                    <Pencil className="size-3 text-zinc-700" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingOrder(so)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold text-[11px] transition-all border border-rose-200/80 active:scale-95 shadow-2xs cursor-pointer"
                    title="Delete Sales Order"
                  >
                    <Trash2 className="size-3 text-rose-600" /> Delete
                  </button>
                </div>
              </td>
            </>
          )}
        />
      </div>

      {/* MODAL: GENERATE SALES INVOICE */}
      {isInvoiceModalOpen && selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div 
            className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-zinc-200"
          >
            <h2 className="text-xl font-black text-zinc-950 mb-1">Generate Sales Invoice</h2>
            <p className="text-xs font-semibold text-zinc-500 mb-4">
              Creates an Accounts Receivable invoice in Finance for customer <span className="font-bold text-zinc-800">{selectedOrder.customer}</span>.
            </p>

            <div className="space-y-4 mb-6">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-zinc-700">Tax Schedule / Multi-Tax Profile</label>
                  <span className="text-[10px] font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    ⚡ Auto-Determined
                  </span>
                </div>
                <select
                  value={selectedTaxScheduleId}
                  onChange={(e) => setSelectedTaxScheduleId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none cursor-pointer"
                >
                  {taxSchedules.map((sch) => (
                    <option key={sch.id} value={sch.id}>
                      {sch.name} ({sch.appliesTo})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">Payment Terms</label>
                <select 
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none cursor-pointer"
                >
                  <option value="Net 30">Net 30 Days</option>
                  <option value="Net 15">Net 15 Days</option>
                  <option value="Payment on Delivery">Payment on Delivery</option>
                </select>
              </div>

              {/* Dynamic Multi-Tax Breakdown Card */}
              <div className="p-3 bg-zinc-50 rounded-xl border border-zinc-200/80 font-mono text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-zinc-500 font-sans">Contract Subtotal:</span>
                  <span className="font-bold">ETB {orderTaxCalc.subtotal.toLocaleString()}</span>
                </div>
                {orderTaxCalc.taxLines.map((tl: any) => (
                  <div key={tl.ruleId} className="flex justify-between text-[11px]">
                    <span className="text-zinc-500 font-sans">
                      {tl.isDeduction ? "–" : "+"} {tl.ruleName} ({tl.ratePercent}%):
                    </span>
                    <span className={`font-bold ${tl.isDeduction ? "text-amber-700" : "text-blue-700"}`}>
                      {tl.isDeduction ? "-ETB " : "+ETB "}
                      {tl.taxAmount.toLocaleString()}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between pt-1.5 border-t border-zinc-200 font-black text-sm">
                  <span className="font-sans">Net Invoiced / Due:</span>
                  <span className="text-emerald-700">ETB {orderTaxCalc.netTotal.toLocaleString()}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button 
                onClick={() => setIsInvoiceModalOpen(false)}
                className="px-4 py-2 rounded-full border border-zinc-200 text-xs font-bold text-zinc-600 hover:bg-zinc-100"
              >
                Cancel
              </button>
              <button 
                onClick={handleConfirmInvoice}
                className="px-5 py-2 rounded-full bg-zinc-950 text-white text-xs font-bold hover:bg-zinc-800 shadow-md"
              >
                Generate Sales Invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NEW SALES ORDER */}
      {isNewOrderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop: Click outside to close */}
          <div 
            onClick={() => setIsNewOrderOpen(false)}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm" 
          />

          <div 
            className="relative z-10 bg-white rounded-3xl p-6 max-w-5xl w-full shadow-2xl border border-zinc-200 overflow-y-auto no-scrollbar max-h-[90vh]"
          >
              {/* Header with Close X Button */}
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h2 className="text-xl font-black text-zinc-950 mb-0.5">Create HKC Sales Contract</h2>
                  <p className="text-xs font-semibold text-zinc-500">Draft a new sales contract with item quantities, packaging units, and prices.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsNewOrderOpen(false)}
                  className="rounded-xl border border-zinc-200 p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
                  title="Close modal"
                >
                  <X className="size-4" />
                </button>
              </div>

              <form onSubmit={handleCreateOrder} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                  <div className={`${isWH1(newWarehouse, warehouses) ? "md:col-span-4" : "md:col-span-3"} relative`} ref={customerComboboxRef}>
                    <label className="block text-xs font-bold text-zinc-700 mb-1">Customer / Union Name *</label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        placeholder="Search or enter customer..."
                        value={customerSearchInput}
                        onChange={(e) => {
                          setCustomerSearchInput(e.target.value)
                          setShowCustomerDropdown(true)
                          setCreateFormErrors((prev) => {
                            const next = { ...prev }
                            delete next.customer
                            return next
                          })
                          const match = customers.find((c) => (c.name || "").toLowerCase() === (e.target.value || "").toLowerCase())
                          if (match) {
                            setNewCustomerId(match.id)
                            setCustPhone(match.phone || "")
                            setCustTin(match.tin || "")
                            setCustEmail(match.email || "")
                            setCustAddress(match.address || "")
                            const evaluation = getTradeLicenseStatus(match)
                            if (evaluation.status === "valid" && match.tradePaperFileName && match.tradePaperUrl) {
                              setStagedTradePaperName(match.tradePaperFileName)
                              setStagedTradePaperUrl(match.tradePaperUrl)
                            } else {
                              setStagedTradePaperName("")
                              setStagedTradePaperUrl("")
                            }
                          } else {
                            setNewCustomerId("")
                            setStagedTradePaperName("")
                            setStagedTradePaperUrl("")
                          }
                        }}
                        className={`w-full pl-3 pr-16 py-2 rounded-xl text-xs font-bold outline-none transition-colors ${
                          createFormErrors.customer ? "bg-rose-50 border border-rose-400 text-rose-900" : "bg-zinc-50 border border-zinc-200"
                        }`}
                      />
                      <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                        {customerSearchInput && (
                          <button
                            type="button"
                            onClick={() => {
                              setCustomerSearchInput("")
                              setNewCustomerId("")
                              setCustPhone("")
                              setCustTin("")
                              setCustEmail("")
                              setCustAddress("")
                              setStagedTradePaperName("")
                              setStagedTradePaperUrl("")
                              setShowCustomerDropdown(false)
                              setCreateFormErrors((prev) => {
                                const next = { ...prev }
                                delete next.customer
                                delete next.phone
                                delete next.tradePaper
                                return next
                              })
                            }}
                            className="text-zinc-400 hover:text-zinc-700 p-0.5"
                            title="Clear input"
                          >
                            <X className="size-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowCustomerDropdown(!showCustomerDropdown)}
                          className="text-zinc-400 hover:text-zinc-700 p-0.5 rounded hover:bg-zinc-200/60"
                        >
                          {showCustomerDropdown ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                        </button>
                      </div>
                    </div>
                    {createFormErrors.customer && (
                      <span className="text-[10px] font-bold text-rose-600 mt-1 block">
                        ⚠️ {createFormErrors.customer}
                      </span>
                    )}

                    {showCustomerDropdown && customers.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white rounded-2xl border border-zinc-200 shadow-xl max-h-48 overflow-y-auto divide-y divide-zinc-100">
                        {customers
                          .filter((c) => (c.name || "").toLowerCase().includes(customerSearchInput.toLowerCase()))
                          .map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setNewCustomerId(c.id)
                                setCustomerSearchInput(c.name)
                                setCustPhone(c.phone || "")
                                setCustTin(c.tin || "")
                                setCustEmail(c.email || "")
                                setCustAddress(c.address || "")
                                setCreateFormErrors((prev) => {
                                  const next = { ...prev }
                                  delete next.customer
                                  delete next.phone
                                  return next
                                })
                                const evaluation = getTradeLicenseStatus(c)
                                if (evaluation.status === "valid" && c.tradePaperFileName && c.tradePaperUrl) {
                                  setStagedTradePaperName(c.tradePaperFileName)
                                  setStagedTradePaperUrl(c.tradePaperUrl)
                                } else {
                                  setStagedTradePaperName("")
                                  setStagedTradePaperUrl("")
                                }
                                setShowCustomerDropdown(false)
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-emerald-50 transition-colors flex items-center justify-between text-xs"
                            >
                              <div>
                                <span className="font-bold text-zinc-900 block">{c.name}</span>
                                <span className="text-[10px] text-zinc-500 font-medium">
                                  {c.phone ? `📞 ${c.phone} • ` : ""}{c.category || "General Client"}
                                </span>
                              </div>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                  {(() => {
                    const isWh1Order = isWH1(newWarehouse, warehouses)
                    return (
                      <>
                        {!isWh1Order && (
                          <div className="md:col-span-3">
                            <label className="block text-xs font-bold text-zinc-700 mb-1">Customer Phone *</label>
                            <div className="relative flex items-center">
                              <Phone className="size-3.5 text-zinc-400 absolute left-3" />
                              <input
                                type="text"
                                required
                                placeholder="+251 91 123 4567"
                                value={custPhone}
                                onChange={(e) => {
                                  setCustPhone(e.target.value)
                                  setCreateFormErrors((prev) => {
                                    const next = { ...prev }
                                    delete next.phone
                                    return next
                                  })
                                }}
                                className={`w-full pl-9 pr-3 py-2 rounded-xl text-xs font-bold outline-none transition-colors ${
                                  createFormErrors.phone ? "bg-rose-50 border border-rose-400 text-rose-900" : "bg-zinc-50 border border-zinc-200"
                                }`}
                              />
                            </div>
                            {createFormErrors.phone && (
                              <span className="text-[10px] font-bold text-rose-600 mt-1 block">
                                ⚠️ {createFormErrors.phone}
                              </span>
                            )}
                          </div>
                        )}

                        {!isWh1Order && (
                          <div className="md:col-span-2">
                            <label className="block text-xs font-bold text-zinc-700 mb-1">
                              Customer TIN *
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. 0012345678"
                              value={custTin}
                              onChange={(e) => {
                                setCustTin(e.target.value)
                                setCreateFormErrors((prev) => {
                                  const next = { ...prev }
                                  delete next.tin
                                  return next
                                })
                              }}
                              className={`w-full px-3 py-2 rounded-xl bg-zinc-50 border text-xs font-bold font-mono outline-none ${
                                createFormErrors.tin ? "border-rose-400 bg-rose-50 text-rose-900" : "border-zinc-200"
                              }`}
                            />
                            {createFormErrors.tin && (
                              <span className="text-[10px] font-bold text-rose-600 mt-1 block">
                                ⚠️ {createFormErrors.tin}
                              </span>
                            )}
                          </div>
                        )}

                        <div className={isWh1Order ? "md:col-span-4" : "md:col-span-2"}>
                          <label className="block text-xs font-bold text-zinc-700 mb-1">Payment Method *</label>
                          <select
                            value={newPaymentType}
                            onChange={(e) => setNewPaymentType(e.target.value as "Credit" | "Cash")}
                            className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none cursor-pointer"
                          >
                            <option value="Credit">Credit</option>
                            <option value="Cash">Cash</option>
                          </select>
                        </div>

                        <div className={isWh1Order ? "md:col-span-4" : "md:col-span-2"}>
                          <label className="block text-xs font-bold text-zinc-700 mb-1">
                            Fulfillment Warehouse *
                          </label>
                          <select 
                            value={newWarehouse}
                            onChange={(e) => handleWarehouseChange(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none cursor-pointer"
                          >
                            <option value="">Select warehouse</option>
                            {warehouseOptions.map((warehouse) => (
                              <option key={warehouse.value} value={warehouse.value}>{warehouse.label}</option>
                            ))}
                          </select>
                        </div>
                      </>
                    )
                  })()}
                </div>

                {!customers.some((c) => c.id === newCustomerId) && customerSearchInput.trim() !== "" && (
                  <div className="p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="saveCustomerCheck"
                      checked={saveCustomerToRegistry}
                      onChange={(e) => setSaveCustomerToRegistry(e.target.checked)}
                      className="size-4 rounded text-emerald-700 focus:ring-emerald-600 cursor-pointer"
                    />
                    <label htmlFor="saveCustomerCheck" className="text-xs font-bold text-emerald-950 cursor-pointer">
                      Save new customer details & {isWH1(newWarehouse) ? "Bank Permit" : "Trade License"} to registry for future orders
                    </label>
                  </div>
                )}

                <div className="w-full">
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Description</label>
                  <textarea 
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    rows={2}
                    placeholder="Enter order description..."
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-semibold outline-none resize-none" 
                  />
                </div>

                {(() => {
                  const isWh1Order = isWH1(newWarehouse)
                  const selectedCust = customers.find(c => c.id === newCustomerId)
                  if (selectedCust) {
                    const evaluation = getTradeLicenseStatus(selectedCust, newWarehouse)
                    if (evaluation.status !== "valid" && (!stagedTradePaperUrl || !stagedTradePaperName)) {
                      return (
                        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2 mb-3">
                          <AlertTriangle className="size-4 text-rose-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-black uppercase tracking-wider block">
                              Warning: {isWh1Order ? "Bank Permit Missing" : "Trade License Missing or Expired"}
                            </span>
                            <span className="text-[11px] block mt-0.5 leading-normal">
                              {isWh1Order
                                ? "This customer does not have an attached Bank Permit on file. Please attach a Bank Permit file to proceed."
                                : "This customer's trade license has expired (exceeded 6 months) or is missing. You must upload a new trade license to create this sales order."
                              }
                            </span>
                          </div>
                        </div>
                      )
                    }
                  }
                  return null
                })()}

                {/* Minimalistic Required Document Attachments Section */}
                {(() => {
                  const isWh1Order = isWH1(newWarehouse)
                  const docLabel = isWh1Order ? "Bank Permit" : "Trade License / Business Permit"
                  return (
                    <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-black uppercase tracking-wider text-zinc-900 block">
                            {isWh1Order ? "Required Bank Permit" : "Required Order Documentation"}
                          </span>
                          <span className="text-[11px] text-zinc-500 font-medium block">
                            {isWh1Order
                              ? (newPaymentType === "Cash"
                                  ? "Attach mandatory Bank Permit and Payment Advice receipt for this cash commodity order"
                                  : "Attach Bank Permit for this export credit order (Payment Advice not needed on credit)")
                              : (newPaymentType === "Cash"
                                  ? "Upload Trade License and Payment Advice (deposit receipt / bank slip) for Cash orders"
                                  : "Upload Trade License (Payment Advice is optional for credit sales)")
                            }
                          </span>
                        </div>
                      </div>

                      <div className={`grid gap-3 ${newPaymentType === "Cash" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}>
                        {/* Trade License / Bank Permit Dropzone */}
                        <div className={`p-3 rounded-xl border shadow-sm space-y-1.5 transition-colors ${
                          createFormErrors.tradePaper 
                            ? "bg-rose-50/40 border-rose-400" 
                            : "bg-white border-zinc-200"
                        }`}>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-zinc-800 flex items-center gap-1.5">
                              <FileText className="size-3.5 text-emerald-600" /> {docLabel}
                            </span>
                            {(() => {
                              const selectedCust = customers.find(c => c.name === customerSearchInput || c.id === newCustomerId)
                              const evaluation = selectedCust ? getTradeLicenseStatus(selectedCust, newWarehouse) : { status: "missing", daysRemaining: 0, isPermanent: isWh1Order, docType: isWh1Order ? "Bank Permit" : "Trade License" }

                              if (isNewlyUploadedTradeLicense && stagedTradePaperName) {
                                return (
                                  <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                                    <CheckCircle2 className="size-3 text-emerald-600" /> Valid & Attached (New)
                                  </span>
                                )
                              }

                              if (isWh1Order && (stagedTradePaperName || selectedCust?.tradePaperFileName)) {
                                return (
                                  <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                                    <CheckCircle2 className="size-3 text-emerald-600" /> Bank Permit Attached (Permanent)
                                  </span>
                                )
                              }

                              if (evaluation.status === "expired" && stagedTradePaperName) {
                                return (
                                  <span className="text-[9px] font-black bg-rose-100 text-rose-800 border border-rose-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                                    <AlertTriangle className="size-3 text-rose-600" /> Expired Permit
                                  </span>
                                )
                              }

                              if (evaluation.status === "valid" && stagedTradePaperName) {
                                return (
                                  <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                                    <CheckCircle2 className="size-3 text-emerald-600" /> Valid ({evaluation.daysRemaining}d left)
                                  </span>
                                )
                              }

                              if (!stagedTradePaperName) {
                                return (
                                  <span className="text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                                    Required
                                  </span>
                                )
                              }

                              return (
                                <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                                  Pre-attached
                                </span>
                              )
                            })()}
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <label className="cursor-pointer px-3 py-1 rounded-lg bg-zinc-900 text-white font-bold text-[11px] hover:bg-zinc-800 flex items-center gap-1 shrink-0">
                              <FileCheck className="size-3" /> Select File
                              <input
                                type="file"
                                className="hidden"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0]
                                  if (f) {
                                    try {
                                      setIsUploadingTradePaper(true)
                                      const res = await uploadFile(f, "sales_orders")
                                      setStagedTradePaperName(res.originalName)
                                      setStagedTradePaperUrl(res.url)
                                      setIsNewlyUploadedTradeLicense(true)
                                      setCreateFormErrors((prev) => {
                                        const next = { ...prev }
                                        delete next.tradePaper
                                        return next
                                      })
                                    } catch (err: any) {
                                      showToast("Upload Error", "warning", err.message || "Failed to upload file")
                                    } finally {
                                      setIsUploadingTradePaper(false)
                                      e.target.value = ""
                                    }
                                  }
                                }}
                              />
                            </label>
                            <span className="text-[11px] font-mono text-zinc-600 truncate flex-1">{stagedTradePaperName || "No file attached"}</span>
                            {stagedTradePaperUrl && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewUrl(stagedTradePaperUrl)
                                  setPreviewName(stagedTradePaperName || docLabel)
                                }}
                                className="px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 border border-emerald-200 rounded-md inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                View Doc <ExternalLink className="size-3" />
                              </button>
                            )}
                          </div>
                          {createFormErrors.tradePaper && (
                            <span className="text-[10px] font-bold text-rose-600 mt-1 block">
                              ⚠️ {createFormErrors.tradePaper}
                            </span>
                          )}
                        </div>

                        {/* Payment Advice Dropzone */}
                        {newPaymentType === "Cash" && (
                          <div className={`p-3 rounded-xl border shadow-sm space-y-2 transition-colors ${
                            createFormErrors.paymentAdvice 
                              ? "bg-rose-50/40 border-rose-400" 
                              : "bg-white border-zinc-200"
                          }`}>
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-zinc-800 flex items-center gap-1.5">
                                <CheckCircle2 className="size-3.5 text-emerald-600" /> Payment Advice Receipts
                                <span className="text-[10px] font-mono text-zinc-500 font-normal">
                                  ({stagedPaymentAdvices.length}/10 max)
                                </span>
                              </span>
                              {stagedPaymentAdvices.length > 0 ? (
                                <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                                  {stagedPaymentAdvices.length} Attached
                                </span>
                              ) : (
                                <span className="text-[9px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
                                  Required for Cash
                                </span>
                              )}
                            </div>

                            {/* List of uploaded advice documents */}
                            {stagedPaymentAdvices.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {stagedPaymentAdvices.map((doc, idx) => (
                                  <div
                                    key={idx}
                                    className="flex items-center gap-1.5 bg-zinc-50 border border-zinc-200 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-700 shadow-2xs"
                                  >
                                    <FileCheck className="size-3 text-blue-600 shrink-0" />
                                    <span className="max-w-[140px] truncate font-mono text-[10px]" title={doc.name}>
                                      {doc.name}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPreviewUrl(doc.url)
                                        setPreviewName(doc.name || `Payment Advice ${idx + 1}`)
                                      }}
                                      className="text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 rounded p-0.5 cursor-pointer"
                                      title="Preview file"
                                    >
                                      <Eye className="size-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStagedPaymentAdvices((prev) => prev.filter((_, i) => i !== idx))
                                      }}
                                      className="text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded p-0.5 cursor-pointer"
                                      title="Remove attachment"
                                    >
                                      <X className="size-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Add button if < 10 */}
                            {stagedPaymentAdvices.length < 10 && (
                              <div className="pt-1">
                                <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-zinc-900 text-white font-bold text-[11px] hover:bg-zinc-800 inline-flex items-center gap-1.5 shrink-0 transition-colors">
                                  <Plus className="size-3" />
                                  <span>{isUploadingPaymentAdvice ? "Uploading..." : stagedPaymentAdvices.length === 0 ? "Attach Payment Advice (up to 10)" : "Add More Slips"}</span>
                                  <input
                                    type="file"
                                    multiple
                                    accept="image/*,.pdf"
                                    disabled={isUploadingPaymentAdvice}
                                    className="hidden"
                                    onChange={async (e) => {
                                      const files = Array.from(e.target.files || [])
                                      if (files.length === 0) return
                                      if (stagedPaymentAdvices.length + files.length > 10) {
                                        showToast("Limit Exceeded", "warning", "Maximum 10 Payment Advice files allowed.")
                                        e.target.value = ""
                                        return
                                      }
                                      try {
                                        setIsUploadingPaymentAdvice(true)
                                        const uploaded: Array<{ name: string; url: string; size?: number }> = []
                                        for (const file of files) {
                                          const res = await uploadFile(file, "sales_orders")
                                          if (res.url.startsWith("data:")) {
                                            throw new Error("Base64 upload rejected. File must be hosted.")
                                          }
                                          uploaded.push({
                                            name: res.originalName,
                                            url: res.url,
                                            size: res.size,
                                          })
                                        }
                                        setStagedPaymentAdvices((prev) => [...prev, ...uploaded])
                                        setCreateFormErrors((prev) => {
                                          const next = { ...prev }
                                          delete next.paymentAdvice
                                          return next
                                        })
                                      } catch (err: any) {
                                        showToast("Upload Error", "warning", err.message || "Failed to upload file")
                                      } finally {
                                        setIsUploadingPaymentAdvice(false)
                                        e.target.value = ""
                                      }
                                    }}
                                  />
                                </label>
                              </div>
                            )}

                            {createFormErrors.paymentAdvice && (
                              <span className="text-[10px] font-bold text-rose-600 mt-1 block">
                                ⚠️ {createFormErrors.paymentAdvice}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })()}

                {/* Line Items Table */}
                {(() => {
                  const isWh1Order = isWH1(newWarehouse)
                  return (
                    <div className="pt-2">
                      <div className="flex items-center justify-between mb-2">
                        <div>
                          <label className="block text-xs font-black uppercase text-zinc-900 tracking-wide">
                            Contract Line Items ({isWh1Order ? "Commodities in Quintals / Tons" : "Products & Quantities"})
                          </label>
                          {createFormErrors.items && (
                            <span className="text-[10px] font-bold text-rose-600 block mt-0.5">
                              ⚠️ {createFormErrors.items}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            handleAddOrderItemRow(false)
                            setCreateFormErrors((prev) => {
                              const next = { ...prev }
                              delete next.items
                              return next
                            })
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 transition-colors"
                        >
                          <Plus className="size-3" /> Add Item Row
                        </button>
                      </div>

                      <div className={`border rounded-2xl overflow-x-auto text-xs transition-colors ${
                        createFormErrors.items ? "border-rose-400 bg-rose-50/10" : "border-zinc-200"
                      }`}>
                        <table className="w-full text-left table-fixed">
                          <thead className="bg-zinc-100 text-zinc-600 font-bold uppercase text-[9px]">
                            <tr>
                              <th className="px-2 py-2 w-[15%]">Warehouse</th>
                              <th className="px-2 py-2 w-[24%]">Product Item</th>
                              <th className="px-2 py-2 w-[19%]">Batch / Lot</th>
                              <th className="px-2 py-2 w-[11%] text-center">Qty</th>
                              <th className="px-2 py-2 w-[13%] text-center">Unit</th>
                              <th className="px-2 py-2 w-[14%] text-right">Unit Price</th>
                              <th className="px-2 py-2 w-[4%] text-center"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {orderItems.map((item, index) => {
                              const itemWh = item.warehouse || newWarehouse || permittedWarehouses[0]?.code || "WH1"
                              const isWh1Item = isWH1(itemWh)
                              const availableUnits = isWh1Item ? COMMODITY_UNITS : CONTAINER_UNITS
                              const scopedProducts = getProductsForWarehouse(itemWh)
                              const p = products.find((prod) => prod.id === item.productId)
                              const avail = p ? (itemWh && itemWh !== "ALL" ? (p.stockBreakdown?.find((sb) => matchesWarehouse(sb.warehouse, itemWh))?.qty ?? p.quantity) : p.quantity) : 0
                              const isOver = item.qty > avail
                              const whInfo = warehouses.find((w) => w.code === itemWh || w.id === itemWh)
                              const whDisplay = whInfo ? `${whInfo.code} (${whInfo.name})` : itemWh
                              const prodBatches = p?.batches && p.batches.length > 0
                                ? p.batches
                                : (p?.batch ? [{ batchNo: p.batch, qty: avail, expiry: p.expiry, status: "Released" as const }] : [])
                              const currentBatchNo = item.batch_no || item.batch || ""
                              const selectedBatch = prodBatches.find((b) => b.batchNo === currentBatchNo) || (prodBatches.length > 0 ? prodBatches[0] : null)
                              const selectedBatchQty = selectedBatch?.qty !== undefined ? selectedBatch.qty : avail

                              return (
                                <tr key={index}>
                                  <td className="p-2 align-top">
                                    <div className="px-2 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-xs font-bold text-zinc-800 flex items-center justify-between truncate" title={whDisplay}>
                                      <span className="font-mono text-[11px] font-black text-emerald-700">{whInfo?.code || itemWh}</span>
                                      {whInfo?.name && <span className="text-[10px] text-zinc-500 font-medium truncate max-w-[50px]">{whInfo.name}</span>}
                                    </div>
                                  </td>
                                  <td className="p-2 align-top">
                                    <select
                                      value={item.productId}
                                      onChange={(e) => handleOrderItemChange(index, "productId", e.target.value, false)}
                                      className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-bold focus:border-emerald-600 focus:outline-none truncate"
                                    >
                                      <option value="">Select item</option>
                                      {scopedProducts.map((prod) => (
                                        <option key={prod.id} value={prod.id}>{prod.name}</option>
                                      ))}
                                    </select>
                                    <div className="mt-1 flex flex-col gap-0.5 text-[10px]">
                                      <span className="text-zinc-500 font-bold truncate">Store Avail: <span className="font-mono font-black text-zinc-900">{avail}{isWh1Item ? ` ${item.unit}` : ""}</span></span>
                                      {isOver && (
                                        <span className="flex items-center gap-1 font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md mt-0.5 text-[9.5px]">
                                          <AlertTriangle className="size-2.5 text-amber-600 shrink-0" />
                                          <span className="truncate">Short ({item.qty}&gt;{avail})</span>
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="p-2 align-top">
                                    {isWh1Item && prodBatches.length === 0 ? (
                                      <div className="px-2 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-xs font-medium text-zinc-500 italic text-center">
                                        N/A (Bulk)
                                      </div>
                                    ) : (
                                      <div className="min-w-0">
                                        <select
                                          value={currentBatchNo}
                                          onChange={(e) => handleOrderItemChange(index, "batch_no", e.target.value, false)}
                                          className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-bold font-mono focus:border-emerald-600 focus:outline-none cursor-pointer truncate"
                                        >
                                          <option value="">Select batch</option>
                                          {prodBatches.map((b) => (
                                            <option key={b.id || b.batchNo} value={b.batchNo}>
                                              {b.batchNo} {b.qty !== undefined ? `(${b.qty})` : ""} {b.expiry ? `· ${b.expiry}` : ""}
                                            </option>
                                          ))}
                                          {currentBatchNo && !prodBatches.some((b) => b.batchNo === currentBatchNo) && (
                                            <option value={currentBatchNo}>{currentBatchNo}</option>
                                          )}
                                        </select>
                                        {selectedBatch && (
                                          <div className="mt-1 flex items-center gap-1 text-[9.5px] font-mono text-zinc-500 font-semibold truncate">
                                            <span>Avail: <strong className="text-zinc-800">{selectedBatchQty}</strong></span>
                                            {selectedBatch.expiry && (
                                              <span className="truncate">• Exp: <strong className="text-zinc-800">{selectedBatch.expiry}</strong></span>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                  <td className="p-2 align-top">
                                    <input
                                      type="number"
                                      min="1"
                                      value={item.qty === 0 ? "" : item.qty}
                                      onChange={(e) => handleOrderItemChange(index, "qty", e.target.value, false)}
                                      className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-bold font-mono text-center"
                                    />
                                  </td>
                                  <td className="p-2 align-top">
                                    <select
                                      value={item.unit}
                                      onChange={(e) => handleOrderItemChange(index, "unit", e.target.value, false)}
                                      className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-bold text-center truncate"
                                    >
                                      {availableUnits.map((u) => (
                                        <option key={u} value={u}>{u}</option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="p-2 align-top text-right">
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={item.unitPrice === 0 ? "" : item.unitPrice}
                                      onChange={(e) => handleOrderItemChange(index, "unitPrice", e.target.value, false)}
                                      className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-mono font-bold text-right"
                                    />
                                  </td>
                                  <td className="p-2 align-top text-center">
                                    <button
                                      type="button"
                                      disabled={orderItems.length === 1}
                                      onClick={() => handleRemoveOrderItemRow(index, false)}
                                      className="p-1 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 disabled:hover:text-zinc-400 cursor-pointer"
                                    >
                                      <Trash2 className="size-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )
                })()}

                <div className="mt-3 p-3 bg-zinc-50 rounded-2xl border border-zinc-200/80 font-mono text-xs flex justify-between items-center">
                  <span className="text-zinc-500 font-sans font-bold">Total Contract Amount:</span>
                  <span className="font-black text-sm text-emerald-800">
                    ETB {orderItems.reduce((sum, i) => sum + i.total, 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {Object.keys(createFormErrors).length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold space-y-1.5 animate-in fade-in-50">
                    <div className="flex items-center gap-1.5 font-black text-rose-700 uppercase tracking-wider text-[11px]">
                      <AlertCircle className="size-4 shrink-0 text-rose-600" />
                      Please complete the required items before creating contract:
                    </div>
                    <ul className="list-disc list-inside space-y-0.5 text-[11px] text-rose-800 font-medium pl-1">
                      {Object.values(createFormErrors).map((msg, i) => (
                        <li key={i}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-100">
                  <button 
                    type="button" 
                    disabled={isSubmittingOrder || isUploadingTradePaper || isUploadingPaymentAdvice}
                    onClick={() => setIsNewOrderOpen(false)}
                    className="px-4 py-2 rounded-full border border-zinc-200 text-xs font-bold text-zinc-600 hover:bg-zinc-100 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    disabled={isSubmittingOrder || isUploadingTradePaper || isUploadingPaymentAdvice}
                    className="min-w-[130px] inline-flex items-center justify-center px-5 py-2 rounded-full bg-zinc-950 text-white text-xs font-bold hover:bg-zinc-800 shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors gap-2"
                  >
                    {isSubmittingOrder ? (
                      <LoadingDots color="bg-white" size="sm" />
                    ) : isUploadingTradePaper || isUploadingPaymentAdvice ? (
                      <>
                        <LoadingDots color="bg-white" size="sm" />
                        <span>Uploading document...</span>
                      </>
                    ) : (
                      "Create Order"
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      {/* MODAL: EDIT SALES ORDER */}
      {isEditOrderOpen && editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop: Click outside to close */}
          <div 
            onClick={() => setIsEditOrderOpen(false)}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm" 
          />

          <div 
            className="relative z-10 bg-white rounded-3xl p-6 max-w-5xl w-full shadow-2xl border border-zinc-200 overflow-y-auto no-scrollbar max-h-[90vh]"
          >
      <EditModalHeader
        title={`Edit Sales Order (${editingOrder.id})`}
        subtitle="Update contract terms, customer details, products, and required order documentation."
        onClose={() => setIsEditOrderOpen(false)}
        onRequestDelete={() => setDeletingOrder(editingOrder)}
        deleteLabel="Delete Sales Order"
      />

      <form onSubmit={handleSaveEditOrder} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
          <div className="md:col-span-4">
            <label className="block text-xs font-bold text-zinc-700 mb-1">Customer / Union Name *</label>
            <select 
              value={editingOrder.customerId}
              onChange={(e) => {
                const cust = customers.find((c) => c.id === e.target.value)
                setEditingOrder({
                  ...editingOrder,
                  customerId: e.target.value,
                  customer: cust ? cust.name : editingOrder.customer,
                })
                if (cust) {
                  setEditingCustPhone(cust.phone || editingCustPhone)
                }
              }}
              className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          {(() => {
            const isWh1Editing = isWH1(editingOrder.warehouse)
            return (
              <>
                {!isWh1Editing && (
                  <div className="md:col-span-3">
                    <label className="block text-xs font-bold text-zinc-700 mb-1">Customer Phone *</label>
                    <div className="relative flex items-center">
                      <Phone className="size-3.5 text-zinc-400 absolute left-3" />
                      <input
                        type="text"
                        required
                        value={editingCustPhone}
                        onChange={(e) => {
                          setEditingCustPhone(e.target.value)
                          setEditFormErrors((prev) => {
                            const next = { ...prev }
                            delete next.phone
                            return next
                          })
                        }}
                        className={`w-full pl-9 pr-3 py-2 rounded-xl text-xs font-bold outline-none transition-colors ${
                          editFormErrors.phone ? "bg-rose-50 border border-rose-400 text-rose-900" : "bg-zinc-50 border border-zinc-200"
                        }`}
                      />
                    </div>
                    {editFormErrors.phone && (
                      <span className="text-[10px] font-bold text-rose-600 mt-1 block">
                        ⚠️ {editFormErrors.phone}
                      </span>
                    )}
                  </div>
                )}

                <div className={isWh1Editing ? "md:col-span-3" : "md:col-span-2"}>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Payment Method *</label>
                  <select
                    value={editingPaymentType}
                    onChange={(e) => setEditingPaymentType(e.target.value as "Cash" | "Credit")}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none cursor-pointer"
                  >
                    <option value="Credit">Credit</option>
                    <option value="Cash">Cash</option>
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Fulfillment Warehouse</label>
                  <select 
                    value={editingOrder.warehouse}
                    onChange={(e) => handleWarehouseChange(e.target.value, true)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none cursor-pointer"
                  >
                    {warehouseOptions.map((warehouse) => (
                      <option key={warehouse.value} value={warehouse.value}>{warehouse.label}</option>
                    ))}
                  </select>
                </div>
              </>
            )
          })()}
        </div>

        <div className="w-full">
          <label className="block text-xs font-bold text-zinc-700 mb-1">Description</label>
          <textarea 
            value={editingOrder.desc}
            onChange={(e) => setEditingOrder({ ...editingOrder, desc: e.target.value })}
            rows={2}
            placeholder="Enter order description..."
            className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-semibold outline-none resize-none" 
          />
        </div>

        {(() => {
          const isWh1Editing = isWH1(editingOrder.warehouse)
          const selectedCust = customers.find(c => c.id === editingOrder.customerId || c.name === editingOrder.customer)
          if (selectedCust) {
            const evaluation = getTradeLicenseStatus(selectedCust, editingOrder.warehouse)
            if (evaluation.status !== "valid" && (!stagedTradePaperUrl || !stagedTradePaperName)) {
              return (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2 mb-3">
                  <AlertTriangle className="size-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-black uppercase tracking-wider block">
                      Warning: {isWh1Editing ? "Bank Permit Missing" : "Trade License Missing or Expired"}
                    </span>
                    <span className="text-[11px] block mt-0.5 leading-normal">
                      {isWh1Editing
                        ? "This customer does not have an attached Bank Permit on file. Please attach a Bank Permit file to update this order."
                        : "This customer's trade license has expired (exceeded 6 months) or is missing. You must upload a new trade license to update this sales order."
                      }
                    </span>
                  </div>
                </div>
              )
            }
          }
          return null
        })()}

        {(() => {
          const isWh1Editing = isWH1(editingOrder.warehouse)
          const docLabel = isWh1Editing ? "Bank Permit" : "Trade License / Business Permit"
          return (
            <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-zinc-900 block">
                    {isWh1Editing ? "Required Bank Permit" : "Required Order Documentation"}
                  </span>
                  <span className="text-[11px] text-zinc-500 font-medium block">
                    {editingPaymentType === "Cash"
                      ? (isWh1Editing 
                          ? "Payment Advice is mandatory when converting/settling a WH1 contract to Cash"
                          : "View attached files or upload missing Trade License and Payment Advice")
                      : (isWh1Editing
                          ? "Bank Permit is attached for this credit commodity order (Payment Advice is hidden)"
                          : "View attached Trade License (Payment Advice is optional for credit sales)")
                    }
                  </span>
                </div>
              </div>

              <div className={`grid gap-3 ${editingPaymentType === "Cash" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}>
                <div className={`p-3 rounded-xl border shadow-sm space-y-1.5 transition-colors ${
                  editFormErrors.tradePaper 
                    ? "bg-rose-50/40 border-rose-400" 
                    : "bg-white border-zinc-200"
                }`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-zinc-800 flex items-center gap-1.5">
                      <FileText className="size-3.5 text-emerald-600" /> {docLabel}
                    </span>
                    {(() => {
                      const selectedCust = customers.find(c => c.id === editingOrder.customerId || c.name === editingOrder.customer)
                      const evaluation = selectedCust ? getTradeLicenseStatus(selectedCust, editingOrder.warehouse) : { status: "missing", daysRemaining: 0, isPermanent: isWh1Editing, docType: isWh1Editing ? "Bank Permit" : "Trade License" }

                      if (isNewlyUploadedTradeLicense && stagedTradePaperName) {
                        return (
                          <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <CheckCircle2 className="size-3 text-emerald-600" /> Valid & Attached (New)
                          </span>
                        )
                      }

                      if (isWh1Editing && (stagedTradePaperName || selectedCust?.tradePaperFileName)) {
                        return (
                          <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <CheckCircle2 className="size-3 text-emerald-600" /> Bank Permit Attached (Permanent)
                          </span>
                        )
                      }

                      if (evaluation.status === "expired" && stagedTradePaperName) {
                        return (
                          <span className="text-[9px] font-black bg-rose-100 text-rose-800 border border-rose-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <AlertTriangle className="size-3 text-rose-600" /> Expired Permit
                          </span>
                        )
                      }

                      if (evaluation.status === "valid" && stagedTradePaperName) {
                        return (
                          <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <CheckCircle2 className="size-3 text-emerald-600" /> Valid ({evaluation.daysRemaining}d left)
                          </span>
                        )
                      }

                      if (!stagedTradePaperName) {
                        return (
                          <span className="text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                            Required
                          </span>
                        )
                      }

                      return (
                        <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                          Pre-attached
                        </span>
                      )
                    })()}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <label className="cursor-pointer px-3 py-1 rounded-lg bg-zinc-900 text-white font-bold text-[11px] hover:bg-zinc-800 flex items-center gap-1 shrink-0">
                      <FileCheck className="size-3" /> Select File
                      <input
                        type="file"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0]
                          if (f) {
                            try {
                              setIsUploadingTradePaper(true)
                              const res = await uploadFile(f, "sales_orders")
                              setStagedTradePaperName(res.originalName)
                              setStagedTradePaperUrl(res.url)
                              setIsNewlyUploadedTradeLicense(true)
                              setEditFormErrors((prev) => {
                                const next = { ...prev }
                                delete next.tradePaper
                                return next
                              })
                            } catch (err: any) {
                              showToast("Upload Error", "warning", err.message || "Failed to upload file")
                            } finally {
                              setIsUploadingTradePaper(false)
                              e.target.value = ""
                            }
                          }
                        }}
                      />
                    </label>
                    <span className="text-[11px] font-mono text-zinc-600 truncate flex-1">{stagedTradePaperName || "No file attached"}</span>
                    {stagedTradePaperUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewUrl(stagedTradePaperUrl)
                          setPreviewName(stagedTradePaperName || docLabel)
                        }}
                        className="px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 border border-emerald-200 rounded-md inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        View Doc <ExternalLink className="size-3" />
                      </button>
                    )}
                  </div>
                  {editFormErrors.tradePaper && (
                    <span className="text-[10px] font-bold text-rose-600 mt-1 block">
                      ⚠️ {editFormErrors.tradePaper}
                    </span>
                  )}
                </div>

                {editingPaymentType === "Cash" && (
                  <div className={`p-3 rounded-xl border shadow-sm space-y-2 transition-colors ${
                    editFormErrors.paymentAdvice 
                      ? "bg-rose-50/40 border-rose-400" 
                      : "bg-white border-zinc-200"
                  }`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-zinc-800 flex items-center gap-1.5">
                        <CheckCircle2 className="size-3.5 text-emerald-600" /> Payment Advice Receipts
                        <span className="text-[10px] font-mono text-zinc-500 font-normal">
                          ({stagedPaymentAdvices.length}/10 max)
                        </span>
                      </span>
                      {stagedPaymentAdvices.length > 0 ? (
                        <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                          {stagedPaymentAdvices.length} Attached
                        </span>
                      ) : (
                        <span className="text-[9px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
                          Required for Cash
                        </span>
                      )}
                    </div>

                    {/* List of uploaded advice documents */}
                    {stagedPaymentAdvices.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {stagedPaymentAdvices.map((doc, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-1.5 bg-zinc-50 border border-zinc-200 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-700 shadow-2xs"
                          >
                            <FileCheck className="size-3 text-blue-600 shrink-0" />
                            <span className="max-w-[140px] truncate font-mono text-[10px]" title={doc.name}>
                              {doc.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewUrl(doc.url)
                                setPreviewName(doc.name || `Payment Advice ${idx + 1}`)
                              }}
                              className="text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 rounded p-0.5 cursor-pointer"
                              title="Preview file"
                            >
                              <Eye className="size-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setStagedPaymentAdvices((prev) => prev.filter((_, i) => i !== idx))
                              }}
                              className="text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded p-0.5 cursor-pointer"
                              title="Remove attachment"
                            >
                              <X className="size-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Add button if < 10 */}
                    {stagedPaymentAdvices.length < 10 && (
                      <div className="pt-1">
                        <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-zinc-900 text-white font-bold text-[11px] hover:bg-zinc-800 inline-flex items-center gap-1.5 shrink-0 transition-colors">
                          <Plus className="size-3" />
                          <span>{isUploadingPaymentAdvice ? "Uploading..." : stagedPaymentAdvices.length === 0 ? "Attach Payment Advice (up to 10)" : "Add More Slips"}</span>
                          <input
                            type="file"
                            multiple
                            accept="image/*,.pdf"
                            disabled={isUploadingPaymentAdvice}
                            className="hidden"
                            onChange={async (e) => {
                              const files = Array.from(e.target.files || [])
                              if (files.length === 0) return
                              if (stagedPaymentAdvices.length + files.length > 10) {
                                showToast("Limit Exceeded", "warning", "Maximum 10 Payment Advice files allowed.")
                                e.target.value = ""
                                return
                              }
                              try {
                                setIsUploadingPaymentAdvice(true)
                                const uploaded: Array<{ name: string; url: string; size?: number }> = []
                                for (const file of files) {
                                  const res = await uploadFile(file, "sales_orders")
                                  if (res.url.startsWith("data:")) {
                                    throw new Error("Base64 upload rejected. File must be hosted.")
                                  }
                                  uploaded.push({
                                    name: res.originalName,
                                    url: res.url,
                                    size: res.size,
                                  })
                                }
                                setStagedPaymentAdvices((prev) => [...prev, ...uploaded])
                                setEditFormErrors((prev) => {
                                  const next = { ...prev }
                                  delete next.paymentAdvice
                                  return next
                                })
                              } catch (err: any) {
                                showToast("Upload Error", "warning", err.message || "Failed to upload file")
                              } finally {
                                setIsUploadingPaymentAdvice(false)
                                e.target.value = ""
                              }
                            }}
                          />
                        </label>
                      </div>
                    )}

                    {editFormErrors.paymentAdvice && (
                      <span className="text-[10px] font-bold text-rose-600 mt-1 block">
                        ⚠️ {editFormErrors.paymentAdvice}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {(() => {
          const isWh1Editing = isWH1(editingOrder.warehouse)
          return (
            <div className="pt-2">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <label className="block text-xs font-black uppercase text-zinc-900 tracking-wide">
                    Contract Line Items ({isWh1Editing ? "Commodities in Quintals / Tons" : "Products & Quantities"})
                  </label>
                  {editFormErrors.items && (
                    <span className="text-[10px] font-bold text-rose-600 block mt-0.5">
                      ⚠️ {editFormErrors.items}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    handleAddOrderItemRow(true)
                    setEditFormErrors((prev) => {
                      const next = { ...prev }
                      delete next.items
                      return next
                    })
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 transition-colors"
                >
                  <Plus className="size-3" /> Add Item Row
                </button>
              </div>

              <div className={`border rounded-2xl overflow-x-auto text-xs transition-colors ${
                editFormErrors.items ? "border-rose-400 bg-rose-50/10" : "border-zinc-200"
              }`}>
                <table className="w-full text-left table-fixed">
                  <thead className="bg-zinc-100 text-zinc-600 font-bold uppercase text-[9px]">
                    <tr>
                      <th className="px-2 py-2 w-[15%]">Warehouse</th>
                      <th className="px-2 py-2 w-[24%]">Product Item</th>
                      <th className="px-2 py-2 w-[19%]">Batch / Lot</th>
                      <th className="px-2 py-2 w-[11%] text-center">Qty</th>
                      <th className="px-2 py-2 w-[13%] text-center">Unit</th>
                      <th className="px-2 py-2 w-[14%] text-right">Unit Price</th>
                      <th className="px-2 py-2 w-[4%] text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {editingOrderItems.map((item, index) => {
                      const itemWh = item.warehouse || editingOrder.warehouse || permittedWarehouses[0]?.code || "WH1"
                      const isWh1Item = isWH1(itemWh)
                      const availableUnits = isWh1Item ? COMMODITY_UNITS : CONTAINER_UNITS
                      const scopedProducts = getProductsForWarehouse(itemWh)
                      const p = products.find((prod) => prod.id === item.productId)
                      const avail = p ? (itemWh && itemWh !== "ALL" ? (p.stockBreakdown?.find((sb) => matchesWarehouse(sb.warehouse, itemWh))?.qty ?? p.quantity) : p.quantity) : 0
                      const isOver = item.qty > avail
                      const whInfo = warehouses.find((w) => w.code === itemWh || w.id === itemWh)
                      const whDisplay = whInfo ? `${whInfo.code} (${whInfo.name})` : itemWh
                      const prodBatches = p?.batches && p.batches.length > 0
                        ? p.batches
                        : (p?.batch ? [{ batchNo: p.batch, qty: avail, expiry: p.expiry, status: "Released" as const }] : [])
                      const currentBatchNo = item.batch_no || item.batch || ""
                      const selectedBatch = prodBatches.find((b) => b.batchNo === currentBatchNo) || (prodBatches.length > 0 ? prodBatches[0] : null)
                      const selectedBatchQty = selectedBatch?.qty !== undefined ? selectedBatch.qty : avail

                      return (
                        <tr key={index}>
                          <td className="p-2 align-top">
                            <div className="px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-xs font-bold text-zinc-800 flex items-center justify-between truncate" title={whDisplay}>
                              <span className="font-mono text-[11px] font-black text-emerald-700">{whInfo?.code || itemWh}</span>
                              {whInfo?.name && <span className="text-[10px] text-zinc-500 font-medium truncate max-w-[50px]">{whInfo.name}</span>}
                            </div>
                          </td>
                          <td className="p-2 align-top">
                            <select
                              value={item.productId}
                              onChange={(e) => handleOrderItemChange(index, "productId", e.target.value, true)}
                              className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-bold focus:border-emerald-600 focus:outline-none truncate"
                            >
                              <option value="">Select item</option>
                              {scopedProducts.map((prod) => (
                                <option key={prod.id} value={prod.id}>{prod.name}</option>
                              ))}
                            </select>
                            <div className="mt-1 flex flex-col gap-0.5 text-[10px]">
                              <span className="text-zinc-500 font-bold truncate">Store Avail: <span className="font-mono font-black text-zinc-900">{avail}{isWh1Item ? ` ${item.unit}` : ""}</span></span>
                              {isOver && (
                                <span className="flex items-center gap-1 font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md mt-0.5 text-[9.5px]">
                                  <AlertTriangle className="size-2.5 text-amber-600 shrink-0" />
                                  <span className="truncate">Short ({item.qty}&gt;{avail})</span>
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-2 align-top">
                            {isWh1Item && prodBatches.length === 0 ? (
                              <div className="px-2 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-xs font-medium text-zinc-500 italic text-center">
                                N/A (Bulk)
                              </div>
                            ) : (
                              <div className="min-w-0">
                                <select
                                  value={currentBatchNo}
                                  onChange={(e) => handleOrderItemChange(index, "batch_no", e.target.value, true)}
                                  className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-bold font-mono focus:border-emerald-600 focus:outline-none cursor-pointer truncate"
                                >
                                  <option value="">Select batch</option>
                                  {prodBatches.map((b) => (
                                    <option key={b.id || b.batchNo} value={b.batchNo}>
                                      {b.batchNo} {b.qty !== undefined ? `(${b.qty})` : ""} {b.expiry ? `· ${b.expiry}` : ""}
                                    </option>
                                  ))}
                                  {currentBatchNo && !prodBatches.some((b) => b.batchNo === currentBatchNo) && (
                                    <option value={currentBatchNo}>{currentBatchNo}</option>
                                  )}
                                </select>
                                {selectedBatch && (
                                  <div className="mt-1 flex items-center gap-1 text-[9.5px] font-mono text-zinc-500 font-semibold truncate">
                                    <span>Avail: <strong className="text-zinc-800">{selectedBatchQty}</strong></span>
                                    {selectedBatch.expiry && (
                                      <span className="truncate">• Exp: <strong className="text-zinc-800">{selectedBatch.expiry}</strong></span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="p-2 align-top">
                            <input
                              type="number"
                              min="1"
                              value={item.qty === 0 ? "" : item.qty}
                              onChange={(e) => handleOrderItemChange(index, "qty", e.target.value, true)}
                              className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-mono font-bold text-center"
                            />
                          </td>
                          <td className="p-2 align-top">
                            <select
                              value={item.unit}
                              onChange={(e) => handleOrderItemChange(index, "unit", e.target.value, true)}
                              className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-bold text-center truncate"
                            >
                              {availableUnits.map((unit) => (
                                <option key={unit} value={unit}>{unit}</option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2 align-top text-right">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.unitPrice === 0 ? "" : item.unitPrice}
                              onChange={(e) => handleOrderItemChange(index, "unitPrice", e.target.value, true)}
                              className="w-full px-2 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-mono font-bold text-right"
                            />
                          </td>
                          <td className="p-2 text-center align-top pt-2.5">
                            {editingOrderItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveOrderItemRow(index, true)}
                                className="p-1 text-zinc-400 hover:text-rose-600 transition-colors cursor-pointer"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        })()}

        <div className="mt-3 p-3 bg-zinc-50 rounded-2xl border border-zinc-200/80 font-mono text-xs flex justify-between items-center">
          <span className="text-zinc-500 font-sans font-bold">Total Contract Amount:</span>
          <span className="font-black text-sm text-emerald-800">
            ETB {editingOrderItems.reduce((sum, i) => sum + i.total, 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
          </span>
        </div>

        {Object.keys(editFormErrors).length > 0 && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold space-y-1.5 animate-in fade-in-50">
            <div className="flex items-center gap-1.5 font-black text-rose-700 uppercase tracking-wider text-[11px]">
              <AlertCircle className="size-4 shrink-0 text-rose-600" />
              Please complete the required items before saving changes:
            </div>
            <ul className="list-disc list-inside space-y-0.5 text-[11px] text-rose-800 font-medium pl-1">
              {Object.values(editFormErrors).map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-100">
          <button 
            type="button" 
            disabled={isSavingEditOrder || isUploadingTradePaper || isUploadingPaymentAdvice}
            onClick={() => setIsEditOrderOpen(false)}
            className="px-4 py-2 rounded-full border border-zinc-200 text-xs font-bold text-zinc-600 hover:bg-zinc-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button 
            type="submit" 
            disabled={isSavingEditOrder || isUploadingTradePaper || isUploadingPaymentAdvice}
            className="min-w-[150px] inline-flex items-center justify-center px-5 py-2 rounded-full bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors gap-2"
          >
            {isSavingEditOrder ? (
              <LoadingDots color="bg-white" size="sm" />
            ) : isUploadingTradePaper || isUploadingPaymentAdvice ? (
              <>
                <LoadingDots color="bg-white" size="sm" />
                <span>Uploading document...</span>
              </>
            ) : (
              "Save Order Changes"
            )}
          </button>
        </div>
              </form>
            </div>
          </div>
        )}

      {/* MODAL: NEW QUOTATION */}
      {isNewQuotationOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div 
            className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl border border-zinc-200 overflow-y-auto no-scrollbar max-h-[90vh]"
          >
              <h2 className="text-xl font-black text-zinc-950 mb-1">Draft Pro-Forma Quotation</h2>
              <p className="text-xs font-semibold text-zinc-500 mb-5">Generates an ERPNext-aligned pro-forma quotation.</p>

              <form onSubmit={handleCreateQuotation} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Target Customer</label>
                  <select 
                    value={quoteCustomerId}
                    onChange={(e) => setQuoteCustomerId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                  >
                    <option value="">Select customer</option>
                    {customers.map(c => (
                      <option key={c.id} value={c.id}>{c.name} ({c.category})</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-700 mb-1">Warehouse</label>
                    <select 
                      value={quoteWarehouse}
                      onChange={(e) => setQuoteWarehouse(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                    >
                      <option value="">Select warehouse</option>
                      {warehouseOptions.map((warehouse) => (
                        <option key={warehouse.value} value={warehouse.value}>{warehouse.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-700 mb-1">Validity (Days)</label>
                    <input 
                      type="number"
                      value={quoteValidDays}
                      onChange={(e) => setQuoteValidDays(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Quotation Notes</label>
                  <textarea 
                    value={quoteDesc}
                    onChange={(e) => setQuoteDesc(e.target.value)}
                    rows={2}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-semibold outline-none resize-none" 
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-3">
                  <button 
                    type="button" 
                    disabled={isSubmittingQuotation}
                    onClick={() => setIsNewQuotationOpen(false)}
                    className="px-4 py-2 rounded-full border border-zinc-200 text-xs font-bold text-zinc-600 hover:bg-zinc-100 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    disabled={isSubmittingQuotation}
                    className="min-w-[140px] inline-flex items-center justify-center px-5 py-2 rounded-full bg-zinc-950 text-white text-xs font-bold hover:bg-zinc-800 shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {isSubmittingQuotation ? <LoadingDots color="bg-white" size="sm" /> : "Generate Quotation"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}



      {/* REUSABLE DELETE CONFIRMATION MODAL */}
      <RecordDeleteModal
        isOpen={!!deletingOrder}
        title="Delete Sales Order Contract?"
        recordId={deletingOrder?.id}
        recordName={deletingOrder ? `${deletingOrder.customer} — ETB ${Number(deletingOrder.amount || 0).toLocaleString()}` : ""}
        resourceType="sales_orders"
        warehouseId={deletingOrder?.warehouse}
        description="This will permanently delete this Sales Order contract from system registry."
        isDeleting={isDeletingOrder}
        onClose={() => {
          if (isDeletingOrder) return
          setDeletingOrder(null)
        }}
        onRequestSubmitted={() => {
          setDeletingOrder(null)
          setIsEditOrderOpen(false)
          setEditingOrder(null)
        }}
        onConfirmDelete={async () => {
          if (!deletingOrder) return
          setIsDeletingOrder(true)
          try {
            await erp.deleteSalesOrder(deletingOrder.id)
            showToast("Order Deleted", "info", `Sales Order ${deletingOrder.id} removed successfully.`)
            setDeletingOrder(null)
            setIsEditOrderOpen(false)
            setEditingOrder(null)
          } catch (err: any) {
            showToast("Deletion Blocked", "warning", err.message || "Failed to delete Sales Order contract.")
          } finally {
            setIsDeletingOrder(false)
          }
        }}
      />

      {/* DOCUMENT PREVIEW MODAL */}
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
