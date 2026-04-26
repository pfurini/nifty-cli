import { Command } from "@cliffy/command"
import { folderApiControllerGetChildren } from "../../__codegen__/sdk.gen.ts"
import type { FileFullResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError, ValidationError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"
import { resolveProjectId } from "../project/project-resolve.ts"

export const folderListCommand = new Command()
  .name("list")
  .description("List folder children for a project")
  .option("--project <id-or-nice-id:string>", "Project ID or nice_id", {
    required: true,
  })
  .option(
    "--folder <id:string>",
    "Folder ID (required by the live API)",
    { required: true },
  )
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      const projectId = await resolveProjectId(options.project)
      const folderId = options.folder
      if (!folderId) {
        throw new ValidationError("--folder is required", {
          suggestion: "Pass --folder <id> to scope the listing.",
        })
      }

      const items = await fetchAllItems<FileFullResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            folderApiControllerGetChildren({
              query: {
                project_id: projectId,
                folder_id: folderId,
                offset,
                limit,
              },
            }),
          )
          // Spec says `files`, but the live API returns `items`. Accept either.
          const raw = data as {
            files?: FileFullResponse[]
            items?: FileFullResponse[]
            hasMore?: boolean
          }
          return {
            items: raw.files ?? raw.items ?? [],
            hasMore: raw.hasMore ?? false,
          }
        },
      )

      if (options.json) {
        printJson({ items, hasMore: false })
        return
      }

      if (items.length === 0) {
        console.log("No folder contents found")
        return
      }

      printTable<FileFullResponse>(items, [
        { header: "ID", get: (i) => i.id },
        { header: "NAME", get: (i) => i.name },
        { header: "SIZE", get: (i) => i.size },
        { header: "FOLDER", get: (i) => i.folder },
      ])
    } catch (error) {
      handleError(error, "Failed to list folder contents")
    }
  })
