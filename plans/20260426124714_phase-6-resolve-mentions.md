# Phase 6 — Resolve member mentions in comments, descriptions, and doc bodies

## Context

Phase 5 (`plans/20260426110537_phase-5-attachment-downloads.md`) drained binary attachments to disk for the migration script. Reading the comment text the CLI now lists, the human is staring at lines like:

```
2025-04-23  TqIyfd1OQ9NcK   no  0  <@IpF9I1plNPT4sX> come da screenshot allegato, è …
```

That `<@IpF9I1plNPT4sX>` is unreadable. We want the human-facing rendering to resolve it to `@Simona Baseggio`, while keeping JSON output round-trippable for the migration script.

Live probe (LXP project, 138 tasks, 1 doc) confirms:

1. **Member mention syntax is `<@<member_id>>`** — uppercase/lowercase shortid (e.g. `<@IpF9I1plNPT4sX>`). A literal `<@everyone>` token also exists.

2. **Member resolver is `/api/v1.0/members/{id}`** — returns `{id, email, name, initials, avatar, color, …}`. The bulk endpoint `/api/v1.0/members` returned 0 items on this account (probably needs `team_id` or other context the spec omits) — the per-id endpoint is the reliable path.

3. **Mentions only appear in `MessageResponse.text`** in this dataset. 51 of 138 task descriptions are non-empty; **none** contain mentions. The single doc's content carries no mentions either. We still wire description / doc-body resolution because the UI lets users mention there — just no live evidence.

4. **Other angle-bracket tags exist and are out of scope.** A scan of all comment text found 23 distinct tags split across four prefixes:

   | Prefix | Examples | Probe result |
   | ------ | -------- | ------------ |
   | `<@>`  | `<@IpF9I1plNPT4sX>`, `<@everyone>` | resolves via `/members/{id}` ✓ |
   | `<~>`  | `<~_QIyY1w38aoe>` | does **not** resolve via task/doc/member endpoints |
   | `<^>`  | `<^iGJYP5iSw_xN6>` | does **not** resolve via task/doc/member endpoints |
   | `<??>` | `<??IoOR43RR8KRKWy>`, `<??tz0kkIhu3QJgT1Z>` | does **not** resolve via task/doc/member endpoints |

   Best guess: `<~>` is task references, `<^>` is doc references, `<??>` is roles/subteams — but the IDs on the live data did not 200 against the obvious endpoints. This phase covers `<@>` only and leaves the others as a follow-up (see "Out of scope" at the bottom).

## Decisions

- **Member mention only.** Scope this phase to `<@id>` and `<@everyone>`. Don't touch the other prefixes — flagging them as a follow-up.
- **Lazy per-id resolution with a session-wide cache.** The bulk endpoint isn't reliable; per-id `/members/{id}` is. Build a `MemberCache` that fetches each id once per CLI invocation and reuses the result.
- **Pre-fetch in parallel before rendering.** When the command knows it's about to render N text bodies, scan all of them upfront, deduplicate ids, and `Promise.all` the lookups (concurrency-bounded). Avoids serial latency in the row-rendering loop.
- **Always resolve for human output.** A raw shortid isn't useful in a terminal; resolution is the whole point of the human view.
- **Never mutate JSON output.** Migration consumers need the raw `<@id>` form to re-create mentions in the target system. JSON keeps the original `text` byte-for-byte and gains a sibling `members` map (`{ <id>: { name, email, … } }`) populated only with ids actually referenced — so consumers don't have to round-trip the resolver.
- **`@everyone` is a no-op.** Replace `<@everyone>` with the literal `@everyone` text. No API call.
- **Unresolved ids stay raw.** If `/members/{id}` 404s or fails, leave the original `<@id>` in place. Never silently drop. Log a single dim line to stderr the first time per id (`resolver: member id <id> not found`).
- **No new flag.** Resolution is on by default. Adding `--resolve-mentions` / `--no-resolve-mentions` would just be a toggle for "format the human output" — and the human output already only exists for human reading.
- **No write surface.** Read-only — same as phase 5.
- **Resolve at the boundary, not in the model.** The resolver runs at the formatting step (just before `printTable`/`printViewKv`); the underlying `MessageResponse` / `TaskResponse` / `DocumentResponse` records stay raw in memory so callers that want raw access keep getting it.

## Command surface

No new commands; no new flags. Affected commands (existing) gain mention resolution at the rendering layer:

```
nifty task comments <id>         # text column resolved in table; JSON gains `members` map
nifty doc  comments <id>         # same
nifty file comments <id>         # same
nifty task view <id>             # description resolved in default output; JSON unchanged
nifty doc  view <id> --body      # body resolved when rendered; JSON unchanged
nifty task list --project <id>   # `name` rarely contains mentions but resolved if it does
nifty task personal              # same
nifty doc list --project <id>    # `name` rarely contains mentions but resolved if it does
```

Comment-attachment **download** manifest is not touched — the manifest carries file metadata, not message text.

## Files to create

```
src/utils/mentions.ts
  # MemberCache (lazy fetch + dedupe), extractMentionIds(text),
  # resolveMentions(text, cache), prefetchMentions(texts, cache),
  # buildMembersMap(cache, ids).
```

## Files to modify

- `src/commands/comment/comment-shared.ts`
  - In `runComments`: after fetching messages, call `prefetchMentions(messages.map(m => m.text), cache)`. In the table column, render `resolveMentions(m.text, cache)`. In `printJson`, emit `{ items: <raw>, hasMore: false, members: buildMembersMap(cache, idsSeen) }`. Comment-attachment download path is unchanged.
- `src/commands/task/task-view.ts`
  - Pre-fetch & resolve `task.description` in the human view. JSON path unchanged.
- `src/commands/doc/doc-view.ts`
  - When `--body` is set, walk the Quill ops, resolve any mention strings inside `insert: "..."` ops before rendering. JSON unchanged.
- `src/commands/task/task-list.ts`, `src/commands/task/task-personal.ts`, `src/commands/doc/doc-list.ts`, `src/commands/doc/doc-personal.ts`
  - Pass the rendered `name` cell through `resolveMentions`. Cheap; rare in practice; consistent.

## Reusable patterns (already in repo)

| Need                              | Existing location                                              |
| --------------------------------- | -------------------------------------------------------------- |
| SDK call + unwrap                 | `src/utils/api.ts` → `unwrapSdk`                               |
| Bounded concurrency               | `src/commands/download/download-shared.ts` → `runPool` (lift to `src/utils/pool.ts` while we're here) |
| Aligned table output              | `src/utils/format.ts` → `printTable`                           |
| JSON output                       | `src/utils/format.ts` → `printJson`                            |
| Centralised error handling        | `src/utils/errors.ts` → `handleError`                          |
| Member SDK call                   | `src/__codegen__/sdk.gen.ts` → `memberControllerGetMember`     |

`runPool` was added in phase 5 inside `download-shared.ts`. Promote it to `src/utils/pool.ts` so both modules can share it. One-line import update in download-shared.

## Implementation notes

1. **Mention extractor.**

   ```ts
   const MENTION_RE = /<@([A-Za-z0-9_!]+|everyone)>/g

   export function extractMentionIds(text: string): string[] {
     const out: string[] = []
     for (const m of text.matchAll(MENTION_RE)) {
       if (m[1] !== "everyone") out.push(m[1])
     }
     return out
   }
   ```

   The `[A-Za-z0-9_!]+` class accepts the shortid charset observed in live data (e.g. `IpF9I1plNPT4sX`, `2Lp5VY4HbytZ9y`, `f2f!94tEmI8OFO` — the `!` is a real shortid character). Anchor-free `g` flag for repeated matches. Don't try to recognise `<~>` / `<^>` / `<??>` here; they're out of scope.

2. **MemberCache.**

   ```ts
   interface MemberRecord {
     id: string
     name: string
     email: string
     initials: string
     // pass-through anything else the SDK returns; unknown shape is fine
   }

   export class MemberCache {
     private resolved = new Map<string, MemberRecord | null>() // null = confirmed-missing
     private inflight = new Map<string, Promise<MemberRecord | null>>()

     async get(id: string): Promise<MemberRecord | null> { … }
     getKnown(id: string): MemberRecord | null | undefined { … }   // sync read for rendering
     resolvedIds(): string[] { … }                                  // for buildMembersMap
   }
   ```

   - `get(id)` returns the cached value if present. Otherwise creates an inflight promise for that id that calls `unwrapSdk(memberControllerGetMember({path:{member_id:id}}))`, stores the result on success or `null` on a 404, and removes the inflight entry. Concurrent `get(id)` calls share the same inflight promise.
   - On non-404 errors (5xx, network), don't cache — let the caller retry next time, but for *this* render still treat as `null`. Avoids poisoning the cache for a transient error.
   - `getKnown(id)` is the synchronous accessor used by `resolveMentions`. Returns `undefined` if never queried, `null` if confirmed missing, the record otherwise. The renderer treats `undefined` and `null` identically — keep the raw `<@id>` in place.

3. **Prefetch.**

   ```ts
   export async function prefetchMentions(
     texts: readonly (string | null | undefined)[],
     cache: MemberCache,
     concurrency = 4,
   ): Promise<void> {
     const ids = new Set<string>()
     for (const t of texts) {
       if (typeof t !== "string") continue
       for (const id of extractMentionIds(t)) ids.add(id)
     }
     const list = [...ids]
     await runPool(list, concurrency, (id) => cache.get(id))
   }
   ```

   Concurrency 4 mirrors the download pool default. The membership API isn't latency-bound for typical comment volumes — even a 100-comment thread tends to reference a handful of distinct ids.

4. **Renderer.**

   ```ts
   export function resolveMentions(text: string, cache: MemberCache): string {
     return text.replace(MENTION_RE, (raw, id) => {
       if (id === "everyone") return "@everyone"
       const member = cache.getKnown(id)
       if (!member) return raw
       return `@${member.name}`
     })
   }
   ```

   Strict replacement — leaves the literal `<@unknown>` intact when missing, so a downstream `cmp` against the raw text reveals only the intended substitutions.

5. **JSON output: members map.**

   ```ts
   export interface MembersMap { [id: string]: Pick<MemberRecord, "name" | "email" | "initials"> }

   export function buildMembersMap(cache: MemberCache, idsSeen: Iterable<string>): MembersMap { … }
   ```

   `runComments` collects unique ids across `messages.map(m => m.text)` (already done by `prefetchMentions` — extract that set into a shared helper to avoid scanning twice). Emits the map under the top-level `members` key:

   ```json
   {
     "items": [...],
     "hasMore": false,
     "members": {
       "IpF9I1plNPT4sX": { "name": "Simona Baseggio", "email": "simona.baseggio@lexup.it", "initials": "SB" }
     }
   }
   ```

   Only the three fields the migration script likely needs. Don't dump the entire member record — the raw response is huge (theme, notification settings, calendar ids, …) and irrelevant to remapping.

6. **Doc body: walking Quill ops.**

   `documentsApiControllerGetDocument` returns `content: { ops: [{ insert: "...", attributes?: {...} }] }`. Walk `content.ops`, and for any op with `typeof op.insert === "string"` substitute via `resolveMentions(op.insert, cache)`. Mentions inside other op shapes (image inserts, embeds) — leave alone.

7. **Comment-attachment download path is untouched.** `runComments` already short-circuits to the download-orchestrator when `options.download` is set; the download branch never renders text. The mention resolver lives strictly on the rendering side, so the download path's behaviour and tests don't change.

8. **Command surface carries the cache.** Each command creates a `new MemberCache()` at the top of its action. Plumb it as a parameter to `runComments` and to any new helpers (e.g. `formatTaskView(task, cache)`). No globals — keeps tests isolated.

9. **Caching scope: per-command-invocation.** Don't try to persist across CLI invocations. The user may run dozens of `task comments` calls; each one re-fetches members. Acceptable cost (small project = 1–10 unique mentioned members per command run; large project still fits in one round of bounded-parallel calls). A persistent cache adds invalidation surface area we don't need yet.

10. **Error budget.** The mention resolver must never break the command. If `prefetchMentions` throws (e.g. all members 5xx), log a single yellow line via the existing `errors.ts` debug path and render with raw mentions intact. The user still gets their comment list.

## Tests (Deno built-in test runner)

- `test/utils/mentions.test.ts` — pure-function tests:
  - `extractMentionIds`: extracts `<@id>`, ignores `<@everyone>`, ignores `<~id>` / `<^id>` / `<??id>`, handles repeats and adjacent tags, returns `[]` for empty input.
  - `resolveMentions`: replaces known ids with `@<name>`, leaves unknown raw, handles `<@everyone>` literally, leaves non-mention `<` characters alone.
  - `MemberCache`: `get(id)` calls the SDK once for repeated ids (assert fetch counter), serves concurrent `get(id)` calls from a single inflight promise, returns `null` and caches it on 404, doesn't cache 5xx, `getKnown` returns the right state per case.
  - `buildMembersMap`: only includes resolved ids, only emits the three published fields.

- `test/commands/comment/comment-shared-mentions.test.ts` — integration:
  - Fetch stub returns one message with `<@A> and <@B>` and a member endpoint stub for both. Default (table) output contains `@<name-of-A>` and `@<name-of-B>`; `--json` text field is byte-equal to the original, and `members` map has both entries.
  - Same setup with `<@A>` only mentioned and B not referenced — `members` map only has A.
  - 404 on member B — table renders `@<name-of-A>` and raw `<@B>`; JSON `members` map has only A; stderr has a single warning line for B.
  - `<@everyone>` round-trips to `@everyone` in human, no API call (assert fetch counter for member endpoint).

- `test/commands/task/task-view-mentions.test.ts` — integration:
  - Task description with `<@A>` → human view shows `@<name>`; JSON description unchanged.

- `test/commands/doc/doc-view-mentions.test.ts` — integration:
  - Doc with `content.ops = [{insert: "Hi <@A>"}, {insert: "\n"}]`, `--body` mode: rendered body contains `Hi @<name>`; JSON unchanged.

Existing tests in `test/commands/{auth,project,label,milestone,list,task,taskgroup,folder,doc,comment,download}/` and `test/utils/` must keep passing.

## Verification

1. `deno task validate` — type-check + fmt + lint stays green.
2. `deno task test` — new + existing unit tests pass.
3. `deno task install`, then run end-to-end against the live API:
   - `nifty task comments LXP-3` — should render `@Simona Baseggio come da screenshot allegato …` instead of `<@IpF9I1plNPT4sX> come da screenshot allegato …`.
   - `nifty task comments LXP-3 --json | jq '.items[].text'` — text fields unchanged from current output (raw `<@IpF9I1plNPT4sX>` preserved).
   - `nifty task comments LXP-3 --json | jq '.members'` — non-empty map, contains `IpF9I1plNPT4sX` with `name: "Simona Baseggio"`.
   - `nifty task view LXP-3` — description (empty here, but must not crash) renders as before.
   - `nifty task list --project LXP --include-archived` — sanity-check that resolution doesn't slow the listing significantly (it shouldn't — `name` rarely has mentions, prefetch dedupes to 0 ids in practice).
4. Re-run a broader scan against the LXP project to confirm zero regressions on commands that don't touch mentions: `nifty task download LXP-54`, `nifty task files LXP-54`, `nifty doc download EUqTCXmr53RPP`.
5. Scan the cache-hit count: run `nifty task comments LXP-3` twice with `NIFTY_DEBUG=1` and confirm only the first invocation hits `/members/{id}` (each invocation has its own cache, so the *second* invocation also fetches once — that's expected). Within a single invocation, repeated `<@A>` mentions across messages should produce exactly one network call per id.

## Out of scope (follow-ups)

- **`<~id>`, `<^id>`, `<??id>` tag prefixes.** 22 distinct tags found in live data, none resolved via the obvious endpoints. Needs a separate exploration phase to confirm what they are (best guesses: task / doc / role-or-subteam refs) and which endpoints to call. Open a Phase 7 once we have a working hypothesis.
- **Persistent member cache across invocations.** If the migration script ends up calling `task comments` for hundreds of tasks back-to-back, per-invocation caching wastes a round of `/members/{id}` calls each time. A small `~/.cache/nifty-cli/members.json` with a TTL (or invalidation on `auth login`) would amortise that. Cost/benefit unclear until we see the migration script's access pattern.
- **Resolving `subscribers` / `assignees` / `created_by` shortids in `task view`.** Adjacent UX win — those columns currently show shortids. Worth doing alongside mentions but separate scope so this phase stays focused on free-text bodies.
