import { gray } from "@std/fmt/colors"
import { memberControllerGetMember } from "../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "./api.ts"
import { ApiResponseError } from "./errors.ts"
import { runPool } from "./pool.ts"

/**
 * Member-mention syntax in Nifty message bodies / descriptions / doc Quill ops.
 * Matches `<@id>` and `<@everyone>`. The `[A-Za-z0-9_!]+` class accepts the
 * full shortid charset observed in live data — `!` is a valid character.
 *
 * Other angle-bracket prefixes (`<~>`, `<^>`, `<??>`) exist in the wild but
 * are out of scope for this resolver — see plans/20260426124714 §"Out of
 * scope".
 */
export const MENTION_RE = /<@([A-Za-z0-9_!]+|everyone)>/g

export interface MemberRecord {
  id: string
  name: string
  email: string
  initials: string
  [key: string]: unknown
}

export interface MembersMap {
  [id: string]: { name: string; email: string; initials: string }
}

export function extractMentionIds(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(MENTION_RE)) {
    if (m[1] !== "everyone") out.push(m[1])
  }
  return out
}

/**
 * Per-CLI-invocation cache of member lookups. The bulk `/members` endpoint
 * is unreliable in practice, so we hit `/members/{id}` lazily and dedupe
 * concurrent lookups via an inflight map.
 *
 * Caching policy:
 *  - 200: store the record.
 *  - 404: store `null` (confirmed missing) so we don't re-fetch.
 *  - 5xx / network: don't store — let a later caller retry. Still warn once.
 */
export class MemberCache {
  private resolved = new Map<string, MemberRecord | null>()
  private inflight = new Map<string, Promise<MemberRecord | null>>()
  private loggedMissing = new Set<string>()

  async get(id: string): Promise<MemberRecord | null> {
    if (this.resolved.has(id)) return this.resolved.get(id) ?? null
    const existing = this.inflight.get(id)
    if (existing) return existing
    const promise = this.fetch(id)
    this.inflight.set(id, promise)
    try {
      return await promise
    } finally {
      this.inflight.delete(id)
    }
  }

  /** Sync read for renderers. `undefined` = never queried, `null` = missing. */
  getKnown(id: string): MemberRecord | null | undefined {
    if (this.resolved.has(id)) return this.resolved.get(id) ?? null
    return undefined
  }

  /** Ids that resolved to an actual record (drops the `null` entries). */
  resolvedIds(): string[] {
    const out: string[] = []
    for (const [id, value] of this.resolved) {
      if (value !== null) out.push(id)
    }
    return out
  }

  private async fetch(id: string): Promise<MemberRecord | null> {
    try {
      const data = await unwrapSdk(
        memberControllerGetMember({ path: { member_id: id } }),
      )
      const record = normaliseMember(id, data)
      this.resolved.set(id, record)
      return record
    } catch (err) {
      if (err instanceof ApiResponseError && err.status === 404) {
        this.resolved.set(id, null)
        this.warn(id)
        return null
      }
      this.warn(id)
      return null
    }
  }

  private warn(id: string): void {
    if (this.loggedMissing.has(id)) return
    this.loggedMissing.add(id)
    try {
      console.error(gray(`resolver: member id ${id} not found`))
    } catch {
      // tolerate stderr write failures
    }
  }
}

function normaliseMember(id: string, data: unknown): MemberRecord {
  const obj = (data ?? {}) as Record<string, unknown>
  const name = typeof obj.name === "string" && obj.name.length > 0
    ? obj.name
    : id
  const email = typeof obj.email === "string" ? obj.email : ""
  const initials = typeof obj.initials === "string" ? obj.initials : ""
  return { ...obj, id, name, email, initials }
}

/**
 * Collect every distinct mention id referenced across `texts`. `<@everyone>`
 * is excluded because it never round-trips to a member record.
 */
export function collectMentionIds(
  texts: readonly (string | null | undefined)[],
): Set<string> {
  const ids = new Set<string>()
  for (const t of texts) {
    if (typeof t !== "string") continue
    for (const id of extractMentionIds(t)) ids.add(id)
  }
  return ids
}

/**
 * Bulk-warm the cache before the row-rendering loop runs. Bounded
 * concurrency keeps us within polite API call rates; the default of 4
 * mirrors the download pool.
 *
 * Per the plan's "error budget": this must never break the caller. A
 * thrown promise is logged and swallowed so the downstream render still
 * shows raw mentions.
 */
export async function prefetchMentions(
  texts: readonly (string | null | undefined)[],
  cache: MemberCache,
  concurrency = 4,
): Promise<void> {
  const list = [...collectMentionIds(texts)]
  if (list.length === 0) return
  try {
    await runPool(list, concurrency, (id) => cache.get(id))
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    try {
      console.error(gray(`resolver: prefetch failed (${msg})`))
    } catch {
      // ignore
    }
  }
}

/**
 * Replace `<@id>` tokens with `@<name>` for resolved members. Unknown ids
 * stay as-is so a downstream `cmp` against the raw text reveals only the
 * intended substitutions.
 */
export function resolveMentions(text: string, cache: MemberCache): string {
  return text.replace(MENTION_RE, (raw, id) => {
    if (id === "everyone") return "@everyone"
    const member = cache.getKnown(id)
    if (!member) return raw
    return `@${member.name}`
  })
}

/**
 * JSON sidecar map keyed by mention id. Only emits ids that were both
 * referenced (`ids`) and successfully resolved. Limits the payload to the
 * three fields a migration consumer is likely to remap on.
 */
export function buildMembersMap(
  cache: MemberCache,
  ids: Iterable<string>,
): MembersMap {
  const map: MembersMap = {}
  const seen = new Set<string>()
  for (const id of ids) {
    if (seen.has(id) || id === "everyone") continue
    seen.add(id)
    const member = cache.getKnown(id)
    if (!member) continue
    map[id] = {
      name: member.name,
      email: member.email,
      initials: member.initials,
    }
  }
  return map
}
