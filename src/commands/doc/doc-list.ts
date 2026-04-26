import { Command } from "@cliffy/command"
import { documentsApiControllerGetDocuments } from "../../__codegen__/sdk.gen.ts"
import type { DocumentResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"
import {
  MemberCache,
  prefetchMentions,
  resolveMentions,
} from "../../utils/mentions.ts"
import { resolveProjectId } from "../project/project-resolve.ts"
import { resolveTaskId } from "../task/task-resolve.ts"

export const docListCommand = new Command()
  .name("list")
  .description("List documents for a task")
  .option("--project <id-or-nice-id:string>", "Project ID or nice_id", {
    required: true,
  })
  .option("--task <id-or-nice-id:string>", "Task ID or nice_id", {
    required: true,
  })
  .option("--folder <id:string>", "Filter by folder ID")
  .option("--parent-doc <id:string>", "Filter by parent document ID")
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      const projectId = await resolveProjectId(options.project)
      const taskId = await resolveTaskId(options.task, { projectId })

      const docs = await fetchAllItems<DocumentResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            documentsApiControllerGetDocuments({
              query: {
                project_id: projectId,
                task_id: taskId,
                offset: String(offset),
                limit: String(limit),
                ...(options.folder ? { folder_id: options.folder } : {}),
                ...(options.parentDoc
                  ? { parent_doc_id: options.parentDoc }
                  : {}),
              },
            }),
          )
          return {
            items: data.items ?? [],
            hasMore: data.hasMore ?? false,
          }
        },
      )

      if (options.json) {
        printJson({ items: docs, hasMore: false })
        return
      }

      if (docs.length === 0) {
        console.log("No documents found")
        return
      }

      const cache = new MemberCache()
      await prefetchMentions(docs.map((d) => d.name), cache)

      printTable<DocumentResponse>(docs, [
        { header: "ID", get: (d) => d.id },
        { header: "NAME", get: (d) => resolveMentions(d.name, cache) },
        { header: "AUTHOR", get: (d) => d.author },
        { header: "ARCHIVED", get: (d) => d.archived ? "yes" : "no" },
      ])
    } catch (error) {
      handleError(error, "Failed to list documents")
    }
  })
