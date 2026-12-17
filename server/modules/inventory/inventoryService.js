import {
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
} from "./inventoryProductLogic.js"

import {
  listBatches,
  getBatch,
  createBatch,
  updateBatch,
  deleteBatch,
  transitionBatchStatus,
} from "./inventoryBatchLogic.js"

import {
  listMovements,
  getMovement,
  recordMovement,
  updateMovement,
  updateMovementDifference,
  deleteMovement,
} from "./inventoryMovementLogic.js"

import {
  listTransfers,
  getTransfer,
  createTransfer,
  updateTransfer,
  deleteTransfer,
} from "./inventoryTransferLogic.js"

import {
  listQuarantineRecords,
  getQuarantineRecord,
  createQuarantineRecord,
  updateQuarantineRecord,
  deleteQuarantineRecord,
} from "./quarantineLogic.js"

import {
  getDailyReportTransactions,
  getDailyReportNotification,
  getPharmaSupplierReport,
  getDailySalesReport,
  getSupplierStockReport,
} from "./inventoryReportLogic.js"

export const inventoryService = {
  // Product Operations
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,

  // Batch Operations
  listBatches,
  getBatch,
  createBatch,
  updateBatch,
  deleteBatch,
  transitionBatchStatus,

  // Movement Operations
  listMovements,
  getMovement,
  recordMovement,
  updateMovement,
  updateMovementDifference,
  deleteMovement,

  // Transfer Operations
  listTransfers,
  getTransfer,
  createTransfer,
  updateTransfer,
  deleteTransfer,

  // Quarantine Operations
  listQuarantineRecords,
  getQuarantineRecord,
  createQuarantineRecord,
  updateQuarantineRecord,
  deleteQuarantineRecord,

  // Reporting & Notifications
  getDailyReportTransactions,
  getDailyReportNotification,
  getPharmaSupplierReport,
  getDailySalesReport,
  getSupplierStockReport,
}

export default inventoryService
