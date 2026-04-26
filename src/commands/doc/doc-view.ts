import { Command } from "@cliffy/command"
import { documentsApiControllerGetDocument } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printViewKv, type ViewField } from "../../utils/format.ts"
import {
  MemberCache,
  prefetchMentions,
  resolveMentions,
} from "../../utils/mentions.ts"

const VIEW_FIELDS: readonly ViewField[] = [
  { label: "ID", path: "id" },
  { label: "Name", path: "name" },
  { label: "Author", path: "author" },
  { label: "Project", path: "project" },
  { label: "Tasks", path: "tasks" },
  { label: "Labels", path: "labels" },
  { label: "Folder", path: "folder" },
  { label: "Parent doc", path: "parent_doc_id" },
  { label: "Created at", path: "created_at" },
  { label: "Archived", path: "archived" },
  { label: "Access type", path: "access_type" },
  { label: "Type", path: "type" },
  { label: "Comments", path: "comments" },
  { label: "Members", path: "members" },
]

export async function runDocView(
  id: string,
  options: { json?: boolean; body?: boolean },
): Promise<void> {
  const doc = await unwrapSdk(
    documentsApiControllerGetDocument({ path: { document_id: id } }),
  )
  if (options.json) {
    printJson(doc)
    return
  }
  printViewKv(doc, VIEW_FIELDS)
  if (options.body) {
    const cache = new MemberCache()
    const inserts = collectInsertStrings(doc.content)
    await prefetchMentions(inserts, cache)
    const resolved = resolveContentOps(doc.content, cache)
    console.log("")
    console.log("Body:")
    console.log(JSON.stringify(resolved, null, 2))
  }
}

/**
 * Walk a Quill-style `content.ops[]` array and collect every string `insert`.
 * Embedded inserts (image, video, etc.) are not strings and are skipped.
 */
function collectInsertStrings(content: unknown): string[] {
  const ops = readOps(content)
  if (!ops) return []
  const out: string[] = []
  for (const op of ops) {
    if (
      op && typeof op === "object" &&
      typeof (op as { insert?: unknown }).insert === "string"
    ) {
      out.push((op as { insert: string }).insert)
    }
  }
  return out
}

/**
 * Substitute `<@id>` mentions inside string `insert` ops. Returns a shallow
 * copy of `content` with a freshly cloned `ops` array; the input is never
 * mutated so the JSON path keeps emitting the raw record.
 */
function resolveContentOps(content: unknown, cache: MemberCache): unknown {
  const ops = readOps(content)
  if (!ops) return content
  const newOps = ops.map((op) => {
    if (op && typeof op === "object") {
      const insert = (op as { insert?: unknown }).insert
      if (typeof insert === "string") {
        return {
          ...(op as Record<string, unknown>),
          insert: resolveMentions(insert, cache),
        }
      }
    }
    return op
  })
  return { ...(content as Record<string, unknown>), ops: newOps }
}

function readOps(content: unknown): unknown[] | null {
  if (!content || typeof content !== "object") return null
  const ops = (content as { ops?: unknown }).ops
  return Array.isArray(ops) ? ops : null
}

export const docViewCommand = new Command()
  .name("view")
  .description("Show details for a document")
  .arguments("<id:string>")
  .option("--body", "Include the raw document content (JSON)")
  .option("--json", "Output raw JSON")
  .action(async (options, id) => {
    try {
      await runDocView(id, { json: options.json, body: options.body })
    } catch (error) {
      handleError(error, "Failed to load document")
    }
  })
