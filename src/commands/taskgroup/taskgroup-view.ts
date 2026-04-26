import { Command } from "@cliffy/command"
import { taskgroupApiControllerGetTaskGroup } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printViewKv, type ViewField } from "../../utils/format.ts"

const VIEW_FIELDS: readonly ViewField[] = [
  { label: "ID", path: "id" },
  { label: "Name", path: "name" },
  { label: "Order", path: "order" },
  { label: "Project", path: "project" },
  { label: "Color", path: "color" },
  { label: "Assignees", path: "assignees" },
  { label: "Hidden", path: "hidden" },
  { label: "Rollup", path: "rollup" },
]

export const taskgroupViewCommand = new Command()
  .name("view")
  .description("Show details for a task group")
  .arguments("<id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, id) => {
    try {
      const taskgroup = await unwrapSdk(
        taskgroupApiControllerGetTaskGroup({ path: { taskgroup_id: id } }),
      )
      if (options.json) {
        printJson(taskgroup)
        return
      }
      printViewKv(taskgroup, VIEW_FIELDS)
    } catch (error) {
      handleError(error, "Failed to load task group")
    }
  })
