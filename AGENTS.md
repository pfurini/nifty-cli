# AGENTS.md

Read-only Nifty PM CLI. Deno 2.x, cliffy, generated SDK. This file lists facts that are NOT obvious from reading the code.

## entrypoint

- `src/main.ts` registers top-level commands with `@cliffy/command`.
- Global `--account <slug>` set via `setCliAccount` in `globalAction`; SDK client wired at request time via `configureSdkClient()` (resolver runs per-call so refresh + `NIFTY_ACCESS_TOKEN` work).
- `src/config.ts` and `src/credentials.ts` execute top-level await on import — they load `.env`, TOML config, and warm the keyring cache. Don't re-trigger; just import them once from `main.ts`.

## codegen — never hand-edit

- `src/__codegen__/` is regenerated from `docs/niftypm-openapi.json` by `deno task codegen` (`@hey-api/openapi-ts`). Excluded from fmt+lint.
- If you change the OpenAPI doc, run codegen and commit the diff. Function names match the spec verbatim including typos (e.g. `projectApiControllerGetProejcts`, `documentsApiControllerGetPesonalDocuments`).

## OpenAPI spec drift — defend at SDK boundary

The live API disagrees with the spec on several points. Always use defensive casts at the unwrap site, never deeper:

- List endpoints emit `items` per spec, but `projects`, `tasks` per live API. Pattern: `raw as { items?: T[]; tasks?: T[]; projects?: T[] } & { hasMore: boolean }; items: raw.items ?? raw.tasks ?? raw.projects ?? []`.
- `/messages` uniquely emits `has_more` (snake_case). `extractMessagesPage()` accepts both.
- `/files?task_id=...` and `/files?doc_id=...` are **ignored** by the live API — it returns the project-wide list. Filter client-side: `files.filter(f => f.task === taskId)` / `f.document === docId`.
- `/taskgroups` requires `archived` query param even though spec marks optional.
- `/folders` requires `folder_id`; we expose `--folder` as required.
- Schema also leaks fields not in the spec (`processed: null` on link entries, `size: "-1"`). `AttachmentLike.size: number | string` and `normaliseSize()` handle this.
- Subtasks: `GET /api/v1.0/tasks` accepts `include_subtasks` (string `"true"`/absent — default behaves as `false`). When set, the response is a FLAT list interleaving parent and subtask records — no nested shape. Subtask records have `task` set (parent id, real on the wire but absent from the schema) and lack `task_group` / `milestone`. Treat `TaskResponse.task` as optional string at the SDK boundary; UI consumers must tolerate undefined `task_group` / `milestone`.
- Identifier resolution always passes `include_subtasks: "true"` from `resolveTaskId` so `task view LXP-N` works for subtask `nice_id`s.

## auth model

- `~/.config/nifty/credentials.toml` (or `$XDG_CONFIG_HOME`, or `%APPDATA%`) holds public metadata: `accounts[]`, `default`, per-account `client_id` / `authorize_url` / `redirect_uri`.
- Sensitive `TokenBundle` (JSON: `client_secret`, `access_token`, `refresh_token`, `expires_at`, `scopes`) lives in OS keyring under service `nifty-cli`, key = account slug. Backends in `src/keyring/{macos,linux,windows}.ts`.
- Account slug derivation in `deriveAccountSlug`: `<email>@<team.url_slug|team.slug|workspace.url_slug|workspace.slug>` → `email` → `id`.
- `getResolvedAccessToken(account?)`: env `NIFTY_ACCESS_TOKEN` short-circuits everything (no refresh, no keyring). Otherwise resolves account, reads keyring cache, refreshes if `expires_at - now <= 60s` via `refreshAccessToken` then `updateAccountTokens`.
- Account precedence: `--account` flag → `NIFTY_ACCOUNT` → project TOML → global TOML → stored default.
- `auth login` accepts `NIFTY_CLIENT_ID/CLIENT_SECRET/AUTHORIZE_URL/REDIRECT_URI` for non-interactive setup; still prompts for the auth code unless `--code` passed.

## identifier resolution

- `resolveProjectId(input)` (`src/commands/project/project-resolve.ts`): regex `^[A-Z0-9]{2,5}$` triggers a list-and-match; otherwise input passes through.
- `resolveTaskId(input, { projectId? })` (`src/commands/task/task-resolve.ts`): regex `^[A-Z0-9]{2,5}-\d+$`. Scoped to a project when `projectId` is provided, else workspace-wide.
- Use these. Do NOT roll your own resolver.

## pagination

- `fetchAllItems<T>(fetchPage, limit=100)` in `src/utils/api.ts`: pass a closure that maps `(offset, limit)` to `{ items, hasMore }`. Helper concatenates pages and breaks on `hasMore: false` OR an empty page (defends against unexpected loops).
- Spec / API caps list endpoints at 100.

## member mention resolution (`<@id>`)

- Regex: `MENTION_RE = /<@([A-Za-z0-9_!]+|everyone)>/g` (`src/utils/mentions.ts`). `!` is part of the shortid charset.
- `MemberCache` is per-CLI-invocation. Hits `/members/{id}` lazily; bulk endpoint is unreliable.
- 200 → cache record. 404 → cache `null`. 5xx/network → don't cache, log once via `loggedMissing`.
- Render path: `prefetchMentions(texts, cache)` (parallel via `runPool`) → `resolveMentions(text, cache)` at the formatting boundary.
- `<@everyone>` → literal `@everyone`, no API call.
- Unresolved ids stay raw. Never silently drop.
- JSON output keeps raw `<@id>` and adds a `members` map (built via `buildMembersMap(cache, idsSeen)` from `collectMentionIds`). Migration consumers depend on round-trippability.
- Other angle-bracket prefixes (`<~>` task refs, `<^>` doc refs, `<??>` roles) exist but are out of scope (see `plans/20260426124714_phase-6-resolve-mentions.md`).

## downloads

- Shared in `src/commands/download/download-shared.ts`. `runDownloads(opts) → DownloadSummary`.
- `isLinkEntry(file)`: `processed === null|undefined` ⇒ link; `processed: true|false` ⇒ binary regardless of name; otherwise URL-name fallback.
- `LinkPolicy`: `manifest-only` (default), `include` (`--include-links`), `exclude` (`--no-links`). Cliffy normalises `--no-links` to `noLinks: true | undefined`; flags are mutually exclusive — `resolveLinkPolicy()` settles it.
- Per-entry kinds in manifest: `binary | link | skipped | error`. Skipped when target file exists with matching size.
- `streamFile(url, savedPath)` deliberately omits the bearer `Authorization` header — pre-signed URL hash is the capability; sending bearer either gets ignored or misinterpreted.
- Concurrency 1..16, default 4 (`assertConcurrency`); `runPool(planned, n, fn)` for the parallel loop.
- Manifest path defaults to `<output>/manifest.json`, overridable. Always written (even on partial failure) so runs are resumable.
- `prefixId: true` → `<id>--<sanitisedName>`. Filename collision suffixes `-1`, `-2`, … in `collisionPath`. `sanitiseName` strips `\x00-\x1f\\/`, leading dots, trailing whitespace; caps at 200 chars; falls back to `untitled`.

## comments

- `runComments({ scope, resolvedId, includeSystem, limit, json, download? })` in `src/commands/comment/comment-shared.ts` — shared by `task|doc|file comments`.
- `isSystemMessage`: `subtype` is a non-empty string (createTask, moveTask, …). Filtered out unless `--include-system`.
- JSON preserves API order (newest-first) for jq predictability. Table reverses to oldest-first reading order.
- `--download <dir>` flattens `messages.attachments[]`, attaches parent `message` id, routes through `runDownloads` with `scope: { kind: "comments", id }`.

## errors

- Classes in `src/utils/errors.ts`: `CliError`, `NotFoundError`, `ValidationError`, `AuthError`, `ApiResponseError`. All accept `{ suggestion?, cause? }`.
- Wrap action bodies in `try { ... } catch (e) { handleError(e, "Failed to <verb>") }`. Stack only when `NIFTY_DEBUG=1` (or `=true`).
- Use `unwrapSdk(promise, context?)` to flatten `{ data, error, response }` results into a value-or-throw API call. It synthesizes an `ApiResponseError` from the response on failure.

## output conventions

- Lists: `printTable(rows, columns)` — header underlined via console-CSS `%c`, columns via `formatTable`. Last column is unpadded so trailing whitespace doesn't bleed.
- Views: `printViewKv(obj, fields)` — fields are `{ label, path }` with dotted path access.
- `--json` lists: `{ items, hasMore: false, ...sidecar }` (sidecar = `members`, `download`). Views: raw object. Downloads: manifest blob.
- Don't invent CLI-specific JSON shapes — preserve API field names.
- Use `@std/fmt/colors` for any color. Snapshot tests run with `NO_COLOR=1`.

## tests

- Mirror `src/` paths under `test/`. e.g. `src/commands/task/task-list.ts` ↔ `test/commands/task/task-list.test.ts`.
- `deno task test` (not raw `deno test`). `deno task snapshot` updates snapshots.
- `deno task validate` = `deno check src/main.ts && deno fmt && deno lint`.

## style

- No semicolons, double quotes, 2-space indent (`deno.json` `fmt`). `prose-wrap: never`.
- Codegen output is fmt+lint excluded.
- `unstable: ["sloppy-imports"]` is enabled — bare `.ts` imports work without explicit extensions in some places.

## planning artefacts

- `plans/<YYYYMMDDHHMMSS>_<slug>.md` — Rails migration-style timestamps. Substantive features get a plan; small fixes don't. Plans excluded from fmt.

## what's missing (current scope)

- All commands are read-only. No POST / PATCH / DELETE wiring exists. The OpenAPI spec describes write endpoints; no SDK calls to them are wired up in commands.
- No CI/CD, no release automation. `deno task install` is the only install path.
- No `LICENSE` file on disk despite `deno.json` declaring MIT.
