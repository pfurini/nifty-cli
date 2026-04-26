import { Command } from "@cliffy/command"
import {
  documentsApiControllerGetDocument,
  fileApiControllerGetFiles,
} from "../../__codegen__/sdk.gen.ts"
import type { FileFullResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError, ValidationError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"

export const docFilesCommand = new Command()
  .name("files")
  .description("List files attached to a document")
  .arguments("<doc-id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, docId) => {
    try {
      const doc = await unwrapSdk(
        documentsApiControllerGetDocument({ path: { document_id: docId } }),
      )
      const docRec = doc as Record<string, unknown>
      const projectId = typeof docRec.project === "string"
        ? docRec.project
        : typeof docRec.project_id === "string"
        ? docRec.project_id
        : undefined
      if (!projectId) {
        throw new ValidationError(
          "Document is missing a project reference; cannot scope file listing",
          { suggestion: "Try `nifty doc view <id>` to inspect the document." },
        )
      }

      const allFiles = await fetchAllItems<FileFullResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            fileApiControllerGetFiles({
              query: {
                project_id: projectId,
                task_id: "",
                doc_id: docId,
                user_id: "",
                offset: String(offset),
                limit: String(limit),
              },
            }),
          )
          return {
            items: data.files ?? [],
            hasMore: data.hasMore ?? false,
          }
        },
      )
      // The API ignores the `doc_id` query param and returns the
      // project-wide list — filter client-side so callers actually get the
      // document's files.
      const files = allFiles.filter((f) =>
        (f as Record<string, unknown>).document === docId
      )

      if (options.json) {
        printJson({ items: files, hasMore: false })
        return
      }

      if (files.length === 0) {
        console.log("No files found")
        return
      }

      printTable<FileFullResponse>(files, [
        { header: "ID", get: (f) => f.id },
        { header: "NAME", get: (f) => f.name },
        { header: "SIZE", get: (f) => f.size },
        { header: "UPLOADER", get: (f) => f.uploader },
      ])
    } catch (error) {
      handleError(error, "Failed to list document files")
    }
  })
