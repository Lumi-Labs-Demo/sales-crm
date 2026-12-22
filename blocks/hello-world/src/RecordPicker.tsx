import { useId, useState } from "react"
import { id } from "./lib"

export type Choice = { id: string; name: string; detail?: string }

/** Searchable single-record combobox used by the activity form. */
export function RecordPicker({
  label,
  choices,
  value,
  onChange,
}: {
  label: string
  choices: Choice[]
  value: string
  onChange: (id: string) => void
}) {
  const listId = useId()
  const [query, setQuery] = useState(() => choices.find(c => id(c.id) === id(value))?.name || "")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const matches = choices
    .filter(c => `${c.name} ${c.detail || ""}`.toLowerCase().includes(query.trim().toLowerCase()))
    .slice()
    .sort((x, y) => x.name.localeCompare(y.name))
  const pick = (choice: Choice) => {
    onChange(choice.id)
    setQuery(choice.name)
    setOpen(false)
    setActive(0)
  }
  return (
    <div className="field picker">
      <label htmlFor={`${listId}-input`}>
        {label} <span className="req">*</span>
      </label>
      <input
        id={`${listId}-input`}
        className="input"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${listId}-list`}
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder={`Search ${label.toLowerCase()}s…`}
        value={query}
        onFocus={() => {
          setOpen(true)
          setActive(0)
        }}
        onChange={e => {
          setQuery(e.target.value)
          onChange("")
          setOpen(true)
          setActive(0)
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={e => {
          if (e.key === "ArrowDown") {
            e.preventDefault()
            setOpen(true)
            setActive(i => Math.min(i + 1, matches.length - 1))
          } else if (e.key === "ArrowUp") {
            e.preventDefault()
            setOpen(true)
            setActive(i => Math.max(i - 1, 0))
          } else if (e.key === "Enter" && open && matches[active]) {
            e.preventDefault()
            pick(matches[active])
          } else if (e.key === "Escape" && open) {
            e.preventDefault()
            e.stopPropagation()
            setOpen(false)
          }
        }}
      />
      {open && (
        <div
          className="menu picker-menu"
          id={`${listId}-list`}
          ref={el => el?.scrollIntoView({ block: "nearest" })}
          role="listbox" aria-label={`${label} matches`}>
          {matches.length ? (
            matches.map((c, i) => (
              <div
                role="option"
                id={`${listId}-${i}`}
                aria-selected={id(value) === id(c.id)}
                className={`menu-item ${i === active ? "active" : ""}`}
                key={c.id}
                onMouseDown={e => e.preventDefault()}
                onClick={() => pick(c)}
                onMouseEnter={() => setActive(i)}
              >
                <span className="menu-item-main">{c.name}</span>
                {c.detail && <span className="menu-item-meta">{c.detail}</span>}
              </div>
            ))
          ) : (
            <div className="menu-empty">No matches found</div>
          )}
        </div>
      )}
    </div>
  )
}
