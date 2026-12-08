import { API_BASE, getAuthHeaders } from "./apiPersistence"
import { erpStore } from "./erpStore"
import { financeStore } from "./financeStore"

export interface ShipmentDocAttachment {
  id: string
  record_id: string
  record_type: "purchase_order" | "sales_order" | "sales_issue" | "invoice" | "customer" | "processing_service"
  document_type: string
  file_name: string
  file_size: number
  file_url: string
  uploaded_at: string
  uploaded_by: string
}

export interface DocumentInfo {
  id?: string
  name: string
  url: string
  uploadedAt?: string
  uploadedBy?: string
  fileSize?: number
}

/**
 * DEPRECATED: Files must be uploaded directly to cloud storage (Cloudinary)
 * and persisted as clean URLs. In-memory Base64 data URLs are strictly banned.
 */
export function readFileAsDataUrl(_file: File): Promise<{ fileName: string; fileUrl: string; fileSize: number }> {
  throw new Error("Base64 data URLs are strictly prohibited. Files must be uploaded to cloud storage.")
}

/**
 * Fetches all shipment documents from backend REST API.
 */
export async function fetchAllShipmentDocs(): Promise<ShipmentDocAttachment[]> {
  try {
    const res = await fetch(`${API_BASE}/api/shipment-documents`, {
      headers: { ...getAuthHeaders() },
    })
    if (res.ok) {
      const data = await res.json()
      if (Array.isArray(data)) return data
    }
  } catch (err) {
    console.warn("fetchAllShipmentDocs error:", err)
  }
  return []
}

/**
 * Fetches shipment documents for a specific record ID.
 */
export async function fetchDocumentsForRecord(recordId: string, recordType?: string): Promise<ShipmentDocAttachment[]> {
  if (!recordId) return []
  try {
    const url = new URL(`${API_BASE}/api/shipment-documents`, window.location.origin)
    url.searchParams.set("record_id", recordId)
    if (recordType) {
      url.searchParams.set("record_type", recordType)
    }
    const res = await fetch(url.toString(), {
      headers: { ...getAuthHeaders() },
    })
    if (res.ok) {
      const data = await res.json()
      if (Array.isArray(data)) return data
    }
  } catch (err) {
    console.warn("fetchDocumentsForRecord error:", err)
  }
  return []
}

/**
 * Uploads/saves a shipment document payload to the backend REST API via JSON.
 */
export async function uploadShipmentDoc(doc: Partial<ShipmentDocAttachment>): Promise<ShipmentDocAttachment> {
  const payload: Partial<ShipmentDocAttachment> = {
    ...doc,
    file_size: doc.file_size || 102400,
    uploaded_at: doc.uploaded_at || new Date().toISOString(),
    uploaded_by: doc.uploaded_by || "System User",
  }

  if (payload.file_url && typeof payload.file_url === "string" && payload.file_url.startsWith("data:")) {
    throw new Error("Base64 data URLs are strictly prohibited. Files must be uploaded to storage.")
  }

  const res = await fetch(`${API_BASE}/api/shipment-documents`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    throw new Error(`Failed to upload shipment document (${res.status})`)
  }
  return res.json()
}

/**
 * Deletes a shipment document by ID.
 */
export async function deleteShipmentDoc(id: string): Promise<void> {
  if (!id) return
  try {
    await fetch(`${API_BASE}/api/shipment-documents/${id}`, {
      method: "DELETE",
      headers: { ...getAuthHeaders() },
    })
  } catch (err) {
    console.warn("deleteShipmentDoc warning:", err)
  }
}

/**
 * Resolves both Trade License and Payment Advice across any linked identifiers.
 * Cascades across Sales Order, Sales Issue, Invoice, and Customer Registry profile.
 */
export async function fetchTradeAndAdviceDocs(params: {
  customerId?: string
  customerName?: string
  salesOrderId?: string
  salesIssueId?: string
  invoiceId?: string
  fsNo?: string
  purchaseOrderId?: string
  voucherNo?: string
}): Promise<{
  tradeLicense: DocumentInfo | null
  paymentAdvice: DocumentInfo | null
  paymentAdvices: DocumentInfo[]
  whtReceipts: DocumentInfo[]
  allDocs: ShipmentDocAttachment[]
}> {
  const { customerId, customerName, salesOrderId, salesIssueId, invoiceId, fsNo, purchaseOrderId, voucherNo } = params

  const searchIds = [salesOrderId, salesIssueId, invoiceId, fsNo, customerId, purchaseOrderId, voucherNo].filter(Boolean) as string[]
  let attachedDocs: ShipmentDocAttachment[] = []
  const seenUrls = new Set<string>()

  if (searchIds.length > 0) {
    try {
      const allDocs = await fetchAllShipmentDocs()
      const rawFiltered = allDocs.filter((d) => searchIds.includes(d.record_id))
      const uniqueDocs: ShipmentDocAttachment[] = []
      for (const doc of rawFiltered) {
        const key = (doc.file_url || `${doc.file_name}-${doc.record_id}`).trim()
        if (!seenUrls.has(key)) {
          seenUrls.add(key)
          uniqueDocs.push(doc)
        }
      }
      attachedDocs = uniqueDocs
    } catch {
      attachedDocs = []
    }

    // Seamlessly aggregate any payment advice attached to recorded payments in financeStore
    try {
      const payments = financeStore.getPayments()
      const matchingPayments = payments.filter((p) => {
        const matchInv = invoiceId && p.linked_invoice_id && (p.linked_invoice_id === invoiceId || p.linked_invoice_id === `INV-SI-${invoiceId}` || p.linked_invoice_id.includes(invoiceId))
        const matchSi = salesIssueId && (p.sales_issue_id === salesIssueId || p.linked_invoice_id === `INV-SI-${salesIssueId}` || p.reference?.includes(salesIssueId))
        const matchSo = salesOrderId && (p.sales_order_id === salesOrderId || p.reference?.includes(salesOrderId))
        const matchPo = purchaseOrderId && (p.purchase_order_id === purchaseOrderId || p.reference?.includes(purchaseOrderId))
        const matchVoucher = voucherNo && p.reference?.includes(voucherNo)
        const matchFs = fsNo && p.reference?.includes(fsNo)
        return Boolean((matchInv || matchSi || matchSo || matchPo || matchVoucher || matchFs) && p.payment_advice_url)
      })

      matchingPayments.forEach((p) => {
        if (p.payment_advice_url) {
          const key = (p.payment_advice_url || p.id).trim()
          if (!seenUrls.has(key)) {
            seenUrls.add(key)
            attachedDocs.push({
              id: p.id,
              record_id: invoiceId || salesIssueId || purchaseOrderId || salesOrderId || p.id,
              record_type: purchaseOrderId ? "purchase_order" : "invoice",
              document_type: "Payment Advice",
              file_name: p.payment_advice_filename || "Payment Slip",
              file_url: p.payment_advice_url,
              file_size: 102400,
              uploaded_at: p.date,
              uploaded_by: "Cashier / Finance Officer",
            })
          }
        }
      })
    } catch (err) {
      console.warn("Notice: payment slip resolution:", err)
    }

    // Seamlessly aggregate attachments directly from Purchase Orders
    if (purchaseOrderId || voucherNo || invoiceId?.startsWith("INV-PO-") || invoiceId?.startsWith("INV-VOUCHER-")) {
      try {
        const pos = erpStore.getPurchaseOrders()
        const matchedPo = pos.find((p) =>
          (purchaseOrderId && p.id === purchaseOrderId) ||
          (voucherNo && (p.voucherNo === voucherNo || p.poNumber === voucherNo)) ||
          (invoiceId && (p.id === invoiceId || `INV-${p.voucherNo}` === invoiceId || `INV-PO-${p.id}` === invoiceId))
        )

        if (matchedPo) {
          // A. PO payment advice attachment(s)
          const poAdvices: Array<{ id?: string; name: string; url: string; size?: number; uploadedAt?: string }> = []
          if (Array.isArray(matchedPo.paymentAdviceAttachments)) {
            poAdvices.push(...matchedPo.paymentAdviceAttachments)
          } else if (matchedPo.paymentAdviceAttachment?.url) {
            poAdvices.push(matchedPo.paymentAdviceAttachment)
          }
          for (let pIdx = 0; pIdx < poAdvices.length; pIdx++) {
            const poAdv = poAdvices[pIdx]
            if (poAdv?.url) {
              const key = poAdv.url.trim()
              if (!seenUrls.has(key)) {
                seenUrls.add(key)
                attachedDocs.push({
                  id: poAdv.id || `po-adv-${matchedPo.id}-${pIdx + 1}`,
                  record_id: matchedPo.id,
                  record_type: "purchase_order",
                  document_type: "Payment Advice",
                  file_name: poAdv.name || "Payment Advice Slip",
                  file_url: poAdv.url,
                  file_size: poAdv.size || 102400,
                  uploaded_at: poAdv.uploadedAt || matchedPo.date || new Date().toISOString(),
                  uploaded_by: "Procurement Officer",
                })
              }
            }
          }

          // B. PO general / vendor invoice attachments
          if (Array.isArray(matchedPo.attachments)) {
            matchedPo.attachments.forEach((att: any, idx: number) => {
              const url = typeof att === "string" ? att : att?.url
              const name = typeof att === "string" ? `Vendor Invoice ${idx + 1}` : att?.name || `Vendor Invoice ${idx + 1}`
              if (url) {
                const key = url.trim()
                if (!seenUrls.has(key)) {
                  seenUrls.add(key)
                  attachedDocs.push({
                    id: (typeof att === "object" && att?.id) ? att.id : `po-att-${matchedPo.id}-${idx + 1}`,
                    record_id: matchedPo.id,
                    record_type: "purchase_order",
                    document_type: "Vendor Invoice",
                    file_name: name,
                    file_url: url,
                    file_size: (typeof att === "object" && att?.size) ? att.size : 102400,
                    uploaded_at: (typeof att === "object" && att?.uploadedAt) ? att.uploadedAt : matchedPo.date || new Date().toISOString(),
                    uploaded_by: "Procurement Officer",
                  })
                }
              }
            })
          }

          // C. PO installment payments slips
          if (Array.isArray(matchedPo.installmentPayments)) {
            matchedPo.installmentPayments.forEach((inst, idx) => {
              if (inst.paymentAdviceUrl) {
                const key = inst.paymentAdviceUrl.trim()
                if (!seenUrls.has(key)) {
                  seenUrls.add(key)
                  attachedDocs.push({
                    id: inst.id || `po-inst-${matchedPo.id}-${idx + 1}`,
                    record_id: matchedPo.id,
                    record_type: "purchase_order",
                    document_type: "Payment Advice",
                    file_name: inst.paymentAdviceFilename || `Installment Slip #${idx + 1}`,
                    file_url: inst.paymentAdviceUrl,
                    file_size: 102400,
                    uploaded_at: inst.date || matchedPo.date || new Date().toISOString(),
                    uploaded_by: "Procurement Officer",
                  })
                }
              }
            })
          }
        }
      } catch (poErr) {
        console.warn("Notice: PO attachment resolution:", poErr)
      }
    }
  }

  const isWhtDoc = (d: ShipmentDocAttachment) => {
    const dt = (d.document_type || "").toLowerCase()
    const fn = (d.file_name || "").toLowerCase()
    return dt === "wht receipt" || dt.includes("withholding") || dt.includes("wht") || fn.includes("wht_receipt")
  }

  // 1. Resolve Payment Advice (Order/Issue/Invoice specific, excluding WHT Receipts)
  const adviceDocs = attachedDocs.filter(
    (d) =>
      !isWhtDoc(d) &&
      (d.document_type === "Payment Advice" ||
        d.document_type?.toLowerCase().includes("advice") ||
        d.file_name?.toLowerCase().includes("advice"))
  )
  const paymentAdvices: DocumentInfo[] = adviceDocs.map((d) => ({
    id: d.id,
    name: d.file_name,
    url: d.file_url,
    uploadedAt: d.uploaded_at,
    uploadedBy: d.uploaded_by,
    fileSize: d.file_size,
  }))
  const paymentAdvice: DocumentInfo | null = paymentAdvices[0] || null

  // 1b. Resolve Withholding Tax (WHT) Receipts
  const whtDocs = attachedDocs.filter(isWhtDoc)
  const whtReceipts: DocumentInfo[] = whtDocs.map((d) => ({
    id: d.id,
    name: d.file_name,
    url: d.file_url,
    uploadedAt: d.uploaded_at,
    uploadedBy: d.uploaded_by,
    fileSize: d.file_size,
  }))

  // 2. Resolve Trade License / Bank Permit (Order/Issue specific or from Customer Registry)
  let tradeLicense: DocumentInfo | null = null
  const tradeDoc = attachedDocs.find(
    (d) =>
      d.document_type === "Bank Permit" ||
      d.document_type === "Trade License" ||
      d.document_type === "Trade Paper" ||
      d.document_type?.toLowerCase().includes("permit") ||
      d.file_name?.toLowerCase().includes("permit") ||
      d.file_name?.toLowerCase().includes("license")
  )

  if (tradeDoc && tradeDoc.file_url) {
    tradeLicense = {
      id: tradeDoc.id,
      name: tradeDoc.file_name,
      url: tradeDoc.file_url,
      uploadedAt: tradeDoc.uploaded_at,
      uploadedBy: tradeDoc.uploaded_by,
      fileSize: tradeDoc.file_size,
    }
  } else {
    // Fallback to customer profile in ERP store
    const customers = erpStore.getCustomers()
    const matchedCust = customers.find(
      (c) =>
        (customerId && c.id === customerId) ||
        (customerName && (c.name?.toLowerCase() === customerName.toLowerCase() || c.id === customerName))
    )

    if (matchedCust?.tradePaperUrl) {
      tradeLicense = {
        name: matchedCust.tradePaperFileName || "Permit Document.pdf",
        url: matchedCust.tradePaperUrl,
        uploadedAt: matchedCust.tradePaperUploadedAt || new Date().toISOString(),
        uploadedBy: matchedCust.name,
      }
    }
  }

  return {
    tradeLicense,
    paymentAdvice,
    paymentAdvices,
    whtReceipts,
    allDocs: attachedDocs,
  }
}

/**
 * Persists a Trade License / Bank Permit across all linked records AND updates the customer registry profile in erpStore.
 */
export async function saveTradeLicense(params: {
  customerId?: string
  customerName?: string
  salesOrderId?: string
  salesIssueId?: string
  fileName: string
  fileUrl: string
  fileSize?: number
  uploadedBy?: string
  documentType?: string
}): Promise<void> {
  const { customerId, customerName, salesOrderId, salesIssueId, fileName, fileUrl, fileSize, uploadedBy, documentType } = params
  if (!fileName || !fileUrl || fileUrl.startsWith("data:") || fileUrl.startsWith("blob:")) return

  const now = new Date().toISOString()
  const user = uploadedBy || "Sales Officer"
  const docType = documentType || "Trade License"

  // 1. Sync to Customer Registry in erpStore
  const customers = erpStore.getCustomers()
  const matchedCust = customers.find(
    (c) =>
      (customerId && c.id === customerId) ||
      (customerName && (c.name?.toLowerCase() === customerName.toLowerCase() || c.id === customerName))
  )
  if (matchedCust) {
    try {
      erpStore.updateCustomer(matchedCust.id, {
        tradePaperFileName: fileName,
        tradePaperUrl: fileUrl,
        tradePaperUploadedAt: now,
      })
    } catch (err) {
      console.warn("Failed updating customer registry trade license:", err)
    }
  }

  // 2. Persist single canonical record to backend shipment_documents table
  const primaryId = salesIssueId || salesOrderId || customerId
  const primaryType: ShipmentDocAttachment["record_type"] = salesIssueId
    ? "sales_issue"
    : salesOrderId
      ? "sales_order"
      : "customer"

  if (primaryId) {
    try {
      await uploadShipmentDoc({
        record_id: primaryId,
        record_type: primaryType,
        document_type: docType,
        file_name: fileName,
        file_url: fileUrl,
        file_size: fileSize || 102400,
        uploaded_at: now,
        uploaded_by: user,
      })
    } catch (err) {
      console.warn(`Failed saving ${docType} for ${primaryId}:`, err)
    }
  }
}

/**
 * Persists a Payment Advice across Sales Order, Sales Issue, and Finance Invoice records.
 */
export async function savePaymentAdvice(params: {
  salesOrderId?: string
  salesIssueId?: string
  invoiceId?: string
  purchaseOrderId?: string
  fsNo?: string
  fileName: string
  fileUrl: string
  fileSize?: number
  uploadedBy?: string
}): Promise<void> {
  const { salesOrderId, salesIssueId, invoiceId, purchaseOrderId, fsNo, fileName, fileUrl, fileSize, uploadedBy } = params
  if (!fileName || !fileUrl || fileUrl.startsWith("data:") || fileUrl.startsWith("blob:")) return

  const now = new Date().toISOString()
  const user = uploadedBy || "Finance / Sales Officer"

  const primaryId = salesIssueId || invoiceId || salesOrderId || purchaseOrderId || fsNo
  const primaryType: ShipmentDocAttachment["record_type"] = salesIssueId
    ? "sales_issue"
    : invoiceId
      ? "invoice"
      : purchaseOrderId
        ? "purchase_order"
        : "sales_order"

  if (primaryId) {
    try {
      await uploadShipmentDoc({
        record_id: primaryId,
        record_type: primaryType,
        document_type: "Payment Advice",
        file_name: fileName,
        file_url: fileUrl,
        file_size: fileSize || 102400,
        uploaded_at: now,
        uploaded_by: user,
      })
    } catch (err) {
      console.warn(`Failed saving Payment Advice for ${primaryId}:`, err)
    }
  }
}

/**
 * Persists multiple Payment Advice slips across records (up to 10).
 */
export async function savePaymentAdvices(params: {
  salesOrderId?: string
  salesIssueId?: string
  invoiceId?: string
  purchaseOrderId?: string
  fsNo?: string
  advices: Array<{ fileName: string; fileUrl: string; fileSize?: number }>
  uploadedBy?: string
}): Promise<void> {
  const { salesOrderId, salesIssueId, invoiceId, purchaseOrderId, fsNo, advices, uploadedBy } = params
  if (!Array.isArray(advices) || advices.length === 0) return

  for (const item of advices) {
    if (item.fileUrl && item.fileName) {
      await savePaymentAdvice({
        salesOrderId,
        salesIssueId,
        invoiceId,
        purchaseOrderId,
        fsNo,
        fileName: item.fileName,
        fileUrl: item.fileUrl,
        fileSize: item.fileSize,
        uploadedBy,
      })
    }
  }
}

/**
 * Persists Withholding Tax (WHT) Receipt attachments separately from Payment Advice.
 */
export async function saveWhtReceipts(params: {
  salesOrderId?: string
  salesIssueId?: string
  invoiceId?: string
  fsNo?: string
  receipts: Array<{ fileName: string; fileUrl: string; fileSize?: number }>
  uploadedBy?: string
}): Promise<void> {
  const { salesOrderId, salesIssueId, invoiceId, fsNo, receipts, uploadedBy } = params
  if (!Array.isArray(receipts) || receipts.length === 0) return

  const primaryId = salesIssueId || invoiceId || salesOrderId || fsNo
  if (!primaryId) return

  const primaryType: ShipmentDocAttachment["record_type"] = salesIssueId
    ? "sales_issue"
    : invoiceId
      ? "invoice"
      : "sales_order"

  const now = new Date().toISOString()
  const user = uploadedBy || "Sales Officer"

  for (const item of receipts) {
    if (!item.fileUrl || !item.fileName) continue
    if (item.fileUrl.startsWith("data:") || item.fileUrl.startsWith("blob:")) continue
    try {
      await uploadShipmentDoc({
        record_id: primaryId,
        record_type: primaryType,
        document_type: "WHT Receipt",
        file_name: item.fileName,
        file_url: item.fileUrl,
        file_size: item.fileSize || 102400,
        uploaded_at: now,
        uploaded_by: user,
      })
    } catch (err) {
      console.warn(`Failed saving WHT Receipt for ${primaryId}:`, err)
    }
  }
}

/**
 * Persists a supporting document for a Purchase Order to shipment_documents.
 */
export async function savePurchaseOrderDocument(params: {
  purchaseOrderId: string
  fileName: string
  fileUrl: string
  fileSize?: number
  documentType?: string
  uploadedBy?: string
}): Promise<void> {
  const { purchaseOrderId, fileName, fileUrl, fileSize, documentType = "Supporting Document", uploadedBy } = params
  if (!purchaseOrderId || !fileName || !fileUrl || fileUrl.startsWith("data:") || fileUrl.startsWith("blob:")) return

  try {
    await uploadShipmentDoc({
      record_id: purchaseOrderId,
      record_type: "purchase_order",
      document_type: documentType,
      file_name: fileName,
      file_url: fileUrl,
      file_size: fileSize || 102400,
      uploaded_at: new Date().toISOString(),
      uploaded_by: uploadedBy || "Purchasing Officer",
    })
  } catch (err) {
    console.warn(`Failed saving Purchase Order document for ${purchaseOrderId}:`, err)
  }
}

/**
 * Persists a Toll Processing Service contract to shipment_documents.
 */
export async function saveProcessingContractDocument(params: {
  orderId: string
  fileName: string
  fileUrl: string
  fileSize?: number
  uploadedBy?: string
}): Promise<void> {
  const { orderId, fileName, fileUrl, fileSize, uploadedBy } = params
  if (!orderId || !fileName || !fileUrl || fileUrl.startsWith("data:") || fileUrl.startsWith("blob:")) return

  try {
    await uploadShipmentDoc({
      record_id: orderId,
      record_type: "processing_service",
      document_type: "Processing Contract",
      file_name: fileName,
      file_url: fileUrl,
      file_size: fileSize || 102400,
      uploaded_at: new Date().toISOString(),
      uploaded_by: uploadedBy || "Processing Officer",
    })
  } catch (err) {
    console.warn(`Failed saving Processing Contract for ${orderId}:`, err)
  }
}

