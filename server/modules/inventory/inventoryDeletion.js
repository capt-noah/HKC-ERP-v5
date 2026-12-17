import { salesWarehouseKey } from "../sales/salesIssueLogic.js"

export const sameStockWarehouse = (a, b) => salesWarehouseKey(a) === salesWarehouseKey(b)

export async function deleteIntakeJournals(conn, stockIds, productId = null) {
  const ids = [...new Set(stockIds.filter(Boolean))]
  if (!ids.length) return 0
  const keys = ids.flatMap((id) => [id, `STK-IN-${id}`, `JE-INTAKE-${id}`, `STK-LOSS-REJECT-${id}`])
  const prefix = productId ? `STK-IN-${productId}-` : null
  const [result] = await conn.query(`
    DELETE FROM journal_entries
    WHERE source_type IN ('Inventory', 'Inventory Intake', 'Stock Intake', 'Stock Loss')
      AND (source_id IN (?) OR id IN (?) OR LEFT(source_id, CHAR_LENGTH(?)) = ?)
  `, [keys, keys, prefix, prefix])
  return result.affectedRows
}

export async function syncPharmaStockAfterDeletion(conn, product, legacyQuantity = null) {
  const [rows] = await conn.query(
    "SELECT quantity, unit_cost, qa_status FROM pharma_product_batches WHERE product_id = ?",
    [product.id]
  )
  const available = rows.filter((batch) => String(batch.qa_status).toLowerCase() !== "quarantined")
  const quantity = rows.length || legacyQuantity === null
    ? available.reduce((sum, batch) => sum + Number(batch.quantity || 0), 0)
    : legacyQuantity
  const value = rows.length || legacyQuantity === null
    ? available.reduce((sum, batch) => sum + Number(batch.quantity || 0) * Number(batch.unit_cost || 0), 0)
    : quantity * Number(product.unit_cost || 0)
  const pack = Math.max(1, Number(product.quantity_per_pack || 1))
  const status = quantity === 0 ? "Out of Stock" : quantity < 20 ? "Low Stock" : "In Stock"
  await conn.query(`
    UPDATE pharma_products SET quantity = ?, total_quantity = ?, number_of_cartons = ?,
      total_stock_value = ?, status = ?, updated_at = NOW(3)
    WHERE id = ?
  `, [quantity, quantity + Number(product.quantity_sold || 0), Math.floor(quantity / pack), value, status, product.id])
}
