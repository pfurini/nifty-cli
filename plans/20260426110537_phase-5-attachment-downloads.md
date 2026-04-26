# Phase 5 — Read-only commands: download attachments to disk

## Context

Phase 4 (`plans/20260426103731_phase-4-readonly-comments.md`) finished read-only listings. The remaining gap for migration scripting is **bytes on disk**: the user needs to drain task attachments, doc files, and comment attachments out of Nifty so a follow-up script can re-upload them into the target system, preserving file names and binary content.

What exists today: every `FileFullResponse` and `FileChildResponse` carries a `download` URL (`src/__codegen__/types.gen.ts:434`, `:894`). `nifty file view` prints it, but no command actually fetches the bytes.

Live verification on `LXP-54` (a noisy task with both real PNG/PDF uploads and dozens of bookmark-style "link" attachments) confirmed two operational facts:

1. **`download` URLs are pre-signed.** `curl -s "<download>"` with no `Authorization` header returns 200 + correct bytes + correct `Content-Type`. The hash segment in the URL path acts as a capability token. No bearer needed; no token refresh churn.

2. **"Link" attachments share the file shape but aren't downloadable assets.** Bookmarks (e.g. `https://www.mathcha.io/editor`) are stored as `FileFullResponse` records where the URL is stuffed into `name`. Their `download` URL still returns 200 — but the body is a Nifty-cached HTML snapshot of the target page (`Content-Type: application/octet-stream`, ~5KB of `<!doctype html>...`), not the original resource. Saving those bytes would dump dozens of stale, unrelated HTML previews onto disk and make the export useless.

   Predicate to discriminate:
   - **Primary:** `processed === null` → link entry. `processed === true|false` → real binary upload.
   - **Secondary tell:** `name` starts with `http://` or `https://`.
   - **Unreliable:** `size === "-1"` happens on some links but not all (preview-cache size leaks through), so don't rely on size alone.

This phase ships download commands that write real binaries to disk and emit a sidecar manifest capturing both binaries and links so the migration script can re-create both kinds in the target system.

## Decisions

- **One verb across entities.** `download` as a sibling subcommand on `task`, `doc`, `file`. Mirrors phase 4's `comments` pattern. No top-level `download` group.
- **Default behaviour: download binaries, skip links, log links into manifest.** Requires zero flags to do the right thing for migration.
- **Output dir, not stdout.** Required `--output <dir>` flag — explicit destination avoids surprise writes in cwd. Refuse to run if dir is missing (no auto-mkdir surprise; `--mkdir` opts in).
- **Manifest.json is the source of truth for the migration script.** Always written alongside binaries. One entry per attachment record, regardless of whether bytes were downloaded. Captures id, original name, size, uploader, created_at, kind (`binary | link | skipped`), saved relative path (when downloaded), original URL (for links). The migration script consumes manifest.json, not directory listings.
- **Filename collision policy.** Multiple Nifty files can share the same `name` inside one task (different uploads, different ids). Default behaviour: suffix `-1`, `-2`, … before the extension. `--prefix-id` opts into `<id>--<name>` for round-tripping clarity.
- **Filename sanitisation.** Strip path separators (`/`, `\`), null bytes, leading dots beyond `.`, and trailing dots/spaces. Replace with `_`. Keep unicode otherwise — Nifty users speak Italian and accents are common.
- **Streaming, not buffered.** `await Deno.writeFile(path, response.body)` would buffer; use `response.body!.pipeTo(file.writable)` so a 1GB PDF doesn't OOM the CLI.
- **Concurrency cap.** Default 4 parallel downloads. `--concurrency N` overrides (1..16). Files endpoint is paginated separately so we don't blow up the API by also listing in parallel.
- **Resumable / idempotent.** When the same `<output>/<sanitised-name>` already exists with the expected size, skip and mark `kind: "skipped"`. Scripts can re-run after partial failures without re-downloading multi-GB pulls.
- **Link handling is opt-out, not lossy.** Default = log to manifest. `--include-links` opts into actually saving the cached-HTML body (named `<id>--<name>.html`); rarely useful but harmless to support. `--no-links` drops them from manifest entirely.
- **No write surface.** No upload, no PUT, no DELETE. Phase 5 is strictly read-only.
- **Comment attachments live behind a flag, not a new command.** Extend `task|doc|file comments` with `--download <dir>` instead of inventing `task comment-attachments`. The comment listing is already the natural place to discover them, and most comment threads are attachment-free.

## Command surface

```
nifty task download <task-id-or-nice-id> --output <dir> [--mkdir] [--prefix-id]
                                          [--concurrency N] [--include-links | --no-links]
                                          [--manifest <path>] [--dry-run] [--json]

nifty doc  download <doc-id>             --output <dir> [...same flags]

nifty file download <file-id>            --output <dir> [...same flags]
                                          # single file, manifest still written for parity

nifty task comments <id> --download <dir> [--mkdir] [--include-system] [--limit N] [--json]
nifty doc  comments <id> --download <dir> [...]
nifty file comments <id> --download <dir> [...]
                                          # walks message.attachments[] for downloaded comments
```

5 surface changes total: 3 new `download` subcommands + `--download` flag on the 3 existing `comments` subcommands.

## Files to create

```
src/commands/download/
  download-shared.ts       # sanitiseName, collisionSuffix, isLinkEntry, streamFile,
                           #  writeManifest, runDownloads orchestrator,
                           #  ManifestEntry type, predicate tests use these directly.

src/commands/task/
  task-download.ts         # GET /api/v1.0/files?project_id=&task_id=, drain via fetchAllItems

src/commands/doc/
  doc-download.ts          # GET /api/v1.0/files?project_id=&doc_id=

src/commands/file/
  file-download.ts         # single FileFullResponse → one binary + 1-line manifest
```

## Files to modify

- `src/commands/task/task.ts` — register `taskDownloadCommand`.
- `src/commands/doc/doc.ts` — register `docDownloadCommand`.
- `src/commands/file/file.ts` — register `fileDownloadCommand`.
- `src/commands/task/task-comments.ts`, `doc/doc-comments.ts`, `file/file-comments.ts` — add `--download <dir>` flag, plus `--mkdir`, that walks `message.attachments[]` after the existing fetch and routes through `download-shared.ts`.
- `src/commands/comment/comment-shared.ts` — extend `RunCommentsOptions` with optional `download?: { dir: string; mkdir: boolean }`; when set, after rendering, hand attachments to `runDownloads`.

## Reusable patterns (already in repo)

| Need                              | Existing location                                              |
| --------------------------------- | -------------------------------------------------------------- |
| Bearer auth + SDK client          | `src/utils/api.ts` → `configureSdkClient` (still used for the *list* call; download bytes bypass auth) |
| Offset/limit pagination           | `src/utils/api.ts` → `fetchAllItems`                           |
| SDK unwrap + error                | `src/utils/api.ts` → `unwrapSdk`                               |
| Task nice_id resolver             | `src/commands/task/task-resolve.ts` → `resolveTaskId`          |
| Per-parent file listing           | `src/commands/task/task-files.ts`, `doc/doc-files.ts`          |
| Centralised error handling        | `src/utils/errors.ts` → `handleError`, `ValidationError`       |
| JSON output                       | `src/utils/format.ts` → `printJson`                            |
| Aligned table output              | `src/utils/format.ts` → `printTable` (used for progress recap) |
| User-Agent string                 | `src/utils/api.ts` → `userAgent`                               |

## Implementation notes

1. **`download` URL fetch.** Plain `fetch(downloadUrl, { headers: { "User-Agent": userAgent } })`. Do **not** attach `Authorization` — verified on `LXP-54`'s "Circle - Immagine profilo.png" that anonymous fetch returns 200 + correct image bytes + correct `Content-Type: image/png`. Adding the bearer here would either be ignored or — worse — risk the token being treated as an anonymous-bypass credential.

2. **Streaming write.** Deno's `Response.body` is a `ReadableStream<Uint8Array>`. Open the destination with `Deno.open(path, { write: true, create: true, truncate: true })` and pipe:

   ```ts
   const res = await fetch(url, { headers: { "User-Agent": userAgent } })
   if (!res.ok || !res.body) throw new ApiResponseError(...)
   using file = await Deno.open(path, { write: true, create: true, truncate: true })
   await res.body.pipeTo(file.writable)
   ```

   `using` ensures the handle closes even on error.

3. **Link discriminator.** In `download-shared.ts`:

   ```ts
   export function isLinkEntry(f: FileFullResponse | FileChildResponse): boolean {
     const processed = (f as Record<string, unknown>).processed
     if (processed === null || processed === undefined) return true
     const name = typeof f.name === "string" ? f.name : ""
     return /^https?:\/\//i.test(name)
   }
   ```

   `processed === null` is the tightest signal — every link entry on `LXP-54` had it; every binary upload had `processed: true`. The name-prefix fallback covers any future schema drift where `processed` becomes mandatory but link-shaped names persist. Don't gate on `size === "-1"` alone — observed mixed values.

4. **Filename sanitisation.**

   ```ts
   export function sanitiseName(raw: string): string {
     const stripped = raw.replace(/[\x00-\x1f\\/]/g, "_").replace(/\s+$/u, "")
     const noLeadingDots = stripped.replace(/^\.+/, "")
     const result = noLeadingDots.length > 0 ? noLeadingDots : "untitled"
     return result.length > 200 ? result.slice(0, 200) : result
   }
   ```

   200-char cap is conservative; macOS HFS allows 255 bytes per name and Linux ext4 allows 255 chars, but multi-byte unicode pushes the byte count past 255 fast. 200 chars leaves headroom and lets the collision suffix fit.

5. **Collision policy.**

   ```ts
   export function collisionPath(dir: string, name: string, taken: Set<string>): string {
     if (!taken.has(name)) { taken.add(name); return `${dir}/${name}` }
     const dot = name.lastIndexOf(".")
     const stem = dot > 0 ? name.slice(0, dot) : name
     const ext  = dot > 0 ? name.slice(dot)  : ""
     for (let i = 1; i < 10_000; i++) {
       const candidate = `${stem}-${i}${ext}`
       if (!taken.has(candidate)) { taken.add(candidate); return `${dir}/${candidate}` }
     }
     throw new ValidationError(`Cannot resolve filename collision for ${name}`)
   }
   ```

   `--prefix-id` short-circuits this entirely: every entry is `${id}--${sanitiseName(name)}` so collisions become impossible (Nifty ids are unique).

6. **Idempotent skip.** Before writing, if `Deno.stat(path)` resolves with `size === expectedSize` (where `expectedSize = Number(file.size)` and not `-1`), skip. Mark manifest entry `kind: "skipped"`. Anything else (size mismatch, missing) → re-download (overwrite). For link entries we never write, so skip detection is moot.

7. **Concurrency.** Simple bounded worker pool — no need for a dependency:

   ```ts
   async function runPool<T, R>(items: T[], n: number, worker: (t: T) => Promise<R>): Promise<R[]> {
     const out: R[] = new Array(items.length)
     let next = 0
     const consume = async () => {
       while (true) {
         const i = next++
         if (i >= items.length) return
         out[i] = await worker(items[i])
       }
     }
     await Promise.all(Array.from({ length: Math.min(n, items.length) }, consume))
     return out
   }
   ```

   Default `n = 4`; clamp to `[1, 16]` via `assertConcurrency`.

8. **Manifest shape.**

   ```ts
   interface ManifestEntry {
     id: string
     name: string                 // original Nifty name (URL for links)
     size: number | null          // null when "-1" or missing
     uploader: string
     created_at: string
     kind: "binary" | "link" | "skipped" | "error"
     // present when kind === "binary" | "skipped"
     saved_path?: string          // relative to manifest dir, e.g. "Lexup - Pubblicazione.png"
     content_type?: string        // captured from response header on first download
     // present when kind === "link"
     url?: string                 // mirrors `name` for clarity to consumers
     // present when kind === "error"
     error?: string               // single-line message; full HTTP body lives in stderr
     // pass-through for round-trips that need them
     task?: string
     document?: string
     message?: string             // present on comment attachments
     folder?: string
     folder_stack?: string[]
     labels?: string[]
   }
   interface Manifest {
     generated_at: string         // ISO8601
     scope: { kind: "task" | "doc" | "file" | "comments"; id: string; nice_id?: string }
     entries: ManifestEntry[]
   }
   ```

   File path defaults to `<output>/manifest.json`; `--manifest <path>` overrides. Writing it last means a partial run leaves a partial manifest — acceptable, and `kind: "error"` entries make resumes diagnosable.

9. **Dry-run mode.** `--dry-run` resolves the file list, classifies each (binary vs link), and writes only the manifest with `saved_path` set to what *would* have been written. No HTTP body fetches. Useful for sizing the export ahead of time.

10. **`task download` listing.** Reuse the `task-files.ts` adapter: resolve nice_id → fetch task → derive `project_id` → `fileApiControllerGetFiles({ project_id, task_id, doc_id: "", user_id: "" })`. Same for `doc download` (`doc_id` filled, `task_id: ""`). `file download` skips the listing — it operates on a single id via `fileApiControllerGetFile`.

11. **Comment attachments.** After the existing `runComments` fetches messages, if `options.download` is set, flatten `messages.flatMap(m => m.attachments.map(a => ({ ...a, message: m.id })))` and feed it into the same `runDownloads(entries, output)` helper. Manifest entries get `message` populated so the migration script can re-attach them to the right comment.

12. **`--account` scoping.** Inherits from `globalAction` for the *list* call. The byte fetch deliberately bypasses the SDK and the bearer; no per-account state needed for the body fetch.

13. **HTTP error handling.** Wrap the per-file fetch in `try/catch`. On non-2xx or network error, set `kind: "error"`, push to manifest, log a single red line to stderr (`✗ <name>: HTTP 503`), and let the pool continue. The command exits 0 if at least one binary downloaded successfully and all failures are recorded; exits 1 if zero binaries downloaded *and* the user wasn't dry-running. Tunable later if too lax.

14. **Output table after run.** Default (non-`--json`) prints a one-line summary then `printTable` of the manifest entries: KIND, NAME, SIZE, SAVED_PATH. `--json` prints the manifest itself.

## Tests (Deno built-in test runner)

- `test/commands/download/download-shared.test.ts` — pure-function tests:
  - `sanitiseName`: strips `/`, `\`, NUL; normalises trailing whitespace; replaces leading dots; caps at 200; handles empty → `"untitled"`; preserves accented unicode.
  - `collisionPath`: first hit returns name as-is; subsequent collisions get `-1`, `-2`; respects extension boundary (`a.tar.gz` → `a.tar-1.gz` per `lastIndexOf('.')`); throws after 10k.
  - `isLinkEntry`: `processed: null` → true; `processed: true` → false; `processed: undefined` → true; `name: "https://x"` with `processed: true` → false (binary wins); plain name with `processed: null` → true.
  - `buildManifestEntry`: maps `size: "-1"` → `null`; preserves `task`/`document`/`message` pass-through fields; records `kind: "link"` from predicate.

- `test/commands/download/download-stream.test.ts` — fetch stub that returns a small `Uint8Array` body; verifies the file is written with the exact bytes and that `Authorization` was *not* attached (assert `init.headers` lacks the key).

- `test/commands/task/task-download.test.ts` — fetch stub for `/api/v1.0/files?project_id=&task_id=` returning a mix of binary and link records; mocks the body fetch to return small payloads. Asserts:
  - manifest written with both `kind: "binary"` and `kind: "link"` entries
  - link entries have `url` and no `saved_path`
  - binary entries have `saved_path` and no `url`
  - dry-run writes manifest but never opens the file fetch (stub fetch counter for the body endpoint stays at 0)
  - collision: two records named `"foo.png"` produce `foo.png` and `foo-1.png`
  - `--prefix-id`: produces `<id>--foo.png` for both, no suffixing

- `test/commands/comment/comment-download.test.ts` — runs `runComments` with `download` option; verifies attachments fan out into the shared download pipeline and `message` field is populated on manifest entries.

Existing tests in `test/commands/{auth,project,label,milestone,list,task,taskgroup,folder,doc,comment}/` and `test/utils/` must keep passing.

## Verification

1. `deno task validate` — type-check + fmt + lint stays green.
2. `deno task test` — new + existing unit tests pass.
3. `deno task install`, then run end-to-end against the live API (already authenticated):
   - `mkdir -p /tmp/lxp54 && nifty task download LXP-54 --output /tmp/lxp54` — should write the real PNG/PDF binaries (`Circle - Immagine profilo.png`, `2020_Lexup_Analisi funzionale app.pdf`, etc.), skip every `https://...` entry, and produce `/tmp/lxp54/manifest.json` with both kinds. Verify with `jq '.entries | group_by(.kind) | map({kind: .[0].kind, count: length})' /tmp/lxp54/manifest.json`.
   - `cmp <(curl -s "<download-url-from-manifest>") /tmp/lxp54/<saved_path>` — sanity-check that streamed bytes match the API response byte-for-byte.
   - `nifty task download LXP-54 --output /tmp/lxp54` (re-run) — should report all binaries `kind: "skipped"` (idempotent).
   - `nifty task download LXP-54 --output /tmp/lxp54-dry --mkdir --dry-run` — manifest only, zero bytes downloaded; entry count matches non-dry run.
   - `nifty task download LXP-110 --output /tmp/lxp110 --mkdir` — task with comment attachments; verify only file-records show up here, comment-attached files come from the comments path.
   - `nifty task comments LXP-110 --download /tmp/lxp110-comments --mkdir` — verifies comment attachment fan-out and that `message` is populated in manifest entries.
   - `nifty file download wXmckPGhl5tEzH --output /tmp/single` — single-file path; manifest has one entry.
   - `nifty doc download EUqTCXmr53RPP --output /tmp/doc-files --mkdir` — doc files path.
4. `nifty --account paolo.furini@datagenia.it task download LXP-54 --output /tmp/lxp54-acc --mkdir` — confirms `--account` flow on the listing call.
5. `jq '.entries[] | select(.kind == "link") | .url' /tmp/lxp54/manifest.json | grep mathcha` — confirms the mathcha link is captured and not silently dropped.
6. `du -sh /tmp/lxp54/` — sanity check that link snapshots aren't being saved (would inflate this 30-50x given the link count on LXP-54).
