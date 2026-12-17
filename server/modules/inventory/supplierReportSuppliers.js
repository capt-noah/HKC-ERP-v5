function productKey(value) {
  return String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")
}

export function supplierNameKey(value) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ")
}

function supplierName(value) {
  const name = String(value ?? "").trim().replace(/\s+/g, " ")
  const key = supplierNameKey(name)
  return /^(?:none|unknown|unassigned(?: supplier)?|n\/?a|[-–—]+|supplier arrival|stock receipt|stock inbound|warehouse officer|hkc intake|customer dispatch|initial (?:stock )?(?:deposit|registration|receipt)(?:\b.*)?|internal transfer(?:\b.*)?|(?:store )?transfer(?:\b.*)?)$/.test(key)
    ? "" : name
}

export function recordedReceiptSupplier(receipt) {
  if (/^initial stock deposit\b/i.test(String(receipt.notes || "").trim())) return ""
  return supplierName(receipt.party)
}

function addToIndex(index, key, value) {
  if (!key) return
  const values = index.get(key) ?? []
  values.push(value)
  index.set(key, values)
}

function uniqueSupplier(values) {
  const names = new Map(values.filter(Boolean).map((name) => [supplierNameKey(name), name]))
  return names.size === 1 ? names.values().next().value : ""
}

export function createSupplierReportLookup({ products, batches, suppliers, receipts, warehouseKey }) {
  const productById = new Map(products.map((product) => [product.id, product]))
  const batchById = new Map(batches.map((batch) => [batch.id, batch]))
  const registryById = new Map(suppliers.map((supplier) => [supplier.id, supplierName(supplier.name)]))
  const registryByName = new Map(suppliers.map((supplier) => [supplierNameKey(supplier.name), supplierName(supplier.name)]))
  const productsByName = new Map()
  const lotsByProduct = new Map()
  const receiptsByProduct = new Map()

  function canonicalSupplier(value) {
    const name = supplierName(value)
    return registryByName.get(supplierNameKey(name)) || name
  }

  function assignedSupplier(product) {
    return canonicalSupplier(product?.supplier_name) || registryById.get(product?.supplier_id) || ""
  }

  for (const product of products) {
    addToIndex(productsByName, productKey(product.name), product)
    addToIndex(lotsByProduct, product.id, productKey(product.batch_no))
  }
  for (const batch of batches) addToIndex(lotsByProduct, batch.product_id, productKey(batch.batch_no))
  for (const receipt of receipts) {
    const name = canonicalSupplier(receipt.party)
    if (!name || (!registryByName.has(supplierNameKey(name)) && /^initial stock deposit\b/i.test(String(receipt.notes || "").trim()))) continue
    const batch = productKey(receipt.batch_no)
    if (batch) addToIndex(receiptsByProduct, receipt.product_id, { batch, name })
  }

  return {
    availableSuppliers: [
      ...registryById.values(),
      ...products.map(assignedSupplier),
      ...Array.from(receiptsByProduct.values()).flat().map((receipt) => receipt.name),
    ].filter(Boolean),
    resolve(line) {
      const registeredBatch = batchById.get(line.batch_id)
      const direct = productById.get(line.prod_id) || productById.get(line.item_id) || productById.get(registeredBatch?.product_id)
      const peers = productsByName.get(productKey(direct?.name || line.item_name)) ?? []
      const batchNo = productKey(registeredBatch?.batch_no || line.batch_no || line.batch_number || line.batch_id)
      const matchingLot = batchNo
        ? peers.filter((product) => lotsByProduct.get(product.id)?.includes(batchNo))
        : peers
      const warehouse = warehouseKey(line.issue_warehouse_id || direct?.warehouse_id)
      const sameWarehouse = matchingLot.filter((product) => warehouseKey(product.warehouse_id) === warehouse)
      const product = direct || (sameWarehouse.length === 1 ? sameWarehouse[0] : undefined)
        || (matchingLot.length === 1 ? matchingLot[0] : undefined)
      const receiptSuppliers = (productId) => (receiptsByProduct.get(productId) ?? [])
        .filter((receipt) => receipt.batch === batchNo)
        .map((receipt) => receipt.name)

      const supplier = assignedSupplier(product)
        || uniqueSupplier(receiptSuppliers(product?.id))
        || uniqueSupplier((sameWarehouse.length ? sameWarehouse : matchingLot).flatMap((candidate) => [
          assignedSupplier(candidate), ...receiptSuppliers(candidate.id),
        ]))
        || uniqueSupplier(matchingLot.flatMap((candidate) => [assignedSupplier(candidate), ...receiptSuppliers(candidate.id)]))

      return { product, supplier }
    },
  }
}
