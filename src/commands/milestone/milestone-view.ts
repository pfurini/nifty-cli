import { Command } from "@cliffy/command"
import { milestoneApiControllerGetMilestone } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printViewKv, type ViewField } from "../../utils/format.ts"

const VIEW_FIELDS: readonly ViewField[] = [
  { label: "ID", path: "id" },
  { label: "Name", path: "name" },
  { label: "Description", path: "description" },
  { label: "Project", path: "project" },
  { label: "Task group", path: "task_group" },
  { label: "Start", path: "start" },
  { label: "End", path: "end" },
  { label: "Created at", path: "created_at" },
  { label: "Created by", path: "created_by" },
  { label: "Archived", path: "archived" },
  { label: "Color", path: "color" },
  { label: "Is list", path: "is_list" },
  { label: "Tasks", path: "tasks" },
  { label: "Assignees", path: "assignees" },
]

export async function runMilestoneView(
  id: string,
  json: boolean | undefined,
): Promise<void> {
  const milestone = await unwrapSdk(
    milestoneApiControllerGetMilestone({ path: { milestone_id: id } }),
  )
  if (json) {
    printJson(milestone)
    return
  }
  printViewKv(milestone, VIEW_FIELDS)
}

export const milestoneViewCommand = new Command()
  .name("view")
  .description("Show details for a milestone")
  .arguments("<id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, id) => {
    try {
      await runMilestoneView(id, options.json)
    } catch (error) {
      handleError(error, "Failed to load milestone")
    }
  })
