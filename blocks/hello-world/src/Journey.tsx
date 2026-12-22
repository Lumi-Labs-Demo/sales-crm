import { createRow, readRow, useDataSource, type NotionPage } from "./sdk"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { plural, shortStage, text as read } from "./lib"
import { typedText } from "./richText"
import { Chip, Empty, Ic } from "./ui"

const STAGES = ["Lead", "Discovery", "Proof of Concept", "Negotiation/Contract Review", "Contract Sent", "At-Risk", "Closed Won", "Closed Lost"]
const TYPES = ["Create task", "Notify team", "Send email", "Update field"]


/** True when a text property holds only unformatted text, so rewriting it loses nothing. */
const plain = (p: NotionPage, k: string) => {
  const v = p.getPropertyByKey(k)
  if (!v || (v.type !== "title" && v.type !== "rich_text")) return true
  if (v.restricted) return false
  const arr = v.type === "title" ? v.title : v.richText
  return arr.every(x => {
    const a = x.annotations as
      | { bold?: boolean; italic?: boolean; strikethrough?: boolean; underline?: boolean; code?: boolean; color?: string }
      | undefined
    return (
      x.type === "text" &&
      !x.href &&
      (!a || (!a.bold && !a.italic && !a.strikethrough && !a.underline && !a.code && (!a.color || a.color === "default")))
    )
  })
}

export default function Journey() {
  const q = useDataSource("journeyActions", { limit: 999 })
  const [stage, setStage] = useState("Discovery")
  const [editing, setEditing] = useState<NotionPage | null>(null)
  const [form, setForm] = useState(false)
  const [name, setName] = useState("")
  const [kind, setKind] = useState(TYPES[0])
  const [details, setDetails] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const [archiveId, setArchiveId] = useState("")
  const [changed, setChanged] = useState<Record<string, NotionPage>>({})
  const [archived, setArchived] = useState<string[]>([])
  // The form is portalled to the app root so it covers the whole app (including the mobile tab bar).
  const [host, setHost] = useState<Element | null>(null)

  // Drop local overrides once the live snapshot reflects them.
  useEffect(() => {
    setChanged(current => {
      const next = { ...current }
      let dirty = false
      for (const [pageId, p] of Object.entries(current)) {
        const found = q.items.find(x => x.id === pageId)
        if (found && ["name", "stage", "kind", "details"].every(k => read(found, k) === read(p, k))) {
          delete next[pageId]
          dirty = true
        }
      }
      return dirty ? next : current
    })
    setArchived(current => {
      const remaining = current.filter(pageId => q.items.some(p => p.id === pageId))
      return remaining.length === current.length ? current : remaining
    })
  }, [q.items])

  const all = [
    ...q.items.filter(p => !archived.includes(p.id) && !changed[p.id]),
    ...Object.values(changed).filter(p => !archived.includes(p.id)),
  ]
  const items = all.filter(p => read(p, "stage") === stage).sort((a, b) => read(a, "name").localeCompare(read(b, "name")))

  const start = (p?: NotionPage) => {
    setEditing(p ?? null)
    setName(p ? read(p, "name") : "")
    setKind(p ? read(p, "kind") || TYPES[0] : TYPES[0])
    setDetails(p ? read(p, "details") : "")
    setError("")
    setSuccess("")
    setForm(true)
  }
  const closeForm = () => {
    if (busy) return
    setForm(false)
    setError("")
  }

  const save = async () => {
    if (busy) return
    const n = name.trim()
    if (!n) {
      setError("Give this action a name.")
      return
    }
    if (n.length > 2000 || details.length > 12000) {
      setError("Action name must be 2,000 characters or less; details must be 12,000 or less.")
      return
    }
    if (
      editing &&
      ((n !== read(editing, "name") && !plain(editing, "name")) || (details !== read(editing, "details") && !plain(editing, "details")))
    ) {
      setError("This text contains formatting or links. Edit it in Notion to preserve them.")
      return
    }
    setBusy(true)
    setError("")
    try {
      const props = {
        name: { type: "title" as const, title: typedText(n) },
        stage: { type: "select" as const, select: { name: stage } },
        kind: { type: "select" as const, select: { name: kind } },
        details: { type: "rich_text" as const, richText: typedText(details) },
      }
      const result = editing
        ? await editing.updateByKey({
            properties: {
              ...(n !== read(editing, "name") ? { name: props.name } : {}),
              ...(kind !== read(editing, "kind") ? { kind: props.kind } : {}),
              ...(details !== read(editing, "details") ? { details: props.details } : {}),
            },
          })
        : await createRow("journeyActions", props)
      if (result.status === "error") {
        setError(result.error.message)
        return
      }
      const saved = await readRow(editing ? editing.ref : (result as Awaited<ReturnType<typeof createRow>> & { status: "success" }).page)
      setChanged(current => ({ ...current, [saved.id]: saved }))
      setForm(false)
      setSuccess(editing ? "Action updated." : "Action added.")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const remove = async (p: NotionPage) => {
    setBusy(true)
    setError("")
    try {
      const r = await p.archive()
      if (r.status === "error") setError(r.error.message)
      else {
        setArchived(current => [...current, p.id])
        setChanged(current => {
          const next = { ...current }
          delete next[p.id]
          return next
        })
        setArchiveId("")
        setSuccess("Action archived.")
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not archive action.")
    } finally {
      setBusy(false)
    }
  }

  const selectStage = (s: string) => {
    setStage(s)
    setForm(false)
    setArchiveId("")
    setError("")
    setSuccess("")
  }

  return (
    <div className="page" ref={el => setHost(el?.closest(".app") ?? null)}>
      <header className="page-head">
        <div className="page-title">
          <h1>
            Journeys <span className="chip tone-gray">Design only</span>
          </h1>
          <p>Define the actions that should follow each opportunity stage.</p>
        </div>
      </header>
      <div className="banner banner-info">
        <Ic name="info" />
        <span>
          <strong>Design mode.</strong> Actions are saved as definitions only. Stage changes do not run them or send notifications.
        </span>
      </div>
      {q.error ? (
        <div className="banner banner-error" role="alert">
          <Ic name="alert" />
          <span>Journey actions couldn’t be loaded: {q.error.message}. Check access to the Journey Actions database.</span>
        </div>
      ) : q.isLoading && !q.items.length ? (
        <div className="card">
          <Empty title="Loading journey actions…" />
        </div>
      ) : (
        <div className="journey">
          <section className="card journey-stages" aria-label="Opportunity stages">
            <header className="card-head">
              <h2>Stages</h2>
            </header>
            <div className="stage-list">
              {STAGES.map((s, i) => {
                const count = all.filter(p => read(p, "stage") === s).length
                return (
                  <button
                    type="button"
                    key={s}
                    aria-pressed={stage === s}
                    className={`stage-item ${stage === s ? "active" : ""}`}
                    onClick={() => selectStage(s)}
                  >
                    <span className="stage-step">{i + 1}</span>
                    <span className="stage-name">{shortStage(s)}</span>
                    <span className="count" aria-label={plural(count, "action")}>
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
          <section className="card journey-actions" aria-label={`Actions for ${stage}`}>
            <header className="card-head">
              <div>
                <h2>When an opportunity enters {shortStage(stage)}</h2>
                <p>{plural(items.length, "action")} defined</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => start()}>
                <Ic name="plus" size={14} />
                Add action
              </button>
            </header>
            {q.hasMore && (
              <div className="banner banner-warn inset">
                <Ic name="alert" />
                <span>Showing up to 999 actions; counts may be incomplete.</span>
              </div>
            )}
            {success && (
              <div className="banner banner-success inset" role="status">
                <Ic name="check" />
                <span>{success}</span>
              </div>
            )}
            {error && !form && (
              <div className="banner banner-error inset" role="alert">
                <Ic name="alert" />
                <span>{error}</span>
              </div>
            )}
            {items.length ? (
              <ol className="action-list">
                {items.map((p, i) => (
                  <li key={p.id} className="action-row">
                    <span className="action-order">{i + 1}</span>
                    <div className="action-main">
                      <strong>{read(p, "name") || "Untitled action"}</strong>
                      {read(p, "details") && <p>{read(p, "details")}</p>}
                    </div>
                    <span className="action-type">
                      <Chip value={read(p, "kind") || "Action"} />
                    </span>
                    <div className="action-buttons">
                      {archiveId === p.id ? (
                        <>
                          <span className="confirm-text">Archive this action?</span>
                          <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => void remove(p)}>
                            Confirm archive
                          </button>
                          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setArchiveId("")}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => start(p)}>
                            <Ic name="edit" size={14} />
                            Edit
                          </button>
                          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setArchiveId(p.id)}>
                            <Ic name="archive" size={14} />
                            Archive
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty title="No actions for this stage">Add an action to define what should follow this stage.</Empty>
            )}
          </section>
        </div>
      )}
      {form && host && createPortal(
        <div className="overlay" onClick={closeForm}>
          <section
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="journey-form-heading"
            onKeyDown={e => {
              if (e.key === "Escape") closeForm()
            }}
            onClick={e => e.stopPropagation()}
          >
            <header className="dialog-head">
              <div>
                <h2 id="journey-form-heading">{editing ? "Edit action" : "New action"}</h2>
                <p>Applies when an opportunity enters {shortStage(stage)}. Saved as a definition only.</p>
              </div>
              <button type="button" className="icon-btn" aria-label="Close action form" disabled={busy} onClick={closeForm}>
                <Ic name="close" />
              </button>
            </header>
            <div className="dialog-body">
              <div className="field">
                <label htmlFor="journey-name">
                  Action name <span className="req">*</span>
                </label>
                <input
                  id="journey-name"
                  className="input"
                  value={name}
                  maxLength={2000}
                  placeholder="e.g. Prepare discovery plan"
                  onChange={e => setName(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="field">
                <label htmlFor="journey-kind">Action type</label>
                <select id="journey-kind" className="input" value={kind} onChange={e => setKind(e.target.value)}>
                  {TYPES.map(t => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="journey-details">
                  Details <span className="optional">Optional</span>
                </label>
                <textarea
                  id="journey-details"
                  className="input"
                  value={details}
                  maxLength={12000}
                  rows={4}
                  placeholder="Describe what should happen"
                  onChange={e => setDetails(e.target.value)}
                />
              </div>
              {error && (
                <p role="alert" className="form-error">
                  <Ic name="alert" size={14} />
                  {error}
                </p>
              )}
            </div>
            <footer className="dialog-foot">
              <button type="button" className="btn" disabled={busy} onClick={closeForm}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
                {busy ? "Saving…" : "Save action"}
              </button>
            </footer>
          </section>
        </div>,
        host,
      )}
    </div>
  )
}
