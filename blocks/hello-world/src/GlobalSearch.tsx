import type { NotionPage } from "./sdk"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import type { Kind } from "./lib"
import { Avatar, Ic, KindIcon } from "./ui"

export type SearchEntry = { page: NotionPage; kind: Kind; title: string; meta: string; haystack: string; fallback?: NotionPage }

const GROUPS: { kind: Kind; label: string }[] = [
  { kind: "account", label: "Accounts" },
  { kind: "deal", label: "Opportunities" },
  { kind: "call", label: "Calls" },
  { kind: "ticket", label: "Tickets" },
]
const PER_GROUP = 5

/** Header search across every record type. Press "/" to focus it. */
export function GlobalSearch({ entries, onOpen }: { entries: SearchEntry[]; onOpen: (page: NotionPage, kind: Kind) => void }) {
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing = !!target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const needle = query.trim().toLowerCase()
  const groups = useMemo(() => {
    if (!needle) return []
    return GROUPS.map(g => {
      const all = entries.filter(e => e.kind === g.kind && e.haystack.includes(needle))
      return { ...g, total: all.length, hits: all.slice(0, PER_GROUP) }
    }).filter(g => g.hits.length)
  }, [entries, needle])
  const flat = groups.flatMap(g => g.hits)

  const pick = (entry: SearchEntry) => {
    onOpen(entry.page, entry.kind)
    setQuery("")
    setOpen(false)
    inputRef.current?.blur()
  }

  let index = -1
  return (
    <div className="gsearch">
      <Ic name="search" />
      <input
        ref={inputRef}
        role="combobox"
        aria-label="Search all records"
        aria-autocomplete="list"
        aria-expanded={open && !!needle}
        aria-controls={`${listId}-list`}
        aria-activedescendant={open && flat[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder="Search accounts, opportunities, calls, tickets"
        value={query}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={e => {
          setQuery(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onKeyDown={e => {
          if (e.key === "ArrowDown") {
            e.preventDefault()
            setActive(i => Math.min(i + 1, flat.length - 1))
          } else if (e.key === "ArrowUp") {
            e.preventDefault()
            setActive(i => Math.max(i - 1, 0))
          } else if (e.key === "Enter" && flat[active]) {
            e.preventDefault()
            pick(flat[active])
          } else if (e.key === "Escape") {
            e.preventDefault()
            if (query) setQuery("")
            else inputRef.current?.blur()
          }
        }}
      />
      {!query && (
        <kbd className="gsearch-key" aria-hidden="true">
          /
        </kbd>
      )}
      {open && needle && (
        <div className="menu gsearch-menu" id={`${listId}-list`} role="listbox" aria-label="Search results">
          {groups.length ? (
            groups.map(g => (
              <div key={g.kind} role="group" aria-label={g.label}>
                <div className="menu-heading">
                  <span>{g.label}</span>
                  <span>{g.total > PER_GROUP ? `${PER_GROUP} of ${g.total.toLocaleString()}` : g.total}</span>
                </div>
                {g.hits.map(entry => {
                  index += 1
                  const i = index
                  return (
                    <div
                      key={entry.page.id}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      className={`menu-item with-icon ${i === active ? "active" : ""}`}
                      onMouseDown={e => e.preventDefault()}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(entry)}
                    >
                      {entry.kind === "account" || entry.kind === "deal" ? (
                        <Avatar page={entry.page} fallback={entry.fallback} />
                      ) : (
                        <KindIcon kind={entry.kind} />
                      )}
                      <span className="menu-item-main">{entry.title}</span>
                      <span className="menu-item-meta">{entry.meta}</span>
                    </div>
                  )
                })}
              </div>
            ))
          ) : (
            <div className="menu-empty">No records match “{query.trim()}”</div>
          )}
        </div>
      )}
    </div>
  )
}
