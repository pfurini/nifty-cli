import { Command } from "@cliffy/command"
import {
  fileApiControllerGetFiles,
  taskApiControllerGetTask,
} from "../../__codegen__/sdk.gen.ts"
import type { FileFullResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError, ValidationError } from "../../utils/errors.ts"
import {
  type AttachmentLike,
  reportSummary,
  resolveLinkPolicy,
  runDownloads,
} from "../download/download-shared.ts"
import { resolveTaskId } from "./task-resolve.ts"

export const taskDownloadCommand = new Command()
  .name("download")
  .description("Download files attached to a task to disk")
  .arguments("<task-id-or-nice-id:string>")
  .option("--output <dir:string>", "Destination directory (required)", {
    required: true,
  })
  .option("--mkdir", "Create the output directory if it does not exist")
  .option("--prefix-id", "Save files as <id>--<name> to avoid collisions")
  .option(
    "--concurrency <n:integer>",
    "Parallel downloads (1..16, default 4)",
    { default: 4 },
  )
  .option("--include-links", "Also save cached HTML for link attachments")
  .option("--no-links", "Skip link attachments entirely (drop from manifest)")
  .option("--manifest <path:string>", "Override manifest path")
  .option("--dry-run", "Plan only — write manifest, skip body fetches")
  .option("--json", "Print the manifest JSON to stdout")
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
      // project-wide list — filter client-side so we only download the
      // task's files.
      const files = allFiles.filter((f) =>
        (f as unknown as Record<string, unknown>).task === taskId
      )

      const niceId = typeof taskRec.nice_id === "string"
        ? taskRec.nice_id
        : undefined

      const summary = await runDownloads({
        entries: files as readonly AttachmentLike[],
        output: options.output,
        scope: { kind: "task", id: taskId, nice_id: niceId },
        mkdir: Boolean(options.mkdir),
        prefixId: Boolean(options.prefixId),
        concurrency: options.concurrency,
        links: resolveLinkPolicy(options),
        manifest: options.manifest,
        dryRun: Boolean(options.dryRun),
      })

      reportSummary(summary, Boolean(options.json))

      if (
        !options.dryRun && summary.binaries === 0 && summary.skipped === 0 &&
        summary.errors > 0
      ) {
        Deno.exit(1)
      }
    } catch (error) {
      handleError(error, "Failed to download task attachments")
    }
  })
