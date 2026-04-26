import { Command } from "@cliffy/command"
import { handleError, ValidationError } from "../../utils/errors.ts"
import { runComments } from "../comment/comment-shared.ts"

export const fileCommentsCommand = new Command()
  .name("comments")
  .description("List comments on a file")
  .arguments("<file-id:string>")
  .option("--include-system", "Include system activity entries")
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
  .action(async (options, fileId) => {
    try {
      assertLimit(options.limit)
      await runComments({
        scope: "file",
        resolvedId: fileId,
        includeSystem: Boolean(options.includeSystem),
        limit: options.limit,
        json: Boolean(options.json),
        download: options.download
          ? { dir: options.download, mkdir: Boolean(options.mkdir) }
          : undefined,
      })
    } catch (error) {
      handleError(error, "Failed to list file comments")
    }
  })

function assertLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new ValidationError(`Invalid --limit value: ${limit}`, {
      suggestion: "Use --limit <n> where n is between 1 and 100.",
    })
  }
}
