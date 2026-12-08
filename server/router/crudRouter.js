import { Router } from "express"
import { getResource, listResources } from "../db/resourceRegistry.js"
import { crudService } from "../modules/common/crudService.js"
import { validateStrongPassword, sanitizeUser } from "../modules/auth/authUtils.js"
import { normalizeRole } from "../modules/auth/authMiddleware.js"
import { pool } from "../db/client.js"
import { unwrapRow } from "../db/dbUtils.js"
import { checkSalesOrderDeletable, checkSalesIssueDeletable } from "../modules/governance/deletionGuardrails.js"
import bcrypt from "bcryptjs"

export const crudRouter = Router()

// Module-level RBAC middleware
crudRouter.use("/:resource", (req, res, next) => {
  if (req.method === "OPTIONS") {
    return next()
  }

  const resource = getResource(req.params.resource)
  if (!resource) {
    return next()
  }

  const user = req.user
  if (!user) {
    return res.status(401).json({ error: "Unauthorized", code: "UNAUTHORIZED" })
  }

  const userRoles = (user.roles || (user.role ? [user.role] : [])).map(normalizeRole)
  if (userRoles.includes("superadmin")) {
    return next()
  }

  const mod = resource.module
  let isAllowed = false

  if (mod === "inventory" && userRoles.includes("inventory")) isAllowed = true
  if (mod === "sales" && userRoles.includes("sales")) isAllowed = true
  if (mod === "hkc_docs" && userRoles.includes("hkc_docs")) isAllowed = true
  if (mod === "finance" && userRoles.includes("finance")) isAllowed = true
  if (mod === "hr" && userRoles.includes("hr")) isAllowed = true
  if (mod === "admin" && userRoles.includes("superadmin")) isAllowed = true

  // Allow all authenticated users to read and update their own user profile
  if (req.params.resource === "users") {
    if (req.method === "GET") isAllowed = true
    if ((req.method === "PATCH" || req.method === "PUT") && req.params.id === user.id) isAllowed = true
  }

  // Allow all authenticated users to read and record activity logs in user_activity_logs
  if (req.params.resource === "user_activity_logs") {
    if (req.method === "POST" || req.method === "GET") {
      isAllowed = true
    }
  }

  // Allow sales and finance to record customer payments
  if (req.params.resource === "payments" && userRoles.some((r) => ["sales", "finance"].includes(r))) {
    isAllowed = true
  }

  // Allow inventory, sales, finance to create and update suppliers, customers, purchase orders, and warehouses
  if (
    ["suppliers", "customers", "purchase_orders", "warehouses"].includes(req.params.resource) &&
    userRoles.some((r) => ["inventory", "sales", "finance", "superadmin"].includes(r))
  ) {
    isAllowed = true
  }

  // Allow HKC Docs specialists and superadmins to manage shipment documents and doc records
  if (
    ["hkc_doc_records", "shipment_documents", "hkc-docs", "hkc_docs"].includes(req.params.resource) &&
    userRoles.some((r) => ["hkc_docs", "superadmin"].includes(r))
  ) {
    isAllowed = true
  }

  // Allow operational roles (inventory, sales) to post and clean up automated stock/operational journal entries
  if (
    ["journal_entries", "journal_entry_lines"].includes(req.params.resource) &&
    userRoles.some((r) => ["inventory", "sales", "finance", "superadmin"].includes(r))
  ) {
    isAllowed = true
  }

  // Cross-module READ permissions for ERP operational flow
  if (req.method === "GET") {
    const resName = req.params.resource

    // Company settings, warehouses, Chart of Accounts, tax rules, and GL mappings readable by all logged-in staff
    if (
      resName === "company_settings" ||
      resName === "warehouses" ||
      resName === "tax_rules" ||
      resName === "accounts" ||
      resName === "chart_of_accounts" ||
      resName === "gl_account_mappings"
    ) {
      isAllowed = true
    }

    // Invoices and payments readable by sales, finance, and inventory
    if (resName === "invoices" || resName === "payments") {
      if (userRoles.some((r) => ["sales", "finance", "inventory"].includes(r))) {
        isAllowed = true
      }
    }

    // Warehouses, products, movements, and transfers readable by sales, finance, and inventory
    if (
      resName === "warehouses" ||
      resName === "export_products" ||
      resName === "pharma_products" ||
      resName === "pharma_product_batches" ||
      resName === "export_warehouse_movements" ||
      resName === "stock_movements" ||
      resName === "store_transfers" ||
      resName === "store_transfer_items" ||
      resName === "quarantine_records"
    ) {
      if (userRoles.some((r) => ["sales", "finance", "inventory"].includes(r))) {
        isAllowed = true
      }
    }

    // Customers and suppliers readable by sales, finance, and inventory
    if (resName === "customers" || resName === "suppliers" || resName === "purchase_orders") {
      if (userRoles.some((r) => ["sales", "finance", "inventory"].includes(r))) {
        isAllowed = true
      }
    }

    // Sales orders, sales issues, and processing services readable by sales, finance, and inventory
    if (
      resName === "sales_orders" ||
      resName === "sales_issues" ||
      resName === "sales_issue_items" ||
      resName === "processing_services"
    ) {
      if (userRoles.some((r) => ["sales", "finance", "inventory"].includes(r))) {
        isAllowed = true
      }
    }

    // HKC compliance docs and shipment documents readable ONLY by hkc_docs and superadmin
    if (
      resName === "shipment_documents" ||
      resName === "hkc_doc_records" ||
      resName === "hkc-docs" ||
      resName === "hkc_docs"
    ) {
      if (userRoles.some((r) => ["hkc_docs", "superadmin"].includes(r))) {
        isAllowed = true
      }
    }
  }

  if (!isAllowed) {
    return res.status(403).json({
      error: `Forbidden: role [${userRoles.join(", ")}] cannot access [${mod}] resource '${req.params.resource}'.`,
      code: "FORBIDDEN",
    })
  }

  next()
})

crudRouter.get("/:resource", async (req, res, next) => {
  try {
    const resource = getResource(req.params.resource)
    if (!resource) {
      res.status(404).json({
        error: `Unknown resource '${req.params.resource}'.`,
        availableResources: listResources().map((item) => item.name),
      })
      return
    }

    // Role-based scoping for user_activity_logs:
    // Non-superadmin users must strictly only receive their own activity records from the database
    if (req.params.resource === "user_activity_logs") {
      const user = req.user
      const userRoles = (user?.roles || (user?.role ? [user.role] : [])).map(normalizeRole)
      const isSuperAdmin = userRoles.includes("superadmin")

      if (!isSuperAdmin && user) {
        const [rows] = await pool.query(
          "SELECT * FROM `user_activity_logs` WHERE (user_id = ? OR (user_id IS NULL AND username = ?)) ORDER BY created_at DESC LIMIT 200",
          [user.id, user.username]
        )
        const userLogs = (rows || []).map((r) => unwrapRow(r, resource.storage))
        return res.status(200).json(userLogs)
      }
    }

    const result = await crudService.list({ resource, query: req.query, headers: req.headers })
    if (result.headers?.["Content-Range"]) {
      res.setHeader("Content-Range", result.headers["Content-Range"])
    }

    let responseBody = result.body
    if (req.params.resource === "users" && Array.isArray(responseBody)) {
      responseBody = responseBody.map(sanitizeUser)
    }

    // Secondary defense-in-depth safety filter for activity logs
    if (req.params.resource === "user_activity_logs" && Array.isArray(responseBody)) {
      const user = req.user
      const userRoles = (user?.roles || (user?.role ? [user.role] : [])).map(normalizeRole)
      if (!userRoles.includes("superadmin") && user) {
        responseBody = responseBody.filter(
          (log) =>
            (log.user_id && user.id && String(log.user_id).toLowerCase() === String(user.id).toLowerCase()) ||
            (log.username && user.username && user.username !== "system" && String(log.username).toLowerCase() === String(user.username).toLowerCase())
        )
      }
    }

    res.status(result.status).json(responseBody)
  } catch (err) {
    next(err)
  }
})

crudRouter.put("/:resource", async (req, res, next) => {
  try {
    const resource = getResource(req.params.resource)
    if (!resource) {
      res.status(404).json({ error: `Unknown resource '${req.params.resource}'.` })
      return
    }
    const result = await crudService.replace({ resource, body: req.body, headers: req.headers })
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

crudRouter.post("/:resource", async (req, res, next) => {
  try {
    const resource = getResource(req.params.resource)
    if (!resource) {
      res.status(404).json({ error: `Unknown resource '${req.params.resource}'.` })
      return
    }

    let body = req.body
    if (req.params.resource === "users") {
      if (body.password) {
        const passCheck = validateStrongPassword(body.password)
        if (!passCheck.valid) {
          return res.status(400).json({ error: passCheck.error })
        }
        const password_hash = await bcrypt.hash(body.password, 10)
        body = { ...body, password_hash }
        delete body.password
      }
      if (Array.isArray(body.roles) && body.roles.length > 0) {
        body.role = body.roles[0]
      }
    }

    if (req.params.resource === "user_activity_logs") {
      const user = req.user
      if (user) {
        if (!body.user_id && user.id) {
          body.user_id = user.id
        }
        if (!body.username && (user.username || user.fullname)) {
          body.username = user.username || user.fullname
        }
        if (!body.fullname && user.fullname) {
          body.fullname = user.fullname
        }
      }
    }

    const result = await crudService.create({ resource, body, headers: req.headers })
    const responseBody = req.params.resource === "users" ? sanitizeUser(result.body) : result.body
    res.status(result.status).json(responseBody)
  } catch (err) {
    next(err)
  }
})

crudRouter.get("/:resource/:id", async (req, res, next) => {
  try {
    const resource = getResource(req.params.resource)
    if (!resource) {
      res.status(404).json({ error: `Unknown resource '${req.params.resource}'.` })
      return
    }
    const result = await crudService.get({ resource, id: req.params.id, query: req.query, headers: req.headers })
    const responseBody = req.params.resource === "users" ? sanitizeUser(result.body) : result.body
    res.status(result.status).json(responseBody)
  } catch (err) {
    next(err)
  }
})

crudRouter.route("/:resource/:id")
  .patch(async (req, res, next) => {
    try {
      const resource = getResource(req.params.resource)
      if (!resource) {
        res.status(404).json({ error: `Unknown resource '${req.params.resource}'.` })
        return
      }

      let body = req.body
      if (req.params.resource === "users") {
        if (body && body.password) {
          const passCheck = validateStrongPassword(body.password)
          if (!passCheck.valid) {
            return res.status(400).json({ error: passCheck.error })
          }
          const password_hash = await bcrypt.hash(body.password, 10)
          body = { ...body, password_hash }
          delete body.password
        }
        if (body && Array.isArray(body.roles) && body.roles.length > 0) {
          body.role = body.roles[0]
        }
      }

      const result = await crudService.update({ resource, id: req.params.id, body, headers: req.headers })
      const responseBody = req.params.resource === "users" ? sanitizeUser(result.body) : result.body
      res.status(result.status).json(responseBody)
    } catch (err) {
      next(err)
    }
  })
  .put(async (req, res, next) => {
    try {
      const resource = getResource(req.params.resource)
      if (!resource) {
        res.status(404).json({ error: `Unknown resource '${req.params.resource}'.` })
        return
      }

      const result = await crudService.update({ resource, id: req.params.id, body: req.body, headers: req.headers })
      const responseBody = req.params.resource === "users" ? sanitizeUser(result.body) : result.body
      res.status(result.status).json(responseBody)
    } catch (err) {
      next(err)
    }
  })

crudRouter.delete("/:resource/:id", async (req, res, next) => {
  try {
    const resource = getResource(req.params.resource)
    if (!resource) {
      res.status(404).json({ error: `Unknown resource '${req.params.resource}'.` })
      return
    }

    const normResource = req.params.resource.toLowerCase()
    const strictProtectedResources = [
      "pharma_products",
      "export_products",
      "pharma_product_batches",
      "export_warehouse_movements",
      "stock_movements",
      "purchase_orders",
    ]
    const userRoles = (req.user?.roles || (req.user?.role ? [req.user.role] : [])).map(normalizeRole)
    const isSuperadmin = userRoles.includes("superadmin")

    if (normResource === "sales_orders") {
      const eligibility = await checkSalesOrderDeletable(req.params.id)
      if (!eligibility.canDelete) {
        return res.status(403).json({
          error: eligibility.reason,
          isPermanentlyBlocked: true,
        })
      }
      if (eligibility.requiresApproval && !isSuperadmin) {
        return res.status(403).json({
          error: "Direct deletion of Approved Sales Orders is restricted to Superadmin. Please submit a Deletion Request for approval.",
          requiresApproval: true,
        })
      }
    } else if (normResource === "sales_issues") {
      const eligibility = await checkSalesIssueDeletable(req.params.id)
      if (eligibility.requiresApproval && !isSuperadmin) {
        return res.status(403).json({
          error: "Direct deletion of a Posted Sales Issue reverses GL ledger and inventory and requires Superadmin approval. Please submit a Deletion Request.",
          requiresApproval: true,
        })
      }
    } else if (strictProtectedResources.includes(normResource) && !isSuperadmin) {
      return res.status(403).json({
        error: "Direct deletion of this record is restricted to Superadmin. Please submit a Deletion Request for approval.",
        requiresApproval: true,
      })
    }

    const result = await crudService.delete({ resource, id: req.params.id, headers: req.headers })
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})
