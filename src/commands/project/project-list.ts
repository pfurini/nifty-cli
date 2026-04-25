import { Command } from "@cliffy/command"
import { projectApiControllerGetProejcts } from "../../__codegen__/sdk.gen.ts"
import type { ProjectResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { formatPercent, printJson, printTable } from "../../utils/format.ts"

export const projectListCommand = new Command()
  .name("list")
  .description("List all projects")
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      const projects = await fetchAllItems<ProjectResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            projectApiControllerGetProejcts({
              query: { offset: String(offset), limit: String(limit) },
            }),
          )
          // Spec says `items`, but the live API returns `projects`. Accept either.
          const raw = data as
            & { items?: ProjectResponse[]; projects?: ProjectResponse[] }
            & { hasMore: boolean }
          return {
            items: raw.items ?? raw.projects ?? [],
            hasMore: raw.hasMore,
          }
        },
      )

      if (options.json) {
        printJson({ items: projects, hasMore: false })
        return
      }

      if (projects.length === 0) {
        console.log("No projects found")
        return
      }

      printTable<ProjectResponse>(projects, [
        { header: "NICE_ID", get: (p) => p.nice_id },
        { header: "ID", get: (p) => p.id },
        { header: "NAME", get: (p) => p.name },
        { header: "ARCHIVED", get: (p) => p.archived ? "yes" : "no" },
        { header: "PROGRESS", get: (p) => formatPercent(p.progress) },
      ])
    } catch (error) {
      handleError(error, "Failed to list projects")
    }
  })
