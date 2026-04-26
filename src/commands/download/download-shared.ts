import { userAgent } from "../../utils/api.ts"
import { ApiResponseError, ValidationError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"

/**
 * Shape we accept from the file/comment listings. Covers `FileFullResponse`,
 * `FileChildResponse`, and `FileChildResponse` with an injected `message` field
 * when fanning out from comment attachments. Read defensively because the live
 * API leaks fields that aren't in the spec (e.g. `processed: null` on link
 * entries, `size: "-1"`).
 */
export interface AttachmentLike {
  id: string
  name: string
  size: number | string
  download: string
  uploader: string
  created_at: string
  processed?: boolean | null
  task?: string
  document?: string
  folder?: string
  folder_stack?: string[]
  labels?: string[]
  message?: string
}

export type ManifestKind = "binary" | "link" | "skipped" | "error"

export interface ManifestEntry {
  id: string
  name: string
  size: number | null
  uploader: string
  created_at: string
  kind: ManifestKind
  saved_path?: string
  content_type?: string
  url?: string
  error?: string
  task?: string
  document?: string
  message?: string
  folder?: string
  folder_stack?: string[]
  labels?: string[]
}

export interface ManifestScope {
  kind: "task" | "doc" | "file" | "comments"
  id: string
  nice_id?: string
}

export interface Manifest {
  generated_at: string
  scope: ManifestScope
  entries: ManifestEntry[]
}

/**
 * - `manifest-only` (default): record link entries in the manifest, never
 *   fetch their bodies. Migration script can re-create the bookmarks.
 * - `include`: also stream the cached HTML body to disk (rarely useful but
 *   harmless — opted in via `--include-links`).
 * - `exclude`: drop links entirely (`--no-links`).
 */
export type LinkPolicy = "include" | "exclude" | "manifest-only"

/**
 * Map cliffy's `--include-links` / `--no-links` flag pair to a `LinkPolicy`.
 * Cliffy normalises `--no-links` to `noLinks: true | undefined`. The two
 * flags are mutually exclusive at the CLI surface, so resolution is
 * deterministic.
 */
export function resolveLinkPolicy(
  opts: { includeLinks?: boolean; noLinks?: boolean },
): LinkPolicy {
  if (opts.includeLinks) return "include"
  if (opts.noLinks) return "exclude"
  return "manifest-only"
}

export interface RunDownloadsOptions {
  entries: readonly AttachmentLike[]
  output: string
  scope: ManifestScope
  mkdir?: boolean
  prefixId?: boolean
  concurrency?: number
  links?: LinkPolicy
  manifest?: string
  dryRun?: boolean
}

export interface DownloadSummary {
  total: number
  binaries: number
  links: number
  skipped: number
  errors: number
  manifestPath: string
  entries: ManifestEntry[]
  /** True when the run was a `--dry-run` (no body fetches happened). */
  dryRun: boolean
}

const MAX_NAME_LEN = 200
const MAX_COLLISION_TRIES = 10_000

/**
 * Strip path separators, control chars, leading dots, and trailing
 * whitespace. Cap at 200 chars (HFS/ext4 allow 255 bytes; multi-byte unicode
 * blows past that). Empty result becomes `untitled`.
 */
export function sanitiseName(raw: string): string {
  // deno-lint-ignore no-control-regex
  const stripped = raw.replace(/[\x00-\x1f\\/]/g, "_").replace(/[\s.]+$/u, "")
  const noLeadingDots = stripped.replace(/^\.+/, "")
  const result = noLeadingDots.length > 0 ? noLeadingDots : "untitled"
  return result.length > MAX_NAME_LEN ? result.slice(0, MAX_NAME_LEN) : result
}

/**
 * Resolve a unique path inside `dir` for `name`, suffixing `-1`, `-2`, … to
 * the stem (before the last dot) on collision. `taken` is mutated so the
 * caller can run repeated lookups on the same set.
 */
export function collisionPath(
  dir: string,
  name: string,
  taken: Set<string>,
): string {
  if (!taken.has(name)) {
    taken.add(name)
    return joinPath(dir, name)
  }
  const dot = name.lastIndexOf(".")
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ""
  for (let i = 1; i < MAX_COLLISION_TRIES; i++) {
    const candidate = `${stem}-${i}${ext}`
    if (!taken.has(candidate)) {
      taken.add(candidate)
      return joinPath(dir, candidate)
    }
  }
  throw new ValidationError(
    `Cannot resolve filename collision for ${name}`,
  )
}

/**
 * Primary signal: `processed === null|undefined` → link entry. Real
 * `processed: true|false` always means a real binary upload, even when the
 * `name` looks like a URL (Nifty users sometimes upload files with URL-ish
 * names). The URL-name fallback covers schema drift where `processed`
 * becomes some unexpected non-boolean value.
 */
export function isLinkEntry(file: AttachmentLike): boolean {
  const processed = (file as unknown as Record<string, unknown>).processed
  if (processed === null || processed === undefined) return true
  if (processed === true || processed === false) return false
  const name = typeof file.name === "string" ? file.name : ""
  return /^https?:\/\//i.test(name)
}

export function assertConcurrency(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 16) {
    throw new ValidationError(`Invalid --concurrency value: ${value}`, {
      suggestion: "Use --concurrency <n> where n is between 1 and 16.",
    })
  }
  return value
}

export function normaliseSize(raw: unknown): number | null {
  if (typeof raw === "number") {
    return raw === -1 || !Number.isFinite(raw) ? null : raw
  }
  if (typeof raw === "string") {
    if (raw === "-1" || raw === "") return null
    const n = Number(raw)
    return Number.isFinite(n) && n !== -1 ? n : null
  }
  return null
}

/**
 * Build the unchanging part of a manifest entry from a file record. Caller
 * fills in `kind` and any kind-specific fields (`saved_path`, `url`, …).
 */
export function buildBaseEntry(
  file: AttachmentLike,
): Omit<ManifestEntry, "kind"> {
  const rec = file as unknown as Record<string, unknown>
  const entry: Record<string, unknown> = {
    id: file.id,
    name: file.name,
    size: normaliseSize(rec.size),
    uploader: file.uploader,
    created_at: file.created_at,
  }
  copyString(rec, entry, "task")
  copyString(rec, entry, "document")
  copyString(rec, entry, "message")
  copyString(rec, entry, "folder")
  copyArray(rec, entry, "folder_stack")
  copyArray(rec, entry, "labels")
  return entry as Omit<ManifestEntry, "kind">
}

function copyString(
  src: Record<string, unknown>,
  dst: Record<string, unknown>,
  key: string,
): void {
  const v = src[key]
  if (typeof v === "string" && v.length > 0) dst[key] = v
}

function copyArray(
  src: Record<string, unknown>,
  dst: Record<string, unknown>,
  key: string,
): void {
  const v = src[key]
  if (Array.isArray(v) && v.length > 0) dst[key] = v.slice()
}

async function runPool<T, R>(
  items: readonly T[],
  n: number,
  worker: (t: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const consume = async () => {
    while (true) {
      const i = next++
      if (i >= items.length) return
      out[i] = await worker(items[i])
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, consume),
  )
  return out
}

async function ensureDir(path: string, mkdir: boolean): Promise<void> {
  try {
    const stat = await Deno.stat(path)
    if (!stat.isDirectory) {
      throw new ValidationError(`Output path is not a directory: ${path}`)
    }
    return
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) throw err
  }
  if (!mkdir) {
    throw new ValidationError(
      `Output directory does not exist: ${path}`,
      { suggestion: "Create it first or pass --mkdir." },
    )
  }
  await Deno.mkdir(path, { recursive: true })
}

/**
 * Stream a pre-signed download URL to disk. Deliberately omits the bearer
 * `Authorization` header — the URL hash is the capability token and adding a
 * bearer either gets ignored or treated as an anonymous-bypass credential.
 */
export async function streamFile(
  url: string,
  savedPath: string,
): Promise<{ contentType: string }> {
  const res = await fetch(url, { headers: { "User-Agent": userAgent } })
  if (!res.ok || !res.body) {
    throw new ApiResponseError(
      res.status,
      res.statusText,
      "",
      {
        message: `Failed to download attachment: HTTP ${res.status}${
          res.statusText ? " " + res.statusText : ""
        }`,
      },
    )
  }
  const contentType = res.headers.get("content-type") ?? ""
  using file = await Deno.open(savedPath, {
    write: true,
    create: true,
    truncate: true,
  })
  await res.body.pipeTo(file.writable)
  return { contentType }
}

export async function writeManifest(
  path: string,
  manifest: Manifest,
): Promise<void> {
  await Deno.writeTextFile(path, JSON.stringify(manifest, null, 2) + "\n")
}

interface PlannedDownload {
  file: AttachmentLike
  entry: ManifestEntry
  savedPath: string
  isLink: boolean
}

/**
 * Orchestrate a download run: classify each entry (binary vs link), allocate
 * non-colliding paths, stream binaries (and link bodies if `--include-links`),
 * then always write the manifest. Errors on individual files are captured
 * into per-entry `kind: "error"` records so a partial run still produces a
 * resumable manifest.
 */
export async function runDownloads(
  opts: RunDownloadsOptions,
): Promise<DownloadSummary> {
  const links: LinkPolicy = opts.links ?? "manifest-only"
  const concurrency = assertConcurrency(opts.concurrency ?? 4)
  const dryRun = opts.dryRun ?? false
  const prefixId = opts.prefixId ?? false
  const mkdir = opts.mkdir ?? false

  await ensureDir(opts.output, mkdir)

  const taken = new Set<string>()
  const entries: ManifestEntry[] = []
  const planned: PlannedDownload[] = []

  for (const file of opts.entries) {
    const fileIsLink = isLinkEntry(file)
    const baseEntry = buildBaseEntry(file)

    if (fileIsLink) {
      if (links === "exclude") continue
      if (links === "manifest-only") {
        entries.push({ ...baseEntry, kind: "link", url: file.name })
        continue
      }
      // include - save the cached HTML body. Always prefix the id because the
      // raw "name" is a URL and won't survive on disk.
      const sanitised = sanitiseName(`${file.name}.html`)
      const filename = `${file.id}--${sanitised}`
      const savedPath = collisionPath(opts.output, filename, taken)
      const entry: ManifestEntry = {
        ...baseEntry,
        kind: "link",
        url: file.name,
        saved_path: relativeName(opts.output, savedPath),
      }
      entries.push(entry)
      planned.push({ file, entry, savedPath, isLink: true })
    } else {
      const sanitised = sanitiseName(file.name)
      const filename = prefixId ? `${file.id}--${sanitised}` : sanitised
      const savedPath = collisionPath(opts.output, filename, taken)
      const entry: ManifestEntry = {
        ...baseEntry,
        kind: "binary",
        saved_path: relativeName(opts.output, savedPath),
      }
      entries.push(entry)
      planned.push({ file, entry, savedPath, isLink: false })
    }
  }

  const manifestPath = opts.manifest ?? joinPath(opts.output, "manifest.json")

  try {
    if (!dryRun) {
      await runPool(planned, concurrency, async (t) => {
        const expectedSize = normaliseSize(
          (t.file as unknown as Record<string, unknown>).size,
        )
        if (!t.isLink && await existingMatches(t.savedPath, expectedSize)) {
          t.entry.kind = "skipped"
          return
        }
        try {
          const { contentType } = await streamFile(t.file.download, t.savedPath)
          if (contentType) t.entry.content_type = contentType
        } catch (err) {
          t.entry.kind = "error"
          delete t.entry.saved_path
          delete t.entry.content_type
          const msg = err instanceof Error ? err.message : String(err)
          t.entry.error = msg.replace(/\s+/g, " ").slice(0, 240)
          console.error(`✗ ${t.file.name}: ${msg}`)
        }
      })
    }
  } finally {
    await writeManifest(manifestPath, {
      generated_at: new Date().toISOString(),
      scope: opts.scope,
      entries,
    })
  }

  return {
    total: entries.length,
    binaries: entries.filter((e) => e.kind === "binary").length,
    links: entries.filter((e) => e.kind === "link").length,
    skipped: entries.filter((e) => e.kind === "skipped").length,
    errors: entries.filter((e) => e.kind === "error").length,
    manifestPath,
    entries,
    dryRun,
  }
}

async function existingMatches(
  path: string,
  expected: number | null,
): Promise<boolean> {
  if (expected == null) return false
  try {
    const stat = await Deno.stat(path)
    return stat.isFile && stat.size === expected
  } catch {
    return false
  }
}

function joinPath(dir: string, name: string): string {
  if (dir.endsWith("/")) return `${dir}${name}`
  return `${dir}/${name}`
}

function relativeName(dir: string, abs: string): string {
  const trimmed = dir.endsWith("/") ? dir.slice(0, -1) : dir
  const prefix = `${trimmed}/`
  return abs.startsWith(prefix) ? abs.slice(prefix.length) : abs
}

/**
 * Render a download summary to stdout. `--json` mode dumps a structured blob
 * keyed by manifest path + the manifest entries; default mode prints a
 * one-line tally followed by an aligned table.
 */
export function reportSummary(summary: DownloadSummary, json: boolean): void {
  if (json) {
    printJson({
      manifest_path: summary.manifestPath,
      total: summary.total,
      binaries: summary.binaries,
      links: summary.links,
      skipped: summary.skipped,
      errors: summary.errors,
      entries: summary.entries,
    })
    return
  }
  const verb = summary.dryRun ? "Would write" : "Wrote"
  const recordVerb = summary.dryRun ? "would record" : "recorded"
  console.log(
    `${verb} ${summary.binaries} binary file${
      summary.binaries === 1 ? "" : "s"
    }, ${recordVerb} ${summary.links} link${summary.links === 1 ? "" : "s"}, ` +
      `skipped ${summary.skipped}, errors ${summary.errors}. ` +
      `Manifest: ${summary.manifestPath}`,
  )
  if (summary.entries.length === 0) return
  printTable<ManifestEntry>(summary.entries, [
    { header: "KIND", get: (e) => e.kind },
    { header: "NAME", get: (e) => e.name },
    { header: "SIZE", get: (e) => e.size ?? "-" },
    { header: "SAVED_PATH", get: (e) => e.saved_path ?? "-" },
  ])
}
