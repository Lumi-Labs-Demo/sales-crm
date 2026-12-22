# Sales CRM custom page

A Notion custom block that turns the workspace's CRM databases into a sales
application: a pipeline overview, sortable record lists, record pages with
related lists, activity logging, and a design-only journey builder.

All data is live Notion data read through seven bound data sources (accounts,
opportunities, Gong calls, Zendesk tickets, the ticket relationship index,
activities, and journey actions). The block never ships sample rows.

## What is in the app

| Area | What it does |
| --- | --- |
| Overview | KPI strip, open pipeline by stage, largest open opportunities, at-risk customers, priority tickets, recent calls |
| Accounts, Opportunities, Calls, Tickets, Activities | Filterable, sortable tables (25 rows per page) |
| Record page | Header actions, opportunity stage path, tabs with counts, related lists, Details and About panels; also available as a side peek |
| Global search | Searches accounts, opportunities, calls, and tickets from the app bar (`/` focuses it) |
| Log activity | Creates a row in Activities linked to an account or opportunity; supports browser dictation |
| Journeys | Define, edit, and archive the actions that should follow each opportunity stage. **Design only** — nothing is executed or sent |
| Mobile app | A separate phone layout for sellers on the go (see below) |

## Mobile app

Frames narrower than 720 px, and the in-app mobile preview, render a dedicated
mobile app (`Mobile.tsx`) instead of the desktop layout. It uses the same data,
bindings, and write paths.

| Screen | What it does |
| --- | --- |
| Tab bar | Home, Accounts, a centre “+” that logs an activity (prefilled from the open record), Deals, More |
| Home | Greeting, search, open-pipeline hero, stat tiles, quick actions, at-risk customers, priority tickets, pipeline by stage, largest deals, recent calls |
| Lists | Large title, sticky filter field, filter pills with counts, sort bottom sheet, 30 rows then “Show more” |
| Record | Hero, stat tiles, full-width Log activity / Open in Notion, stage progress for opportunities, section pills, related cards |
| Search | Full-screen search across accounts, opportunities, calls, and tickets |
| More | Calls, Tickets, Activities, and Journeys |
| Sheets | Activity details, sort options, Log activity, and the journey form open as bottom sheets |

Records push over the list, so Back returns to the same scroll position and
filters. Touch targets are at least 40 px, inputs use 16 px text, and the tab
bar and sheet footers respect the bottom safe area.

## Design system

The interface is deliberately plain enterprise software: flat surfaces,
one-pixel borders, one accent colour, and dense tables. There are no gradients,
glass effects, or decorative shadows; elevation is reserved for menus, dialogs,
the side peek, and toasts.

- Tokens live at the top of `blocks/hello-world/src/index.css` on `.shell`, with
  a dark set under `.shell[data-display-mode="dark"]`. Use the tokens rather
  than literal colours.
- Status colour is carried by `Chip` (tinted label) and `Status` (dot + text);
  both map a value to a tone in `lib.ts` (`tone()`), so a new stage or status
  only needs a tone there.
- The desktop layout responds to the width of the app frame through container
  queries (`@container crm`), not the viewport. Breakpoints: 1439, 1179, and
  939 px. Below 720 px the mobile app takes over.
- Desktop controls are 32 px tall; radius is 6 px for controls, 8 px for cards,
  12 px for dialogs. Mobile controls are 40–48 px tall with 12 px radii, on a
  soft canvas (`--canvas`) with white cards (`--surface`).

## Project structure

```text
src/index.ts                     Worker definition, block ID, data-source schema
blocks/hello-world/src/
  index.tsx                      React entry point
  App.tsx                        State, data, relationships; desktop shell, overview, lists, record page, side peek
  Mobile.tsx                     Mobile app: tab bar, home, lists, record, search, bottom sheets
  DataTable.tsx                  Sortable, paginated desktop table
  GlobalSearch.tsx               App-bar search across records
  ActivityDialog.tsx             Log-activity form (creates Activities rows)
  RecordPicker.tsx               Combobox used by the activity form
  Journey.tsx                    Design-only journey builder (creates/updates/archives Journey Actions)
  ui.tsx                         Icons, avatar, chip, status, empty state
  lib.ts                         Property readers, formatting, stage and tone helpers
  richText.ts                    typedText(): typed, chunked text entries for writes
  index.css                      Tokens and all styles
test/custom.test.mjs             Manifest, typedText, and write-path checks
```

## Local development

```zsh
npm ci
npm run check
npm test
npx @notionhq/custom-blocks-dev-shell   # http://localhost:9873
```

The dev shell renders the block in a mock Notion host. It binds any
`data/worker_*.json` sample files it finds; restart it after changing them or
the manifest. Check each change at full-page width, at about 800 px, and in the
mobile preview (the phone button in the app bar), in light and dark mode. The
mobile preview shows the real mobile app in a 390 × 844 frame.

## Deploy

```zsh
npm run check && npm test
ntn workers deploy --json
```

`workers.json` already points at the existing Worker, so do not pass `--name`.
After deploying, confirm the seven data-source bindings on the custom block
definition are unchanged.

## Writing to Notion

Title and rich-text writes must use `typedText()` from `richText.ts`. It emits
typed `{ type: "text", text: { content } }` entries, splits long values into
1,900-character entries without cutting emoji, and returns `[]` for an empty
value. The journey editor only rewrites a text property when the stored value
is unformatted, so links, mentions, and formatting added in Notion are kept.

## Known limits

- Each source loads up to 999 rows. Beyond that a banner appears and ticket
  matching pauses rather than showing partial matches.
- Opportunity owners are stored as IDs. They are resolved to a name when the
  host can look the user up; otherwise a short ID is shown.
- Journeys are definitions only. Stage changes do not run them.
- The mobile app has been checked in the dev shell's phone-sized preview, not
  inside the Notion mobile apps or on a physical device.
