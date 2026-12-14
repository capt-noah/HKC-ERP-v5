import { useState, useEffect } from "react"
import { Save } from "lucide-react"
import type { HkcDocAttachment, HkcDocRecord } from "@/lib/erpStore"
import HkcDocAttachmentPanel from "./HkcDocAttachmentPanel"
import { LoadingDots } from "@/components/ui/LoadingDots"
import { updateHkcDocRecord, deleteHkcDocRecord } from "@/lib/hkcDocsApi"
import { useFeedback } from "@/context/FeedbackContext"
import { EditModalHeader } from "@/components/EditModalHeader"

import { uploadFile } from "@/lib/fileUpload"

interface HkcDocEditModalProps {
  record: HkcDocRecord | null
  onClose: () => void
  onSaveSuccess: (record: HkcDocRecord) => void
  onDeleteSuccess: (id: string) => void
}

export default function HkcDocEditModal({
  record,
  onClose,
  onSaveSuccess,
  onDeleteSuccess,
}: HkcDocEditModalProps) {
  const { showToast, confirm } = useFeedback()
  const [shipmentId, setShipmentId] = useState("")
  const [billNumber, setBillNumber] = useState("")
  const [itemsDescription, setItemsDescription] = useState("")
  const [type, setType] = useState<"Import" | "Export">("Import")
  const [date, setDate] = useState("")
  const [attachments, setAttachments] = useState<HkcDocAttachment[]>([])
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isUploadingAttachments, setIsUploadingAttachments] = useState(false)

  useEffect(() => {
    if (record) {
      setShipmentId(record.shipmentId || "")
      setBillNumber(record.billNumber || "")
      setItemsDescription(record.itemsDescription || "")
      setType(record.type || "Import")
      setDate(record.date || "")
      setAttachments(record.attachments || [])
    }
  }, [record])

  if (!record) return null

  const handleAddAttachments = (newFiles: { fileName: string; fileUrl: string }[]) => {
    const fresh = newFiles.map((nf) => ({
      attachmentId: `ATT-${Date.now()}-${Math.random().toString().slice(-4)}`,
      fileName: nf.fileName,
      fileUrl: nf.fileUrl,
      uploadedAt: new Date().toISOString(),
    }))
    setAttachments((prev) => [...prev, ...fresh])
  }

  const handleRemoveAttachment = (attachmentId: string) => {
    setAttachments((prev) => prev.filter((a) => a.attachmentId !== attachmentId))
  }

  const ensureUploadedAttachments = async (items: HkcDocAttachment[]): Promise<HkcDocAttachment[]> => {
    const processed: HkcDocAttachment[] = []
    for (const item of items) {
      if (item.fileUrl.startsWith("data:")) {
        try {
          const res = await fetch(item.fileUrl)
          const blob = await res.blob()
          const file = new File([blob], item.fileName, { type: blob.type || "image/jpeg" })
          const upRes = await uploadFile(file, "hkc_docs")
          if (!upRes.url || upRes.url.startsWith("data:")) {
            throw new Error(`Server returned invalid storage URL for ${item.fileName}`)
          }
          processed.push({
            ...item,
            fileUrl: upRes.url,
            fileName: upRes.originalName || item.fileName,
          })
        } catch (err: any) {
          throw new Error(`Failed to upload ${item.fileName} to server storage (${err?.message || "network error"}). Please retry.`)
        }
      } else {
        processed.push(item)
      }
    }
    return processed
  }

  const handleSave = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e && "preventDefault" in e) e.preventDefault()
    if (isUploadingAttachments) {
      showToast("Upload in progress", "warning", "Please wait for files to finish uploading before saving.")
      return
    }

    if (!shipmentId.trim() || !itemsDescription.trim()) {
      showToast("Validation failed", "warning", "Provide a shipment reference ID and items description.")
      return
    }

    setIsSaving(true)
    try {
      const existingAttachments = record.attachments || []
      const attachmentsChanged = attachments.length !== existingAttachments.length
        || attachments.some((attachment, index) => attachment !== existingAttachments[index])
      const cleanAttachments = attachmentsChanged ? await ensureUploadedAttachments(attachments) : undefined
      if (cleanAttachments?.some((a) => a.fileUrl.startsWith("data:"))) {
        throw new Error("One or more files could not be uploaded to server storage. Please remove or re-upload them.")
      }

      const updated = await updateHkcDocRecord(record.id, {
        shipmentId: shipmentId.trim(),
        billNumber: billNumber.trim() || null,
        itemsDescription: itemsDescription.trim(),
        type,
        date,
        attachments: cleanAttachments,
      })
      showToast("Documentation updated", "success", `Record ${updated.shipmentId} updated successfully.`)
      onSaveSuccess(updated)
      onClose()
    } catch (err) {
      showToast("Save failed", "warning", err instanceof Error ? err.message : "Failed to update record.")
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = () => {
    confirm({
      title: "Delete Documentation Record?",
      message: "Are you sure you want to permanently delete this documentation record? This will delete all its attachments.",
      confirmLabel: "Delete Record",
      cancelLabel: "Cancel",
      isDestructive: true,
      onConfirm: async () => {
        setIsDeleting(true)
        try {
          await deleteHkcDocRecord(record.id)
          showToast("Documentation deleted", "info", `Record ${record.shipmentId} deleted successfully.`)
          onDeleteSuccess(record.id)
          onClose()
        } catch (err) {
          showToast("Delete failed", "warning", err instanceof Error ? err.message : "Failed to delete record.")
        } finally {
          setIsDeleting(false)
        }
      },
    })
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-md">
      <div className="bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-7 max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-zinc-200">
        <EditModalHeader
          title="Manage Shipment Documentation"
          subtitle={`Record ID: ${record.id} • ${record.shipmentId || ""}`}
          onClose={onClose}
          onRequestDelete={handleDelete}
          deleteLabel="Delete Documentation Record"
        />

        {/* Modal Body */}
        <div className="space-y-4 text-xs font-semibold overflow-y-auto pr-1 flex-1">
          <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
            <label className="space-y-1 block">
              <span className="text-[11px] font-black uppercase text-zinc-700">Shipment ID <span className="text-rose-600">*</span></span>
              <input
                type="text"
                placeholder="e.g. SHP-2025-001"
                value={shipmentId}
                onChange={(e) => setShipmentId(e.target.value)}
                className="h-11 w-full border border-zinc-200 rounded-xl px-3 outline-none focus:border-emerald-500 font-mono text-zinc-800"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-black uppercase text-zinc-700">Bill Number</span>
              <input
                type="text"
                maxLength={100}
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                className="h-11 w-full border border-zinc-200 rounded-xl px-3 outline-none focus:border-emerald-500 font-mono text-zinc-800"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-black uppercase text-zinc-700">Record Date <span className="text-rose-600">*</span></span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-11 w-full border border-zinc-200 rounded-xl px-3 outline-none focus:border-emerald-500 font-mono text-zinc-800"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-black uppercase text-zinc-700">Type <span className="text-rose-600">*</span></span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as any)}
                className="h-11 w-full border border-zinc-200 rounded-xl px-3 outline-none focus:border-emerald-500 cursor-pointer text-zinc-800"
              >
                <option value="Import">Import Shipment</option>
                <option value="Export">Export Shipment</option>
              </select>
            </label>

            <label className="space-y-1 block md:col-span-2">
              <span className="text-[11px] font-black uppercase text-zinc-700">Items Description <span className="text-rose-600">*</span></span>
              <textarea
                rows={3}
                placeholder="e.g. 500 Bags of sesame seeds for agricultural export"
                value={itemsDescription}
                onChange={(e) => setItemsDescription(e.target.value)}
                className="w-full border border-zinc-200 rounded-xl p-3 outline-none focus:border-emerald-500 text-zinc-800"
              />
            </label>
          </div>

          <HkcDocAttachmentPanel
            attachments={attachments}
            onAddAttachments={handleAddAttachments}
            onRemoveAttachment={handleRemoveAttachment}
            onUploadingChange={setIsUploadingAttachments}
          />
        </div>

        {/* Modal Footer */}
        <div className="flex justify-end items-center border-t border-zinc-200 pt-3.5 mt-4 gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isSaving || isDeleting}
            onClick={onClose}
            className="h-11 px-5 rounded-xl border border-zinc-200 font-bold text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 cursor-pointer transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving || isDeleting || isUploadingAttachments}
            onClick={handleSave}
            className="h-11 min-w-[140px] rounded-xl bg-zinc-950 text-white font-bold px-6 inline-flex items-center justify-center gap-2 shadow-md hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {isSaving ? (
              <>
                <LoadingDots color="bg-white" size="sm" />
                <span>Saving...</span>
              </>
            ) : isUploadingAttachments ? (
              <>
                <LoadingDots color="bg-white" size="sm" />
                <span>Uploading files...</span>
              </>
            ) : (
              <>
                <Save className="size-4" />
                <span>Save Changes</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
