import { Command } from "@cliffy/command"
import { documentsApiControllerGetPesonalDocuments } from "../../__codegen__/sdk.gen.ts"
import type { DocumentResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"
import {
  MemberCache,
  prefetchMentions,
  resolveMentions,
} from "../../utils/mentions.ts"

export const docPersonalCommand = new Command()
  .name("personal")
  .description("List personal documents for the authenticated user")
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      const docs = await fetchAllItems<DocumentResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            documentsApiControllerGetPesonalDocuments({
              query: {
                offset: String(offset),
                limit: String(limit),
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
        console.log("No personal documents found")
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
      handleError(error, "Failed to list personal documents")
    }
  })
