import type { NotionPage } from "./sdk"

export type Tab = "Overview" | "Accounts" | "Opportunities" | "Calls" | "Tickets" | "Activities" | "Journeys"
export type ListTab = Exclude<Tab, "Overview" | "Journeys">
export type Kind = "account" | "deal" | "call" | "ticket"
export type RowKind = Kind | "activity"
export type DetailTab = "Overview" | "Accounts" | "Opportunities" | "Calls" | "Tickets" | "Activities"
export type Tone = "green" | "blue" | "purple" | "orange" | "red" | "gray"

export const localDate = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/**
 * Plain text of title / rich_text entries. Notion returns `plain_text`; a page
 * handed straight back from a create/update call may only echo the typed
 * `text.content` that was written, so fall back to that.
 */
export const plain = (items: readonly unknown[]) =>
  items
    .map(item => {
      const x = item as { plain_text?: string; plainText?: string; text?: { content?: string } }
      return x.plainText ?? x.plain_text ?? x.text?.content ?? ""
    })
    .join("")

export const text = (p: NotionPage, k: string) => {
  const v = p.getPropertyByKey(k)
  if (!v) return ""
  if (v.restricted) return "Restricted"
  if (v.type === "title") return plain(v.title)
  if (v.type === "rich_text") return plain(v.richText)
  if (v.type === "select") return v.select?.name ?? ""
  return ""
}

export const rawDate = (p: NotionPage, k: string) => {
  const v = p.getPropertyByKey(k)
  return v?.type === "date" ? (v.date?.start ?? "") : ""
}

export const formatDate = (raw: string) => {
  if (!raw) return ""
  const parsed = new Date(raw.includes("T") ? raw : raw + "T12:00:00Z")
  return Number.isNaN(parsed.valueOf())
    ? raw
    : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(parsed)
}

export const date = (p: NotionPage, k: string) => formatDate(rawDate(p, k))

export const num = (p: NotionPage, k: string) => {
  const v = p.getPropertyByKey(k)
  return v?.type === "number" ? v.number : null
}

export const id = (s: string) => s.replaceAll("-", "")

export const rel = (p: NotionPage, k: string) => {
  const v = p.getPropertyByKey(k)
  return v?.type === "relation" && !v.restricted ? v.relation.map(x => id(x.id)) : []
}

export const money = (n: number | null, c = "USD") => {
  if (n === null) return "—"
  if (!c) return `${n.toLocaleString()} (currency unspecified)`
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: c, maximumFractionDigits: 0 }).format(n)
  } catch {
    return `${c} ${n.toLocaleString()}`
  }
}

/** Short currency for tight spaces, e.g. $1.2M. Falls back to the full format for unknown currencies. */
export const compactMoney = (n: number | null, c = "USD") => {
  if (n === null) return "—"
  if (!c) return money(n, c)
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: c, notation: "compact", maximumFractionDigits: 1 }).format(n)
  } catch {
    return money(n, c)
  }
}

export const activeStages = ["Lead", "Discovery", "Proof of Concept", "Negotiation/Contract Review", "Contract Sent", "At-Risk"]
export const pathStages = ["Lead", "Discovery", "Proof of Concept", "Negotiation/Contract Review", "Contract Sent"]

export const STAGE_ORDER = [...pathStages, "At-Risk", "Closed Won", "Closed Lost"]
export const PRIORITY_ORDER = ["Urgent", "High", "Normal", "Low"]

export const shortStage = (s: string) =>
  s === "Negotiation/Contract Review" ? "Negotiation" : s === "Proof of Concept" ? "Proof of concept" : s || "No stage"

const TONES: Record<string, Tone> = {
  // Account type
  Customer: "green",
  "Prospecting - Opportunity": "blue",
  "Prospect - Nurture": "gray",
  Churned: "red",
  // Health
  Healthy: "green",
  "At Risk": "orange",
  Cold: "gray",
  // Stage
  Lead: "gray",
  Discovery: "blue",
  "Proof of Concept": "purple",
  "Negotiation/Contract Review": "orange",
  "Contract Sent": "blue",
  "At-Risk": "red",
  "Closed Won": "green",
  "Closed Lost": "red",
  // Ticket status and priority
  Open: "blue",
  Pending: "orange",
  Closed: "gray",
  Solved: "green",
  Urgent: "red",
  High: "orange",
  Normal: "gray",
  Low: "gray",
  // Forecast
  Commit: "green",
  "Best Case": "blue",
  Pipeline: "gray",
  Omitted: "gray",
}
export const tone = (value: string): Tone => TONES[value] ?? "gray"

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i
export const isUuid = (s: string) => UUID.test(s.trim())

export const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString()} ${n === 1 ? one : many}`

export const kindLabel = (k: Kind) =>
  k === "account" ? "Account" : k === "deal" ? "Opportunity" : k === "call" ? "Gong call" : "Zendesk ticket"

export const tabForKind = (k: Kind): Tab =>
  k === "account" ? "Accounts" : k === "deal" ? "Opportunities" : k === "call" ? "Calls" : "Tickets"

export const hashIndex = (s: string, mod: number) => {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h % mod
}
