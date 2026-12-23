// Only verified aliases belong here. Similar names can represent different formulations.
export function canonicalPharmaAlias(name) {
  const key = String(name ?? "").normalize("NFKC").trim().toUpperCase()
  if (/^(ASHINERO|ASHIENRO)[\s.\-–—]*B[\s.\-–—]*H\.?$/.test(key)) return "ASHIENRO BH"
  if (/^(ASHINERO|ASHIENRO)[\s\-–—]*(10\s*%|%\s*10)([\s\-–—]+ORAL)?$/.test(key)) return "ASHIENRO 10%"
  return null
}

export function displayPharmaName(recordedName, catalogName) {
  return canonicalPharmaAlias(catalogName) || recordedName || catalogName
}
