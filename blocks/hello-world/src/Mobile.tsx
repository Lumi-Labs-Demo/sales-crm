import type { NotionPage } from "./sdk"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import type { ActivityContext } from "./ActivityDialog"
import type { SearchEntry } from "./GlobalSearch"
import Journey from "./Journey"
import {
  compactMoney, date, type DetailTab, type Kind, kindLabel, type ListTab, money, num, pathStages, plural, PRIORITY_ORDER, rawDate,
  type RowKind, shortStage, STAGE_ORDER, type Tab, text,
} from "./lib"
import { Avatar, Chip, Empty, Ic, type IconName, KindIcon, Status } from "./ui"

/*
 * The phone experience. It is a separate screen tree, not the desktop layout
 * squeezed down: a bottom tab bar, a centre "log activity" action, large-title
 * lists with filter pills, pushed record screens, and bottom sheets.
 * All data, relationships, and write actions come from App through `crm`.
 */

type ListModel = {
  rowKind: RowKind
  input: NotionPage[]
  filterKey: string
  options: string[]
  needle: string
  /** Rows matching the search text, before the pill filter. */
  found: NotionPage[]
  matches: NotionPage[]
  filtered: boolean
  truncated: boolean
}
type OverviewModel = {
  stageRows: { stage: string; count: number; value: number }[]
  maxValue: number
  atRisk: NotionPage[]
  largest: NotionPage[]
  recentCalls: NotionPage[]
  priorityTickets: NotionPage[]
  accounts: number
  customers: number
  customerArr: number
  atRiskArr: number
  pipeline: number
  openDeals: number
  excluded: number
}
type RelatedTab = Exclude<DetailTab, "Overview">

export type Crm = {
  user: { name: string; email: string; avatar: string; initials: string }
  counts: Record<ListTab, number>
  tab: Tab
  filter: string
  search: string
  selected: NotionPage | null
  kind: Kind
  detailTab: DetailTab
  detailTabs: DetailTab[]
  error: string
  go: (tab: Tab, filter?: string) => void
  setFilter: (value: string) => void
  setSearch: (value: string) => void
  choose: (page: NotionPage, kind: Kind) => void
  close: () => void
  setDetailTab: (tab: DetailTab) => void
  openFromSearch: (page: NotionPage, kind: Kind) => void
  navigate: (page: NotionPage) => Promise<void>
  logActivity: (initial?: ActivityContext) => void
  list: (tab: ListTab) => ListModel
  overview: () => OverviewModel
  accountFor: (deal: NotionPage) => NotionPage | undefined
  recordAccounts: (page: NotionPage, kind: Kind) => NotionPage[]
  activityAccount: (activity: NotionPage) => NotionPage | undefined
  activityDeal: (activity: NotionPage) => NotionPage | undefined
  properties: (page: NotionPage, kind: Kind) => [string, ReactNode][]
  recordSubtitle: (page: NotionPage, kind: Kind) => string
  relatedRows: (page: NotionPage, kind: Kind, tab: DetailTab) => NotionPage[]
  related: Record<RelatedTab, { kind: RowKind; title: string; empty: string; note?: string }>
  ticketNote: (page: NotionPage) => ReactNode
  searchEntries: SearchEntry[]
  partialBanner: ReactNode
  activitiesError: string
  activitiesLoading: boolean
}

const PAGE = 30
const TAB_TITLE: Record<Tab, string> = {
  Overview: "Home", Accounts: "Accounts", Opportunities: "Opportunities", Calls: "Calls", Tickets: "Tickets", Activities: "Activities", Journeys: "Journeys",
}
const NOUN: Record<ListTab, [string, string]> = {
  Accounts: ["account", "accounts"],
  Opportunities: ["opportunity", "opportunities"],
  Calls: ["call", "calls"],
  Tickets: ["ticket", "tickets"],
  Activities: ["activity", "activities"],
}
const FILTER_ORDER: Record<string, string[]> = {
  type: ["Customer", "Prospecting - Opportunity", "Prospect - Nurture", "Churned"],
  stage: STAGE_ORDER,
  status: ["Open", "Pending", "Solved", "Closed"],
}
/** Properties promoted to the stat tiles at the top of a record; the rest stay in Details. */
const TILES: Record<Kind, Record<string, { label: string; key: string }>> = {
  account: {
    "Annual recurring revenue": { label: "ARR", key: "arr" },
    Health: { label: "Health", key: "health" },
    Tier: { label: "Tier", key: "tier" },
  },
  deal: { "Deal value": { label: "Value", key: "value" }, "Forecast category": { label: "Forecast", key: "forecast" } },
  call: {},
  ticket: { Status: { label: "Status", key: "status" }, Priority: { label: "Priority", key: "priority" } },
}

type Sorter = { key: string; label: string; compare: (a: NotionPage, b: NotionPage) => number }
const byText = (key: string) => (a: NotionPage, b: NotionPage) => text(a, key).localeCompare(text(b, key), undefined, { numeric: true })
const byNumber = (key: string, dir: 1 | -1) => (a: NotionPage, b: NotionPage) => {
  const x = num(a, key)
  const y = num(b, key)
  return x === null || y === null ? (x === y ? 0 : x === null ? 1 : -1) : (x - y) * dir // Empty values stay last.
}
const byDate = (key: string, dir: 1 | -1) => (a: NotionPage, b: NotionPage) => {
  const x = rawDate(a, key)
  const y = rawDate(b, key)
  return !x || !y ? (x === y ? 0 : !x ? 1 : -1) : x.localeCompare(y) * dir
}
const byOrder = (key: string, order: string[]) => (a: NotionPage, b: NotionPage) => {
  const at = (p: NotionPage) => {
    const i = order.indexOf(text(p, key))
    return i < 0 ? order.length : i
  }
  return at(a) - at(b)
}
const SORTS: Record<RowKind, Sorter[]> = {
  account: [
    { key: "name", label: "Name (A–Z)", compare: byText("name") },
    { key: "arr-desc", label: "ARR (high to low)", compare: byNumber("arr", -1) },
    { key: "arr-asc", label: "ARR (low to high)", compare: byNumber("arr", 1) },
  ],
  deal: [
    { key: "value-desc", label: "Value (high to low)", compare: byNumber("value", -1) },
    { key: "value-asc", label: "Value (low to high)", compare: byNumber("value", 1) },
    { key: "stage", label: "Stage", compare: byOrder("stage", STAGE_ORDER) },
    { key: "name", label: "Name (A–Z)", compare: byText("name") },
  ],
  call: [
    { key: "date-desc", label: "Newest first", compare: byDate("date", -1) },
    { key: "date-asc", label: "Oldest first", compare: byDate("date", 1) },
    { key: "name", label: "Name (A–Z)", compare: byText("name") },
  ],
  ticket: [
    { key: "updated", label: "Recently updated", compare: byDate("updated", -1) },
    { key: "priority", label: "Priority", compare: byOrder("priority", PRIORITY_ORDER) },
    { key: "name", label: "Subject (A–Z)", compare: byText("name") },
  ],
  activity: [
    { key: "date-desc", label: "Newest first", compare: byDate("date", -1) },
    { key: "date-asc", label: "Oldest first", compare: byDate("date", 1) },
    { key: "name", label: "Name (A–Z)", compare: byText("name") },
  ],
}
const SEARCH_GROUPS: { kind: Kind; label: string; tab: ListTab }[] = [
  { kind: "account", label: "Accounts", tab: "Accounts" },
  { kind: "deal", label: "Opportunities", tab: "Opportunities" },
  { kind: "call", label: "Calls", tab: "Calls" },
  { kind: "ticket", label: "Tickets", tab: "Tickets" },
]
const SEARCH_LIMIT = 6

const greeting = () => {
  const hour = new Date().getHours()
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
}
const today = () => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date())

/** Bottom sheet with a grab handle. Closes on scrim tap or Escape. */
function Sheet({ title, note, onClose, footer, children }: { title: string; note?: string; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  return (
    <div className="m-scrim" onClick={onClose}>
      <section
        className="m-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => {
          if (e.key === "Escape") onClose()
        }}
      >
        <header className="m-sheet-head">
          <div>
            <h2>{title}</h2>
            {note && <p>{note}</p>}
          </div>
          <button type="button" className="m-icon-btn" aria-label="Close" onClick={onClose} autoFocus>
            <Ic name="close" size={20} />
          </button>
        </header>
        <div className="m-sheet-body">{children}</div>
        {footer && <footer className="m-sheet-foot">{footer}</footer>}
      </section>
    </div>
  )
}

type RowParts = { leading: ReactNode; title: string; sub?: string; note?: string; value?: ReactNode; badge?: ReactNode }

function Row({ parts, onClick }: { parts: RowParts; onClick: () => void }) {
  return (
    <button type="button" className="m-row" onClick={onClick}>
      {parts.leading}
      <span className="m-row-main">
        <span className="m-row-title">{parts.title}</span>
        {parts.sub && <span className="m-row-sub">{parts.sub}</span>}
        {parts.note && <span className="m-row-sub m-row-note">{parts.note}</span>}
      </span>
      {(parts.value || parts.badge) && (
        <span className="m-row-end">
          {parts.value && <span className="m-row-value">{parts.value}</span>}
          {parts.badge}
        </span>
      )}
    </button>
  )
}

function Section({
  title, count, note, action, children,
}: {
  title: string
  count?: number
  note?: string
  action?: { label: string; onClick: () => void; icon?: IconName }
  children: ReactNode
}) {
  return (
    <section className="m-section" aria-label={title}>
      <header className="m-section-head">
        <div>
          <h2>
            {title}
            {count !== undefined && <span className="m-section-count">{count.toLocaleString()}</span>}
          </h2>
          {note && <p>{note}</p>}
        </div>
        {action && (
          <button type="button" className="m-link" onClick={action.onClick}>
            {action.icon && <Ic name={action.icon} size={16} />}
            {action.label}
          </button>
        )}
      </header>
      {children}
    </section>
  )
}

export function MobileApp({ crm }: { crm: Crm }) {
  const { tab, selected, kind } = crm
  const rootScroll = useRef<HTMLDivElement>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const [backTo, setBackTo] = useState<"Home" | "More">("More")
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState("")
  const [sortOpen, setSortOpen] = useState<RowKind | null>(null)
  const [sorts, setSorts] = useState<Record<RowKind, string>>({
    account: "name", deal: "value-desc", call: "date-desc", ticket: "updated", activity: "date-desc",
  })
  const [shown, setShown] = useState<{ key: string; count: number }>({ key: "", count: PAGE })
  const [trail, setTrail] = useState<{ page: NotionPage; kind: Kind }[]>([])
  const [activity, setActivity] = useState<NotionPage | null>(null)

  const isSub = tab === "Calls" || tab === "Tickets" || tab === "Activities" || tab === "Journeys"
  const section = moreOpen ? "More" : tab === "Overview" ? "Home" : tab === "Accounts" ? "Accounts" : tab === "Opportunities" ? "Deals" : backTo

  /* ---------- Navigation ---------- */
  const root = (t: Tab, filter?: string) => {
    setMoreOpen(false)
    setTrail([])
    crm.go(t, filter)
    rootScroll.current?.scrollTo({ top: 0 })
  }
  const openSub = (t: Tab, from: "Home" | "More") => {
    setBackTo(from)
    root(t)
  }
  const showMore = () => {
    setTrail([])
    crm.close()
    setMoreOpen(true)
    rootScroll.current?.scrollTo({ top: 0 })
  }
  const open = (page: NotionPage, k: Kind) => {
    if (selected) setTrail(old => [...old, { page: selected, kind }])
    crm.choose(page, k)
  }
  const back = () => {
    const previous = trail[trail.length - 1]
    if (previous) {
      setTrail(trail.slice(0, -1))
      crm.choose(previous.page, previous.kind)
    } else crm.close()
  }
  const openRow = (k: RowKind, p: NotionPage) => (k === "activity" ? setActivity(p) : open(p, k))
  const logHere = () =>
    crm.logActivity(selected && (kind === "account" || kind === "deal") ? { kind: kind === "account" ? "account" : "opportunity", id: selected.id } : undefined)

  /* ---------- Rows ---------- */
  const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" · ")
  // `omit` is the name of the record being viewed, so its related rows don't repeat it.
  const rowFor = (k: RowKind, p: NotionPage, omit = ""): RowParts => {
    const other = (ac: NotionPage | undefined) => (ac && text(ac, "name") !== omit ? text(ac, "name") : "")
    if (k === "account")
      return {
        leading: <Avatar key={p.id} page={p} size="md" />,
        title: text(p, "name") || "Untitled account",
        sub: join(text(p, "type"), text(p, "segment")) || "Account",
        value: num(p, "arr") === null ? undefined : money(num(p, "arr")),
        badge: text(p, "health") ? <Status value={text(p, "health")} /> : undefined,
      }
    if (k === "deal") {
      const ac = crm.accountFor(p)
      return {
        leading: <Avatar key={p.id} page={p} fallback={ac} size="md" />,
        title: text(p, "name") || "Untitled opportunity",
        sub: !ac ? "No linked account" : other(ac) || join(text(p, "forecast")) || "Opportunity",
        value: money(num(p, "value"), text(p, "currency")),
        badge: <Chip value={text(p, "stage")} label={shortStage(text(p, "stage"))} empty="No stage" />,
      }
    }
    if (k === "call") {
      const ac = crm.recordAccounts(p, "call")[0]
      return {
        leading: <KindIcon kind="call" size="md" />,
        title: text(p, "name") || "Untitled call",
        sub: join(date(p, "date") || "Date not set", ac ? other(ac) : "No linked account"),
      }
    }
    if (k === "ticket") {
      const ac = crm.recordAccounts(p, "ticket")[0]
      return {
        leading: <KindIcon kind="ticket" size="md" />,
        title: text(p, "name") || "Untitled ticket",
        sub: join(`#${text(p, "ticketId") || "—"}`, ac ? other(ac) : "No CRM match"),
        value: <Chip value={text(p, "status")} empty="No status" />,
        badge: text(p, "priority") ? <Status value={text(p, "priority")} /> : undefined,
      }
    }
    const ac = crm.activityAccount(p)
    return {
      leading: <KindIcon kind="activity" size="md" />,
      title: text(p, "name") || "Untitled activity",
      sub: join(date(p, "date") || "Date not set", other(ac)),
      note: text(p, "notes"),
    }
  }
  const rows = (k: RowKind, items: NotionPage[], omit = "") => (
    <ul className="m-rows">
      {items.map(p => (
        <li key={p.id}>
          <Row parts={rowFor(k, p, omit)} onClick={() => openRow(k, p)} />
        </li>
      ))}
    </ul>
  )
  const userBadge = (
    <span className="user m-user" title={crm.user.name || crm.user.email || "Current user"}>
      {crm.user.avatar ? <img src={crm.user.avatar} alt="" referrerPolicy="no-referrer" /> : crm.user.initials}
    </span>
  )
  const searchButton = (
    <button type="button" className="m-icon-btn" aria-label="Search all records" onClick={() => setSearching(true)}>
      <Ic name="search" size={22} />
    </button>
  )

  /* ---------- Home ---------- */
  const home = () => {
    const m = crm.overview()
    const firstName = crm.user.name.trim().split(/\s+/)[0]
    const segments = m.stageRows.filter(r => r.value > 0)
    const quick: { label: string; icon: IconName; onClick: () => void; primary?: boolean }[] = [
      { label: "Log activity", icon: "plus", onClick: () => crm.logActivity(), primary: true },
      { label: "Calls", icon: "calls", onClick: () => openSub("Calls", "Home") },
      { label: "Tickets", icon: "tickets", onClick: () => openSub("Tickets", "Home") },
      { label: "Activities", icon: "activities", onClick: () => openSub("Activities", "Home") },
    ]
    return (
      <>
        <header className="m-home-head">
          <div>
            <p>{today()}</p>
            <h1>
              {greeting()}
              {firstName ? `, ${firstName}` : ""}
            </h1>
          </div>
          {userBadge}
        </header>
        <button type="button" className="m-search m-search-fake" onClick={() => setSearching(true)}>
          <Ic name="search" size={18} />
          <span>Search accounts, deals, calls, tickets</span>
        </button>
        {crm.partialBanner}
        <button type="button" className="m-hero" onClick={() => root("Opportunities")}>
          <span className="m-hero-label">
            Open pipeline
            <Ic name="chevron-right" size={18} />
          </span>
          <strong className="m-hero-value">{money(m.pipeline)}</strong>
          <span className="m-hero-note">
            {plural(m.openDeals, "active opportunity", "active opportunities")}
            {m.excluded ? ` · ${m.excluded} non-USD excluded` : ""}
          </span>
          {segments.length > 0 && (
            <span className="m-hero-bar" aria-hidden="true">
              {segments.map((r, i) => (
                <i key={r.stage} style={{ flexGrow: r.value, opacity: 0.4 + (0.6 * (i + 1)) / segments.length }} />
              ))}
            </span>
          )}
        </button>
        <div className="m-stats">
          <button type="button" className="m-stat" onClick={() => root("Accounts", "Customer")}>
            <span>Customer ARR</span>
            <strong>{compactMoney(m.customerArr)}</strong>
            <small>{plural(m.customers, "customer")}</small>
          </button>
          <button type="button" className="m-stat" onClick={() => root("Accounts")}>
            <span>Accounts</span>
            <strong>{m.accounts.toLocaleString()}</strong>
            <small>All types</small>
          </button>
          <button type="button" className="m-stat" onClick={() => root("Accounts", "Customer")}>
            <span>At risk</span>
            <strong>{m.atRisk.length.toLocaleString()}</strong>
            <small>{compactMoney(m.atRiskArr)} ARR</small>
          </button>
        </div>
        <div className="m-quick" role="group" aria-label="Quick actions">
          {quick.map(q => (
            <button type="button" key={q.label} onClick={q.onClick}>
              <span className={`m-quick-icon ${q.primary ? "is-primary" : ""}`}>
                <Ic name={q.icon} size={22} />
              </span>
              {q.label}
            </button>
          ))}
        </div>
        <Section
          title="At-risk customers"
          note={m.atRisk.length ? `${plural(m.atRisk.length, "customer")} · ${money(m.atRiskArr)} ARR` : undefined}
          action={{ label: "Customers", onClick: () => root("Accounts", "Customer") }}
        >
          <div className="m-card">{m.atRisk.length ? rows("account", m.atRisk.slice(0, 3)) : <p className="m-empty-line">No customers are marked at risk.</p>}</div>
        </Section>
        <Section
          title="Priority tickets"
          note={m.priorityTickets.length ? plural(m.priorityTickets.length, "open urgent or high ticket") : undefined}
          action={{ label: "All tickets", onClick: () => openSub("Tickets", "Home") }}
        >
          <div className="m-card">
            {m.priorityTickets.length ? rows("ticket", m.priorityTickets.slice(0, 3)) : <p className="m-empty-line">No open urgent or high-priority tickets.</p>}
          </div>
        </Section>
        <Section title="Pipeline by stage" note="Open opportunities · USD value" action={{ label: "All deals", onClick: () => root("Opportunities") }}>
          <div className="m-card">
            <ul className="m-rows m-stages">
              {m.stageRows.map(r => (
                <li key={r.stage}>
                  <button type="button" className="m-stage" onClick={() => root("Opportunities", r.stage)}>
                    <span className="m-stage-top">
                      <Status value={r.stage} label={shortStage(r.stage)} />
                      <span className="m-stage-count">{plural(r.count, "deal")}</span>
                      <strong>{money(r.value)}</strong>
                    </span>
                    <span className="bar" aria-hidden="true">
                      <span className={`tone-${r.stage === "At-Risk" ? "red" : "blue"}`} style={{ width: `${(r.value / m.maxValue) * 100}%` }} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Section>
        <Section title="Largest open deals" action={{ label: "All deals", onClick: () => root("Opportunities") }}>
          <div className="m-card">{m.largest.length ? rows("deal", m.largest.slice(0, 5)) : <p className="m-empty-line">No open opportunities yet.</p>}</div>
        </Section>
        <Section title="Recent calls" action={{ label: "All calls", onClick: () => openSub("Calls", "Home") }}>
          <div className="m-card">{m.recentCalls.length ? rows("call", m.recentCalls.slice(0, 4)) : <p className="m-empty-line">No calls yet.</p>}</div>
        </Section>
      </>
    )
  }

  /* ---------- Lists ---------- */
  const list = (t: ListTab) => {
    const model = crm.list(t)
    const sorter = SORTS[model.rowKind].find(s => s.key === sorts[model.rowKind]) ?? SORTS[model.rowKind][0]
    const sorted = [...model.matches].sort(sorter.compare)
    const key = `${t}|${model.needle}|${crm.filter}|${sorter.key}`
    const limit = shown.key === key ? shown.count : PAGE
    const order = FILTER_ORDER[model.filterKey] ?? []
    const pills = [...model.options].sort((x, y) => (order.indexOf(x) + 1 || 99) - (order.indexOf(y) + 1 || 99) || x.localeCompare(y))
    const [one, many] = NOUN[t]
    const total = plural(model.input.length, one, many) + (model.truncated ? " loaded" : "")
    return (
      <>
        <header className="m-title">
          <h1>{TAB_TITLE[t]}</h1>
          {!isSub && searchButton}
        </header>
        <div className="m-tools">
          <label className="m-search">
            <Ic name="search" size={18} />
            <input
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              aria-label={`Filter ${t.toLowerCase()}`}
              placeholder={`Filter ${t.toLowerCase()}`}
              value={crm.search}
              onChange={e => crm.setSearch(e.target.value)}
            />
            {crm.search && (
              <button type="button" className="m-clear" aria-label="Clear filter text" onClick={() => crm.setSearch("")}>
                <Ic name="close" size={14} />
              </button>
            )}
          </label>
          {model.filterKey && (
            <div className="m-pills" role="group" aria-label={`Filter by ${model.filterKey}`}>
              {["All", ...pills].map(value => {
                const count = value === "All" ? model.found.length : model.found.filter(x => text(x, model.filterKey) === value).length
                return (
                  <button type="button" key={value} className="m-pill" aria-pressed={crm.filter === value} onClick={() => crm.setFilter(value)}>
                    {value === "All" ? "All" : model.filterKey === "stage" ? shortStage(value) : value}
                    <span>{count.toLocaleString()}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <div className="m-list-meta">
          <span role="status">{model.filtered ? `${sorted.length.toLocaleString()} of ${total}` : total}</span>
          <button type="button" className="m-link" onClick={() => setSortOpen(model.rowKind)} aria-label={`Sort: ${sorter.label}`}>
            <Ic name="sort" size={16} />
            {sorter.label}
          </button>
        </div>
        {crm.partialBanner}
        {t === "Activities" && crm.activitiesError && (
          <div className="banner banner-error" role="alert">
            <Ic name="alert" />
            <span>Activities couldn’t be loaded: {crm.activitiesError}. Check access to the Activities database.</span>
          </div>
        )}
        {sorted.length ? (
          <>
            <div className="m-card">{rows(model.rowKind, sorted.slice(0, limit))}</div>
            {sorted.length > limit && (
              <button type="button" className="m-btn m-more" onClick={() => setShown({ key, count: limit + PAGE })}>
                Show {Math.min(PAGE, sorted.length - limit)} more
              </button>
            )}
            {t === "Tickets" && <p className="m-footnote">CRM links are matched by unique ticket ID and subject. Unmatched tickets remain visible.</p>}
          </>
        ) : (
          <div className="m-card">
            {t === "Activities" && !model.filtered && !crm.activitiesError ? (
              <Empty title={crm.activitiesLoading ? "Loading activities…" : "No activities logged yet"}>
                {crm.activitiesLoading ? undefined : "Tap + to log a customer meeting."}
              </Empty>
            ) : (
              <Empty title="No records found">Try another search or filter.</Empty>
            )}
            {model.filtered && (
              <button type="button" className="m-btn m-empty-action" onClick={() => { crm.setSearch(""); crm.setFilter("All") }}>
                Clear filters
              </button>
            )}
          </div>
        )}
      </>
    )
  }

  /* ---------- More ---------- */
  const more = () => {
    const item = (t: Tab, icon: IconName, note: string, trailing?: ReactNode) => (
      <li key={t}>
        <button type="button" className="m-row m-menu-row" onClick={() => openSub(t, "More")}>
          <span className="avatar avatar-md kind-icon" aria-hidden="true">
            <Ic name={icon} size={20} />
          </span>
          <span className="m-row-main">
            <span className="m-row-title">{TAB_TITLE[t]}</span>
            <span className="m-row-sub">{note}</span>
          </span>
          <span className="m-menu-end">
            {trailing}
            <Ic name="chevron-right" size={18} />
          </span>
        </button>
      </li>
    )
    const count = (t: ListTab) => <span className="m-menu-count">{crm.counts[t].toLocaleString()}</span>
    return (
      <>
        <header className="m-title">
          <h1>More</h1>
          {searchButton}
        </header>
        <div className="m-card m-profile">
          {userBadge}
          <div>
            <strong>{crm.user.name || "Signed in"}</strong>
            {crm.user.email && <span>{crm.user.email}</span>}
          </div>
        </div>
        <Section title="Engagement">
          <div className="m-card">
            <ul className="m-rows">
              {item("Calls", "calls", "Gong calls and linked records", count("Calls"))}
              {item("Tickets", "tickets", "Zendesk support tickets", count("Tickets"))}
              {item("Activities", "activities", "Logged customer meetings", count("Activities"))}
            </ul>
          </div>
        </Section>
        <Section title="Automation">
          <div className="m-card">
            <ul className="m-rows">{item("Journeys", "journeys", "Stage-based actions", <span className="chip tone-gray">Design only</span>)}</ul>
          </div>
        </Section>
      </>
    )
  }

  /* ---------- Record ---------- */
  const stageCard = (p: NotionPage) => {
    const stage = text(p, "stage")
    const at = pathStages.indexOf(stage)
    const closed = stage === "Closed Won" ? "won" : stage === "Closed Lost" ? "lost" : ""
    const next = at >= 0 && at < pathStages.length - 1 ? pathStages[at + 1] : at === pathStages.length - 1 ? "Closed" : ""
    return (
      <section className="m-card m-stage-card" aria-label="Opportunity stage">
        <div className="m-stage-card-top">
          <div>
            <span>Stage</span>
            <strong>{shortStage(stage)}</strong>
          </div>
          {closed ? (
            <Chip value={stage} label={closed === "won" ? "Won" : "Lost"} />
          ) : stage === "At-Risk" ? (
            <Chip value="At-Risk" label="Marked at risk" />
          ) : at >= 0 ? (
            <span className="m-stage-step">
              Step {at + 1} of {pathStages.length}
            </span>
          ) : null}
        </div>
        {(at >= 0 || closed) && (
          <ol className={`m-progress ${closed ? `is-${closed}` : ""}`} aria-hidden="true">
            {pathStages.map((s, i) => (
              <li key={s} className={closed || i < at ? "is-done" : i === at ? "is-current" : ""} />
            ))}
          </ol>
        )}
        {next && <p>Next: {shortStage(next)}</p>}
      </section>
    )
  }
  const record = (p: NotionPage) => {
    const props = crm.properties(p, kind)
    // Empty values are left out of the tiles and stay in Details as a dash.
    const isTile = (label: string) => {
      const tile = TILES[kind][label]
      return !!tile && (!!text(p, tile.key) || num(p, tile.key) !== null)
    }
    const tiles = props.filter(([label]) => isTile(label))
    const details = props.filter(([label]) => !isTile(label) && !(kind === "deal" && label === "Stage"))
    const canLog = kind === "account" || kind === "deal"
    const current = crm.detailTabs.includes(crm.detailTab) ? crm.detailTab : "Overview"
    const relatedTabs = crm.detailTabs.filter((t): t is RelatedTab => t !== "Overview")
    const about = kind === "account" ? text(p, "description") : ""
    const relatedSection = (t: RelatedTab, preview: boolean) => {
      const spec = crm.related[t]
      const all = crm.relatedRows(p, kind, t)
      const key = `${p.id}|${t}`
      const limit = preview ? 3 : shown.key === key ? shown.count : PAGE
      return (
        <Section
          key={t}
          title={spec.title}
          count={all.length}
          note={spec.note}
          action={t === "Activities" && canLog ? { label: "Log", icon: "plus", onClick: logHere } : undefined}
        >
          <div className="m-card">
            {all.length ? rows(spec.kind, all.slice(0, limit), kind === "account" ? text(p, "name") : "") : <p className="m-empty-line">{spec.empty}</p>}
            {preview && all.length > limit && (
              <button type="button" className="m-see-all" onClick={() => crm.setDetailTab(t)}>
                See all {all.length.toLocaleString()}
                <Ic name="chevron-right" size={16} />
              </button>
            )}
          </div>
          {!preview && all.length > limit && (
            <button type="button" className="m-btn m-more" onClick={() => setShown({ key, count: limit + PAGE })}>
              Show {Math.min(PAGE, all.length - limit)} more
            </button>
          )}
        </Section>
      )
    }
    return (
      <div className="m-screen m-push" key={p.id}>
        <header className="m-nav">
          <button type="button" className="m-back" onClick={back}>
            <Ic name="chevron-left" size={22} />
            {trail.length ? "Back" : TAB_TITLE[tab] === "Opportunities" ? "Deals" : TAB_TITLE[tab]}
          </button>
          <button type="button" className="m-icon-btn" aria-label="Open in Notion" onClick={() => void crm.navigate(p)}>
            <Ic name="external" size={20} />
          </button>
        </header>
        <div className="m-scroll">
          <header className="m-record-head">
            {kind === "account" || kind === "deal" ? (
              <Avatar key={p.id} page={p} fallback={kind === "deal" ? crm.accountFor(p) : null} size="lg" />
            ) : (
              <KindIcon kind={kind} size="lg" />
            )}
            <div>
              <span className="eyebrow">{kindLabel(kind)}</span>
              <h1>{text(p, "name") || "Untitled"}</h1>
              <p>{crm.recordSubtitle(p, kind)}</p>
            </div>
          </header>
          {crm.error && (
            <div className="banner banner-error" role="alert">
              <Ic name="alert" />
              <span>{crm.error}</span>
            </div>
          )}
          {tiles.length > 0 && (
            <dl className={`m-tiles m-tiles-${tiles.length}`}>
              {tiles.map(([label, value]) => (
                <div key={label}>
                  <dt>{TILES[kind][label].label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="m-actions">
            {canLog && (
              <button type="button" className="m-btn m-btn-primary" onClick={logHere}>
                <Ic name="plus" size={18} />
                Log activity
              </button>
            )}
            <button type="button" className="m-btn" onClick={() => void crm.navigate(p)}>
              Open in Notion
              <Ic name="external" size={16} />
            </button>
          </div>
          {kind === "deal" && stageCard(p)}
          <div className="m-tabs" role="group" aria-label="Record sections">
            {crm.detailTabs.map(t => (
              <button type="button" key={t} className="m-pill" aria-pressed={current === t} onClick={() => crm.setDetailTab(t)}>
                {t}
                {t !== "Overview" && <span>{crm.relatedRows(p, kind, t).length.toLocaleString()}</span>}
              </button>
            ))}
          </div>
          {current === "Overview" ? (
            <>
              {(details.length > 0 || kind === "ticket") && (
                <Section title="Details">
                  <div className="m-card">
                    <dl className="props">
                      {details.map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    {kind === "ticket" && crm.ticketNote(p)}
                  </div>
                </Section>
              )}
              {about && (
                <Section title="About">
                  <div className="m-card">
                    <p className="about">{about}</p>
                  </div>
                </Section>
              )}
              {relatedTabs.map(t => relatedSection(t, true))}
            </>
          ) : (
            relatedSection(current, false)
          )}
        </div>
      </div>
    )
  }

  /* ---------- Search ---------- */
  const needle = query.trim().toLowerCase()
  const groups = useMemo(
    () =>
      needle
        ? SEARCH_GROUPS.map(g => {
            const all = crm.searchEntries.filter(e => e.kind === g.kind && e.haystack.includes(needle))
            return { ...g, total: all.length, hits: all.slice(0, SEARCH_LIMIT) }
          }).filter(g => g.hits.length)
        : [],
    [crm.searchEntries, needle],
  )
  const closeSearch = () => {
    setSearching(false)
    setQuery("")
  }
  const searchScreen = (
    <section className="m-search-screen" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={e => { if (e.key === "Escape") closeSearch() }}>
      <header className="m-search-head">
        <label className="m-search">
          <Ic name="search" size={18} />
          <input
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoFocus
            aria-label="Search all records"
            placeholder="Search all records"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" className="m-clear" aria-label="Clear search" onClick={() => setQuery("")}>
              <Ic name="close" size={14} />
            </button>
          )}
        </label>
        <button type="button" className="m-link" onClick={closeSearch}>
          Cancel
        </button>
      </header>
      <div className="m-scroll">
        {!needle ? (
          <Section title="Browse">
            <div className="m-card">
              <ul className="m-rows">
                {SEARCH_GROUPS.map(g => (
                  <li key={g.kind}>
                    <button
                      type="button"
                      className="m-row m-menu-row"
                      onClick={() => {
                        closeSearch()
                        if (g.tab === "Accounts" || g.tab === "Opportunities") root(g.tab)
                        else openSub(g.tab, "Home")
                      }}
                    >
                      <span className="avatar avatar-md kind-icon" aria-hidden="true">
                        <Ic name={g.tab.toLowerCase() as IconName} size={20} />
                      </span>
                      <span className="m-row-main">
                        <span className="m-row-title">{g.label}</span>
                      </span>
                      <span className="m-menu-end">
                        <span className="m-menu-count">{crm.counts[g.tab].toLocaleString()}</span>
                        <Ic name="chevron-right" size={18} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </Section>
        ) : groups.length ? (
          groups.map(g => (
            <Section key={g.kind} title={g.label} note={g.total > SEARCH_LIMIT ? `Top ${SEARCH_LIMIT} of ${g.total.toLocaleString()}` : undefined}>
              <div className="m-card">
                <ul className="m-rows">
                  {g.hits.map(entry => (
                    <li key={entry.page.id}>
                      <Row
                        parts={{
                          leading:
                            entry.kind === "account" || entry.kind === "deal" ? (
                              <Avatar page={entry.page} fallback={entry.fallback} size="md" />
                            ) : (
                              <KindIcon kind={entry.kind} size="md" />
                            ),
                          title: entry.title,
                          sub: entry.meta,
                        }}
                        onClick={() => {
                          closeSearch()
                          setMoreOpen(false)
                          setTrail([])
                          crm.openFromSearch(entry.page, entry.kind)
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            </Section>
          ))
        ) : (
          <Empty title="No results">Nothing matches “{query.trim()}”.</Empty>
        )}
      </div>
    </section>
  )

  /* ---------- Activity sheet ---------- */
  const activitySheet = (x: NotionPage) => {
    const ac = crm.activityAccount(x)
    const deal = crm.activityDeal(x)
    const link = (label: string, page: NotionPage | undefined, k: Kind) => (
      <div>
        <dt>{label}</dt>
        <dd>
          {page ? (
            <button
              type="button"
              className="m-link"
              onClick={() => {
                setActivity(null)
                open(page, k)
              }}
            >
              {text(page, "name") || "Untitled"}
              <Ic name="chevron-right" size={16} />
            </button>
          ) : (
            <span className="muted">—</span>
          )}
        </dd>
      </div>
    )
    return (
      <Sheet
        title={text(x, "name") || "Untitled activity"}
        note={date(x, "date") || "Date not set"}
        onClose={() => setActivity(null)}
        footer={
          <button type="button" className="m-btn" onClick={() => void crm.navigate(x)}>
            Open in Notion
            <Ic name="external" size={16} />
          </button>
        }
      >
        <dl className="props">
          {link("Account", ac, "account")}
          {link("Opportunity", deal, "deal")}
        </dl>
        <div className="m-notes">
          <span>Notes</span>
          <p>{text(x, "notes") || <span className="muted">No notes were added.</span>}</p>
        </div>
      </Sheet>
    )
  }

  // Keep the pushed record from leaving focus behind in the hidden screen.
  useEffect(() => {
    if (selected) (document.activeElement as HTMLElement | null)?.blur?.()
  }, [selected])

  const tabs: { label: "Home" | "Accounts" | "Deals" | "More"; icon: IconName; onClick: () => void }[] = [
    { label: "Home", icon: "home", onClick: () => root("Overview") },
    { label: "Accounts", icon: "accounts", onClick: () => root("Accounts") },
    { label: "Deals", icon: "opportunities", onClick: () => root("Opportunities") },
    { label: "More", icon: "more", onClick: showMore },
  ]
  const tabButton = (t: (typeof tabs)[number]) => (
    <button type="button" key={t.label} className="m-tab" aria-current={section === t.label ? "page" : undefined} onClick={t.onClick}>
      <Ic name={t.icon} size={24} />
      <span>{t.label}</span>
    </button>
  )

  return (
    <>
      <div className="m-body">
        <div className="m-screen" inert={!!selected || searching} aria-hidden={selected || searching ? true : undefined}>
          {isSub && !moreOpen && (
            <header className="m-nav">
              <button type="button" className="m-back" onClick={() => (backTo === "Home" ? root("Overview") : showMore())}>
                <Ic name="chevron-left" size={22} />
                {backTo}
              </button>
              {searchButton}
            </header>
          )}
          <div className={`m-scroll ${tab === "Journeys" && !moreOpen ? "m-journeys" : ""}`} ref={rootScroll} key={moreOpen ? "More" : tab}>
            {moreOpen ? more() : tab === "Overview" ? home() : tab === "Journeys" ? <Journey /> : list(tab)}
          </div>
        </div>
        {selected && record(selected)}
        {searching && searchScreen}
      </div>
      <nav className="m-tabbar" aria-label="CRM navigation">
        {tabs.slice(0, 2).map(tabButton)}
        <button type="button" className="m-tab-add" aria-label="Log activity" onClick={logHere}>
          <span>
            <Ic name="plus" size={24} />
          </span>
        </button>
        {tabs.slice(2).map(tabButton)}
      </nav>
      {activity && activitySheet(activity)}
      {sortOpen && (
        <Sheet title="Sort by" onClose={() => setSortOpen(null)}>
          <div className="m-options" role="radiogroup" aria-label="Sort by">
            {SORTS[sortOpen].map(s => (
              <button
                type="button"
                key={s.key}
                role="radio"
                aria-checked={s.key === sorts[sortOpen]}
                className="m-option"
                onClick={() => {
                  setSorts(old => ({ ...old, [sortOpen]: s.key }))
                  setSortOpen(null)
                }}
              >
                {s.label}
                {s.key === sorts[sortOpen] && <Ic name="check" size={20} />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  )
}
