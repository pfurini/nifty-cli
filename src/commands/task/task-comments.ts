import { Command } from "@cliffy/command"
import { handleError, ValidationError } from "../../utils/errors.ts"
import { runComments } from "../comment/comment-shared.ts"
import { resolveTaskId } from "./task-resolve.ts"

export const taskCommentsCommand = new Command()
  .name("comments")
  .description("List comments on a task")
  .arguments("<task-id-or-nice-id:string>")
  .option(
    "--include-system",
    "Include system activity entries (createTask, etc.)",
  )
  .option(
    "--limit <n:integer>",
    "Max comments to fetch (1..100, default 100)",
    {
      default: 100,
    },
  )
  .option(
    "--download <dir:string>",
    "Save attachments from these comments to <dir>",
  )
  .option("--mkdir", "Create the --download directory if it does not exist")
  .option("--json", "Output raw JSON")
  .action(async (options, idOrNiceId) => {
    try {
      assertLimit(options.limit)
      const taskId = await resolveTaskId(idOrNiceId)
      await runComments({
        scope: "task",
        resolvedId: taskId,
        includeSystem: Boolean(options.includeSystem),
        limit: options.limit,
        json: Boolean(options.json),
        download: options.download
          ? { dir: options.download, mkdir: Boolean(options.mkdir) }
          : undefined,
      })
    } catch (error) {
      handleError(error, "Failed to list task comments")
    }
  })

function assertLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new ValidationError(`Invalid --limit value: ${limit}`, {
      suggestion: "Use --limit <n> where n is between 1 and 100.",
    })
  }
}
