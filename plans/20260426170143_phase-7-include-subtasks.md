# Phase 7 — Subtask retrieval (`include_subtasks`) and parent/child surfacing

## Context

The LXP-to-Linear migration script (live run, 26 Apr 2026) hit a wall on subtasks. Parent task records expose only counters (`total_subtasks`, `completed_subtasks`) — no IDs, no names, no descriptions. The CLI's `task list` returned 131 tasks; the project actually has 138 once subtasks are included. Migration ended with 7 subtasks (`LXP-99`, `LXP-100`, `LXP-107`, `LXP-143`, `LXP-144`, `LXP-147`, `LXP-148`) marked as un-migrated until a manual API probe found the right knob.

Live probe (raw `/api/v1.0/tasks`):

1. **`include_subtasks` is a documented query param on `GET /api/v1.0/tasks`** (already in `docs/niftypm-openapi.json`, line search: `"include_subtasks"`). Spec marks it `type: string, default: null`. Empirically `true` works; absent behaves as `false`.

2. **Subtasks come back interleaved with parent tasks**, not nested. The response is a flat list of 138 task records when `include_subtasks=true` and 131 when not. No `subtasks: [...]` array on parent records.

3. **A subtask is identified by two shape differences from a regular task**:
   - `task` field is set (string — the parent task's `id`). Regular tasks omit this.
   - `task_group` field is absent (regular tasks always have one of `bTuj5NAAUSCbY` / `IoOR43RR8KRKWy` / `tz0kkIhu3QJgT1Z`).
   - `milestone` is `null` for the subtasks observed (vs always set on parent tasks). Useful corroboration but not the canonical signal.
   - Subtasks otherwise have the same fields as parents: `nice_id`, `name`, `description`, `assignees`, `labels`, `comments`, `attachments`, `completed`, `archived`, `created_at`, `created_by`, `due_date`, `start_date`, `story_points`, `tracked_time`. They lack `total_subtasks` / `completed_subtasks` / `task_group` / `milestone`.

4. **Subtasks have their own `nice_id`s.** They consume positions in the same `LXP-N` sequence (LXP-99/100/107/143/144/147/148 are subtasks; their gaps in the visible flat list previously looked like deleted tasks). `resolveTaskId` already accepts these — no change there.

5. **No dedicated "list subtasks of parent X" endpoint exists.** Probed `/tasks/{id}/subtasks`, `/tasks/{id}/children`, `/tasks/{id}/sub_tasks`, `/subtasks?task_id=`, `/subtasks?parent_id=` — all 404. The only path is the project-wide list with `include_subtasks=true` filtered client-side.

6. **The OpenAPI spec response schema does NOT declare `task` on `TaskResponse`.** The field is real on the wire but undocumented — same pattern as `processed: null` and `size: "-1"` from phase 5. Defensive cast at the SDK boundary, document under "OpenAPI spec drift".

7. **The `subtask` OAuth scope is already requested by `auth login`** (per `App.scopes` in the JWT payload). Existing tokens already have it; nothing to renew.

## Decisions

- **One new flag on one existing command.** `task list` gets `--include-subtasks` (boolean). Default off — preserves current behaviour and JSON shape for existing scripts.
- **No new top-level command for subtasks.** Adding `nifty subtask list --task <id>` would imply an endpoint that doesn't exist. The flag on `task list` plus client-side filtering serves the migration use case and keeps the surface area honest.
- **Add `nifty task subtasks <parent-id>` as a thin convenience.** Internally it's `task list --project <proj> --include-subtasks` followed by client-side filter `t.task === resolved_parent_id`. Resolves `<parent-id>` via `resolveTaskId` (so `LXP-44` works). Errors loudly if the parent itself is a subtask (i.e. has its own `task` field set) — Nifty doesn't support nested subtasks, but defend anyway.
- **Display: parent column on the table when `--include-subtasks`.** Add a `PARENT` column (after `ID`) that shows the parent's `nice_id` for subtasks and is empty for parent tasks. Column suppressed when the flag is off — keeps the default narrow.
- **JSON: pass through.** Items remain as the live API returns them; consumers who want subtasks filter on `t.task`. Don't invent a `subtasks: [...]` nested shape — the API doesn't, and migration consumers prefer flat.
- **`task view` fans out related records on both sides of the parent/child boundary.** The migration that motivated this phase failed precisely because `task view <parent>` reported `Total subtasks: 6` without exposing the children — a script that walks tasks one-by-one had no way to recover them. Two complementary changes:
  - **Parent → children.** When the viewed task has `total_subtasks > 0`, fetch the project's tasks once with `include_subtasks=true` and filter to `t.task === viewed.id`. Render the child records both in the human kv view (a `Subtasks` section) and in the JSON output (a sibling `subtasks: [...]` array carrying the raw child records). One extra paginated list call regardless of how many children exist.
  - **Child → parent.** When the viewed task has `task` set, fetch `/tasks/{task}` once. Add a `Parent` line in the human kv view rendering `<parent.nice_id> — <truncated name>`. Add the raw parent record under a sibling `parent: {...}` key in JSON output.
  - **Sidecars, not field renames.** `subtasks` and `parent` are additive sidecars next to the raw API object — same precedent as the `members` sidecar phase 6 added to `task comments --json`. The original `TaskResponse` keys (including `task`, `total_subtasks`, `completed_subtasks`) stay byte-identical for round-trip consumers.
  - **No flag.** Always on. The cost is one extra list call when `total_subtasks > 0` (zero otherwise) and one extra get call when `task` is set. Worth it: the alternative is migration scripts silently dropping data again.
  - **`task subtasks <id>` is still useful** for "give me only the children of LXP-44 without the parent's other fields" — keeps it in the surface.
- **Identifier resolution unchanged.** `resolveTaskId` already regex-matches `^[A-Z0-9]{2,5}-\d+$` and a project-scoped list-and-find works regardless of subtask status, since `include_subtasks` is just a flag we *don't* set during ID resolution. Subtask `nice_id`s appear in the list when the resolver issues a fresh call with `include_subtasks=true` — wait: today the resolver doesn't pass the flag. If a user types `nifty task view LXP-99` (a subtask), today it 404s in the resolver path even though the underlying record exists. **Fix:** the project-scoped resolver path passes `include_subtasks=true` so subtasks resolve. Don't expose this as a flag to the user; it's an internal correctness fix.
- **No write surface.** Read-only, same as phases 1–6.
- **Spec drift doc.** Add a bullet to AGENTS.md under "OpenAPI spec drift" stating that `TaskResponse.task` (parent ref) is real but undocumented, and that `task_group` / `milestone` are absent on subtasks.

## Command surface

```
nifty task list   --project <id> [--include-subtasks]    # NEW flag
nifty task subtasks <parent-id-or-nice-id>               # NEW convenience command
nifty task view   <id-or-nice-id>                        # ALWAYS fans out: Parent line + parent JSON sidecar when subtask;
                                                         # Subtasks block + subtasks[] JSON sidecar when total_subtasks > 0
```

Examples:

```bash
# Show only parent tasks (current behaviour; default)
nifty task list --project LXP

# Include subtasks; PARENT column appears
nifty task list --project LXP --include-subtasks

# JSON: flat list of parent + subtask records, distinguishable via `task` field
nifty task list --project LXP --include-subtasks --json | jq '.items[] | select(.task) | {nice_id, parent: .task}'

# Subtasks of a specific parent (uses --include-subtasks under the hood)
nifty task subtasks LXP-44
nifty task subtasks LXP-44 --json
```

## Files to create

```
src/commands/task/task-subtasks.ts
  # registerTaskSubtasks(parent)  — wires `nifty task subtasks <id>` command
```

## Files to modify

- `src/commands/task/task-list.ts`
  - New `--include-subtasks` flag (default false). When set, pass `include_subtasks: "true"` to the SDK call (string per spec). Render an extra `PARENT` column showing `parentTask.nice_id` for rows with `task` set; empty otherwise. Build the `parent_id → nice_id` map from the already-fetched `items` (a single pass; no extra fetch). When the flag is off, behaviour and output are byte-identical to today (snapshot tests stay green unchanged).

- `src/commands/task/task-view.ts`
  - **Child case (`task.task` set):** fetch `/tasks/{task.task}` once via `unwrapSdk(taskApiControllerGetTask({path:{task_id: task.task}}))`. Human kv view gains a `Parent` field rendering `<parent.nice_id> — <truncated name>`. JSON output gains a sibling `parent: <raw parent record>` key.
  - **Parent case (`task.total_subtasks > 0`):** fetch the project task list once with `include_subtasks: "true"` (using `fetchAllItems` for pagination) and filter to `items.filter(t => t.task === task.id)`. Human kv view gains a `Subtasks (N)` section rendering each child as `LXP-N [✓|·] <truncated name>` (✓ when `completed`, `·` otherwise). JSON output gains a sibling `subtasks: <raw child records[]>` key, preserving every field returned by the API.
  - **Both cases co-exist** (a subtask with its own subtasks is theoretically possible — Nifty doesn't currently allow nesting, but if the API ever returns one, the renderer should handle parent + subtasks together). The two fetches are independent so they run in parallel via `Promise.all`.
  - **Output ordering.** Human kv view: existing fields first, then `Parent`, then `Subtasks (N)` block at the bottom. JSON: original `TaskResponse` keys first, then sidecars in this order: `parent`, `subtasks`. Migration scripts that read the raw object first and ignore the rest stay byte-identical to today.
  - **Performance guard.** Skip the list call when `total_subtasks === 0` (zero overhead for the 99% case). Skip the parent call when `task` is unset.

- `src/commands/task/task-resolve.ts`
  - The project-scoped resolver path issues a `task list` call to find by `nice_id`. Pass `include_subtasks: "true"` on that call so subtask `nice_id`s resolve. Workspace-scoped path (regex match without project) is unchanged — that path doesn't currently fetch.

- `src/commands/task/task.ts` (or wherever the `task` command tree is wired in `main.ts`)
  - Register the new `task subtasks` subcommand. Mirrors the wiring of `task comments` / `task files`.

- `src/__codegen__/sdk.gen.ts`
  - Regenerated by `deno task codegen` after the next OpenAPI sync — but the param is already declared on `TaskApiControllerGetTasks`, so the generated client should accept `query.include_subtasks` today. Verify; if absent, manually patch the request type at the call site (defensive cast as documented in AGENTS.md). **Do not hand-edit codegen.**

- `src/utils/api.ts`
  - No change. `unwrapSdk` already handles the response shape. `fetchAllItems` already paginates project-wide list calls; just pass `include_subtasks: "true"` through the closure.

- `AGENTS.md`
  - "OpenAPI spec drift" section: append two bullets — `(a) TaskResponse.task: parent_task_id is on the wire but absent from the schema; treat as optional string at the SDK boundary` and `(b) task_group / milestone are absent on subtask records — UI consumers must tolerate undefined`.

## Reusable patterns (already in repo)

| Need                                | Existing location                                                |
| ----------------------------------- | ---------------------------------------------------------------- |
| List endpoint with paging           | `src/utils/api.ts` → `fetchAllItems`                             |
| Per-task fetch + unwrap             | `src/utils/api.ts` → `unwrapSdk`                                 |
| Project ID resolution               | `src/commands/project/project-resolve.ts` → `resolveProjectId`   |
| Task ID resolution                  | `src/commands/task/task-resolve.ts` → `resolveTaskId`            |
| Aligned table output                | `src/utils/format.ts` → `printTable`                             |
| KV view output                      | `src/utils/format.ts` → `printViewKv`                            |
| JSON output                         | `src/utils/format.ts` → `printJson`                              |
| Centralised error handling          | `src/utils/errors.ts` → `handleError`                            |

No new utilities needed.

## Implementation notes

1. **Flag wiring (cliffy).**

   ```ts
   // task-list.ts (sketch)
   .option(
     "--include-subtasks",
     "Include subtasks in the listing (off by default — flat parent-only list).",
   )
   .action(async (opts) => {
     const projectId = await resolveProjectId(opts.project)
     const items = await fetchAllItems<TaskResponse>(async (offset, limit) => {
       const raw = await unwrapSdk(taskApiControllerGetTasks({
         query: {
           project_id: projectId,
           limit: String(limit),
           offset: String(offset),
           ...(opts.includeSubtasks ? { include_subtasks: "true" } : {}),
         },
       }))
       const data = raw as { items?: TaskResponse[]; tasks?: TaskResponse[]; hasMore?: boolean }
       return { items: data.items ?? data.tasks ?? [], hasMore: !!data.hasMore }
     })
     // …render
   })
   ```

   Note the `String(limit)` / `String(offset)` — the spec types these as `string` (drift; live API tolerates numbers but the SDK type is string). `include_subtasks` follows the same rule.

2. **Parent column rendering.**

   Build a one-pass map after fetching:

   ```ts
   const byId = new Map(items.map((t) => [t.id, t]))
   function parentNiceId(t: TaskResponse): string {
     if (!t.task) return ""
     return byId.get(t.task)?.nice_id ?? t.task
   }
   ```

   Fallback to the raw parent id when the parent isn't in the fetched window — happens if the parent is archived and `--archived` wasn't passed; better than rendering nothing. Add a column object to `printTable`'s `columns` array only when `opts.includeSubtasks` is truthy.

3. **`task subtasks <parent>` implementation.**

   ```ts
   // task-subtasks.ts (sketch)
   const parentId = await resolveTaskId(parentInput)  // accepts LXP-44 or raw id
   const parent = await unwrapSdk(taskApiControllerGetTask({path:{task_id: parentId}}))
   if (parent.task) throw new ValidationError("Cannot list subtasks of a subtask — Nifty does not support nested subtasks")
   const items = await fetchAllItems<TaskResponse>(/* same as list, with include_subtasks:"true" */)
   const subs = items.filter((t) => t.task === parentId)
   if (opts.json) printJson({ items: subs, hasMore: false })
   else printTable(subs.map(toRow), columns)
   ```

   Single project-wide fetch + client-side filter is the only correct option until Nifty exposes a per-parent endpoint. For projects with thousands of tasks it's cold; LXP-sized projects (138 tasks) it's <300 ms.

4. **`task view` parent + children surfacing.**

   ```ts
   const t = await unwrapSdk(taskApiControllerGetTask({path:{task_id: id}}))

   const [parent, subtasks] = await Promise.all([
     t.task
       ? unwrapSdk(taskApiControllerGetTask({path:{task_id: t.task}}))
       : Promise.resolve(undefined),
     (t.total_subtasks ?? 0) > 0
       ? fetchAllItems<TaskResponse>(async (offset, limit) => {
           const raw = await unwrapSdk(taskApiControllerGetTasks({
             query: {
               project_id: t.project,
               include_subtasks: "true",
               limit: String(limit),
               offset: String(offset),
             },
           }))
           const data = raw as { items?: TaskResponse[]; tasks?: TaskResponse[]; hasMore?: boolean }
           return { items: data.items ?? data.tasks ?? [], hasMore: !!data.hasMore }
         }).then((all) => all.filter((c) => c.task === t.id))
       : Promise.resolve<TaskResponse[]>([]),
   ])

   if (opts.json) {
     // sidecars next to the raw record — never overwrite fields the API returned
     const out: Record<string, unknown> = { ...t }
     if (parent) out.parent = parent
     if (subtasks.length) out.subtasks = subtasks
     printJson(out)
     return
   }

   const subtasksBlock = subtasks.length
     ? subtasks
       .map((c) => `  ${c.nice_id} ${c.completed ? "✓" : "·"} ${truncate(c.name, 80)}`)
       .join("\n")
     : undefined

   printViewKv(
     {
       ...t,
       _parent: parent ? `${parent.nice_id} — ${truncate(parent.name, 80)}` : undefined,
       _subtasks: subtasksBlock,
     },
     [
       /* existing fields */,
       ...(parent ? [{ label: "Parent", path: "_parent" }] : []),
       ...(subtasksBlock ? [{ label: `Subtasks (${subtasks.length})`, path: "_subtasks" }] : []),
     ],
   )
   ```

   - The `_parent` / `_subtasks` synthetics exist only for the kv renderer; JSON output uses the raw sidecar objects (`parent`, `subtasks`) so migrations get the full child / parent records, not summary strings. Underscore prefix matches the convention used elsewhere for view-only synthetics.
   - The two fetches run in parallel via `Promise.all` — for a parent that's also a child of something else, total wall time is `max(parent_fetch, list_fetch)` rather than their sum. In practice subtask records don't reference their own children, so this is mostly defensive.
   - For the children block, render `LXP-N ✓ <name>` when completed, `LXP-N · <name>` otherwise. Use `@std/fmt/colors` `dim` on the `·` so the eye lands on completed ✓s — same dimming used for the auth-status `last seen` column.
   - Truncate child names at 80 chars to keep the kv view well-aligned with the rest of the labels.

5. **`task-resolve.ts` correctness fix.**

   Today, when a user types `nifty task view LXP-99`, the resolver issues `task list --project LXP` (without `include_subtasks`) and looks for `nice_id === "LXP-99"`. The list doesn't contain it, so resolution fails before the SDK ever sees the id. Fix:

   ```ts
   // before
   const items = await fetchAllItems<TaskResponse>(..., {project_id: projectId})
   // after
   const items = await fetchAllItems<TaskResponse>(..., {project_id: projectId, include_subtasks: "true"})
   ```

   Always pass `include_subtasks: "true"` from the resolver — there's no downside (cost is one extra batch row per parent on the wire, plus the subtask records themselves; LXP yields 138 vs 131). User-facing list commands keep their flag-controlled default.

6. **AGENTS.md drift note.** Append under "OpenAPI spec drift":
   - `Subtasks: GET /api/v1.0/tasks accepts include_subtasks (string "true"/absent). When set, response is a FLAT list interleaving parent and subtask records — no nested shape. Subtask records have `task` set (parent id, undocumented in schema) and lack `task_group` / `milestone`. Identifier resolution always passes `include_subtasks: "true"` so `task view LXP-N` works for subtask `nice_id`s.`

7. **Snapshot strategy.** `task list` snapshot tests today only cover the default (no flag). Add a parallel snapshot for the `--include-subtasks` table format (with `PARENT` column populated). Don't replace the existing snapshot — both must hold to prove the flag is purely additive.

8. **Backwards compatibility for the resolver fix.** The resolver change is invisible to existing callers (same identifier in, same identifier out — just a wider source of truth). The only observable difference: `task view <subtask-nice-id>` now succeeds where it 404'd before. That's a bug fix, not a breaking change.

9. **Performance.** The list endpoint with `include_subtasks=true` returns ~5% more rows on LXP. For a 1k-task project the marginal cost is one or two extra paginated batches. Acceptable.

10. **Error budget.** If the live API ever stops accepting `include_subtasks`, `task subtasks` and the resolver fix degrade silently to today's behaviour (parent-only list); the only loss is `task view <subtask>` would fail again. Add a non-blocking warning in `task subtasks` if the resulting `subs.length === 0` and the parent's `total_subtasks > 0` (mismatch suggests the flag was ignored): `"Parent reports N subtasks but none retrievable — your account may not have read permission, or the include_subtasks flag was rejected."`.

## Tests (Deno built-in test runner)

- `test/commands/task/task-list-include-subtasks.test.ts`
  - Stub returns 5 records: 3 parents (with `task_group`), 2 subtasks (with `task` pointing to one of the parents, no `task_group`).
  - Default invocation (no flag) — table has no `PARENT` column; snapshot identical to existing `task-list.snap`.
  - With `--include-subtasks` — table has 5 rows, `PARENT` column shows parent `nice_id` on the 2 subtask rows and empty on the 3 parent rows.
  - With `--include-subtasks --json` — `items` length is 5; one of the subtask items has `task` set; raw API field names preserved.
  - SDK call assertion: with the flag, request payload contains `include_subtasks: "true"`; without, the key is absent (not `"false"`, since the spec defaults to null).

- `test/commands/task/task-subtasks.test.ts`
  - Stub for `task list` returns mixed parents + subtasks. Stub for `task view <parent>` returns the parent record.
  - `nifty task subtasks LXP-44` — table contains only the 2 subtasks of LXP-44.
  - `--json` — `items` length 2, all have `task: "<parent_id>"`.
  - Calling `subtasks` on a record that itself has `task` set → throws `ValidationError` with the documented message.
  - Empty case (parent with `total_subtasks: 0`) — exits 0 with empty table / `items: []`. Stderr is silent (no warning).
  - Mismatch case (`total_subtasks: 3` but `subs.length === 0`) — exits 0, stderr contains the "may have been rejected" warning.

- `test/commands/task/task-view-parent.test.ts` — child → parent
  - Stub for `task view` returns a record with `task: "<parent_id>"`. Stub for the parent returns its data.
  - Default output: kv view contains a `Parent` line with `<parent.nice_id> — <truncated name>`.
  - JSON output: contains the original `TaskResponse` keys byte-identical to the API record AND a `parent: {...}` sidecar with the raw parent record. No `_parent` synthetic key in JSON (assert absence).
  - Record with no `task` field: no `Parent` line; no parent fetch (assert fetch counter for the get endpoint).

- `test/commands/task/task-view-subtasks.test.ts` — parent → children (the regression case)
  - Stub for `task view <parent>` returns a record with `total_subtasks: 3` and `id: "<parent_id>"`. Stub for `task list --project <id> --include-subtasks` returns a flat list with the parent + 3 children (each with `task: "<parent_id>"`) + 2 unrelated tasks.
  - Default output: kv view contains a `Subtasks (3)` block with each child rendered as `LXP-N ✓|· <name>`. Completed children render with ✓; non-completed with ·.
  - JSON output: original record byte-identical AND a `subtasks: [...]` sidecar with exactly the 3 children — unrelated tasks filtered out, full raw fields preserved on each child (assert presence of e.g. `nice_id`, `name`, `task`, `assignees`, `description`).
  - Parent with `total_subtasks: 0`: no `Subtasks` block; the list endpoint is NOT called (assert fetch counter — important for performance budget).
  - Parent with `total_subtasks: 5` but the list returns 0 children matching `task === parent.id`: kv view shows `Subtasks (0)` block with a single `(none retrievable)` line; JSON `subtasks: []`. Stderr emits a single warning (`Parent reports 5 subtasks but none retrievable — your account may not have read permission, or include_subtasks was rejected.`) — same pattern as `task subtasks` mismatch case.

- `test/commands/task/task-view-parent-and-subtasks.test.ts` — both at once
  - Stub returns a task with both `task` set AND `total_subtasks: 2`. Confirm parent fetch + child list fetch both happen, kv view shows both blocks, JSON has both sidecars. Confirm fetches happen in parallel by stubbing the parent fetch with a 50 ms delay and the list fetch with a 50 ms delay; total elapsed should be <90 ms (asserting they're not serialised).

- `test/commands/task/task-resolve-subtask.test.ts`
  - Stub `task list --project LXP` with `include_subtasks=true` returns parents + subtasks; with the flag absent returns only parents.
  - `resolveTaskId("LXP-99", {projectId:"<id>"})` returns the subtask's raw id (success, where today it raises `NotFoundError`). Assert the SDK request included `include_subtasks: "true"`.

Existing tests in `test/commands/task/{task-list,task-view,task-comments,task-files,task-download,task-personal}.test.ts` and the resolver tests must keep passing without modification.

## Verification

1. `deno task validate` — type-check + fmt + lint stays green. Codegen output stays excluded.
2. `deno task test` — new + existing tests pass.
3. `deno task install`, then run end-to-end against the live API for project LXP:
   - `nifty task list --project LXP --json | jq '.items | length'` → `131` (unchanged from today).
   - `nifty task list --project LXP --include-subtasks --json | jq '.items | length'` → `138`.
   - `nifty task list --project LXP --include-subtasks` (human) — table has a `PARENT` column showing `LXP-44` on six rows and `LXP-106` on one.
   - `nifty task subtasks LXP-44 --json | jq '.items[].nice_id'` → `["LXP-99","LXP-100","LXP-143","LXP-144","LXP-147","LXP-148"]` (some order — sort to match).
   - `nifty task subtasks LXP-106` — single row `LXP-107`.
   - `nifty task subtasks LXP-99` (subtask, not a parent) — exits non-zero with the `nested subtasks unsupported` message.
   - `nifty task view LXP-99` — succeeds (today: fails). Output includes `Parent: LXP-44 — Come utente, voglio ricevere una notifica multi-canale al verificarsi …`.
   - `nifty task view LXP-99 --json | jq '.parent.nice_id'` → `"LXP-44"`. The original `task` shortid is also still present (`jq '.task'` non-null).
   - `nifty task view LXP-44` — succeeds, no `Parent` line, the existing `Total subtasks: 6` line is still rendered, AND a new `Subtasks (6)` block lists each of `LXP-99`, `LXP-100`, `LXP-143`, `LXP-144`, `LXP-147`, `LXP-148` with their names.
   - `nifty task view LXP-44 --json | jq '.subtasks | length'` → `6`. Each child has full fields: `jq '.subtasks[] | {nice_id, name, completed, description}'` returns non-null entries. The original `total_subtasks: 6` and `completed_subtasks: 0` are still on the top-level object (sidecar is additive).
   - `nifty task view LXP-1 --json | jq '. | has("subtasks") or has("parent")'` → `false` (no sidecars when `total_subtasks === 0` and `task` is unset).
   - `nifty task view LXP-44` is < 1.5x the wall-time of the same call without subtask fanning (rough perf budget — measured against the LXP project, ~138 task records, single paginated list call).
4. Re-run a representative slice of read-only commands to confirm no regressions: `nifty task download LXP-54`, `nifty task comments LXP-3`, `nifty task files LXP-54`, `nifty doc view EUqTCXmr53RPP`.
5. Spot-check: `nifty task list --project LXP --include-subtasks --json | jq '[.items[] | select(.task)] | length'` → `7`. Same query without the flag → `0`.

## Out of scope (follow-ups)

- **Per-parent subtask endpoint.** If Nifty ever ships `/tasks/{id}/subtasks`, swap `task subtasks` to use it (single fetch instead of project-wide + filter). Until then we do client-side filtering. Track via spec diffs; nothing to do today.
- **Subtask creation / move / promote-to-parent.** All write operations remain out of scope (whole CLI is read-only — see "what's missing" in AGENTS.md). Ticket once we open up writes.
- ~~**Auto-fanning subtasks under `task view`.**~~ Originally deferred for purity ("one fetch per view"). Reversed within this same phase after the LXP migration showed the gap concretely: a script that walked tasks via `task view` silently dropped 7 children. The fan-out is now in scope (see "Decisions" → "task view fans out related records on both sides of the parent/child boundary").
- **Nested-mention rendering.** When `<~LP1irzVACaxCSr>` (label ref) and `<^PAxOnY8mHNDe4>` (list/doc ref) appear in subtask descriptions, they go through the same path as parents — already covered by phase 6's mention resolver and its declared limitations. Phase 7 doesn't add or subtract anything here.
