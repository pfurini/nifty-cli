import { Command } from "@cliffy/command"
import {
  fileApiControllerGetFiles,
  taskApiControllerGetTask,
} from "../../__codegen__/sdk.gen.ts"
import type { FileFullResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError, ValidationError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"
import { resolveTaskId } from "./task-resolve.ts"

export const taskFilesCommand = new Command()
  .name("files")
  .description("List files attached to a task")
  .arguments("<task-id-or-nice-id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, idOrNiceId) => {
    try {
      const taskId = await resolveTaskId(idOrNiceId)
      const task = await unwrapSdk(
        taskApiControllerGetTask({ path: { task_id: taskId } }),
      )
      const taskRec = task as Record<string, unknown>
      const projectId = typeof taskRec.project === "string"
        ? taskRec.project
        : typeof taskRec.project_id === "string"
        ? taskRec.project_id
        : undefined
      if (!projectId) {
        throw new ValidationError(
          "Task is missing a project reference; cannot scope file listing",
          { suggestion: "Try `nifty task view <id>` to inspect the task." },
        )
      }

      const allFiles = await fetchAllItems<FileFullResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            fileApiControllerGetFiles({
              query: {
                project_id: projectId,
                task_id: taskId,
                doc_id: "",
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
      // The API ignores the `task_id` query param and returns the
      // project-wide list — filter client-side so callers actually get the
      // task's files.
      const files = allFiles.filter((f) =>
        (f as Record<string, unknown>).task === taskId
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
      handleError(error, "Failed to list task files")
    }
  })
