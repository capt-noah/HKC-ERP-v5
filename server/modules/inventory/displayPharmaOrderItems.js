import { pool } from "../../db/client.js"
import { canonicalPharmaAlias } from "./pharmaProductNames.js"

function orderLines(order) {
  try {
    const items = typeof order.items === "string" ? JSON.parse(order.items) : order.items
    return Array.isArray(items) ? items : []
  } catch {
    return []
  }
}

function lineProductId(line) {
  return line?.productId || line?.product_id || line?.item_id
}

export async function displayPharmaOrderItems(orders, conn = pool) {
  const ids = [...new Set(orders.flatMap((order) => orderLines(order).map(lineProductId)).filter(Boolean))]
  if (!ids.length) return orders
  const [products] = await conn.query("SELECT id, name FROM pharma_products WHERE id IN (?)", [ids])
  const names = new Map(products.flatMap((product) => {
    const name = canonicalPharmaAlias(product.name)
    return name ? [[product.id, name]] : []
  }))
  if (!names.size) return orders
  return orders.map((order) => {
    let changed = false
    const items = orderLines(order).map((line) => {
      const name = names.get(lineProductId(line))
      if (!name) return line
      changed = true
      return { ...line, name, ...(Object.hasOwn(line, "item_name") ? { item_name: name } : {}) }
    })
    return changed ? { ...order, items } : order
  })
}
