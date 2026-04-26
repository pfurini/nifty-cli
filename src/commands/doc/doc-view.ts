import { Command } from "@cliffy/command"
import { documentsApiControllerGetDocument } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printViewKv, type ViewField } from "../../utils/format.ts"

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
    console.log("")
    console.log("Body:")
    console.log(JSON.stringify(doc.content, null, 2))
  }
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
