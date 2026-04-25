import { Command } from "@cliffy/command"
import { milestoneApiControllerGetMilestones } from "../../__codegen__/sdk.gen.ts"
import type { MilestoneShortView } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"
import { resolveProjectId } from "../project/project-resolve.ts"

export const milestoneListCommand = new Command()
  .name("list")
  .description("List milestones for a project (excludes lists)")
  .option("--project <id-or-nice-id:string>", "Project ID or nice_id", {
    required: true,
  })
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      const projectId = await resolveProjectId(options.project)
      const milestones = await fetchAllItems<MilestoneShortView>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            milestoneApiControllerGetMilestones({
              query: {
                project_id: projectId,
                offset: String(offset),
                limit: String(limit),
                is_list: "false",
              },
            }),
          )
          return { items: data.items, hasMore: data.hasMore }
        },
      )

      if (options.json) {
        printJson({ items: milestones, hasMore: false })
        return
      }

      if (milestones.length === 0) {
        console.log("No milestones found")
        return
      }

      printTable<MilestoneShortView>(milestones, [
        { header: "ID", get: (m) => m.id },
        { header: "NAME", get: (m) => m.name },
        { header: "START", get: (m) => formatDate(m.start) },
        { header: "END", get: (m) => formatDate(m.end) },
        { header: "PROGRESS", get: (m) => formatProgress(m) },
      ])
    } catch (error) {
      handleError(error, "Failed to list milestones")
    }
  })

function formatDate(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) return "-"
  return value.slice(0, 10)
}

function formatProgress(m: MilestoneShortView): string {
  const stat = m.statistic
  if (!stat || typeof stat.total !== "number" || stat.total === 0) return "-"
  const pct = Math.round((stat.completed / stat.total) * 100)
  return `${pct}%`
}
