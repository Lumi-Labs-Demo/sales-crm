import { NotionUser, type NotionUserId } from "@notionhq/custom-blocks/users"
import { openPage } from "@notionhq/custom-blocks/navigation"
import { type NotionPage, useCurrentUser, useDataSource } from "./sdk"
import { useTheme } from "@notionhq/custom-blocks/react"
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ActivityDialog, type ActivityContext } from "./ActivityDialog"
import { type CardParts, type Column, DataTable } from "./DataTable"
import { GlobalSearch, type SearchEntry } from "./GlobalSearch"
import Journey from "./Journey"
import { type Crm, MobileApp } from "./Mobile"
import {
  activeStages, date, type DetailTab, id, isUuid, type Kind, kindLabel, type ListTab, money, num, pathStages, plural, PRIORITY_ORDER, rawDate,
  rel, type RowKind, shortStage, STAGE_ORDER, type Tab, tabForKind, text,
} from "./lib"
import { Avatar, Chip, Empty, Ic, type IconName, KindIcon, Status } from "./ui"

type TableConfig = { columns: Column<NotionPage>[]; card: (p: NotionPage) => CardParts; defaultSort: { key: string; dir: "asc" | "desc" } }

const NAV: { label: string; items: { tab: Tab; icon: IconName }[] }[] = [
  { label: "Home", items: [{ tab: "Overview", icon: "overview" }] },
  { label: "Records", items: [{ tab: "Accounts", icon: "accounts" }, { tab: "Opportunities", icon: "opportunities" }] },
  { label: "Engagement", items: [{ tab: "Calls", icon: "calls" }, { tab: "Tickets", icon: "tickets" }, { tab: "Activities", icon: "activities" }] },
  { label: "Automation", items: [{ tab: "Journeys", icon: "journeys" }] },
]
const rank = (order: string[], value: string) => (value ? (order.indexOf(value) + 1 || order.length + 1) : null)
const dash = (value: string) => value || <span className="muted">—</span>
const TAB_COPY: Record<ListTab, { noun: string; filter?: string }> = {
  Accounts: { noun: "account", filter: "Type" },
  Opportunities: { noun: "opportunity", filter: "Stage" },
  Calls: { noun: "call" },
  Tickets: { noun: "ticket", filter: "Status" },
  Activities: { noun: "activity" },
}
const nounFor = (tab: Tab, n: number) => {
  const noun = TAB_COPY[tab as keyof typeof TAB_COPY]?.noun ?? "record"
  return plural(n, noun, noun === "opportunity" ? "opportunities" : noun === "activity" ? "activities" : noun + "s")
}

/** Frames narrower than this render the mobile app. */
const COMPACT_WIDTH = 720

/** Resolves owner values that are Notion user IDs to names. Unresolvable IDs stay as short IDs. */
function useOwnerNames(values: string[]) {
  const [names, setNames] = useState<Record<string, string | null>>({})
  const requested = useRef(new Set<string>())
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const key = Array.from(new Set(values.filter(isUuid))).sort().join("|")
  useEffect(() => {
    for (const value of key ? key.split("|").slice(0, 50) : []) {
      if (requested.current.has(value)) continue
      requested.current.add(value)
      const store = (name: string | null) => {
        if (mounted.current) setNames(old => ({ ...old, [value]: name }))
      }
      NotionUser.fromId(value as NotionUserId)
        .getName()
        .then(r => store(r.status === "success" ? r.name || null : null))
        .catch(() => store(null))
    }
  }, [key])
  return (value: string) => (!value ? "" : isUuid(value) ? (names[value] ?? `ID ${value.slice(0, 8)}`) : value)
}

export function App() {
  const theme = useTheme()
  const me = useCurrentUser()
  const mainRef = useRef<HTMLElement>(null)
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop")
  // Phone-sized frames get the dedicated mobile app instead of a squeezed desktop layout.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < COMPACT_WIDTH)
  useLayoutEffect(() => {
    if (!frame) return
    const measure = () => setNarrow(frame.clientWidth < COMPACT_WIDTH)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [frame])
  const compact = narrow || previewMode === "mobile"
  const [activityForm, setActivityForm] = useState<{ initial?: ActivityContext } | null>(null)
  const [createdActivities, setCreatedActivities] = useState<NotionPage[]>([])
  const [toast, setToast] = useState("")

  const a = useDataSource("accounts", { limit: 999 })
  const o = useDataSource("opportunities", { limit: 999 })
  const g = useDataSource("calls", { limit: 999 })
  const z = useDataSource("tickets", { limit: 999 })
  const b = useDataSource("ticketLinks", { limit: 999 })
  const act = useDataSource("activities", { limit: 999 })
  const accounts = a.items
  const deals = o.items
  const calls = g.items
  const tickets = z.items
  const bridge = b.items
  const activities = useMemo(
    () => [...createdActivities.filter(p => !act.items.some(x => x.id === p.id)), ...act.items],
    [act.items, createdActivities],
  )

  const [expanded, setExpanded] = useState(true)
  const [detailTab, setDetailTab] = useState<DetailTab>("Overview")
  const [tab, setTab] = useState<Tab>("Overview")
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState("All")
  const [selected, setSelected] = useState<NotionPage | null>(null)
  const [kind, setKind] = useState<Kind>("account")
  const [error, setError] = useState("")

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(""), 5000)
    return () => clearTimeout(timer)
  }, [toast])

  /* ---------- Relationships ---------- */
  const accountById = useMemo(() => new Map(accounts.map(ac => [id(ac.id), ac])), [accounts])
  const dealById = useMemo(() => new Map(deals.map(d => [id(d.id), d])), [deals])
  const linked = (ac: NotionPage, d: NotionPage) => rel(ac, "opportunities").includes(id(d.id)) || rel(d, "accounts").includes(id(ac.id))
  // First account (in source order) linked to each deal from either side of the relation.
  const accountIndexByDeal = useMemo(() => {
    const index = new Map<string, number>()
    const position = new Map(accounts.map((ac, i) => [id(ac.id), i]))
    const note = (dealId: string, i: number) => {
      const seen = index.get(dealId)
      if (seen === undefined || seen > i) index.set(dealId, i)
    }
    accounts.forEach((ac, i) => rel(ac, "opportunities").forEach(dealId => note(dealId, i)))
    deals.forEach(d =>
      rel(d, "accounts").forEach(accountId => {
        const i = position.get(accountId)
        if (i !== undefined) note(id(d.id), i)
      }),
    )
    return index
  }, [accounts, deals])
  const accountFor = (d: NotionPage) => {
    const i = accountIndexByDeal.get(id(d.id))
    return i === undefined ? undefined : accounts[i]
  }
  const ticketIndex = useMemo(() => {
    const m = new Map<string, NotionPage[]>()
    for (const p of tickets) {
      const k = text(p, "ticketId").trim()
      if (k) m.set(k, [...(m.get(k) ?? []), p])
    }
    return m
  }, [tickets])
  const bridgeIndex = useMemo(() => {
    const m = new Map<string, NotionPage[]>()
    for (const p of bridge) {
      const k = text(p, "ticketId").trim()
      if (k) m.set(k, [...(m.get(k) ?? []), p])
    }
    return m
  }, [bridge])
  // A ticket is tied to CRM records only when its ID and subject match exactly one relationship row.
  const bridgeFor = (ticket: NotionPage) => {
    if (z.hasMore || b.hasMore) return undefined
    const key = text(ticket, "ticketId").trim()
    if (!key) return undefined
    const sameTickets = ticketIndex.get(key) ?? []
    const sameLinks = bridgeIndex.get(key) ?? []
    return sameTickets.length === 1 && sameLinks.length === 1 && text(ticket, "name") === text(sameLinks[0], "name") ? sameLinks[0] : undefined
  }
  const linkedTo = (record: NotionPage, parent: NotionPage, k: "account" | "deal") =>
    rel(record, k === "account" ? "accounts" : "opportunities").includes(id(parent.id))
  const callsFor = (parent: NotionPage, k: "account" | "deal") => calls.filter(c => linkedTo(c, parent, k))
  const ticketsFor = (parent: NotionPage, k: "account" | "deal") =>
    tickets.filter(t => {
      const link = bridgeFor(t)
      return !!link && linkedTo(link, parent, k)
    })
  const activitiesFor = (parent: NotionPage, k: "account" | "deal") =>
    activities.filter(x => rel(x, k === "account" ? "account" : "opportunity").includes(id(parent.id)))
  const recordAccounts = (p: NotionPage, k: Kind) => {
    if (k === "account") return []
    if (k === "deal") return accounts.filter(ac => linked(ac, p))
    const source = k === "call" ? p : bridgeFor(p)
    return source ? accounts.filter(ac => linkedTo(source, ac, "account")) : []
  }
  const recordDeals = (p: NotionPage, k: Kind) => {
    if (k === "deal") return []
    if (k === "account") return deals.filter(d => linked(p, d))
    const source = k === "call" ? p : bridgeFor(p)
    return source ? deals.filter(d => linkedTo(source, d, "deal")) : []
  }
  const relationCut = [...calls, ...bridge].some(p =>
    ["accounts", "opportunities"].some(k => {
      const v = p.getPropertyByKey(k)
      return v?.type === "relation" && (v.restricted || v.hasMore)
    }),
  )
  const activityAccount = (x: NotionPage) => accountById.get(rel(x, "account")[0] ?? "")
  const activityDeal = (x: NotionPage) => dealById.get(rel(x, "opportunity")[0] ?? "")

  const ownerName = useOwnerNames(useMemo(() => deals.map(d => text(d, "owner")), [deals]))
  const owner = (d: NotionPage) => {
    const raw = text(d, "owner")
    return raw ? <span title={isUuid(raw) ? raw : undefined}>{ownerName(raw)}</span> : <span className="muted">—</span>
  }

  /* ---------- Derived metrics ---------- */
  const customers = accounts.filter(ac => text(ac, "type") === "Customer")
  const open = deals.filter(d => activeStages.includes(text(d, "stage")))
  const usd = open.filter(d => text(d, "currency").toUpperCase() === "USD")
  const partial = a.hasMore || o.hasMore || g.hasMore || z.hasMore || b.hasMore
  const sum = (rows: NotionPage[], key: string) => rows.reduce((v, x) => v + (num(x, key) ?? 0), 0)

  /* ---------- Navigation ---------- */
  const scrollTop = () => mainRef.current?.scrollTo({ top: 0 })
  const go = (t: Tab, f = "All") => {
    scrollTop()
    setTab(t)
    setFilter(f)
    setSearch("")
    setSelected(null)
  }
  const choose = (p: NotionPage, k: Kind) => {
    scrollTop()
    setSelected(p)
    setKind(k)
    setDetailTab("Overview")
    setError("")
  }
  const openFromSearch = (p: NotionPage, k: Kind) => {
    setTab(tabForKind(k))
    setFilter("All")
    setSearch("")
    choose(p, k)
  }
  const navigate = async (p: NotionPage) => {
    const r = await openPage(p.ref, { mode: "side_peek" })
    if (r.status === "error") {
      setError(r.error.message)
      setToast(`Couldn’t open the page: ${r.error.message}`)
    }
  }
  const logActivity = (initial?: ActivityContext) => setActivityForm({ initial })

  const searchEntries = useMemo<SearchEntry[]>(() => {
    const entry = (page: NotionPage, k: Kind, meta: string, extra = "", fallback?: NotionPage): SearchEntry => {
      const title = text(page, "name") || "Untitled"
      return { page, kind: k, title, meta, fallback, haystack: `${title} ${meta} ${extra}`.toLowerCase() }
    }
    return [
      ...accounts.map(ac => entry(ac, "account", [text(ac, "type"), text(ac, "segment")].filter(Boolean).join(" · "))),
      ...deals.map(d => {
        const ac = accountFor(d)
        return entry(d, "deal", [shortStage(text(d, "stage")), money(num(d, "value"), text(d, "currency"))].join(" · "), ac ? text(ac, "name") : "", ac)
      }),
      ...calls.map(c => entry(c, "call", date(c, "date") || "Date not set")),
      ...tickets.map(t => entry(t, "ticket", `#${text(t, "ticketId") || "—"} · ${text(t, "status") || "No status"}`)),
    ]
    // accountFor derives from accounts and deals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, deals, calls, tickets])

  /* ---------- Loading and error states ---------- */
  if (
    (a.isLoading && !accounts.length) ||
    (o.isLoading && !deals.length) ||
    (g.isLoading && !calls.length) ||
    (z.isLoading && !tickets.length) ||
    (b.isLoading && !bridge.length)
  )
    return (
      <div className="shell" data-display-mode={theme}>
        <div className="state" role="status">
          <span className="spinner" aria-hidden="true" />
          <strong>Loading Sales CRM…</strong>
        </div>
      </div>
    )
  const loadError = a.error || o.error || g.error || z.error || b.error
  if (loadError)
    return (
      <div className="shell" data-display-mode={theme}>
        <div className="state" role="alert">
          <span className="state-icon">
            <Ic name="alert" size={20} />
          </span>
          <strong>Sales CRM couldn’t load</strong>
          <p>{loadError.message}</p>
          <p>Check that you have access to the CRM databases, then reload the page.</p>
        </div>
      </div>
    )

  /* ---------- Table definitions ---------- */
  const nameCell = (p: NotionPage, lead: ReactNode, untitled: string, sub?: string) => (
    <span className="cell-id">
      {lead}
      <span className="cell-text">
        <span className="cell-name">{text(p, "name") || untitled}</span>
        {sub !== undefined && <span className="cell-sub">{sub}</span>}
      </span>
    </span>
  )
  const byName = (p: NotionPage) => text(p, "name").toLowerCase()
  const tables: Record<RowKind, TableConfig> = {
    account: {
      defaultSort: { key: "name", dir: "asc" },
      columns: [
        { key: "name", label: "Account", primary: true, sort: byName, render: ac => nameCell(ac, <Avatar key={ac.id} page={ac} />, "Untitled account") },
        { key: "type", label: "Type", width: "196px", sort: ac => text(ac, "type"), render: ac => <Chip value={text(ac, "type")} /> },
        { key: "segment", label: "Segment", width: "124px", hide: "md", sort: ac => text(ac, "segment"), render: ac => dash(text(ac, "segment")) },
        { key: "health", label: "Health", width: "112px", sort: ac => text(ac, "health"), render: ac => <Status value={text(ac, "health")} /> },
        { key: "tier", label: "Tier", width: "84px", hide: "lg", sort: ac => text(ac, "tier"), render: ac => dash(text(ac, "tier")) },
        {
          key: "description", label: "Description", hide: "xl",
          render: ac => <span className="cell-note" title={text(ac, "description")}>{dash(text(ac, "description"))}</span>,
        },
        { key: "arr", label: "ARR", width: "124px", align: "right", sort: ac => num(ac, "arr"), render: ac => money(num(ac, "arr")) },
      ],
      card: ac => ({
        leading: <Avatar key={ac.id} page={ac} />,
        title: text(ac, "name") || "Untitled account",
        meta: [text(ac, "type"), text(ac, "segment"), text(ac, "health")],
        trailing: num(ac, "arr") === null ? undefined : money(num(ac, "arr")),
      }),
    },
    deal: {
      defaultSort: { key: "name", dir: "asc" },
      columns: [
        {
          key: "name", label: "Opportunity", primary: true, sort: byName,
          render: d => nameCell(d, <Avatar key={d.id} page={d} fallback={accountFor(d)} />, "Untitled opportunity"),
        },
        {
          key: "account", label: "Account", width: "20%", hide: "md",
          sort: d => { const ac = accountFor(d); return ac ? byName(ac) : null },
          render: d => { const ac = accountFor(d); return ac ? text(ac, "name") : <span className="muted">No linked account</span> },
        },
        { key: "stage", label: "Stage", width: "158px", sort: d => rank(STAGE_ORDER, text(d, "stage")), render: d => <Chip value={text(d, "stage")} label={shortStage(text(d, "stage"))} /> },
        { key: "forecast", label: "Forecast", width: "112px", hide: "lg", sort: d => text(d, "forecast"), render: d => dash(text(d, "forecast")) },
        { key: "owner", label: "Owner", width: "136px", hide: "lg", sort: d => ownerName(text(d, "owner")), render: owner },
        { key: "value", label: "Value", width: "124px", align: "right", sort: d => num(d, "value"), render: d => money(num(d, "value"), text(d, "currency")) },
      ],
      card: d => {
        const ac = accountFor(d)
        return {
          leading: <Avatar key={d.id} page={d} fallback={ac} />,
          title: text(d, "name") || "Untitled opportunity",
          meta: [ac ? text(ac, "name") : "No linked account", shortStage(text(d, "stage"))],
          trailing: money(num(d, "value"), text(d, "currency")),
        }
      },
    },
    call: {
      defaultSort: { key: "date", dir: "desc" },
      columns: [
        { key: "name", label: "Call", primary: true, sort: byName, render: c => nameCell(c, <KindIcon kind="call" />, "Untitled call") },
        {
          key: "account", label: "Account", width: "22%",
          sort: c => { const ac = recordAccounts(c, "call")[0]; return ac ? byName(ac) : null },
          render: c => { const ac = recordAccounts(c, "call")[0]; return ac ? text(ac, "name") : <span className="muted">No linked account</span> },
        },
        {
          key: "opportunity", label: "Opportunity", width: "26%", hide: "md",
          render: c => { const d = recordDeals(c, "call")[0]; return d ? text(d, "name") : <span className="muted">—</span> },
        },
        { key: "date", label: "Call date", width: "128px", sort: c => rawDate(c, "date") || null, render: c => dash(date(c, "date")) },
      ],
      card: c => {
        const ac = recordAccounts(c, "call")[0]
        return { leading: <KindIcon kind="call" />, title: text(c, "name") || "Untitled call", meta: [ac ? text(ac, "name") : "No linked account", date(c, "date") || "Date not set"] }
      },
    },
    ticket: {
      defaultSort: { key: "updated", dir: "desc" },
      columns: [
        { key: "ticketId", label: "ID", width: "76px", sort: t => text(t, "ticketId") || null, render: t => <span className="mono">#{text(t, "ticketId") || "—"}</span> },
        { key: "name", label: "Subject", primary: true, sort: byName, render: t => nameCell(t, null, "Untitled ticket") },
        {
          key: "account", label: "Account", width: "20%", hide: "md",
          sort: t => { const ac = recordAccounts(t, "ticket")[0]; return ac ? byName(ac) : null },
          render: t => { const ac = recordAccounts(t, "ticket")[0]; return ac ? text(ac, "name") : <span className="muted">No CRM match</span> },
        },
        { key: "status", label: "Status", width: "112px", sort: t => text(t, "status"), render: t => <Chip value={text(t, "status")} empty="No status" /> },
        { key: "priority", label: "Priority", width: "108px", sort: t => rank(PRIORITY_ORDER, text(t, "priority")), render: t => <Status value={text(t, "priority")} /> },
        { key: "created", label: "Created", width: "120px", hide: "lg", sort: t => rawDate(t, "created") || null, render: t => dash(date(t, "created")) },
        { key: "updated", label: "Updated", width: "120px", hide: "md", sort: t => rawDate(t, "updated") || null, render: t => dash(date(t, "updated")) },
      ],
      card: t => {
        const ac = recordAccounts(t, "ticket")[0]
        return {
          leading: <KindIcon kind="ticket" />,
          title: text(t, "name") || "Untitled ticket",
          meta: [`#${text(t, "ticketId") || "—"}`, ac ? text(ac, "name") : "No CRM match", text(t, "priority")],
          trailing: <Chip value={text(t, "status")} empty="No status" />,
        }
      },
    },
    activity: {
      defaultSort: { key: "date", dir: "desc" },
      columns: [
        { key: "name", label: "Activity", primary: true, sort: byName, render: x => nameCell(x, <KindIcon kind="activity" />, "Untitled activity") },
        { key: "date", label: "Meeting date", width: "132px", sort: x => rawDate(x, "date") || null, render: x => dash(date(x, "date")) },
        {
          key: "account", label: "Account", width: "20%",
          sort: x => { const ac = activityAccount(x); return ac ? byName(ac) : null },
          render: x => { const ac = activityAccount(x); return ac ? text(ac, "name") : <span className="muted">—</span> },
        },
        {
          key: "opportunity", label: "Opportunity", width: "22%", hide: "md",
          render: x => { const d = activityDeal(x); return d ? text(d, "name") : <span className="muted">—</span> },
        },
        { key: "notes", label: "Notes", hide: "lg", render: x => <span className="cell-note" title={text(x, "notes")}>{dash(text(x, "notes"))}</span> },
      ],
      card: x => {
        const ac = activityAccount(x)
        return { leading: <KindIcon kind="activity" />, title: text(x, "name") || "Untitled activity", meta: [date(x, "date") || "Date not set", ac && text(ac, "name")] }
      },
    },
  }
  const RELATED_KEYS: Record<RowKind, string[]> = {
    account: ["name", "type", "health", "arr"],
    deal: ["name", "stage", "forecast", "value"],
    call: ["name", "date"],
    ticket: ["ticketId", "name", "status", "priority", "updated"],
    activity: ["name", "date", "notes"],
  }
  const openRow = (k: RowKind) => (p: NotionPage) => (k === "activity" ? void navigate(p) : choose(p, k))
  const table = (
    k: RowKind,
    rows: NotionPage[],
    options: { label: string; related?: boolean; layout?: "auto" | "cards"; pageSize?: number; resetKey?: string; empty?: ReactNode; sort?: { key: string; dir: "asc" | "desc" } },
  ) => {
    const config = tables[k]
    return (
      <DataTable
        label={options.label}
        rows={rows}
        columns={options.related ? config.columns.filter(c => RELATED_KEYS[k].includes(c.key)).map(c => ({ ...c, hide: undefined })) : config.columns}
        card={config.card}
        defaultSort={options.sort ?? config.defaultSort}
        getId={p => p.id}
        onOpen={openRow(k)}
        layout={options.layout}
        pageSize={options.pageSize}
        resetKey={options.resetKey}
        empty={options.empty}
      />
    )
  }

  /* ---------- Record view pieces ---------- */
  const properties = (p: NotionPage, k: Kind): [string, ReactNode][] =>
    k === "account"
      ? [
          ["Account type", <Chip value={text(p, "type")} />],
          ["Annual recurring revenue", money(num(p, "arr"))],
          ["Segment", dash(text(p, "segment"))],
          ["Health", <Status value={text(p, "health")} />],
          ["Tier", dash(text(p, "tier"))],
        ]
      : k === "deal"
        ? [
            ["Stage", <Chip value={text(p, "stage")} label={shortStage(text(p, "stage"))} />],
            ["Deal value", money(num(p, "value"), text(p, "currency"))],
            ["Forecast category", dash(text(p, "forecast"))],
            ["Owner", owner(p)],
          ]
        : k === "call"
          ? [["Call date", dash(date(p, "date"))]]
          : [
              ["Ticket ID", <span className="mono">#{text(p, "ticketId") || "—"}</span>],
              ["Status", <Chip value={text(p, "status")} empty="No status" />],
              ["Priority", <Status value={text(p, "priority")} />],
              ["Created", dash(date(p, "created"))],
              ["Updated", dash(date(p, "updated"))],
            ]
  const recordSubtitle = (p: NotionPage, k: Kind) =>
    k === "account"
      ? text(p, "segment") || "Account"
      : k === "deal"
        ? text(accountFor(p) ?? p, "name")
        : k === "call"
          ? date(p, "date") || "Date not set"
          : `Ticket #${text(p, "ticketId") || "—"}`
  const recordAvatar = (p: NotionPage, k: Kind) =>
    k === "account" || k === "deal" ? (
      <Avatar key={p.id} page={p} fallback={k === "deal" ? accountFor(p) : null} size="lg" />
    ) : (
      <KindIcon kind={k} size="lg" />
    )
  const detailTabs: DetailTab[] =
    kind === "account"
      ? ["Overview", "Opportunities", "Calls", "Tickets", "Activities"]
      : kind === "deal"
        ? ["Overview", "Accounts", "Calls", "Tickets", "Activities"]
        : ["Overview", "Accounts", "Opportunities"]
  const relatedRows = (p: NotionPage, k: Kind, t: DetailTab): NotionPage[] =>
    t === "Accounts"
      ? recordAccounts(p, k)
      : t === "Opportunities"
        ? recordDeals(p, k)
        : k !== "account" && k !== "deal"
          ? []
          : t === "Calls"
            ? callsFor(p, k)
            : t === "Tickets"
              ? ticketsFor(p, k)
              : t === "Activities"
                ? activitiesFor(p, k)
                : []
  const RELATED: Record<Exclude<DetailTab, "Overview">, { kind: RowKind; title: string; empty: string; note?: string }> = {
    Accounts: { kind: "account", title: "Accounts", empty: "No linked accounts in loaded results." },
    Opportunities: { kind: "deal", title: "Opportunities", empty: "No linked opportunities in loaded results." },
    Calls: { kind: "call", title: "Gong calls", empty: "No linked Gong calls in loaded results." },
    Tickets: { kind: "ticket", title: "Zendesk tickets", empty: "No matched tickets in loaded results.", note: "Matched by ticket ID and subject." },
    Activities: { kind: "activity", title: "Activities", empty: "No activities logged yet." },
  }
  const relatedSections = (p: NotionPage, k: Kind, current: DetailTab, layout: "auto" | "cards") =>
    detailTabs
      .filter((t): t is Exclude<DetailTab, "Overview"> => t !== "Overview" && (current === "Overview" || current === t))
      .map(t => {
        const spec = RELATED[t]
        const rows = relatedRows(p, k, t)
        const preview = current === "Overview" && layout === "auto"
        return (
          <section className="card related" key={t} aria-label={spec.title}>
            <header className="card-head">
              <div>
                <h2>
                  {spec.title} <span className="count">{rows.length.toLocaleString()}</span>
                </h2>
                {spec.note && <p>{spec.note}</p>}
              </div>
              {preview && rows.length > 5 && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetailTab(t)}>
                  View all
                  <Ic name="chevron-right" size={14} />
                </button>
              )}
              {t === "Activities" && (k === "account" || k === "deal") && (
                <button type="button" className="btn btn-sm" onClick={() => logActivity({ kind: k === "account" ? "account" : "opportunity", id: p.id })}>
                  <Ic name="plus" size={14} />
                  Log activity
                </button>
              )}
            </header>
            {table(spec.kind, preview ? rows.slice(0, 5) : rows, {
              label: spec.title,
              related: true,
              layout,
              pageSize: layout === "cards" ? 8 : 25,
              resetKey: p.id,
              empty: <p className="card-empty">{spec.empty}</p>,
            })}
          </section>
        )
      })
  const propertyList = (p: NotionPage, k: Kind) => (
    <dl className="props">
      {properties(p, k).map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
  const ticketNote = (p: NotionPage) => (
    <p className="side-note">
      {bridgeFor(p) ? "CRM links matched by ticket ID and subject." : "No matching CRM relationship found in the loaded ticket index."}
    </p>
  )
  const stagePath = (p: NotionPage) => {
    const stage = text(p, "stage")
    const at = pathStages.indexOf(stage)
    const closed = stage === "Closed Won" ? "won" : stage === "Closed Lost" ? "lost" : ""
    const steps = [
      ...pathStages.map((s, i) => ({ label: shortStage(s), state: closed === "won" || (at >= 0 && i < at) ? "done" : i === at ? "current" : "todo" })),
      { label: closed ? stage : "Closed", state: closed || "todo" },
    ]
    return (
      <div className="path-wrap">
        <ol className="path" aria-label="Opportunity stage">
          {steps.map(s => (
            <li key={s.label} className={`path-step is-${s.state}`} aria-current={s.state === "current" || s.state === "won" || s.state === "lost" ? "step" : undefined}>
              {s.state === "done" && <Ic name="check" size={14} />}
              <span>{s.label}</span>
            </li>
          ))}
        </ol>
        {stage === "At-Risk" && (
          <span className="path-flag">
            <Chip value="At-Risk" label="Marked at risk" />
          </span>
        )}
      </div>
    )
  }

  /* ---------- Pages ---------- */
  const partialBanner = (partial || relationCut) && (
    <div className="banner banner-warn" role="status">
      <Ic name="alert" />
      <span>
        Some rows or relations may be incomplete.
        {z.hasMore || b.hasMore ? " Ticket matching is paused because a ticket source exceeds the row limit." : ""}
      </span>
    </div>
  )

  const recordPage = (p: NotionPage) => (
    <div className="page record">
      <nav className="crumbs" aria-label="Breadcrumb">
        <button type="button" onClick={() => { scrollTop(); setSelected(null) }}>
          <Ic name="chevron-left" size={14} />
          {tab === "Overview" || tab === "Journeys" || tab === "Activities" ? tabForKind(kind) : tab}
        </button>
      </nav>
      <header className="record-head">
        {recordAvatar(p, kind)}
        <div className="record-title">
          <span className="eyebrow">{kindLabel(kind)}</span>
          <h1>{text(p, "name") || "Untitled"}</h1>
          <p>{recordSubtitle(p, kind)}</p>
        </div>
        <div className="record-actions">
          {(kind === "account" || kind === "deal") && (
            <button type="button" className="btn" onClick={() => logActivity({ kind: kind === "account" ? "account" : "opportunity", id: p.id })}>
              <Ic name="plus" size={14} />
              Log activity
            </button>
          )}
          <button type="button" className="btn btn-peek" onClick={() => setExpanded(false)}>
            <Ic name="panel" size={14} />
            Side peek
          </button>
          <button type="button" className="btn" onClick={() => void navigate(p)}>
            Open in Notion
            <Ic name="external" size={14} />
          </button>
        </div>
      </header>
      {error && (
        <div className="banner banner-error" role="alert">
          <Ic name="alert" />
          <span>{error}</span>
        </div>
      )}
      {kind === "deal" && stagePath(p)}
      <div className="tabs" role="tablist" aria-label="Record sections">
        {detailTabs.map(t => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={detailTab === t}
            tabIndex={detailTab === t ? 0 : -1}
            className={detailTab === t ? "active" : ""}
            onClick={() => setDetailTab(t)}
            onKeyDown={e => {
              const i = detailTabs.indexOf(t)
              const next =
                e.key === "ArrowRight" ? (i + 1) % detailTabs.length
                : e.key === "ArrowLeft" ? (i - 1 + detailTabs.length) % detailTabs.length
                : e.key === "Home" ? 0
                : e.key === "End" ? detailTabs.length - 1
                : -1
              if (next >= 0) {
                e.preventDefault()
                setDetailTab(detailTabs[next])
                e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
              }
            }}
          >
            {t}
            {t !== "Overview" && <span className="count">{relatedRows(p, kind, t).length.toLocaleString()}</span>}
          </button>
        ))}
      </div>
      <div className="record-body">
        <div className="record-main" role="tabpanel" aria-label={detailTab}>
          {relatedSections(p, kind, detailTab, "auto")}
        </div>
        <aside className="record-side" aria-label="Record details">
          <section className="card">
            <header className="card-head">
              <h2>Details</h2>
            </header>
            {propertyList(p, kind)}
            {kind === "ticket" && ticketNote(p)}
          </section>
          {kind === "account" && text(p, "description") && (
            <section className="card">
              <header className="card-head">
                <h2>About</h2>
              </header>
              <p className="about">{text(p, "description")}</p>
            </section>
          )}
        </aside>
      </div>
    </div>
  )

  const overviewModel = () => {
    const stageRows = activeStages.map(s => {
      const rows = open.filter(d => text(d, "stage") === s)
      return { stage: s, count: rows.length, value: sum(rows.filter(d => text(d, "currency").toUpperCase() === "USD"), "value") }
    })
    const atRisk = customers
      .filter(ac => text(ac, "health") === "At Risk")
      .sort((x, y) => (num(y, "arr") ?? 0) - (num(x, "arr") ?? 0))
    const largest = [...open].sort((x, y) => (num(y, "value") ?? 0) - (num(x, "value") ?? 0)).slice(0, 6)
    const recentCalls = [...calls].sort((x, y) => (rawDate(y, "date") || "").localeCompare(rawDate(x, "date") || "")).slice(0, 5)
    const priorityTickets = tickets
      .filter(t => text(t, "status") !== "Closed" && ["Urgent", "High"].includes(text(t, "priority")))
      .sort(
        (x, y) =>
          PRIORITY_ORDER.indexOf(text(x, "priority")) - PRIORITY_ORDER.indexOf(text(y, "priority")) ||
          (rawDate(y, "updated") || "").localeCompare(rawDate(x, "updated") || ""),
      )
    return {
      stageRows, atRisk, largest, recentCalls, priorityTickets,
      maxValue: Math.max(1, ...stageRows.map(r => r.value)),
      accounts: accounts.length,
      customers: customers.length,
      customerArr: sum(customers, "arr"),
      atRiskArr: sum(atRisk, "arr"),
      pipeline: sum(usd, "value"),
      openDeals: open.length,
      excluded: open.length - usd.length,
    }
  }

  const overviewPage = () => {
    const { stageRows, maxValue, atRisk, largest, recentCalls, priorityTickets } = overviewModel()
    const kpis: { label: string; value: string; note: string; onClick: () => void }[] = [
      { label: "Accounts", value: accounts.length.toLocaleString(), note: plural(customers.length, "customer"), onClick: () => go("Accounts") },
      { label: "Customer ARR", value: money(sum(customers, "arr")), note: "Customer accounts · USD", onClick: () => go("Accounts", "Customer") },
      { label: "Open pipeline", value: money(sum(usd, "value")), note: `USD only · ${open.length - usd.length} excluded`, onClick: () => go("Opportunities") },
      { label: "Active opportunities", value: open.length.toLocaleString(), note: `Across ${activeStages.length} active stages`, onClick: () => go("Opportunities") },
    ]
    const widget = (title: string, note: string, action: { label: string; onClick: () => void }, body: ReactNode) => (
      <section className="card" aria-label={title}>
        <header className="card-head">
          <div>
            <h2>{title}</h2>
            <p>{note}</p>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={action.onClick}>
            {action.label}
            <Ic name="chevron-right" size={14} />
          </button>
        </header>
        {body}
      </section>
    )
    return (
      <div className="page">
        <header className="page-head">
          <div className="page-title">
            <h1>Overview</h1>
            <p>Pipeline, customer health, and recent engagement across the sales workspace.</p>
          </div>
        </header>
        <div className="kpis">
          {kpis.map(k => (
            <button type="button" key={k.label} className="kpi" onClick={k.onClick}>
              <span className="kpi-label">{k.label}</span>
              <strong className="kpi-value">{k.value}</strong>
              <span className="kpi-note">{k.note}</span>
            </button>
          ))}
        </div>
        <div className="dash">
          <div className="dash-col">
            {widget("Pipeline by stage", "Open opportunities · USD value", { label: "All opportunities", onClick: () => go("Opportunities") }, (
              <table className="pipe" aria-label="Pipeline by stage">
                <thead>
                  <tr>
                    <th scope="col">Stage</th>
                    <th scope="col" className="num pipe-count-col">Deals</th>
                    <th scope="col" className="pipe-bar-col"><span className="sr-only">Share of largest stage</span></th>
                    <th scope="col" className="num pipe-value-col">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {stageRows.map(r => (
                    <tr key={r.stage} onClick={() => go("Opportunities", r.stage)}>
                      <td>
                        <button type="button" className="row-link" onClick={e => { e.stopPropagation(); go("Opportunities", r.stage) }}>
                          <Status value={r.stage} label={shortStage(r.stage)} />
                        </button>
                      </td>
                      <td className="num">{r.count.toLocaleString()}</td>
                      <td className="pipe-bar-col">
                        <span className="bar" aria-hidden="true">
                          <span className={`tone-${r.stage === "At-Risk" ? "red" : "blue"}`} style={{ width: `${(r.value / maxValue) * 100}%` }} />
                        </span>
                      </td>
                      <td className="num">{money(r.value)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Total</th>
                    <td className="num">{open.length.toLocaleString()}</td>
                    <td className="pipe-bar-col" />
                    <td className="num">{money(sum(usd, "value"))}</td>
                  </tr>
                </tfoot>
              </table>
            ))}
            {widget("Largest open opportunities", "Top 6 by value", { label: "All opportunities", onClick: () => go("Opportunities") },
              table("deal", largest, { label: "Largest open opportunities", related: true, sort: { key: "value", dir: "desc" }, empty: <p className="card-empty">No open opportunities yet.</p> }),
            )}
          </div>
          <div className="dash-col">
            {widget("At-risk customers", `${plural(atRisk.length, "customer")} · ${money(sum(atRisk, "arr"))} ARR`, { label: "Customers", onClick: () => go("Accounts", "Customer") },
              table("account", atRisk.slice(0, 5), { label: "At-risk customers", layout: "cards", sort: { key: "arr", dir: "desc" }, empty: <p className="card-empty">No customers are marked at risk.</p> }),
            )}
            {widget("Priority tickets", `${plural(priorityTickets.length, "open urgent or high ticket")}`, { label: "All tickets", onClick: () => go("Tickets") },
              table("ticket", priorityTickets.slice(0, 5), { label: "Priority tickets", layout: "cards", sort: { key: "priority", dir: "asc" }, empty: <p className="card-empty">No open urgent or high-priority tickets.</p> }),
            )}
            {widget("Recent calls", "Latest Gong calls", { label: "All calls", onClick: () => go("Calls") },
              table("call", recentCalls, { label: "Recent calls", layout: "cards", empty: <p className="card-empty">No calls yet.</p> }),
            )}
          </div>
        </div>
      </div>
    )
  }

  const listModel = (t: ListTab) => {
    const rowKind: RowKind = t === "Accounts" ? "account" : t === "Opportunities" ? "deal" : t === "Calls" ? "call" : t === "Tickets" ? "ticket" : "activity"
    const input = t === "Accounts" ? accounts : t === "Opportunities" ? deals : t === "Calls" ? calls : t === "Tickets" ? tickets : activities
    const filterKey = t === "Accounts" ? "type" : t === "Opportunities" ? "stage" : t === "Tickets" ? "status" : ""
    const options = filterKey ? Array.from(new Set(input.map(x => text(x, filterKey)).filter(Boolean))).sort() : []
    const needle = search.trim().toLowerCase()
    const found = input.filter(x => {
      const fields = ["name", "type", "segment", "stage", "forecast", "ticketId", "status", "priority"].map(k => text(x, k))
      return !needle || fields.join(" ").toLowerCase().includes(needle)
    })
    const matches = found
      .filter(x => filter === "All" || (!!filterKey && text(x, filterKey) === filter))
      .sort((x, y) => text(x, "name").localeCompare(text(y, "name")))
    const filtered = !!needle || filter !== "All"
    const truncated = t === "Accounts" ? a.hasMore : t === "Opportunities" ? o.hasMore : t === "Calls" ? g.hasMore : t === "Tickets" ? z.hasMore : act.hasMore
    return { rowKind, input, filterKey, options, needle, found, matches, filtered, truncated }
  }

  const listPage = (t: ListTab) => {
    const { rowKind, input, filterKey, options, needle, matches, filtered, truncated } = listModel(t)
    const subtitle: Record<typeof t, string> = {
      Accounts: "Customers and prospects, with type, health, and recurring revenue.",
      Opportunities: "Every deal, from lead to close.",
      Calls: "Gong calls and their linked CRM records.",
      Tickets: "Zendesk support tickets and their linked CRM records.",
      Activities: "Customer meetings logged by the team.",
    }
    return (
      <div className="page">
        <header className="page-head">
          <div className="page-title">
            <h1>{t}</h1>
            <p>{subtitle[t]}</p>
          </div>
          {t === "Activities" && (
            <div className="page-actions">
              <button type="button" className="btn btn-primary" onClick={() => logActivity()}>
                <Ic name="plus" size={14} />
                Log activity
              </button>
            </div>
          )}
        </header>
        {t === "Activities" && act.error && (
          <div className="banner banner-error" role="alert">
            <Ic name="alert" />
            <span>Activities couldn’t be loaded: {act.error.message}. Check access to the Activities database.</span>
          </div>
        )}
        <section className="card list" aria-label={`${t} list`}>
          <div className="toolbar">
            <label className="filter-input">
              <Ic name="search" size={14} />
              <input
                aria-label={`Filter ${t.toLowerCase()}`}
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={`Filter ${t.toLowerCase()}`}
              />
            </label>
            {filterKey && (
              <label className="filter-select">
                <span>{TAB_COPY[t].filter}</span>
                <select value={filter} onChange={e => setFilter(e.target.value)} aria-label={`Filter by ${TAB_COPY[t].filter?.toLowerCase()}`}>
                  <option value="All">All</option>
                  {options.map(v => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
                <Ic name="chevron-down" size={14} />
              </label>
            )}
            {filtered && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setSearch(""); setFilter("All") }}>
                Clear filters
              </button>
            )}
            <span className="toolbar-count" role="status">
              {filtered ? `${matches.length.toLocaleString()} of ${nounFor(t, input.length)}` : nounFor(t, input.length)}
              {truncated ? " loaded" : ""}
            </span>
          </div>
          {t === "Tickets" && (
            <p className="list-note">
              <Ic name="info" size={14} />
              CRM links are matched by unique ticket ID and subject across the two ticket sources. Unmatched tickets remain visible.
            </p>
          )}
          {table(rowKind, matches, {
            label: t,
            resetKey: `${t}|${needle}|${filter}`,
            empty:
              t === "Activities" && !filtered && !act.error ? (
                <Empty title={act.isLoading ? "Loading activities…" : "No activities logged yet"}>
                  {act.isLoading ? undefined : "Log a customer meeting to start the activity history."}
                </Empty>
              ) : (
                <Empty title="No records found">Try another search or filter.</Empty>
              ),
          })}
        </section>
      </div>
    )
  }

  const deviceToggle = (
    <div className="segmented segmented-icons" role="group" aria-label="Preview device">
      <button type="button" aria-pressed={previewMode === "desktop"} aria-label="Desktop preview" title="Desktop preview" onClick={() => setPreviewMode("desktop")}>
        <Ic name="desktop" />
        <span>Desktop</span>
      </button>
      <button type="button" aria-pressed={previewMode === "mobile"} aria-label="Mobile preview" title="Mobile preview" onClick={() => setPreviewMode("mobile")}>
        <Ic name="mobile" />
        <span>Mobile</span>
      </button>
    </div>
  )
  const counts: Partial<Record<Tab, number>> = {
    Accounts: accounts.length, Opportunities: deals.length, Calls: calls.length, Tickets: tickets.length, Activities: activities.length,
  }
  const initials = (me.name || me.person?.email || "?").trim().split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase()

  const activityDialog = activityForm && (
    <ActivityDialog
      accounts={accounts}
      deals={deals}
      accountFor={accountFor}
      truncated={a.hasMore || o.hasMore}
      initial={activityForm.initial}
      onClose={() => setActivityForm(null)}
      onSaved={page => {
        setCreatedActivities(old => [page, ...old])
        setActivityForm(null)
        setToast("Activity logged")
      }}
    />
  )
  const toastMessage = toast && (
    <div className="toast" role="status">
      <Ic name={toast === "Activity logged" ? "check" : "alert"} />
      {toast}
    </div>
  )
  const crm: Crm = {
    user: { name: me.name || "", email: me.person?.email || "", avatar: me.avatar_url || "", initials },
    counts: { Accounts: accounts.length, Opportunities: deals.length, Calls: calls.length, Tickets: tickets.length, Activities: activities.length },
    tab, filter, search, selected, kind, detailTab, detailTabs, error,
    go, setFilter, setSearch, choose,
    close: () => setSelected(null),
    setDetailTab, openFromSearch, navigate, logActivity,
    list: listModel,
    overview: overviewModel,
    accountFor, recordAccounts, activityAccount, activityDeal, properties, recordSubtitle, relatedRows,
    related: RELATED,
    ticketNote, searchEntries, partialBanner,
    activitiesError: act.error?.message ?? "",
    activitiesLoading: act.isLoading,
  }

  return (
    <div className="shell" data-display-mode={theme} data-preview={previewMode} data-layout={compact ? "mobile" : "desktop"}>
      {previewMode === "mobile" && (
        <div className="device-bar">
          <span>
            <strong>Mobile preview</strong> · 390 × 844
          </span>
          {deviceToggle}
        </div>
      )}
      <div className="stage">
        <div className="frame" ref={setFrame}>
          {compact ? (
            <div className="app m-app">
              <MobileApp crm={crm} />
              {activityDialog}
              {toastMessage}
            </div>
          ) : (
          <div className="app">
            <header className="appbar">
              <button type="button" className="brand" onClick={() => go("Overview")} aria-label="Sales CRM home">
                <span className="brand-mark">
                  <Ic name="brand" size={14} />
                </span>
                <span className="brand-name">Sales CRM</span>
              </button>
              <GlobalSearch entries={searchEntries} onOpen={openFromSearch} />
              <div className="appbar-actions">
                <button type="button" className="btn btn-primary appbar-log" onClick={() => logActivity()} aria-label="Log activity">
                  <Ic name="plus" size={14} />
                  <span>Log activity</span>
                </button>
                <span className="appbar-device">{deviceToggle}</span>
                <span className="user" title={me.name || me.person?.email || "Current user"}>
                  {me.avatar_url ? <img src={me.avatar_url} alt="" referrerPolicy="no-referrer" /> : initials}
                </span>
              </div>
            </header>
            <div className="workarea">
              <nav className="nav" aria-label="CRM navigation">
                {NAV.map(group => (
                  <div className="nav-group" key={group.label}>
                    <p className="nav-heading">{group.label}</p>
                    {group.items.map(item => (
                      <button
                        type="button"
                        key={item.tab}
                        onClick={() => go(item.tab)}
                        className={`nav-item ${tab === item.tab ? "active" : ""}`}
                        aria-current={tab === item.tab ? "page" : undefined}
                      >
                        <Ic name={item.icon} />
                        <span className="nav-label">{item.tab}</span>
                        {counts[item.tab] !== undefined && <span className="count">{counts[item.tab]!.toLocaleString()}</span>}
                      </button>
                    ))}
                  </div>
                ))}
              </nav>
              <main className="main" ref={mainRef}>
                {partialBanner}
                {selected && expanded
                  ? recordPage(selected)
                  : tab === "Journeys"
                    ? <Journey />
                    : tab === "Overview"
                      ? overviewPage()
                      : listPage(tab)}
              </main>
            </div>
            {selected && !expanded && (
              <div className="overlay overlay-peek" onClick={() => setSelected(null)}>
                <section
                  className="peek"
                  role="dialog"
                  aria-modal="true"
                  aria-label={`${kindLabel(kind)} details`}
                  onClick={e => e.stopPropagation()}
                  onKeyDown={e => {
                    if (e.key === "Escape") setSelected(null)
                  }}
                >
                  <header className="peek-bar">
                    <span className="eyebrow">{kindLabel(kind)}</span>
                    <div className="peek-actions">
                      <button type="button" className="btn btn-sm" onClick={() => setExpanded(true)}>
                        <Ic name="expand" size={14} />
                        Expand
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => void navigate(selected)}>
                        Open in Notion
                        <Ic name="external" size={14} />
                      </button>
                      <button type="button" className="icon-btn" aria-label="Close details" onClick={() => setSelected(null)} autoFocus>
                        <Ic name="close" />
                      </button>
                    </div>
                  </header>
                  <div className="peek-body">
                    <div className="record-head">
                      {recordAvatar(selected, kind)}
                      <div className="record-title">
                        <h2>{text(selected, "name") || "Untitled"}</h2>
                        <p>{recordSubtitle(selected, kind)}</p>
                      </div>
                    </div>
                    {error && (
                      <div className="banner banner-error" role="alert">
                        <Ic name="alert" />
                        <span>{error}</span>
                      </div>
                    )}
                    <section className="card">
                      <header className="card-head">
                        <h2>Details</h2>
                      </header>
                      {propertyList(selected, kind)}
                      {kind === "ticket" && ticketNote(selected)}
                    </section>
                    {kind === "account" && text(selected, "description") && (
                      <section className="card">
                        <header className="card-head">
                          <h2>About</h2>
                        </header>
                        <p className="about">{text(selected, "description")}</p>
                      </section>
                    )}
                    {relatedSections(selected, kind, "Overview", "cards")}
                  </div>
                </section>
              </div>
            )}
            {activityDialog}
            {toastMessage}
          </div>
          )}
        </div>
      </div>
    </div>
  )
}
