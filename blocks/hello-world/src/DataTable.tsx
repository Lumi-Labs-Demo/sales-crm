import { type ReactNode, useEffect, useMemo, useState } from "react"
import { Ic } from "./ui"

export type SortValue = string | number | null

export type Column<T> = {
  key: string
  label: string
  /** Fixed column width, e.g. "140px". Columns without a width share the rest. */
  width?: string
  align?: "right"
  /** Hide below a container width: "xl" < 1440px, "lg" < 1180px, "md" < 940px. */
  hide?: "md" | "lg" | "xl"
  /** The cell that opens the record. Rendered as a keyboard-reachable button. */
  primary?: boolean
  sort?: (row: T) => SortValue
  render: (row: T) => ReactNode
}

export type CardParts = { leading?: ReactNode; title: ReactNode; meta?: (string | false | null | undefined)[]; trailing?: ReactNode }

type Sort = { key: string; dir: "asc" | "desc" }

const compare = (a: SortValue, b: SortValue, dir: "asc" | "desc") => {
  const emptyA = a === null || a === ""
  const emptyB = b === null || b === ""
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1 // Empty values stay last.
  const result = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true })
  return dir === "asc" ? result : -result
}

export function DataTable<T>({
  label,
  rows,
  columns,
  getId,
  onOpen,
  card,
  defaultSort,
  pageSize = 25,
  layout = "auto",
  resetKey,
  empty,
  footnote,
}: {
  label: string
  rows: T[]
  columns: Column<T>[]
  getId: (row: T) => string
  onOpen: (row: T) => void
  /** Compact two-line rendering used on narrow containers. */
  card: (row: T) => CardParts
  defaultSort?: Sort
  pageSize?: number
  /** "cards" forces the compact list (side panels). */
  layout?: "auto" | "cards"
  /** Changing this value returns the table to its first page. */
  resetKey?: string
  empty?: ReactNode
  footnote?: ReactNode
}) {
  const [sort, setSort] = useState<Sort | undefined>(defaultSort)
  const [page, setPage] = useState(0)
  useEffect(() => setPage(0), [resetKey])

  const sorted = useMemo(() => {
    const column = sort && columns.find(c => c.key === sort.key)
    if (!sort || !column?.sort) return rows
    const read = column.sort
    return rows
      .map((row, index) => ({ row, index, value: read(row) }))
      .sort((a, b) => compare(a.value, b.value, sort.dir) || a.index - b.index)
      .map(entry => entry.row)
    // Column definitions are recreated each render; the sort key identifies the one in use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort?.key, sort?.dir])

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const current = Math.min(page, pages - 1)
  const visible = sorted.slice(current * pageSize, current * pageSize + pageSize)
  const toggle = (key: string) => {
    setPage(0)
    setSort(old => (old?.key === key ? { key, dir: old.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }))
  }

  if (!rows.length) return <>{empty}</>

  return (
    <div className={`dt is-${layout}`}>
      <table className="dt-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map(c => {
              const active = sort?.key === c.key
              return (
                <th
                  key={c.key}
                  scope="col"
                  style={c.width ? { width: c.width } : undefined}
                  className={`${c.align === "right" ? "num" : ""} ${c.hide ? `hide-${c.hide}` : ""}`}
                  aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                >
                  {c.sort ? (
                    <button type="button" className="th-sort" onClick={() => toggle(c.key)} title={`Sort by ${c.label.toLowerCase()}`}>
                      <span>{c.label}</span>
                      <Ic name={active ? (sort.dir === "asc" ? "sort-up" : "sort-down") : "sort"} size={12} />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {visible.map(row => (
            <tr key={getId(row)} onClick={() => onOpen(row)}>
              {columns.map(c => (
                <td key={c.key} className={`${c.align === "right" ? "num" : ""} ${c.hide ? `hide-${c.hide}` : ""}`}>
                  {c.primary ? (
                    <button
                      type="button"
                      className="row-link"
                      onClick={e => {
                        e.stopPropagation()
                        onOpen(row)
                      }}
                    >
                      {c.render(row)}
                    </button>
                  ) : (
                    c.render(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="dt-list" aria-label={label}>
        {visible.map(row => {
          const parts = card(row)
          const meta = (parts.meta ?? []).filter(Boolean)
          return (
            <li key={getId(row)}>
              <button type="button" className="dt-card" onClick={() => onOpen(row)}>
                {parts.leading}
                <span className="dt-card-main">
                  <span className="dt-card-title">{parts.title}</span>
                  {meta.length > 0 && <span className="dt-card-meta">{meta.join(" · ")}</span>}
                </span>
                {parts.trailing && <span className="dt-card-trailing">{parts.trailing}</span>}
              </button>
            </li>
          )
        })}
      </ul>
      {(pages > 1 || footnote) && (
        <div className="dt-foot">
          <span className="dt-range">
            {pages > 1
              ? `${(current * pageSize + 1).toLocaleString()}–${Math.min(sorted.length, (current + 1) * pageSize).toLocaleString()} of ${sorted.length.toLocaleString()}`
              : footnote}
          </span>
          {pages > 1 && (
            <span className="dt-pager">
              <button type="button" className="btn btn-sm" disabled={current === 0} onClick={() => setPage(current - 1)}>
                <Ic name="chevron-left" size={14} />
                Previous
              </button>
              <button type="button" className="btn btn-sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
                Next
                <Ic name="chevron-right" size={14} />
              </button>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
