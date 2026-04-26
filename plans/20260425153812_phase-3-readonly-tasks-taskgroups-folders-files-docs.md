# Phase 3 — Read-only commands: tasks, taskgroups, folders, files, documents

## Context

Phase 2 (`plans/20260425140214_phase-2-projects-labels-milestones-lists.md`) added read-only `list` + `view` for projects, labels, milestones, and lists. Phase 3 extends the same read-only surface to the remaining first-class entities — **tasks**, **taskgroups** (statuses), **folders**, **files**, and **documents** — so users get a complete read-only window into a Nifty workspace before any write commands are introduced.

Decisions taken during interview:
- **Read-only for every entity, no writes.**
- `task list` requires `--project` (matches `milestone list` / `list list`).
- Files are nested under their parent (`task files`, `doc files`); no top-level `file list`. Top-level `file view <id>` is kept for direct lookup-by-id.
- Personal endpoints exposed as their own subcommands (`task personal`, `doc personal`).
- `doc view` shows metadata by default; `--body` dumps the raw `content` for piping to `jq`.
- Task nice_id resolution mirrors project nice_id resolution.
- One phase, all five resources.

## Command surface

```
# Tasks
nifty task list --project <id-or-nice-id>
                [--taskgroup <id>] [--milestone <id>] [--member <id>]
                [--archived <true|false>] [--include-archived] [--json]
nifty task view <task-id-or-nice-id> [--json]
nifty task personal [--json]
nifty task files <task-id-or-nice-id> [--json]   # filtered file list

# Taskgroups (statuses)
nifty taskgroup list --project <id-or-nice-id> [--archived] [--json]
nifty taskgroup view <taskgroup-id> [--json]

# Folders (v2 endpoint)
nifty folder list --project <id-or-nice-id> [--folder <id>] [--json]
nifty folder view <folder-id> [--json]

# Files
nifty file view <file-id> [--json]

# Documents
nifty doc list --project <id-or-nice-id> --task <id-or-nice-id>
              [--folder <id>] [--parent-doc <id>] [--json]
nifty doc view <doc-id> [--body] [--json]
nifty doc personal [--json]
nifty doc files <doc-id> [--json]                # filtered file list
```

13 commands across 5 groups.

## Files to create

```
src/commands/task/
  task.ts            # aggregator (mirrors project.ts)
  task-list.ts       # GET /api/v1.0/tasks
  task-view.ts       # GET /api/v1.0/tasks/{id}
  task-personal.ts   # GET /api/v1.0/tasks/personal
  task-files.ts      # GET /api/v1.0/files filtered to task_id
  task-resolve.ts    # nice_id resolver (mirrors project-resolve.ts)

src/commands/taskgroup/
  taskgroup.ts
  taskgroup-list.ts  # GET /api/v1.0/taskgroups
  taskgroup-view.ts  # GET /api/v1.0/taskgroups/{id}

src/commands/folder/
  folder.ts
  folder-list.ts     # GET /api/v2.0/folders/content
  folder-view.ts     # GET /api/v2.0/folders/{folderId}

src/commands/file/
  file.ts
  file-view.ts       # GET /api/v1.0/files/{file_id}

src/commands/doc/
  doc.ts
  doc-list.ts        # GET /api/v1.0/docs
  doc-view.ts        # GET /api/v1.0/docs/{document_id}, supports --body
  doc-personal.ts    # GET /api/v1.0/docs/personal
  doc-files.ts       # GET /api/v1.0/files filtered to doc_id
```

## Files to modify

- `src/main.ts` — import and register `taskCommand`, `taskgroupCommand`, `folderCommand`, `fileCommand`, `docCommand`. No other source files change.

## Reusable patterns (already in repo)

| Need                        | Existing location                                              |
| --------------------------- | -------------------------------------------------------------- |
| Bearer auth + SDK client    | `src/utils/api.ts` → `configureSdkClient`                      |
| Offset/limit pagination     | `src/utils/api.ts` → `fetchAllItems`                           |
| Fields-style unwrap + error | `src/utils/api.ts` → `unwrapSdk`                               |
| nice_id resolver template   | `src/commands/project/project-resolve.ts` → `resolveProjectId` |
| Aligned table output        | `src/utils/format.ts` → `printTable`                           |
| Key/value view output       | `src/utils/format.ts` → `printViewKv`                          |
| JSON output                 | `src/utils/format.ts` → `printJson`                            |
| Centralised error handling  | `src/utils/errors.ts` → `handleError`                          |
| `--project` resolution flag | `src/commands/milestone/milestone-list.ts` (reference shape)   |

## Implementation notes

1. **Response-shape defence.** The live `/projects` endpoint returns `{projects: [...]}` although the OpenAPI spec declares `{items: [...]}`. Codegen confirms the same pattern for tasks: `GetTasksResponse` declares `{tasks: [...], hasMore}`. Each list command will defensively accept either `items` or the entity-specific key, mirroring the existing workaround in `src/commands/project/project-list.ts:21-29`.

2. **Task nice_id resolver.** `task-resolve.ts` mirrors `project-resolve.ts`. Detect nice_id shape via regex (likely `^[A-Z0-9]{2,5}-\d+$`, format to be confirmed against live API), then page through tasks via the same `fetchAllItems` loop and find the match. When the calling command provides a project hint, scope the lookup with `project_id`; otherwise scan workspace-wide. Throw `NotFoundError` with a `nifty task list --project ...` suggestion on miss.

3. **`TaskResponse` is opaque in codegen** (`{[key: string]: unknown}`). For both list columns and view fields, treat task fields as `unknown` and pull them through `pickPath`/`stringify` in `format.ts`. After the first live call we will pin a column set (likely `nice_id`, `name`, `status`, `assignee`, `due_date`).

4. **Files API quirk.** `GET /api/v1.0/files` requires `project_id`, `task_id`, `doc_id`, `user_id`. Strategy:
   - `task files <task-id>` resolves the task, reads its `project_id` from the response, passes `task_id`, and sends empty strings for `doc_id` and `user_id`. If the live API rejects empties, we fall back to fetching the current user via `usersControllerGetMe` (`/users/me`) and caching the id on the SDK config.
   - `doc files <doc-id>` does the same with `doc_id` filled and `task_id` empty.
   - `file view <id>` calls `fileApiControllerGetFile` directly — no quirk.

5. **Folder list.** Use `folderApiControllerGetFolder` (`GET /api/v2.0/folders/content`); its codegen comment says “fetch folder contents based on the given query parameters”. When `--folder` is omitted, pass empty string for `folder_id` to attempt project-root listing. If the live API rejects empties (likely), surface a clear validation error telling the user to pass `--folder`.

6. **Doc `--body`.** Default view is `printViewKv` over `id`, `name`, `author`, `project_id`, `tasks`, `labels`, `folder`, `created_at`, `archived`. With `--body`, additionally print `JSON.stringify(response.content, null, 2)` after the metadata block. `content` is opaque (`{[key: string]: unknown}`) — no markdown rendering attempted.

7. **Sub-endpoint scope.** Only GETs are exposed. `PUT /tasks/{id}/documents`, `/labels`, `/assignees`, `/milestone`, `/fields`, etc. are writes — out of scope. To list docs attached to a task, use `nifty doc list --project P --task T`.

8. **`--account` flag** continues to flow through `setCliAccount` in the global action; the new commands inherit it for free via `configureSdkClient`. No changes to `main.ts` beyond command registration.

## Tests (Deno built-in test runner)

- `test/commands/task/task-resolve.test.ts` — nice_id regex; workspace-wide fallback when no project hint; `NotFoundError` on miss. Mirrors `test/commands/project/project-resolve.test.ts`.
- `test/commands/task/task-list.test.ts` — fetch stub: pagination, response-shape fallback (`tasks` ↔ `items`), `--project` resolution path.
- `test/commands/folder/folder-list.test.ts` — fetch stub: confirms `project_id` + `folder_id` query params on the v2 endpoint.
- `test/commands/doc/doc-view.test.ts` — `--body` flag includes serialized content; default view does not.

Existing tests under `test/utils/` and `test/commands/{project,label,milestone,list}/` remain unchanged and must keep passing.

## Verification

1. `deno task validate` — type-check + fmt + lint stays green.
2. `deno task test` — all new and existing unit tests pass.
3. `deno task install`, then run end-to-end against the live API on the user's account (LXP / EPL workspace):
   - `nifty task list --project LXP` → table of tasks.
   - `nifty task view LXP-1` (or first id from list) → key/value view.
   - `nifty task personal` → personal task list.
   - `nifty task files <task-id>` → attached files (or empty list).
   - `nifty taskgroup list --project LXP` → list of statuses.
   - `nifty taskgroup view <id>` → status detail.
   - `nifty folder list --project LXP --folder <id>` → folder children.
   - `nifty folder view <id>` → folder detail.
   - `nifty file view <id>` → file metadata.
   - `nifty doc list --project LXP --task <task-id>` → docs.
   - `nifty doc view <id>` and `nifty doc view <id> --body` → metadata, then with body.
   - `nifty doc personal` → personal docs.
   - `nifty doc files <doc-id>` → files attached to doc.
4. Confirm `--account <slug>` correctly scopes every new command (run any of the above with `--account` and a second account if available).
5. Confirm `--json` produces valid JSON for every list/view/personal/files command (`| jq .` round-trip).
