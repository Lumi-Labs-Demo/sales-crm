import { createRow, readRow, type NotionPage } from "./sdk"
import { useEffect, useRef, useState } from "react"
import { id, localDate, text } from "./lib"
import { RecordPicker } from "./RecordPicker"
import { typedText } from "./richText"
import { Ic } from "./ui"

type SpeechEvent = { resultIndex: number; results: ArrayLike<{ isFinal: boolean; [index: number]: { transcript: string } }> }
type SpeechRecognitionInstance = {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((e: SpeechEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionInstance
  webkitSpeechRecognition?: new () => SpeechRecognitionInstance
}
type PolicyDocument = Document & {
  permissionsPolicy?: { allowsFeature: (s: string) => boolean }
  featurePolicy?: { allowsFeature: (s: string) => boolean }
}

export type ActivityContext = { kind: "account" | "opportunity"; id: string }

const soleAccount = (deal: NotionPage | undefined) => {
  const relation = deal?.getPropertyByKey("accounts")
  return relation?.type === "relation" && !relation.restricted && !relation.hasMore && relation.relation.length === 1 ? relation.relation[0].id : ""
}

/** Logs a customer meeting to the Activities data source. */
export function ActivityDialog({
  accounts,
  deals,
  accountFor,
  truncated,
  initial,
  onClose,
  onSaved,
}: {
  accounts: NotionPage[]
  deals: NotionPage[]
  accountFor: (deal: NotionPage) => NotionPage | undefined
  truncated: boolean
  initial?: ActivityContext
  onClose: () => void
  onSaved: (page: NotionPage) => void
}) {
  const [activityTitle, setActivityTitle] = useState("")
  const [activityDate, setActivityDate] = useState(() => localDate())
  const [activityNotes, setActivityNotes] = useState("")
  const [activityKind, setActivityKind] = useState<"account" | "opportunity">(initial?.kind ?? "account")
  const [activityAccount, setActivityAccount] = useState(() =>
    initial?.kind === "account" ? initial.id : initial ? soleAccount(deals.find(d => d.id === initial.id)) : "",
  )
  const [activityDeal, setActivityDeal] = useState(initial?.kind === "opportunity" ? initial.id : "")
  const [activityError, setActivityError] = useState("")
  const [activitySaving, setActivitySaving] = useState(false)
  const [listening, setListening] = useState(false)
  const [speechMessage, setSpeechMessage] = useState("")
  const speechRef = useRef<SpeechRecognitionInstance | null>(null)

  const speechAvailable = !!((window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition)
  const microphoneAllowed =
    (document as PolicyDocument).permissionsPolicy?.allowsFeature("microphone") ??
    (document as PolicyDocument).featurePolicy?.allowsFeature("microphone") ??
    true

  // Stop dictation when the dialog goes away.
  useEffect(
    () => () => {
      const recognition = speechRef.current
      if (!recognition) return
      recognition.onresult = null
      recognition.onend = null
      recognition.onerror = null
      recognition.abort()
      speechRef.current = null
    },
    [],
  )

  const toggleSpeech = () => {
    if (speechRef.current) {
      speechRef.current.stop()
      return
    }
    const Speech = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition
    if (!Speech) {
      setSpeechMessage("Dictation is unavailable here. Use the microphone on your keyboard instead.")
      return
    }
    try {
      const recognition = new Speech()
      speechRef.current = recognition
      recognition.continuous = true
      recognition.interimResults = false
      recognition.lang = navigator.language || "en-US"
      recognition.onresult = e => {
        let transcript = ""
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) transcript += e.results[i][0].transcript
        }
        if (transcript.trim()) setActivityNotes(old => (old + (old.trim() ? " " : "") + transcript.trim()).slice(0, 2000))
      }
      recognition.onerror = e => {
        setSpeechMessage(
          e.error === "not-allowed" || e.error === "service-not-allowed"
            ? "Microphone access or speech recognition was blocked. Use your keyboard microphone instead."
            : `Dictation stopped (${e.error}). Try again or use your keyboard microphone.`,
        )
      }
      recognition.onend = () => {
        speechRef.current = null
        setListening(false)
        setSpeechMessage(message => (message.startsWith("Listening") ? "Dictation stopped. Review your notes." : message))
      }
      recognition.start()
      setListening(true)
      setSpeechMessage("Listening… select Stop before saving.")
    } catch {
      speechRef.current = null
      setListening(false)
      setSpeechMessage("Dictation could not start. Use your keyboard microphone instead.")
    }
  }

  const selectedDeal = deals.find(d => d.id === activityDeal)
  const dealRelation = selectedDeal?.getPropertyByKey("accounts")
  const linkedAccountIds = dealRelation?.type === "relation" && !dealRelation.restricted ? dealRelation.relation.map(x => x.id) : []
  const relatedAccounts = linkedAccountIds.map(accountId => {
    const ac = accounts.find(item => id(item.id) === id(accountId))
    return { id: accountId, name: ac ? text(ac, "name") : "Linked account (name unavailable)" }
  })
  const pickDeal = (dealId: string) => {
    setActivityDeal(dealId)
    setActivityError("")
    setActivityAccount(soleAccount(deals.find(item => item.id === dealId)))
  }
  const switchKind = (kind: "account" | "opportunity") => {
    setActivityKind(kind)
    setActivityAccount("")
    setActivityDeal("")
    setActivityError("")
  }

  const saveActivity = async () => {
    if (activitySaving) return
    if (!activityTitle.trim() || !activityDate || !activityAccount || (activityKind === "opportunity" && !activityDeal)) {
      setActivityError("Add a title, meeting date, and an account or opportunity.")
      return
    }
    if (activityKind === "opportunity" && dealRelation?.type === "relation" && (dealRelation.restricted || dealRelation.hasMore)) {
      setActivityError("The opportunity has more linked accounts than can be loaded. Open it in Notion to check its accounts.")
      return
    }
    setActivitySaving(true)
    setActivityError("")
    try {
      const result = await createRow("activities", {
          name: { type: "title", title: typedText(activityTitle.trim()) },
          date: { type: "date", date: { start: activityDate } },
          notes: { type: "rich_text", richText: typedText(activityNotes.trim()) },
          account: { type: "relation", relation: [{ id: activityAccount }] },
          opportunity: { type: "relation", relation: activityKind === "opportunity" ? [{ id: activityDeal }] : [] },
      })
      if (result.status === "error") {
        setActivityError(result.error.message)
        return
      }
      onSaved(await readRow(result.page))
    } catch (e) {
      setActivityError(e instanceof Error ? e.message : "Could not log activity. Please try again.")
    } finally {
      setActivitySaving(false)
    }
  }

  const close = () => {
    if (!activitySaving) onClose()
  }

  return (
    <div className="overlay" onClick={close}>
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="activity-heading"
        onKeyDown={e => {
          if (e.key === "Escape") close()
        }}
        onClick={e => e.stopPropagation()}
      >
        <header className="dialog-head">
          <div>
            <h2 id="activity-heading">Log activity</h2>
            <p>Record a customer meeting against an account or opportunity.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close activity form" disabled={activitySaving} onClick={close}>
            <Ic name="close" />
          </button>
        </header>
        <div className="dialog-body">
          <div className="field-row">
            <div className="field grow">
              <label htmlFor="activity-title">
                Meeting title <span className="req">*</span>
              </label>
              <input
                id="activity-title"
                className="input"
                value={activityTitle}
                onChange={e => setActivityTitle(e.target.value)}
                placeholder="e.g. Discovery meeting"
                maxLength={200}
                autoFocus
              />
            </div>
            <div className="field">
              <label htmlFor="activity-date">
                Meeting date <span className="req">*</span>
              </label>
              <input id="activity-date" className="input" type="date" value={activityDate} onChange={e => setActivityDate(e.target.value)} />
            </div>
          </div>
          <fieldset className="field">
            <legend>
              Link to <span className="req">*</span>
            </legend>
            <div className="segmented">
              <button type="button" aria-pressed={activityKind === "account"} onClick={() => switchKind("account")}>
                Account
              </button>
              <button type="button" aria-pressed={activityKind === "opportunity"} onClick={() => switchKind("opportunity")}>
                Opportunity
              </button>
            </div>
          </fieldset>
          <RecordPicker
            key={activityKind}
            label={activityKind === "account" ? "Account" : "Opportunity"}
            value={activityKind === "account" ? activityAccount : activityDeal}
            choices={(activityKind === "account" ? accounts : deals).map(p => {
              const ac = activityKind === "opportunity" ? accountFor(p) : undefined
              return {
                id: p.id,
                name: text(p, "name") || "Untitled",
                detail: activityKind === "opportunity" ? (ac ? text(ac, "name") : "No linked account") : text(p, "segment"),
              }
            })}
            onChange={choice => (activityKind === "account" ? setActivityAccount(choice) : pickDeal(choice))}
          />
          {truncated && <p className="help">Only the first 999 records are available here.</p>}
          {activityKind === "opportunity" && selectedDeal && (
            <>
              {linkedAccountIds.length === 1 && dealRelation?.type === "relation" && !dealRelation.restricted && !dealRelation.hasMore ? (
                <div className="readonly-field">
                  <span>Account</span>
                  <strong>{relatedAccounts[0]?.name}</strong>
                  <small>Linked automatically from the opportunity</small>
                </div>
              ) : (
                <>
                  <RecordPicker
                    key={activityDeal}
                    label="Account"
                    value={activityAccount}
                    onChange={setActivityAccount}
                    choices={linkedAccountIds.length ? relatedAccounts : accounts.map(ac => ({ id: ac.id, name: text(ac, "name") }))}
                  />
                  <p className="help">
                    {dealRelation?.type === "relation" && (dealRelation.restricted || dealRelation.hasMore)
                      ? "Not all linked accounts could be loaded. Open the opportunity in Notion to check them."
                      : linkedAccountIds.length
                        ? "This opportunity has multiple linked accounts. Choose one."
                        : "No account is linked to this opportunity. Choose one manually."}
                  </p>
                </>
              )}
            </>
          )}
          <div className="field">
            <div className="field-label-row">
              <label htmlFor="activity-notes">
                Notes <span className="optional">Optional</span>
              </label>
              <button type="button" className="btn btn-sm" onClick={toggleSpeech} aria-pressed={listening}>
                <Ic name={listening ? "stop" : "mic"} size={14} />
                {listening ? "Stop dictation" : "Dictate"}
              </button>
            </div>
            <textarea
              id="activity-notes"
              className="input"
              value={activityNotes}
              onChange={e => setActivityNotes(e.target.value)}
              placeholder="Key takeaways or next steps"
              maxLength={2000}
              rows={4}
            />
            <p className="help" role="status">
              {speechMessage ||
                (!speechAvailable
                  ? "Use the microphone on your keyboard to dictate."
                  : !microphoneAllowed
                    ? "Microphone access may be blocked here; use your keyboard microphone. Browser dictation may send audio to its speech provider."
                    : "Dictation uses your browser’s speech service and may send it audio.")}
            </p>
          </div>
          {activityError && (
            <p className="form-error" role="alert">
              <Ic name="alert" size={14} />
              {activityError}
            </p>
          )}
        </div>
        <footer className="dialog-foot">
          <button type="button" className="btn" onClick={close} disabled={activitySaving}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void saveActivity()} disabled={activitySaving || listening}>
            {activitySaving ? "Saving…" : "Log activity"}
          </button>
        </footer>
      </section>
    </div>
  )
}
