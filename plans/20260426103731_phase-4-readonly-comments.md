# Phase 4 — Read-only commands: comments (messages)

## Context

Phase 3 (`plans/20260425153812_phase-3-readonly-tasks-taskgroups-folders-files-docs.md`) added read-only `list` + `view` for tasks, taskgroups, folders, files, and docs. Live verification turned up a gap: `nifty task view LXP-110` reports `Comments: 3` but there is no command to actually read the comment bodies.

I initially concluded the public API didn't expose comment text. That was wrong — it was a sampling artifact (the LXP-1 fixture I tested happened to have text-less legacy comments). Re-verifying against LXP-110 showed `MessageResponse.text` populated with the full markdown body for every user comment, mentions and all. The OpenAPI schema also marks `text` as a required string on `MessageResponse` (`docs/niftypm-openapi.json:6614`).

In Nifty's data model, "comments" on tasks/docs/files are stored as messages (`/api/v1.0/messages`). This phase exposes that endpoint as read-only `comments` subcommands on the three entities that have a comment count: tasks, docs, files.

## Decisions

- Three sibling subcommands (`task comments`, `doc comments`, `file comments`). Mirrors Phase 3's per-parent listing pattern (`task files`, `doc files`).
- No top-level `message`/`comment` group. "Message" is internal API jargon; "comments" is what the UI calls them.
- Default behavior: **hide system entries** (`subtype != null` — `createTask`, `moveTask`, `assignTask`, etc.). Add `--include-system` to keep them.
- Default order: **oldest-first** (chronological reading order). API returns newest-first; reverse client-side. `--json` preserves API order.
- `--limit N` caps total fetched comments. Default 100 (one page).
- No write commands; no top-level single-message `view`. If single-comment lookup is needed later, easy follow-up.

## Command surface

```
nifty task comments <task-id-or-nice-id> [--include-system] [--limit N] [--json]
nifty doc comments  <doc-id>             [--include-system] [--limit N] [--json]
nifty file comments <file-id>            [--include-system] [--limit N] [--json]
```

3 commands.

## Files to create

```
src/commands/comment/
  comment-shared.ts        # filter + render helpers (system filter, text preview, table columns)

src/commands/task/
  task-comments.ts         # GET /api/v1.0/messages?task_id=<id>

src/commands/doc/
  doc-comments.ts          # GET /api/v1.0/messages?doc_id=<id>

src/commands/file/
  file-comments.ts         # GET /api/v1.0/messages?file_id=<id>
```

## Files to modify

- `src/commands/task/task.ts` — register `taskCommentsCommand`.
- `src/commands/doc/doc.ts` — register `docCommentsCommand`.
- `src/commands/file/file.ts` — register `fileCommentsCommand`.
- `src/main.ts` — no change (groups already registered in Phase 3).

## Reusable patterns (already in repo)

| Need                              | Existing location                                              |
| --------------------------------- | -------------------------------------------------------------- |
| Bearer auth + SDK client          | `src/utils/api.ts` → `configureSdkClient`                      |
| Offset/limit pagination           | `src/utils/api.ts` → `fetchAllItems`                           |
| SDK unwrap + error                | `src/utils/api.ts` → `unwrapSdk`                               |
| Task nice_id resolver             | `src/commands/task/task-resolve.ts` → `resolveTaskId`          |
| Aligned table output              | `src/utils/format.ts` → `printTable`                           |
| JSON output                       | `src/utils/format.ts` → `printJson`                            |
| Centralised error handling        | `src/utils/errors.ts` → `handleError`                          |
| Per-parent listing pattern        | `src/commands/task/task-files.ts`                              |

## Implementation notes

1. **SDK call.** `messagesApiControllerGetMessages` (`src/__codegen__/sdk.gen.ts:563`). Query type `MessagesApiControllerGetMessagesData['query']` (`types.gen.ts:4070`) accepts optional `task_id`, `doc_id`, `file_id`, `limit`, `offset`, plus `before_id`/`after_id`/`before_date`/`after_date` we won't use yet.

2. **Response-shape quirk.** `GetMessagesResponse` declares `{messages: Array<MessageResponse>, has_more: boolean}` (`types.gen.ts:1016`). Live API confirmed via curl on LXP-110: top-level keys are `["has_more", "messages"]` — `has_more` is **snake_case**, unique to this endpoint (milestones/projects/tasks/files use `hasMore`). The shared adapter must defensively map `data.has_more ?? (data as { hasMore?: boolean }).hasMore ?? false` so `fetchAllItems` keeps working.

3. **`text` field is sometimes missing.** Spec marks `text: string` required, but live LXP-1 records omit the key entirely on legacy/empty comments. Treat as `unknown` in the render layer; missing/empty text prints as `(no text)`. Don't crash, don't silently drop — surface that the comment exists but has no body.

4. **System filter.** A "system" message is one where `subtype` is a non-empty string (e.g. `createTask`, `moveTask`, `assignTask`, `unassignTask`, `archiveTask`). User comments have `subtype: null`. Filter predicate: `(m) => !m.subtype` for default, `(_) => true` with `--include-system`. Predicate lives in `comment-shared.ts` so all three commands share it.

5. **Table columns** (in `comment-shared.ts`):
   - `CREATED` — `created_at.slice(0, 10)` (date only).
   - `AUTHOR` — author id (no member-name resolution; cheap to add later if needed).
   - `EDITED` — `is_edited ? "yes" : "no"`.
   - `REPLIES` — `replies` count.
   - `TEXT` — preview: first 80 chars of `text` with newlines/CR collapsed to single spaces; suffix `…` if truncated; `(no text)` when empty/missing. Last column so it wraps freely.

6. **Default sort.** Reverse the array client-side after fetching: `messages.slice().reverse()`. Keeps API ordering for `--json` callers (jq pipelines, scripting), but the human view reads top-to-bottom in the order comments were posted.

7. **Pagination cap.** `--limit` default 100 (one page). If supplied, request that as the SDK `limit` and stop after one page; do not auto-paginate. (Most threads are < 100; keep it cheap.) Without `--limit`, also stop at one page — comments rarely run long enough to need multi-page sweeps and it keeps behavior predictable. Future enhancement: `--all` flag if needed.

8. **Task input resolution.** `task comments LXP-110` → call `resolveTaskId(input)` from `src/commands/task/task-resolve.ts` to handle nice_id. Docs and files have no nice_id, so pass raw id straight through.

9. **`--account` scoping.** Inherits from `globalAction` in `main.ts` via `configureSdkClient`. No changes to `main.ts`.

10. **No write surface.** `POST /messages`, `PUT /messages/{id}`, `DELETE /messages/{id}` are explicitly out of scope.

## Tests (Deno built-in test runner)

- `test/commands/comment/comment-shared.test.ts` — pure-function tests for: text-preview (80-char cap + ellipsis), newline collapse, empty/missing text → `(no text)`, system filter predicate (`subtype: null` keeps; non-empty `subtype` drops with default; both kept with `--include-system`).
- `test/commands/task/task-comments.test.ts` — fetch stub: confirms `task_id` query param is sent, response-shape fallback (`has_more` ↔ `hasMore`), default chronological reversal, `--include-system` toggle.

Existing tests in `test/utils/` and `test/commands/{auth,project,label,milestone,list,task,taskgroup,folder,doc}/` must keep passing.

## Verification

1. `deno task validate` — type-check + fmt + lint stays green.
2. `deno task test` — new + existing unit tests pass.
3. `deno task install`, then run end-to-end against the live API on the user's LXP/EPL workspace (already authenticated):
   - `nifty task comments LXP-110` → 3 user comments, oldest-first, with `<@user>` mentions and markdown preserved in the text preview.
   - `nifty task comments LXP-110 --include-system` → 6 entries (3 user + `createTask`/`assignTask` × 2/`moveTask` if applicable).
   - `nifty task comments LXP-1` → 3 rows printed as `(no text)` (legacy text-less records).
   - `nifty task comments LXP-110 --json | jq '.items | length'` → `3`.
   - `nifty task comments LXP-110 --json | jq '.items[0].text'` → full markdown body.
   - `nifty doc comments EUqTCXmr53RPP` → comments on the Story Points doc (or empty).
   - `nifty file comments wXmckPGhl5tEzH` → comments on a known file (or empty).
4. `nifty --account paolo.furini@datagenia.it task comments LXP-110` → same result as default; confirms `--account` flow.
5. Pipe every command's `--json` output through `| jq .` to confirm valid JSON.
