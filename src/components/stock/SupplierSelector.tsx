import { useState, useRef, useEffect } from "react"
import { ChevronDown } from "lucide-react"
import type { Supplier } from "@/lib/erpStore"

export interface SupplierSelectorProps {
  label?: string
  optional?: boolean
  placeholder?: string
  value: string
  onChange: (name: string) => void
  suppliers: Supplier[]
  extraSuggestions?: string[]
  saveToRegistry?: boolean
  onSaveToRegistryChange?: (checked: boolean) => void
  inputHeightClass?: string
}

/**
 * Searchable supplier selector with registry matching and optional auto-registration checkbox.
 */
export function SupplierSelector({
  label = "Supplier",
  optional = true,
  placeholder = "Search or enter supplier...",
  value,
  onChange,
  suppliers,
  extraSuggestions = [],
  saveToRegistry = false,
  onSaveToRegistryChange,
  inputHeightClass = "h-11",
}: SupplierSelectorProps) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleOutside)
    return () => document.removeEventListener("mousedown", handleOutside)
  }, [])

  const currentVal = value.trim()
  const isRegistered = suppliers.some((s) => (s?.name || "").trim().toLowerCase() === currentVal.toLowerCase())

  const allSuggestions = Array.from(
    new Set([
      ...suppliers.map((s) => s.name),
      ...extraSuggestions,
    ].filter((s): s is string => Boolean(s && s.trim())))
  )

  const filtered = currentVal
    ? allSuggestions.filter((s) => s.toLowerCase().includes(currentVal.toLowerCase()))
    : allSuggestions

  return (
    <div ref={containerRef} className="space-y-1 relative">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase text-zinc-700">
          {label}{" "}
          {optional ? (
            <span className="text-[10px] text-zinc-400 font-semibold lowercase">(optional)</span>
          ) : (
            <span className="text-rose-600">*</span>
          )}
        </span>
        {onSaveToRegistryChange && !isRegistered && currentVal !== "" && (
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[10px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-2 py-0.5 rounded-md border border-emerald-200 transition-colors">
            <input
              type="checkbox"
              checked={saveToRegistry}
              onChange={(e) => onSaveToRegistryChange(e.target.checked)}
              className="size-3.5 rounded text-emerald-700 focus:ring-emerald-600 cursor-pointer"
            />
            Save to registry
          </label>
        )}
      </div>

      <div className="relative flex items-center">
        <input
          type="text"
          placeholder={placeholder}
          value={value}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            onChange(e.target.value)
            setIsOpen(true)
          }}
          className={`${inputHeightClass} w-full rounded-xl border border-zinc-200 pl-3 pr-9 text-xs outline-none focus:border-emerald-500`}
        />
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="absolute right-2 p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors cursor-pointer"
          title="Choose supplier from registry"
        >
          <ChevronDown className={`size-4 transition-transform ${isOpen ? "rotate-180" : ""}`} />
        </button>
      </div>

      {isOpen && (
        <div className="absolute top-full left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-xl bg-white border border-zinc-200 shadow-xl py-1 divide-y divide-zinc-50">
          {filtered.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-zinc-400 font-medium text-center">
              {allSuggestions.length === 0 ? "No suppliers registered yet" : `No matches for "${currentVal}"`}
            </div>
          ) : (
            filtered.map((suppName) => {
              const regSupp = suppliers.find((s) => (s?.name || "").toLowerCase() === suppName.toLowerCase())
              return (
                <button
                  key={suppName}
                  type="button"
                  onClick={() => {
                    onChange(suppName)
                    setIsOpen(false)
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-emerald-50 text-xs flex items-center justify-between transition-colors cursor-pointer"
                >
                  <div>
                    <span className="font-bold text-zinc-900 block">{suppName}</span>
                    {regSupp && (
                      <span className="text-[10px] text-zinc-500 font-medium">
                        {regSupp.phone ? `${regSupp.phone} • ` : ""}{regSupp.city || "Ethiopia"}
                      </span>
                    )}
                  </div>
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
