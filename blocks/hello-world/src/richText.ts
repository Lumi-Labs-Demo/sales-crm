/**
 * Typed plain-text entries for custom-block title and rich_text writes.
 * The live host rejects untyped `{ text: { content } }` entries, so every
 * write goes through this helper. Long strings are split to stay under the
 * per-entry limit; an empty string becomes an empty array.
 */
export type TextEntry = { type: "text"; text: { content: string } }

export const TEXT_ENTRY_LIMIT = 1900

export function typedText(value: string, limit: number = TEXT_ENTRY_LIMIT): TextEntry[] {
  if (typeof value !== "string" || value.length === 0) return []
  const entries: TextEntry[] = []
  let i = 0
  while (i < value.length) {
    let end = Math.min(i + limit, value.length)
    // Never cut between the two halves of a surrogate pair (emoji and the like).
    const last = value.charCodeAt(end - 1)
    if (end < value.length && end - i > 1 && last >= 0xd800 && last <= 0xdbff) end -= 1
    entries.push({ type: "text", text: { content: value.slice(i, end) } })
    i = end
  }
  return entries
}
