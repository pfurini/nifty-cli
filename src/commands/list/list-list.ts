import { Command } from "@cliffy/command"
import { milestoneApiControllerGetMilestones } from "../../__codegen__/sdk.gen.ts"
import type { MilestoneShortView } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"
import { resolveProjectId } from "../project/project-resolve.ts"

export const listListCommand = new Command()
  .name("list")
  .description("List kanban-style lists for a project")
  .option("--project <id-or-nice-id:string>", "Project ID or nice_id", {
    required: true,
  })
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      const projectId = await resolveProjectId(options.project)
      const lists = await fetchAllItems<MilestoneShortView>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            milestoneApiControllerGetMilestones({
              query: {
                project_id: projectId,
                offset: String(offset),
                limit: String(limit),
                is_list: "true",
              },
            }),
          )
          return { items: data.items, hasMore: data.hasMore }
        },
      )

      if (options.json) {
        printJson({ items: lists, hasMore: false })
        return
      }

      if (lists.length === 0) {
        console.log("No lists found")
        return
      }

      printTable<MilestoneShortView>(lists, [
        { header: "ID", get: (l) => l.id },
        { header: "NAME", get: (l) => l.name },
        { header: "TASKS", get: (l) => l.tasks?.length ?? 0 },
      ])
    } catch (error) {
      handleError(error, "Failed to list lists")
    }
  })
