import { Command } from "@cliffy/command"
import { fileApiControllerGetFile } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import {
  type AttachmentLike,
  reportSummary,
  resolveLinkPolicy,
  runDownloads,
} from "../download/download-shared.ts"

export const fileDownloadCommand = new Command()
  .name("download")
  .description("Download a single file to disk")
  .arguments("<file-id:string>")
  .option("--output <dir:string>", "Destination directory (required)", {
    required: true,
  })
  .option("--mkdir", "Create the output directory if it does not exist")
  .option("--prefix-id", "Save file as <id>--<name>")
  .option("--include-links", "Save cached HTML if the file is a link entry")
  .option("--no-links", "Skip the file entirely if it is a link entry")
  .option("--manifest <path:string>", "Override manifest path")
  .option("--dry-run", "Plan only — write manifest, skip body fetch")
  .option("--json", "Print the manifest JSON to stdout")
  .action(async (options, fileId) => {
    try {
      const file = await unwrapSdk(
        fileApiControllerGetFile({ path: { file_id: fileId } }),
      )

      const summary = await runDownloads({
        entries: [file as unknown as AttachmentLike],
        output: options.output,
        scope: { kind: "file", id: fileId },
        mkdir: Boolean(options.mkdir),
        prefixId: Boolean(options.prefixId),
        concurrency: 1,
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
      handleError(error, "Failed to download file")
    }
  })
