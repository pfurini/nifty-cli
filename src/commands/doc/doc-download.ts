import { Command } from "@cliffy/command"
import {
  documentsApiControllerGetDocument,
  fileApiControllerGetFiles,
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

export const docDownloadCommand = new Command()
  .name("download")
  .description("Download files attached to a document to disk")
  .arguments("<doc-id:string>")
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
      // project-wide list — filter client-side so we only download the
      // doc's files.
      const files = allFiles.filter((f) =>
        (f as unknown as Record<string, unknown>).document === docId
      )

      const summary = await runDownloads({
        entries: files as readonly AttachmentLike[],
        output: options.output,
        scope: { kind: "doc", id: docId },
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
      handleError(error, "Failed to download document attachments")
    }
  })
