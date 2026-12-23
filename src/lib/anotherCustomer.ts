export function customerDisplayName(owner?: string | null, anotherCustomer?: string | null) {
  const name = owner?.trim() || ""
  const other = anotherCustomer?.trim() || ""
  return name && other && name.toLowerCase() !== other.toLowerCase()
    ? `${name} / ${other}`
    : name || other || "—"
}
