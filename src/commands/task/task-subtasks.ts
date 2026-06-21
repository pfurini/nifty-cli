import { Command } from "@cliffy/command"
import {
  taskApiControllerGetTask,
  taskApiControllerGetTasks,
} from "../../__codegen__/sdk.gen.ts"
import type { TaskResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError, ValidationError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"
import {
  MemberCache,
  prefetchMentions,
  resolveMentions,
} from "../../utils/mentions.ts"
import { resolveTaskId } from "./task-resolve.ts"

function pick(obj: TaskResponse, key: string): unknown {
  return (obj as Record<string, unknown>)[key]
}

function stringifyValue(value: unknown): string {
  if (value == null) return "-"
  if (typeof value === "string") return value === "" ? "-" : value
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  if (Array.isArray(value)) return `${value.length}`
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>
    if (typeof obj.id === "string") return obj.id
    return "[object]"
  }
  return String(value)
}

function formatDate(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) return "-"
  return value.slice(0, 10)
}

export async function runTaskSubtasks(
  parentInput: string,
  options: { json?: boolean },
): Promise<void> {
  const parentId = await resolveTaskId(parentInput)
  const parent = await unwrapSdk(
    taskApiControllerGetTask({ path: { task_id: parentId } }),
  )
  const parentRec = parent as Record<string, unknown>
  if (typeof parentRec.task === "string" && parentRec.task !== "") {
    throw new ValidationError(
      "Cannot list subtasks of a subtask — Nifty does not support nested subtasks",
    )
  }
  const projectId = typeof parentRec.project === "string"
    ? parentRec.project
    : undefined
  if (!projectId) {
    throw new ValidationError(
      "Parent task is missing a project reference; cannot scope subtask listing",
      { suggestion: "Try `nifty task view <id>` to inspect the task." },
    )
  }
  const totalSubtasks = typeof parentRec.total_subtasks === "number"
    ? parentRec.total_subtasks
    : 0

  const tasks = await fetchAllItems<TaskResponse>(
    async (offset, limit) => {
      const data = await unwrapSdk(
        taskApiControllerGetTasks({
          query: {
            project_id: projectId,
            include_subtasks: "true",
            offset: String(offset),
            limit: String(limit),
          },
        }),
      )
      const raw = data as
        & { items?: TaskResponse[]; tasks?: TaskResponse[] }
        & { hasMore: boolean }
      return {
        items: raw.items ?? raw.tasks ?? [],
        hasMore: raw.hasMore,
      }
    },
  )

  const subs = tasks.filter((t) => pick(t, "task") === parentId)

  if (totalSubtasks > 0 && subs.length === 0) {
    console.error(
      `Parent reports ${totalSubtasks} subtasks but none retrievable — your account may not have read permission, or the include_subtasks flag was rejected.`,
    )
  }

  if (options.json) {
    printJson({ items: subs, hasMore: false })
    return
  }

  if (subs.length === 0) {
    console.log("No subtasks found")
    return
  }

  const cache = new MemberCache()
  const names = subs.map((t) => {
    const v = pick(t, "name")
    return typeof v === "string" ? v : undefined
  })
  await prefetchMentions(names, cache)

  printTable<TaskResponse>(subs, [
    { header: "NICE_ID", get: (t) => stringifyValue(pick(t, "nice_id")) },
    { header: "ID", get: (t) => stringifyValue(pick(t, "id")) },
    {
      header: "NAME",
      get: (t) => {
        const raw = pick(t, "name")
        const out = stringifyValue(raw)
        return typeof raw === "string" ? resolveMentions(out, cache) : out
      },
    },
    {
      header: "COMPLETED",
      get: (t) => stringifyValue(pick(t, "completed")),
    },
    {
      header: "DUE",
      get: (t) => formatDate(pick(t, "due_date")),
    },
  ])
}

export const taskSubtasksCommand = new Command()
  .name("subtasks")
  .description("List subtasks of a parent task")
  .arguments("<parent-id-or-nice-id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, parentInput) => {
    try {
      await runTaskSubtasks(parentInput, { json: Boolean(options.json) })
    } catch (error) {
      handleError(error, "Failed to list subtasks")
    }
  })
