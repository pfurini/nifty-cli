# Phase 2: Read-only commands — projects, labels, milestones, lists

## Context

Phase 1 of `nifty-cli` (OAuth auth + scaffolding) is shipped and verified. Phase 2 adds **read-only** access to four Nifty domains, mirroring the folder shape of the working `linear-cli` so future contributors find it familiar:

- `nifty project` — Nifty projects (`/api/v1.0/projects`)
- `nifty label` — Tags in the API but called "labels" in the CLI (`/api/v1.0/labels`)
- `nifty milestone` — Milestones, scoped per project (`/api/v1.0/milestones`)
- `nifty list` — Same milestone resource with `is_list=true` (no separate API endpoint; lists are kanban-style milestone variants without dates)

Goal: let users inspect their workspace without touching it. Mutations (create/update/delete) are deliberately deferred — read-only is the smaller surface that lets us harden the SDK + identifier wiring before adding write paths. Each domain exposes only `list` and `view` in this phase.

## Decisions (from interview)

| Question | Choice |
| --- | --- |
| Lists shape | Separate top-level `nifty list`; internally a milestone with `is_list=true` |
| Verb scope | Read-only: `list` + `view` only |
| Label CLI name | `nifty label` (mirrors linear-cli vocab; API path stays `/labels`) |
| Default project | **None** — `--project <id-or-nice_id>` is required for milestone/list `list` commands |
| Identifier inputs | Full IDs always; `nifty project view` and the `--project` flag also accept `nice_id` (e.g. `MK`) |
| Label types | Show all by default; `--type task\|member` filter |
| View output | `key: value` lines by default; `--json` for raw API body |
| Pagination | Auto-fetch all pages, page size 100 |
| `nifty milestone list` | Excludes `is_list=true` records (passes `is_list=false`) |
| `nifty milestone view <id>` | Does not require `--project` (the API endpoint doesn't need it) |

## Files to create

```
src/commands/project/
  project.ts           # aggregator
  project-list.ts
  project-view.ts
  project-resolve.ts   # resolveProjectId(idOrNiceId, account?) — imported cross-domain
src/commands/label/
  label.ts
  label-list.ts        # --type task|member filter
  label-view.ts
src/commands/milestone/
  milestone.ts
  milestone-list.ts    # requires --project; passes is_list=false
  milestone-view.ts    # /milestones/{id}; no --project
src/commands/list/
  list.ts
  list-list.ts         # requires --project; passes is_list=true
  list-view.ts         # /milestones/{id}; identical handler to milestone-view
src/utils/
  format.ts            # formatTable, formatViewKv, printJson
```

13 new files (4 aggregators + 8 verbs + `project-resolve.ts` + `format.ts`).

## Files to modify

- `src/main.ts` — register `projectCommand`, `labelCommand`, `milestoneCommand`, `listCommand`. In `globalAction`, after `setCliAccount(options.account)`, call `configureSdkClient()`.
- `src/utils/api.ts` — add:
  - `configureSdkClient()` — wires the codegen `client` to use `getResolvedAccessToken` as its bearer source
  - `fetchAllItems<T>(fetchPage)` — generic pagination loop following `hasMore`, page size 100

## Architectural choices

### SDK auth integration — configure once, no header threading

The codegen client (`src/__codegen__/client/utils.gen.ts:121` `setAuthParams`) accepts `client.setConfig({ auth })` where `auth` is `() => Promise<string>`. For the OpenAPI `bearer` scheme (confirmed in `docs/niftypm-openapi.json` → `components.securitySchemes.bearer`), the framework wraps the returned token as `Authorization: Bearer <token>` automatically.

```ts
// src/utils/api.ts
import { client } from "../__codegen__/sdk.gen.ts"

export function configureSdkClient(): void {
  client.setConfig({
    auth: async () => await getResolvedAccessToken(),
  })
}
```

```ts
// src/main.ts (existing globalAction)
.globalAction((options) => {
  setCliAccount(options.account)
  configureSdkClient()
})
```

The auth callback resolves at request time, so token refresh + `NIFTY_ACCESS_TOKEN` escape hatch keep working. Commands call SDK functions with no auth plumbing. Rejected alternative: passing `headers: { Authorization: ... }` per call — duplicates what the SDK was designed to handle and risks a future write command silently sending unauthenticated requests.

### Pagination helper

All three list endpoints return `{ items: T[], hasMore: boolean }` (uniform shape per `types.gen.ts`). One helper covers them:

```ts
// src/utils/api.ts
export async function fetchAllItems<T>(
  fetchPage: (offset: number, limit: number) => Promise<{ items: T[]; hasMore: boolean }>,
): Promise<T[]>
```

Page size: 100 (API max). Each list command passes a 3-line closure that calls the right SDK fn with the appropriate query.

### Project ID resolution

```ts
// src/commands/project/project-resolve.ts
export async function resolveProjectId(input: string, account?: string): Promise<string>
```

Algorithm:
1. If `input` matches `/^[A-Z0-9]{2,5}$/` → treat as `nice_id`; fetch all projects and find first match; throw `NotFoundError("project", input)` if none.
2. Otherwise → return `input` unchanged. Don't pre-validate via the API; if invalid, the downstream call will 404 with a clear error.

No cache — short-lived CLI process, one extra GET per command is cheap and a stale cache is a real correctness risk.

Lives in `commands/project/` (not `utils/`) because it's project-domain logic. Milestone/list commands import it directly — cross-domain command imports are fine.

### Output formatting (`src/utils/format.ts`)

- `formatTable(rows, columns)` — uses `padDisplay` + `unicodeWidth`, mirrors `auth-list.ts`. Returns string lines; caller logs.
- `formatViewKv(obj, fields)` — view rendering. Per-field rules:
  - scalar → `Field: value`
  - array → `Field: N items` (count only; users wanting depth pass `--json`)
  - object → its `id` if present, else empty
  - date string → ISO + relative ("2 days ago")
- `printJson(value)` — `console.log(JSON.stringify(value, null, 2))`.

For list commands with `--json`, after auto-pagination emit `{ items: [...all...], hasMore: false }` — keeps the shape stable for `jq` piping.

### Table columns

| Command | Columns |
| --- | --- |
| `project list` | `NICE_ID  ID  NAME  ARCHIVED  PROGRESS` (progress as `42%`) |
| `label list` | `ID  NAME  TYPE  COLOR` |
| `milestone list` | `ID  NAME  START  END  PROGRESS` |
| `list list` | `ID  NAME  TASKS` (count of `tasks[]`) |

### Label `--type` mapping

- `task` → query `type=0`
- `member` → query `type=1`
- omitted → no `type` param (server returns both)
- unknown value → `ValidationError` with suggestion `--type task|member`

### Empty results

Print `No <domain>s found` to stdout. Don't error. Same line in `--json` mode emits `{"items":[],"hasMore":false}`.

### `--account` interaction

The existing global `--account <slug>` flag is captured by `setCliAccount` and read by `resolveAccount` inside `getResolvedAccessToken`. With the SDK client configured to call `getResolvedAccessToken()` per request, `--account` flows through automatically. No per-command plumbing.

## Reference files

Reading these is enough to implement:

- `src/commands/auth/auth.ts` — aggregator pattern (~20 lines)
- `src/commands/auth/auth-list.ts` — table rendering reference
- `src/utils/api.ts:32-128` — auth resolver, token refresh
- `src/utils/errors.ts` — `CliError`, `NotFoundError`, `ValidationError`, `handleError`
- `src/utils/display.ts` — `padDisplay`
- `src/__codegen__/sdk.gen.ts` — SDK fn signatures (search `projectApiController`, `labelApiController`, `milestoneApiController`)
- `src/__codegen__/types.gen.ts` — response types
- `src/__codegen__/client/utils.gen.ts:121` — `setAuthParams` (auth callback contract)
- `/Users/paolof/Developer/niftypm/linear-cli/src/commands/project/project-list.ts` — table column-width pattern
- `/Users/paolof/Developer/niftypm/linear-cli/src/commands/project/project-view.ts` — view rendering structure (we adapt to plain key/value)

## Tests

Unit tests under `test/`, mirroring phase 1's structure:

- `test/commands/project/project-resolve.test.ts` — nice_id hit, miss (`NotFoundError`), full-id passthrough, no API call when input is full-id-shaped.
- `test/utils/api-paginate.test.ts` — `fetchAllItems`: 1 page, 3 pages, empty, `hasMore: true` with empty `items`.
- `test/utils/format.test.ts` — `formatViewKv` with nested array as count, `--json` raw passthrough, date formatting.

Skip command-level subprocess tests for this phase. Defer end-to-end coverage to the next phase when mutations land — read-only verbs are thin glue between SDK and formatter.

## Verification

After implementation:

```bash
deno task validate                                    # check + fmt + lint
deno task test                                        # all unit tests pass

~/.deno/bin/nifty project list                       # auto-paginated table
~/.deno/bin/nifty project list --json | jq '.hasMore' # always false after pagination
~/.deno/bin/nifty project view MK                    # nice_id resolves
~/.deno/bin/nifty project view <full-id>             # bypasses resolve
~/.deno/bin/nifty project view <bogus>               # NotFoundError with suggestion

~/.deno/bin/nifty label list                         # mixed types in TYPE column
~/.deno/bin/nifty label list --type task             # task only
~/.deno/bin/nifty label list --type member           # member only
~/.deno/bin/nifty label list --type bogus            # ValidationError
~/.deno/bin/nifty label view <id>

~/.deno/bin/nifty milestone list                     # error: --project required
~/.deno/bin/nifty milestone list --project MK        # excludes is_list=true
~/.deno/bin/nifty milestone view <id>                # no --project needed

~/.deno/bin/nifty list list --project MK             # only is_list=true
~/.deno/bin/nifty list view <id>                     # same handler as milestone view

~/.deno/bin/nifty --account other project list       # different account works
NIFTY_DEBUG=1 ~/.deno/bin/nifty project view bogus   # stack trace on error
```

Manual sanity checks:
- Empty workspace prints `No <domain>s found`
- Auto token refresh still works (force-expire keychain bundle, re-run any command — should rewrite with future `expires_at`)
- `NIFTY_ACCESS_TOKEN` env var still bypasses keyring/refresh
