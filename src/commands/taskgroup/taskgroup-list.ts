import { Command } from "@cliffy/command"
import { taskgroupApiControllerGetTaskGroups } from "../../__codegen__/sdk.gen.ts"
import type { TaskGroupResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"
import { resolveProjectId } from "../project/project-resolve.ts"

export const taskgroupListCommand = new Command()
  .name("list")
  .description("List task groups (statuses) for a project")
  .option("--project <id-or-nice-id:string>", "Project ID or nice_id", {
    required: true,
  })
  .option("--archived", "Include archived task groups")
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      const projectId = await resolveProjectId(options.project)
      const taskgroups = await fetchAllItems<TaskGroupResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            taskgroupApiControllerGetTaskGroups({
              query: {
                project_id: projectId,
                offset: String(offset),
                limit: String(limit),
                // Live API rejects requests without `archived`, although
                // the OpenAPI spec marks it optional.
                archived: Boolean(options.archived),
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
        printJson({ items: taskgroups, hasMore: false })
        return
      }

      if (taskgroups.length === 0) {
        console.log("No task groups found")
        return
      }

      printTable<TaskGroupResponse>(taskgroups, [
        { header: "ID", get: (g) => g.id },
        { header: "NAME", get: (g) => g.name },
        { header: "ORDER", get: (g) => g.order },
        { header: "COLOR", get: (g) => g.color },
      ])
    } catch (error) {
      handleError(error, "Failed to list task groups")
    }
  })
