import type { NotionPage } from "./sdk"
import { type ReactNode, useState } from "react"
import { hashIndex, text, type Tone, tone as toneOf } from "./lib"

export type IconName =
  | "overview" | "accounts" | "opportunities" | "calls" | "tickets" | "activities" | "journeys"
  | "search" | "plus" | "close" | "chevron-right" | "chevron-left" | "chevron-down" | "external"
  | "panel" | "expand" | "mic" | "stop" | "desktop" | "mobile" | "check" | "alert" | "info"
  | "edit" | "archive" | "sort-up" | "sort-down" | "sort" | "brand" | "home" | "more"

const PATHS: Record<IconName, ReactNode> = {
  overview: (
    <>
      <rect x="3.5" y="3.5" width="7" height="9" rx="1.2" />
      <rect x="13.5" y="3.5" width="7" height="5" rx="1.2" />
      <rect x="13.5" y="11.5" width="7" height="9" rx="1.2" />
      <rect x="3.5" y="15.5" width="7" height="5" rx="1.2" />
    </>
  ),
  accounts: <path d="M3.5 20h17M5.5 20V5.5l6.5-2 6.5 2V20M9 8h.01M15 8h.01M9 12h.01M15 12h.01M10 20v-4h4v4" />,
  opportunities: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 13h17" />
    </>
  ),
  calls: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="m10 9 5 3-5 3z" />
    </>
  ),
  tickets: (
    <>
      <path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4V7Z" />
      <path d="M14 7v10" strokeDasharray="2 2.5" />
    </>
  ),
  activities: (
    <>
      <rect x="4" y="5.5" width="16" height="14" rx="2" />
      <path d="M8 3.5v4M16 3.5v4M4 10h16" />
    </>
  ),
  journeys: (
    <>
      <circle cx="6" cy="6" r="2" />
      <circle cx="18" cy="18" r="2" />
      <path d="M8 6h5a4 4 0 0 1 0 8h-2a4 4 0 0 0 0 4h5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  "chevron-right": <path d="m9 6 6 6-6 6" />,
  "chevron-left": <path d="m15 6-6 6 6 6" />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  external: <path d="M14 5h5v5M19 5l-8 8M11 6H6.5A1.5 1.5 0 0 0 5 7.5v10A1.5 1.5 0 0 0 6.5 19h10a1.5 1.5 0 0 0 1.5-1.5V13" />,
  panel: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M14.5 4.5v15" />
    </>
  ),
  expand: <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />,
  mic: (
    <>
      <rect x="9" y="3.5" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
    </>
  ),
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />,
  desktop: (
    <>
      <rect x="3.5" y="4.5" width="17" height="12" rx="1.5" />
      <path d="M9 20h6M12 16.5V20" />
    </>
  ),
  mobile: (
    <>
      <rect x="7.5" y="3.5" width="9" height="17" rx="2" />
      <path d="M11 17.5h2" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  alert: <path d="M12 4.5 3.5 19h17L12 4.5ZM12 10v4M12 16.6v.1" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 7.9v.1" />
    </>
  ),
  edit: <path d="m4.5 19.5 1-4L16 5a2.1 2.1 0 0 1 3 3L8.5 18.5l-4 1ZM14.5 6.5l3 3" />,
  archive: (
    <>
      <rect x="3.5" y="4.5" width="17" height="4" rx="1" />
      <path d="M5 8.5V18a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V8.5M10 12.5h4" />
    </>
  ),
  "sort-up": <path d="M12 19V5M6 11l6-6 6 6" />,
  "sort-down": <path d="M12 5v14M6 13l6 6 6-6" />,
  sort: <path d="m8 9 4-4 4 4M8 15l4 4 4-4" />,
  brand: <path d="M5 7h14M7.5 12h9M10 17h4" />,
  home: <path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-3.75v-6h-5.5v6H5.5A1.5 1.5 0 0 1 4 19v-8.5Z" />,
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.4" />
      <circle cx="12" cy="12" r="1.4" />
      <circle cx="18.5" cy="12" r="1.4" />
    </>
  ),
}

export function Ic({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="ic"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "brand" ? 2.4 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  )
}

const TINTS: Tone[] = ["blue", "green", "orange", "purple", "red", "gray"]

/** Record avatar: the page's icon when it has one, otherwise a tinted initial. */
export function Avatar({
  page,
  fallback,
  size = "sm",
}: {
  page: NotionPage | null | undefined
  fallback?: NotionPage | null
  size?: "sm" | "md" | "lg"
}) {
  const [attempt, setAttempt] = useState(0)
  const icon = page?.icon
  const other = fallback?.icon
  const urlOf = (i: typeof icon) =>
    i?.type === "external" ? i.external.url : i?.type === "file" ? i.file.url : i?.type === "custom_emoji" ? i.customEmoji.url : undefined
  const urls = [urlOf(icon), urlOf(other)].filter((u, i, arr): u is string => !!u && arr.indexOf(u) === i)
  const emoji = other?.type === "emoji" ? other.emoji : icon?.type === "emoji" ? icon.emoji : ""
  const label = (fallback ? text(fallback, "name") : page ? text(page, "name") : "?").trim()
  const initial = label.slice(0, 1).toUpperCase() || "?"
  const tint = TINTS[hashIndex(label, TINTS.length)]
  return (
    <span className={`avatar avatar-${size} ${urls[attempt] ? "" : `tone-${tint}`}`} aria-hidden="true">
      {urls[attempt] ? (
        <img src={urls[attempt]} alt="" referrerPolicy="no-referrer" onError={() => setAttempt(n => n + 1)} />
      ) : (
        emoji || initial
      )}
    </span>
  )
}

export function KindIcon({ kind, size = "sm" }: { kind: "call" | "ticket" | "activity"; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={`avatar avatar-${size} kind-icon`} aria-hidden="true">
      <Ic name={kind === "call" ? "calls" : kind === "ticket" ? "tickets" : "activities"} size={size === "sm" ? 14 : 20} />
    </span>
  )
}

/** Status chip. The label always carries the meaning; color is supporting. */
export function Chip({ value, label, empty = "—" }: { value: string; label?: string; empty?: string }) {
  if (!value) return <span className="muted">{empty}</span>
  return (
    <span className={`chip tone-${toneOf(value)}`} title={value}>
      <span className="chip-label">{label ?? value}</span>
    </span>
  )
}

/** Lighter-weight status: a dot plus plain text, for secondary columns. */
export function Status({ value, label, empty = "—" }: { value: string; label?: string; empty?: string }) {
  if (!value) return <span className="muted">{empty}</span>
  return (
    <span className={`status tone-${toneOf(value)}`}>
      <i className="dot" aria-hidden="true" />
      {label ?? value}
    </span>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  )
}
