import { Command } from "@cliffy/command"
import { labelApiControllerGetLabels } from "../../__codegen__/sdk.gen.ts"
import type { LabelResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError, ValidationError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"

const LABEL_TYPE_MAP: Record<string, 0 | 1> = {
  task: 0,
  member: 1,
}

export const labelListCommand = new Command()
  .name("list")
  .description("List labels (tags) for the active workspace")
  .option("--type <type:string>", "Filter by type: task or member")
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      let typeQuery: 0 | 1 | undefined
      if (options.type !== undefined) {
        const mapped = LABEL_TYPE_MAP[options.type.toLowerCase()]
        if (mapped === undefined) {
          throw new ValidationError(
            `Unknown label type: ${options.type}`,
            { suggestion: "Use --type task|member" },
          )
        }
        typeQuery = mapped
      }

      const labels = await fetchAllItems<LabelResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            labelApiControllerGetLabels({
              query: {
                offset,
                limit,
                ...(typeQuery !== undefined ? { type: typeQuery } : {}),
              },
            }),
          )
          return { items: data.items, hasMore: data.hasMore ?? false }
        },
      )

      if (options.json) {
        printJson({ items: labels, hasMore: false })
        return
      }

      if (labels.length === 0) {
        console.log("No labels found")
        return
      }

      printTable<LabelResponse>(labels, [
        { header: "ID", get: (l) => l.id },
        { header: "NAME", get: (l) => l.name },
        { header: "TYPE", get: (l) => l.type },
        { header: "COLOR", get: (l) => l.color },
      ])
    } catch (error) {
      handleError(error, "Failed to list labels")
    }
  })
