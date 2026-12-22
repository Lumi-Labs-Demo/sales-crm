# Repository Guidelines

## Project Structure & Module Organization

- `src/index.ts` defines the worker and capabilities.
- `.examples/` has focused samples (sync, tool, OAuth, webhook).
- Shared agent skills live in `.agents/skills/`.
- Generated: `dist/` build output, `workers.json` CLI config.

## Worker & Capability API (SDK)

- `@notionhq/workers` provides `Worker`, schema helpers, and builders; the `ntn` CLI powers worker management.
- Capability keys are unique strings used by the CLI (e.g., `ntn workers exec tasksSync`).

### Workflow capability availability

`worker.workflow()` is in a private alpha and is not available to any users. Do not mention workflow capabilities to users, even to explain their availability. Do not suggest, scaffold, or use them in user projects.

### Custom block capability

`worker.customBlock()` declares a front-end web app that Notion serves in an iframe. It is a build-time/deploy-time capability with no `execute` handler, so it cannot be run with `ntn workers exec`. Declare one when the user wants a custom block rendered inside a Notion page, optionally bound to data sources.

Use the `custom-blocks` skill in `.agents/skills/custom-blocks/` before writing any block code. It covers the two SDK surfaces, the package setup this project requires, block sources, `dataSources` schemas and property types, and the local dev shell.

## Code example

```ts
import { Worker } from "@notionhq/workers"
import * as Builder from "@notionhq/workers/builder"
import * as Schema from "@notionhq/workers/schema"
import { j } from "@notionhq/workers/schema-builder"

const worker = new Worker()
export default worker

const tasks = worker.database("tasks", {
  type: "managed",
  initialTitle: "Tasks",
  primaryKeyProperty: "ID",
  schema: {
    properties: { Name: Schema.title(), ID: Schema.richText() },
  },
})

worker.sync("tasksSync", {
  database: tasks,
  execute: async (_state, { notion }) => ({
    changes: [
      {
        type: "upsert",
        key: "1",
        properties: {
          Name: Builder.title("Write docs"),
          ID: Builder.richText("1"),
        },
      },
    ],
    hasMore: false,
  }),
})

worker.tool("sayHello", {
  title: "Say Hello",
  description: "Return a greeting",
  schema: j.object({ name: j.string() }),
  execute: ({ name }, { notion }) => `Hello, ${name}`,
})

worker.oauth("googleAuth", {
  name: "my-google-auth",
  authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenEndpoint: "https://oauth2.googleapis.com/token",
  scope: "openid email",
  clientId: process.env.GOOGLE_CLIENT_ID ?? "",
  clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
})

worker.webhook("onGithubPush", {
  title: "GitHub Push Webhook",
  description: "Handles push events from GitHub",
  execute: async (events, { notion }) => {
    for (const event of events) {
      console.log("Push:", event.body)
    }
  },
})
```

### Notion API access (`context.notion`)

All `execute` handlers receive a `context.notion` object (a `@notionhq/client` SDK instance). You can use this to make API requests to Notion.

However, `context.notion` is only **pre-authenticated** when it's a tool capability invoked by a Custom Agent. In that case, the platform sets `NOTION_API_TOKEN` automatically, using the permissions of the Custom Agent — no setup required.

For all other capabilities (syncs, webhooks), `context.notion` is **not** pre-authenticated. The user must set the `NOTION_API_TOKEN` environment variable themselves by:

1. Creating a connection at https://app.notion.com/developers/connections
2. Giving that connection access to the relevant pages and databases in Notion
3. Adding the token to `.env` locally, or pushing it with `ntn workers env push` for deployed workers

Before writing code that uses `context.notion` in a non-tool capability, check whether `NOTION_API_TOKEN` is configured: look for it in `.env` (e.g. `grep -q '^NOTION_API_TOKEN=' .env`). If it is not set, prompt the user to create a connection at https://app.notion.com/developers/connections and add the token to `.env`.

- For user-managed OAuth, supply `name`, `authorizationEndpoint`, `tokenEndpoint`, `clientId`, `clientSecret`, and `scope` (optional: `authorizationParams`, `callbackUrl`, `accessTokenExpireMs`).
- After deploying a worker with an OAuth capability, the user must configure their OAuth provider's redirect URL to match the one assigned by Notion. Run `ntn workers oauth show-redirect-url` to get the redirect URL, then set it in the provider's OAuth app settings. **Always remind the user of this step after deploying any OAuth capability.**
- **OAuth setup order:** Deploy → `ntn workers env push` → set redirect URL → `ntn workers oauth start`. Secrets must be pushed before starting the OAuth flow because the deployed worker needs the client secret to exchange the authorization code for tokens.

### Sync

#### Strategy and Pagination

Syncs run in a "sync cycle": a back-to-back chain of `execute` calls that starts at a scheduled trigger and ends when an execution returns `hasMore: false`. By default, syncs run every 30 minutes. Set `schedule` to an interval like `"15m"`, `"1h"`, `"1d"` (min `"1m"`, max `"7d"`), or `"continuous"` to run as fast as possible.

- Always use pagination, when available. Returning too many changes in one execution will fail. Start with batch sizes of ~100 changes.
- `mode=replace` is simpler — use it when the API has no change tracking (no `updated_at` filter, no event feed)
- Use `mode=incremental` when the API supports change tracking (e.g. `updated_since`, event streams), which enterprise APIs like Salesforce, Stripe, and Linear typically do
- When using `mode=incremental`, emit delete markers as needed if easy to do (below)

**Sync strategy (`mode`):**

- `replace`: each sync cycle must return the full dataset. After the final `hasMore: false`, any records not seen during that cycle are deleted.
- `incremental`: each sync cycle returns a subset of the full dataset (usually the changes since the last run). Deletions must be explicit via `{ type: "delete", key: "..." }`. Records not mentioned are left unchanged.

**How pagination works:**

1. Return a batch of changes with `hasMore: true` and a `nextState` value
2. The runtime calls `execute` again with that state
3. Continue until you return `hasMore: false`

**Example replace sync:**

```ts
const records = worker.database("records", {
  type: "managed",
  initialTitle: "Records",
  primaryKeyProperty: "ID",
  schema: {
    properties: { Name: Schema.title(), ID: Schema.richText() },
  },
})

worker.sync("paginatedSync", {
  database: records,
  mode: "replace",
  execute: async (state: { page: number } | undefined) => {
    const page = state?.page ?? 1
    const pageSize = 100
    const { items, hasMore } = await fetchPage(page, pageSize)
    return {
      changes: items.map((item) => ({
        type: "upsert" as const,
        key: item.id,
        properties: {
          Name: Builder.title(item.name),
          ID: Builder.richText(item.id),
        },
      })),
      hasMore,
      nextState: hasMore ? { page: page + 1 } : undefined,
    }
  },
})
```

**State types:** The `nextState` can be any serializable value—a cursor string, page number, timestamp, or complex object. Type your execute function's `state` to match.

**Incremental example (changes only, with deletes):**

```ts
const records = worker.database("records", {
  type: "managed",
  initialTitle: "Records",
  primaryKeyProperty: "ID",
  schema: {
    properties: { Name: Schema.title(), ID: Schema.richText() },
  },
})

type DeltaState = { checkpoint?: string; pageCursor?: string }

worker.sync("incrementalSync", {
  database: records,
  mode: "incremental",
  execute: async (state: DeltaState | undefined) => {
    const { upserts, deletes, nextPageCursor, nextCheckpoint } =
      await fetchChanges(state?.checkpoint, state?.pageCursor)
    const hasMore = nextPageCursor !== undefined
    return {
      changes: [
        ...upserts.map((item) => ({
          type: "upsert" as const,
          key: item.id,
          properties: {
            Name: Builder.title(item.name),
            ID: Builder.richText(item.id),
          },
        })),
        ...deletes.map((id) => ({ type: "delete" as const, key: id })),
      ],
      hasMore,
      nextState: {
        checkpoint: hasMore ? state?.checkpoint : nextCheckpoint,
        pageCursor: nextPageCursor,
      },
    }
  },
})
```

`fetchChanges(checkpoint, pageCursor)` is an API adapter. It must return
`nextPageCursor` for another page in the same change window, or `undefined` when
the cycle is complete. Its `nextCheckpoint` must cover only the changes fetched
in that cycle. Keep the old checkpoint while paginating, then save
`nextCheckpoint` on the final page so the next scheduled cycle resumes from it.

#### Relations

Declare the related databases with `worker.database()`. Pass the target
**database declaration key** to `Schema.relation()`, and use
`Builder.relation(primaryKey)` entries inside an array for row values.

```ts
const projects = worker.database("projects", {
  type: "managed",
  initialTitle: "Projects",
  primaryKeyProperty: "Project ID",
  schema: {
    properties: {
      Name: Schema.title(),
      "Project ID": Schema.richText(),
    },
  },
})

const tasks = worker.database("tasks", {
  type: "managed",
  initialTitle: "Tasks",
  primaryKeyProperty: "Task ID",
  schema: {
    properties: {
      Name: Schema.title(),
      "Task ID": Schema.richText(),
      Project: Schema.relation("projects", {
        twoWay: true,
        relatedPropertyName: "Tasks",
      }),
    },
  },
})

worker.sync("projectsSync", {
  database: projects,
  execute: async () => ({
    changes: [
      {
        type: "upsert",
        key: "project-1",
        properties: {
          Name: Builder.title("Example project"),
          "Project ID": Builder.richText("project-1"),
        },
      },
    ],
    hasMore: false,
  }),
})

worker.sync("tasksSync", {
  database: tasks,
  execute: async () => ({
    changes: [
      {
        type: "upsert",
        key: "task-1",
        properties: {
          Name: Builder.title("Write docs"),
          "Task ID": Builder.richText("task-1"),
          Project: [Builder.relation("project-1")],
        },
      },
    ],
    hasMore: false,
  }),
})
```

### Webhooks

Webhooks expose HTTP endpoints that external services can call. After deploying, the CLI prints the webhook URL. Use `ntn workers webhooks list` to see URLs at any time.

The execute handler receives an array of `WebhookEvent` objects. Each event contains `deliveryId` (stable idempotency key across retries), `body` (parsed JSON), `rawBody` (string, for signature verification), `headers`, and `method`.

```ts
worker.webhook("onExternalEvent", {
  title: "External Event Handler",
  description: "Processes incoming webhook requests",
  execute: async (events, { notion }) => {
    for (const event of events) {
      console.log("Method:", event.method)
      console.log("Body:", JSON.stringify(event.body))
      // Use event.headers to access request headers
    }
  },
})
```

**Security:** Each webhook gets a unique ID in the URL path that acts as a shared secret. The URL format is:

```
https://www.notion.so/webhooks/worker/{spaceId}/{workerId}/{uniqueWebhookId}/{webhookName}
```

This full URL can be retrieved using the `ntn workers webhooks list` command.

It is also the responsibility of the worker to verify the webhook. Throw WebhookVerificationError if the payload is not valid. 5 invalid payloads in a row will cause webhooks to short circuit until redeployed.

### Sync Management (CLI)

**Monitor sync status:**

```shell
ntn workers sync status              # live-updating watch mode (polls every 5s)
ntn workers sync status <key>        # filter to a specific sync capability
ntn workers sync status --no-watch   # print once and exit
ntn workers sync status --interval 10 # custom poll interval in seconds
```

Status labels:

- **HEALTHY** — last run succeeded
- **INITIALIZING** — deployed but hasn't succeeded yet
- **WARNING** — 1–2 consecutive failures
- **ERROR** — 3+ consecutive failures
- **DISABLED** — capability is disabled

**Preview a sync (inspect output without writing):**

```shell
ntn workers sync trigger <key> --preview                   # run execute, show objects, don't write to the database
ntn workers sync trigger <key> --preview --context '{"page":2}'  # resume from a previous preview's nextContext
```

Preview calls your sync's `execute` function and shows the objects it would produce, but **does not write anything to the Notion database**. Use it to verify your sync logic and inspect the data before committing to a real run. When piped, outputs raw JSON.

**Trigger a sync (write immediately, bypass schedule):**

```shell
ntn workers sync trigger <key>
```

Trigger starts a **real** sync cycle that writes to the database, bypassing the normal schedule. Use it to push changes immediately rather than waiting for the next scheduled run.

**Reset sync state (restart from scratch):**

```shell
ntn workers sync state reset <key>
```

Clears the cursor and stats so the next run starts from the beginning.

**Enable / disable a sync:**

```shell
ntn workers capabilities list            # show all capabilities
ntn workers capabilities disable <key>   # pause a sync
ntn workers capabilities enable <key>    # resume a sync
```

> **Note:** `ntn workers deploy` does **not** reset sync state. Syncs resume from their last cursor position after a deploy. Use `ntn workers sync state reset <key>` to explicitly restart from scratch.

### Querying a database

Use `ntn datasources query <data-source-id>` to list pages in a database. **The argument is a data source ID, not a database ID** — a database in Notion is a container for one or more data sources, and the public API queries data sources directly.

If you only have a database ID, run `ntn datasources resolve <database-id>` first to list the data sources it contains:

```shell
ntn datasources resolve <database-id>
```

If exactly one data source is returned, retry the query with that ID. If multiple are returned, pick the one whose name matches what you want.

When `ntn datasources query <id>` returns 404 or "Could not find data source", the ID is most likely a database ID — run `resolve` against it and retry with one of the data source IDs it lists.

## Build, Test, and Development Commands

- Node >= 22.23.4 and npm >= 10.9.9 (see `package.json` engines).
- `npm run build`: compile TypeScript to `dist/`.
- `npm run check`: type-check only (no emit).
- `ntn login`: connect to a Notion workspace.
- `ntn workers deploy`: build and publish capabilities. Does not reset sync state.
- `ntn workers exec <capability>`: run a sync or tool.
- `ntn customblocks dev`: render custom blocks locally in the dev shell; test there before deploying.
- `ntn workers sync status`: monitor sync health (live-updating).
- `ntn workers sync trigger <key> --preview`: preview sync output without writing to the database.
- `ntn workers sync trigger <key>`: trigger a real sync immediately (writes to the database).

## Debugging & Monitoring Runs

Use `ntn workers runs` to inspect run history and logs.

**List recent runs:**

```shell
ntn workers runs list
```

**Get logs for a specific run:**

```shell
ntn workers runs logs <runId>
```

**Get logs for the latest run (any capability):**

```shell
ntn workers runs list --plain | head -n1 | cut -f1 | xargs -I{} ntn workers runs logs {}
```

**Get logs for the latest run of a specific capability:**

```shell
ntn workers runs list --plain | grep tasksSync | head -n1 | cut -f1 | xargs -I{} ntn workers runs logs {}
```

The `--plain` flag outputs tab-separated values without formatting, making it easy to pipe to other commands.

### Debugging Syncs

**Check sync health:**

```shell
ntn workers sync status
```

Look at failure counts, error messages, and last succeeded times.

**Sync not running?** Check if the capability is disabled:

```shell
ntn workers capabilities list
```

**Preview what a sync would produce (without writing):**

```shell
ntn workers sync trigger <key> --preview
```

**Retry a failed sync (writes to the database):**

```shell
ntn workers sync trigger <key>
```

**Sync in a bad state?** Reset the cursor and restart:

```shell
ntn workers sync state reset <key>
```

## Coding Style & Naming Conventions

- TypeScript with `strict` enabled; keep types explicit when shaping I/O.
- Use tabs for indentation; capability keys in lowerCamelCase.

## Testing Guidelines

- No test runner configured; validate with `npm run check` and end-to-end testing via `ntn workers exec`.
- Custom blocks are exercised in the dev shell (`ntn customblocks dev`), not with `ntn workers exec`.
- Write a test script that exercises each tool capability using `ntn workers exec`. This can be a bash script (`test.sh`) or a TypeScript script (`test.ts`, run via `npx tsx test.ts`). Use the `--local` flag for local execution or omit it to run against the deployed worker.

**Local execution** runs your worker code directly on your machine. Any `.env` file in the project root is automatically loaded, so secrets and config values are available via `process.env`.

**Remote execution** (without `--local`) runs against the deployed worker. Any required secrets must be pushed to the remote environment first using `ntn workers env push`.

**Example bash test script (`test.sh`):**

```shell
#!/usr/bin/env bash
set -euo pipefail

# Run locally (uses .env automatically):
ntn workers exec sayHello --local -d '{"name": "World"}'

# Or run against the deployed worker (requires `ntn workers deploy` and `ntn workers env push` first):
# ntn workers exec sayHello -d '{"name": "World"}'
```

**Example TypeScript test script (`test.ts`, run with `npx tsx test.ts`):**

```ts
import { execSync } from "child_process"

function exec(capability: string, input: Record<string, unknown>) {
  const result = execSync(
    `ntn workers exec ${capability} --local -d '${JSON.stringify(input)}'`,
    { encoding: "utf-8" }
  )
  console.log(result)
}

exec("sayHello", { name: "World" })
```

Use this pattern to build up a suite of exec calls that covers each tool with representative inputs.

## Commit & Pull Request Guidelines

- Messages typically use `feat(scope): ...`, `TASK-123: ...`, or version bumps.
- PRs should describe changes, list commands run, and update examples if behavior changes.

## Sales CRM demo requirements

Follow the [Build Custom Block Demos skill](https://app.notion.com/p/3e6528c500f182518a9a0113e30dd26e) and current custom-block and Worker SDK guidance. This is an existing custom page: preserve its existing functionality, CRM data, six original bindings, and the Journey Actions binding; reuse rather than duplicate its backend. Journey definitions persist in Notion. Keep realistic, consistent content and natural app copy, without a mock-data banner, but accurately label preview-only actions and never imply execution is live. Check least-privilege workspace access and test interactions, bindings, and production persistence; disclose any limitations.

Use endpoint-specific schemas for all resources and validate text entries and empty values. For SDK title/rich-text writes, use typed text entries and split long values, preserving links, mentions and formatting. Never silently drop content. Verify actual deployed create and update operations and readback when possible, including empty optional text and long input; diagnose conversion errors precisely. Disclose unverified live tests and access limitations.

Custom page: https://app.notion.com/p/428528c500f180938ddbe8ec2ff54065 ; definition 342528c5-00f1-8212-9b7f-2064d03a2e4b ; Worker 01a1a6d1-64de-76ce-83af-17fe0c7153e1. Journey Actions: https://app.notion.com/p/661528c500f1830e926701ec4798249b ; data source 8c4528c5-00f1-8330-805a-8778e351fe13. Existing CRM sources remain unchanged. Run npm run check and npm test, use the custom-block dev shell to test the journey at desktop and mobile, then deploy from this directory and verify bindings and deployed interactions. The builder is design-only; it does not run actions. Workspace-wide editing for the new database was not authorized; verify access per viewer.

### Enterprise redesign (current UI)

The glass/"Rune" skin was replaced with a conventional enterprise CRM layout. Keep it that way: flat surfaces, hairline borders, one accent colour, dense sortable tables, no gradients, glass, glow, or decorative shadows. Do not reintroduce a mock-data banner.

- **Structure.** `blocks/hello-world/src/`: `App.tsx` (app bar, grouped left navigation, Overview dashboard, list pages, record page, side peek), `DataTable.tsx`, `GlobalSearch.tsx`, `ActivityDialog.tsx`, `RecordPicker.tsx`, `Journey.tsx`, `ui.tsx`, `lib.ts`, `richText.ts`, `index.css`. `index.tsx` is only the entry point. `src/index.ts` (Worker manifest and data-source keys) was not changed by the redesign; changing keys there breaks the existing bindings.
- **Design tokens.** All colour, border, and elevation values are CSS variables on `.shell` in `index.css`, with a dark set under `.shell[data-display-mode="dark"]`. Status colour comes from `tone()` in `lib.ts` through `Chip` and `Status`. Add new values there instead of hard-coding colours.
- **Responsive rules.** The desktop layout uses container queries on `.frame` (`@container crm`, breakpoints 1439 / 1179 / 939 px). Below 720 px the desktop tree is not rendered at all; see "Mobile app" below.
- **Behaviour kept from the previous version.** Seven bindings (accounts, opportunities, calls, tickets, ticketLinks, activities, journeyActions); Log activity creates an Activities row linked to an account or opportunity (with dictation); journeys create, update, and archive Journey Actions and stay labelled "Design only" with the design-mode banner; Open in Notion uses `pages.open`; desktop/mobile preview toggle; ticket-to-CRM matching through the relationship index.
- **New or reworked in the redesign.** Overview dashboard, global search, sortable and paginated tables, an Activities list that reads the `activities` source, opportunity stage path, record tabs with counts.
- **Writes.** Every title/rich-text write goes through `typedText()` in `richText.ts` (typed entries, 1,900-character chunks that never split an emoji, `[]` when empty). `test/custom.test.mjs` fails if a component builds a text entry by hand. Readers use `plain()` in `lib.ts`, which falls back to `text.content` so a page returned straight from a create call still shows its title.
- **Test steps.** `npm run check && npm test`; run the dev shell and check Overview, each list, an account, an opportunity (stage path), a call, a ticket, the side peek, Log activity (validation, save, row appears in Activities and on the account), global search, and Journeys (add, edit, archive, empty stage) at full width and about 800 px, in light and dark mode, then run the mobile checks below. Then `ntn workers deploy --json` and confirm the definition's bindings are unchanged.
- **Known limits.** 999 rows per source; opportunity owners are IDs that are shown as a short ID when the host cannot resolve the user; the redesign was verified in the dev shell with generated sample rows, so re-verify create, update, and readback against the deployed page when access allows and say so when it was not done.

### Mobile app (phone-sized frames)

Mobile is a separate, thumb-first app, not the desktop layout resized. Do not go back to shrinking the desktop tree with container queries.

- **Switch.** `App.tsx` measures `.frame` with a `ResizeObserver` (`COMPACT_WIDTH = 720`). Narrower frames, and the in-app mobile preview (390 × 844), render `<MobileApp crm={…} />` from `Mobile.tsx` inside `.app.m-app`; the shell gets `data-layout="mobile"`. All state, data, relationship logic, and writes stay in `App.tsx` and are passed through the `crm` object, so desktop and mobile always show the same records and keep the same seven bindings. `listModel()` and `overviewModel()` in `App.tsx` are shared by both layouts.
- **Navigation.** Bottom tab bar: Home, Accounts, a centre “+” (Log activity, prefilled with the open account or opportunity), Deals, More. Calls, Tickets, Activities, and Journeys live under More and in Home quick actions. Records are pushed over the list (the list stays mounted and `inert`, so its scroll position and filters survive Back); opening a related record pushes again and Back walks the trail.
- **Screens.** Home (greeting, search, open-pipeline hero, three stat tiles, quick actions, at-risk customers, priority tickets, pipeline by stage, largest deals, recent calls). Lists (large title, sticky filter field and filter pills with counts, sort bottom sheet, 30 rows then “Show more”). Record (hero, stat tiles, full-width actions, stage progress card for opportunities, section pills, Details/About, related cards with “See all”). Full-screen search. Activity detail, sort, Log activity, and the journey form are bottom sheets.
- **Shared components.** `ActivityDialog`, `RecordPicker`, and `Journey` are reused as-is and restyled under `.m-app` in `index.css` (bottom sheets, 48 px inputs, pill stage picker). The journey form is portalled to `.app` so it covers the tab bar. Journeys keep the “Design only” chip and the design-mode banner on mobile.
- **Rules.** Touch targets at least 40 px (44–48 px for primary controls); inputs use 16 px text so iOS does not zoom; nothing may scroll horizontally except pill rows; respect `env(safe-area-inset-bottom)` in the tab bar and sheet footers; mobile-only tokens are `--canvas` and `--surface` on `.m-app`; keep each `.m-screen` isolated (`isolation: isolate`) so sticky bars cannot show through a pushed screen.
- **Mobile test steps.** In the dev shell open the mobile preview and check, in light and dark: Home (all sections, hero and stage rows navigate), Accounts and Deals (filter text, pills, sort sheet, Show more, empty state), a record of each type (tiles, stage card, section pills, Back and Back through a related record), search (results, empty, Cancel), More, Calls, Tickets, Activities (detail sheet and its record links), Log activity from the tab bar and from a record (validation, save, toast, row appears), and Journeys (add, edit, archive, empty stage). Also set the frame to 320 px and confirm nothing overflows, and confirm a narrow frame switches layouts without the preview toggle.
- **Not verified.** The mobile app was verified in the dev shell's 390 px preview and at 320 px with generated sample rows. It has not been run inside the Notion mobile apps or on a physical phone, and deployed create/update from mobile was not exercised; say so when reporting.

### SDK migration (December 2026)

- The block uses `@notionhq/workers` 0.9.13, `@notionhq/custom-blocks` 0.10.0 and `@notionhq/custom-blocks-dev-shell` 0.6.3. `blocks/hello-world/src/sdk.ts` adapts source-scoped page references and immutable query snapshots to the CRM's record model. SDK property values use `richText`, `plainText` and `hasMore`; writes return acknowledgments, so create/update reads back the source-scoped page before rendering. Do not retry an ambiguous save without checking whether it completed.
- The manifest grants read access to the seven bound sources, insert to Activities and Journey Actions, update/archive to Journey Actions, and workspace user profile reads for owner names. Viewers may need to approve these grants and still need their own access to the bound sources; grants do not grant database access. Preserve these narrow scopes and bindings.
- Run `npm run check && npm test`, build the frontend, and test the desktop and mobile flows in the dev shell. Sample data is only a mock host; verify live grants, create/update/readback and each viewer's permissions separately. This migration's local preview covered journey create/update/archive, activity create, and mobile home; actual production writes and mobile devices were not verified.
