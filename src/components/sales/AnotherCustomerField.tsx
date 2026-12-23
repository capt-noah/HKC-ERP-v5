import { useState } from "react"

export function AnotherCustomerField({ value, onChange, disabled, pill }: {
  value?: string | null
  onChange: (value: string) => void
  disabled?: boolean
  pill?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  if (!value && !expanded) {
    return disabled ? null : (
      <button
        type="button"
        className={pill
          ? "mt-2 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
          : "mt-2 block text-xs font-semibold text-emerald-700 underline"}
        onClick={() => setExpanded(true)}
      >
        {pill ? <><span aria-hidden="true">+</span> Another customer</> : "Add another customer"}
      </button>
    )
  }
  return (
    <label className="mt-2 block text-xs font-semibold text-zinc-700">
      Another customer
      <input
        className="mt-1 block w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs disabled:bg-zinc-50"
        value={value || ""}
        disabled={disabled}
        maxLength={255}
        onChange={(event) => { setExpanded(true); onChange(event.target.value) }}
      />
      <span className="mt-1 block text-[11px] font-normal text-zinc-500">Enter the name of the customer who took the goods.</span>
    </label>
  )
}
