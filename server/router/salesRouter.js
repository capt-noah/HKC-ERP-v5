import { correctPostedIssueAnotherCustomer } from "../modules/sales/anotherCustomer.js"
import { Router } from "express"
import { salesService } from "../modules/sales/salesService.js"
import { authorizeRoles, normalizeRole } from "../modules/auth/authMiddleware.js"
import { checkSalesIssueDeletable } from "../modules/governance/deletionGuardrails.js"

export const salesRouter = Router()

// RBAC Role Guard Helpers
const requireProcessingMutation = authorizeRoles("superadmin", "inventory", "sales")
const requireShipmentDocAccess = authorizeRoles("superadmin", "sales", "finance", "inventory", "hkc_docs")
const requireShipmentDocMutation = authorizeRoles("superadmin", "sales", "finance", "inventory", "hkc_docs")
const requireSalesIssueMutation = authorizeRoles("superadmin", "sales", "inventory")
const requireSuperAdmin = authorizeRoles("superadmin")

salesRouter.get(["/processing-services", "/processing_services"], async (req, res, next) => {
  try {
    const result = await salesService.listProcessingServices(req.query)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.post(["/processing-services", "/processing_services"], requireProcessingMutation, async (req, res, next) => {
  try {
    const result = await salesService.createProcessingService(req.body)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.get(["/processing-services/:id", "/processing_services/:id"], async (req, res, next) => {
  try {
    const result = await salesService.getProcessingService(req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.patch(["/processing-services/:id", "/processing_services/:id"], requireProcessingMutation, async (req, res, next) => {
  try {
    const result = await salesService.updateProcessingService(req.body, req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.post(["/processing-services/:id/transition", "/processing_services/:id/transition"], requireProcessingMutation, async (req, res, next) => {
  try {
    const result = await salesService.transitionProcessingServiceStage(req.params.id, req.body.stage, req.body)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.delete(["/processing-services/:id", "/processing_services/:id"], requireProcessingMutation, async (req, res, next) => {
  try {
    const result = await salesService.deleteProcessingService(req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.post(["/processing-services/:id/upload-contract", "/processing_services/:id/upload-contract"], requireProcessingMutation, async (req, res, next) => {
  try {
    // Accepts { contract_url, contract_file_name } in body (base64 data URL from client)
    const { contract_url, contract_file_name } = req.body
    if (!contract_url || !contract_file_name) {
      return res.status(400).json({ error: "contract_url and contract_file_name are required." })
    }
    const result = await salesService.updateProcessingService(
      { contract_url, contract_file_name },
      req.params.id
    )

    // Mirror to shipment_documents table
    try {
      await salesService.saveShipmentDoc({
        record_id: req.params.id,
        record_type: "processing_service",
        document_type: "Processing Contract",
        file_name: contract_file_name,
        file_url: contract_url,
        uploaded_by: req.user?.username || "Processing Officer",
      })
    } catch (docErr) {
      console.warn("Failed mirroring processing contract to shipment_documents:", docErr.message)
    }

    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.get(["/shipment-documents/officers", "/shipment_documents/officers"], requireShipmentDocAccess, async (req, res, next) => {
  try {
    const result = await salesService.listAssignedOfficers()
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.post(["/shipment-documents/assign", "/shipment_documents/assign"], requireShipmentDocMutation, async (req, res, next) => {
  try {
    const result = await salesService.assignOfficer(req.body)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.get(["/shipment-documents/rules", "/shipment_documents/rules"], requireShipmentDocAccess, async (req, res, next) => {
  try {
    const result = await salesService.listShipmentDocRules(req.query)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.get(["/shipment-documents", "/shipment_documents"], requireShipmentDocAccess, async (req, res, next) => {
  try {
    const result = await salesService.listShipmentDocs(req.query)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.post(["/shipment-documents", "/shipment_documents"], requireShipmentDocMutation, async (req, res, next) => {
  try {
    const result = await salesService.saveShipmentDoc(req.body)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.delete(["/shipment-documents/:id", "/shipment_documents/:id"], requireShipmentDocMutation, async (req, res, next) => {
  try {
    const result = await salesService.deleteShipmentDoc(req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.get(["/sales-issues/batches", "/sales_issues/batches"], async (req, res, next) => {
  try {
    const result = await salesService.getBatches(req.query)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.get(["/sales-issues/next-fs-no", "/sales_issues/next-fs-no"], async (_req, res, next) => {
  try {
    const result = await salesService.getNextFsNo()
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.get("/sales-issues/next-reference-no", requireSalesIssueMutation, async (_req, res, next) => {
  try {
    res.json(await salesService.getNextReferenceNumbers())
  } catch (err) {
    next(err)
  }
})

salesRouter.get(["/sales-issues", "/sales_issues"], async (req, res, next) => {
  try {
    const result = await salesService.list(req.query)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.post(["/sales-issues", "/sales_issues"], requireSalesIssueMutation, async (req, res, next) => {
  try {
    const result = await salesService.create(req.body)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.get(["/sales-issues/:id", "/sales_issues/:id"], async (req, res, next) => {
  try {
    const result = await salesService.get(req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.patch("/sales-issues/:id/another-customer", requireSuperAdmin, async (req, res, next) => {
  try {
    if (!Object.hasOwn(req.body || {}, "another_customer_name")) {
      return res.status(400).json({ error: "Another customer name is required. Send an empty name to clear it." })
    }
    const result = await correctPostedIssueAnotherCustomer(req.params.id, req.body.another_customer_name, req.user)
    res.status(result.status).json(result.body)
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message })
    next(err)
  }
})

salesRouter.patch(["/sales-issues/:id", "/sales_issues/:id"], requireSalesIssueMutation, async (req, res, next) => {
  try {
    const result = await salesService.update(req.body, req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.put(["/sales-issues/:id", "/sales_issues/:id"], requireSalesIssueMutation, async (req, res, next) => {
  try {
    const result = await salesService.update(req.body, req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.delete(["/sales-issues/:id", "/sales_issues/:id"], requireSalesIssueMutation, async (req, res, next) => {
  try {
    const userRoles = (req.user?.roles || (req.user?.role ? [req.user.role] : [])).map(normalizeRole)
    const isSuperadmin = userRoles.includes("superadmin")

    const eligibility = await checkSalesIssueDeletable(req.params.id)
    if (!eligibility.canDelete) {
      return res.status(404).json({ error: eligibility.reason })
    }
    if (!isSuperadmin && (eligibility.requiresApproval || !userRoles.includes("sales"))) {
      return res.status(403).json({
        error: eligibility.requiresApproval
          ? "Deleting a posted Sales Issue requires Superadmin approval. Please submit a deletion request."
          : "Inventory users must submit a deletion request for this Sales Issue.",
        requiresApproval: true,
        resource_type: "sales_issues",
      })
    }

    const result = await salesService.delete(req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.post(["/sales-issues/:id/post", "/sales_issues/:id/post"], requireSalesIssueMutation, async (req, res, next) => {
  try {
    const result = await salesService.post(req.body, req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.post(["/sales-issues/:id/cancel", "/sales_issues/:id/cancel"], requireSalesIssueMutation, async (req, res, next) => {
  try {
    const result = await salesService.cancel(req.params.id)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

// Superadmin approval routes for Sales Orders
salesRouter.post(["/sales-orders/:id/approve", "/sales_orders/:id/approve"], requireSuperAdmin, async (req, res, next) => {
  try {
    const roles = (req.user?.roles || (req.user?.role ? [req.user.role] : [])).map(normalizeRole)
    const canApprove = roles.includes("superadmin")
    if (!canApprove) {
      return res.status(403).json({ error: "Only Super Admin can approve sales orders." })
    }

    const { getResource } = await import("../db/resourceRegistry.js")
    const { drizzleGetRow, drizzleUpdateRow } = await import("../db/drizzleCrud.js")

    const existing = await drizzleGetRow({ resource: getResource("sales_orders"), id: req.params.id })
    if (!existing || !existing.body) {
      return res.status(404).json({ error: `Sales Order '${req.params.id}' not found.` })
    }

    const currentData = existing.body
    const updated = {
      ...currentData,
      approvalStatus: "Approved",
      approvedBy: req.user.fullname || req.user.username || "Super Admin",
      approvedAt: new Date().toISOString(),
      declineReason: null,
    }

    const result = await drizzleUpdateRow({ resource: getResource("sales_orders"), id: req.params.id, body: updated })
    res.status(200).json(result.body)
  } catch (err) {
    next(err)
  }
})

salesRouter.post(["/sales-orders/:id/decline", "/sales_orders/:id/decline"], requireSuperAdmin, async (req, res, next) => {
  try {
    const roles = (req.user?.roles || (req.user?.role ? [req.user.role] : [])).map(normalizeRole)
    const canDecline = roles.includes("superadmin")
    if (!canDecline) {
      return res.status(403).json({ error: "Only Super Admin can decline sales orders." })
    }

    const { getResource } = await import("../db/resourceRegistry.js")
    const { drizzleGetRow, drizzleUpdateRow } = await import("../db/drizzleCrud.js")

    const existing = await drizzleGetRow({ resource: getResource("sales_orders"), id: req.params.id })
    if (!existing || !existing.body) {
      return res.status(404).json({ error: `Sales Order '${req.params.id}' not found.` })
    }

    const currentData = existing.body
    const updated = {
      ...currentData,
      approvalStatus: "Declined",
      approvedBy: req.user.fullname || req.user.username || "Super Admin",
      approvedAt: new Date().toISOString(),
      declineReason: req.body?.reason || "Declined by Executive Admin",
    }

    const result = await drizzleUpdateRow({ resource: getResource("sales_orders"), id: req.params.id, body: updated })
    res.status(200).json(result.body)
  } catch (err) {
    next(err)
  }
})

