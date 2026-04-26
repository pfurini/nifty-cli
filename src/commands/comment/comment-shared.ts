import { messagesApiControllerGetMessages } from "../../__codegen__/sdk.gen.ts"
import type {
  FileChildResponse,
  MessageResponse,
} from "../../__codegen__/types.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { printJson, printTable, type TableColumn } from "../../utils/format.ts"
import {
  buildMembersMap,
  collectMentionIds,
  MemberCache,
  prefetchMentions,
  resolveMentions,
} from "../../utils/mentions.ts"
import {
  type AttachmentLike,
  type DownloadSummary,
  reportSummary,
  runDownloads,
} from "../download/download-shared.ts"

const TEXT_PREVIEW_MAX = 80

/**
 * A "system" message is an automated entry the API emits for activity events
 * such as `createTask`, `moveTask`, `assignTask`. Real user comments have
 * `subtype: null` (or empty string).
 */
export function isSystemMessage(message: MessageResponse): boolean {
  const subtype = (message as Record<string, unknown>).subtype
  return typeof subtype === "string" && subtype.length > 0
}

export function filterComments(
  messages: readonly MessageResponse[],
  includeSystem: boolean,
): MessageResponse[] {
  if (includeSystem) return [...messages]
  return messages.filter((m) => !isSystemMessage(m))
}

/**
 * Render a one-line preview of a comment body for the TEXT column. Collapses
 * newlines/CR to single spaces, caps at 80 chars (suffixing `…` when
 * truncated), and substitutes `(no text)` when the body is missing or empty.
 *
 * Spec marks `text` as required, but live records sometimes omit the field on
 * legacy/empty entries — accept `unknown` instead of `string`.
 */
export function previewText(value: unknown): string {
  if (typeof value !== "string") return "(no text)"
  const collapsed = value.replace(/[\r\n]+/g, " ").trim()
  if (collapsed.length === 0) return "(no text)"
  if (collapsed.length <= TEXT_PREVIEW_MAX) return collapsed
  return collapsed.slice(0, TEXT_PREVIEW_MAX) + "…"
}

/**
 * Build the comment table columns. Resolves `<@id>` mentions in the TEXT
 * column via the supplied cache (which the caller is expected to pre-warm
 * with `prefetchMentions`); pass `null` to skip resolution and render raw
 * text — useful in tests that don't exercise the resolver.
 */
export function commentTableColumns(
  cache: MemberCache | null,
): readonly TableColumn<MessageResponse>[] {
  return [
    { header: "CREATED", get: (m) => formatDate(m.created_at) },
    { header: "AUTHOR", get: (m) => m.author },
    { header: "EDITED", get: (m) => (m.is_edited ? "yes" : "no") },
    { header: "REPLIES", get: (m) => m.replies },
    {
      header: "TEXT",
      get: (m) => {
        const raw = (m as Record<string, unknown>).text
        if (typeof raw !== "string" || cache === null) return previewText(raw)
        return previewText(resolveMentions(raw, cache))
      },
    },
  ]
}

/**
 * Defensive adapter for `GET /api/v1.0/messages`. The endpoint emits
 * `has_more` (snake_case) — uniquely among Nifty list endpoints — but the
 * generated TypeScript shape only declares `has_more`. Accept either spelling
 * so the shared helper keeps working if the API is normalised later.
 */
export function extractMessagesPage(data: unknown): {
  messages: MessageResponse[]
  hasMore: boolean
} {
  const obj = (data ?? {}) as {
    messages?: MessageResponse[]
    has_more?: boolean
    hasMore?: boolean
  }
  return {
    messages: obj.messages ?? [],
    hasMore: obj.has_more ?? obj.hasMore ?? false,
  }
}

export type CommentScope = "task" | "doc" | "file"

export interface CommentDownloadOptions {
  dir: string
  mkdir: boolean
}

export interface RunCommentsOptions {
  scope: CommentScope
  resolvedId: string
  includeSystem: boolean
  limit: number
  json: boolean
  download?: CommentDownloadOptions
}

/**
 * Shared orchestrator for `task|doc|file comments`. Caller is responsible for
 * resolving the input id (e.g. nice_id → full id for tasks); this helper just
 * picks the right query key, hits the messages endpoint once, applies the
 * system filter, and renders.
 *
 * `--json` preserves API order (newest-first) so jq pipelines stay
 * predictable; the human table reverses to oldest-first reading order.
 */
export async function runComments(options: RunCommentsOptions): Promise<void> {
  const queryKey: "task_id" | "doc_id" | "file_id" = options.scope === "task"
    ? "task_id"
    : options.scope === "doc"
    ? "doc_id"
    : "file_id"

  const data = await unwrapSdk(
    messagesApiControllerGetMessages({
      query: {
        [queryKey]: options.resolvedId,
        limit: String(options.limit),
      },
    }),
  )

  const { messages } = extractMessagesPage(data)
  const filtered = filterComments(messages, options.includeSystem)

  // Resolve `<@id>` mentions for both rendering and the JSON `members` sidecar.
  // Done before the download branch so JSON output (which includes the map) is
  // always populated, regardless of whether `--download` was passed.
  const cache = new MemberCache()
  const texts = filtered.map((m) => textOf(m))
  await prefetchMentions(texts, cache)
  const idsSeen = collectMentionIds(texts)

  let downloadSummary: DownloadSummary | undefined
  if (options.download) {
    downloadSummary = await downloadCommentAttachments(filtered, {
      scope: options.scope,
      resolvedId: options.resolvedId,
      output: options.download.dir,
      mkdir: options.download.mkdir,
    })
  }

  if (options.json) {
    const members = buildMembersMap(cache, idsSeen)
    if (downloadSummary) {
      printJson({
        items: filtered,
        hasMore: false,
        members,
        download: {
          manifest_path: downloadSummary.manifestPath,
          total: downloadSummary.total,
          binaries: downloadSummary.binaries,
          links: downloadSummary.links,
          skipped: downloadSummary.skipped,
          errors: downloadSummary.errors,
          entries: downloadSummary.entries,
        },
      })
    } else {
      printJson({ items: filtered, hasMore: false, members })
    }
    return
  }

  if (filtered.length === 0) {
    console.log("No comments found")
  } else {
    const ordered = filtered.slice().reverse()
    printTable<MessageResponse>(ordered, commentTableColumns(cache))
  }

  if (downloadSummary) {
    console.log()
    reportSummary(downloadSummary, false)
  }
}

function textOf(message: MessageResponse): string | undefined {
  const value = (message as Record<string, unknown>).text
  return typeof value === "string" ? value : undefined
}

interface DownloadCommentAttachmentsOptions {
  scope: CommentScope
  resolvedId: string
  output: string
  mkdir: boolean
}

/**
 * Flatten `messages.attachments[]` into a single list, attach the parent
 * `message` id so the migration script can re-link the attachments to the
 * right comment, and route through `runDownloads`.
 */
async function downloadCommentAttachments(
  messages: readonly MessageResponse[],
  opts: DownloadCommentAttachmentsOptions,
): Promise<DownloadSummary> {
  const entries: AttachmentLike[] = []
  for (const m of messages) {
    const attachments: readonly FileChildResponse[] = m.attachments ?? []
    for (const a of attachments) {
      entries.push({
        ...(a as unknown as AttachmentLike),
        message: m.id,
      })
    }
  }

  return await runDownloads({
    entries,
    output: opts.output,
    scope: { kind: "comments", id: opts.resolvedId },
    mkdir: opts.mkdir,
  })
}

function formatDate(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) return "-"
  return value.slice(0, 10)
}
