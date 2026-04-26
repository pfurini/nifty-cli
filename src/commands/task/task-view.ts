import { Command } from "@cliffy/command"
import { taskApiControllerGetTask } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printViewKv, type ViewField } from "../../utils/format.ts"
import { resolveTaskId } from "./task-resolve.ts"

const VIEW_FIELDS: readonly ViewField[] = [
  { label: "ID", path: "id" },
  { label: "Nice ID", path: "nice_id" },
  { label: "Name", path: "name" },
  { label: "Description", path: "description" },
  { label: "Project", path: "project" },
  { label: "Task group", path: "task_group" },
  { label: "Milestone", path: "milestone" },
  { label: "Created at", path: "created_at" },
  { label: "Created by", path: "created_by" },
  { label: "Due date", path: "due_date" },
  { label: "Start date", path: "start_date" },
  { label: "Completed", path: "completed" },
  { label: "Archived", path: "archived" },
  { label: "Assignees", path: "assignees" },
  { label: "Labels", path: "labels" },
  { label: "Total subtasks", path: "total_subtasks" },
  { label: "Completed subtasks", path: "completed_subtasks" },
  { label: "Comments", path: "comments" },
]

export const taskViewCommand = new Command()
  .name("view")
  .description("Show details for a task")
  .arguments("<id-or-nice-id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, idOrNiceId) => {
    try {
      const taskId = await resolveTaskId(idOrNiceId)
      const task = await unwrapSdk(
        taskApiControllerGetTask({ path: { task_id: taskId } }),
      )
      if (options.json) {
        printJson(task)
        return
      }
      printViewKv(task, VIEW_FIELDS)
    } catch (error) {
      handleError(error, "Failed to load task")
    }
  })
