import { Command } from "@cliffy/command"
import { taskApiControllerGetTasks } from "../../__codegen__/sdk.gen.ts"
import type { TaskResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError, ValidationError } from "../../utils/errors.ts"
import { printJson, printTable, type TableColumn } from "../../utils/format.ts"
import {
  MemberCache,
  prefetchMentions,
  resolveMentions,
} from "../../utils/mentions.ts"
import { resolveProjectId } from "../project/project-resolve.ts"

function parseArchivedFlag(value: string): "true" | "false" {
  const lowered = value.toLowerCase()
  if (lowered === "true") return "true"
  if (lowered === "false") return "false"
  throw new ValidationError(`Invalid --archived value: ${value}`, {
    suggestion: "Use --archived true or --archived false",
  })
}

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

export const taskListCommand = new Command()
  .name("list")
  .description("List tasks for a project")
  .option("--project <id-or-nice-id:string>", "Project ID or nice_id", {
    required: true,
  })
  .option("--taskgroup <id:string>", "Filter by task group (status) ID")
  .option("--milestone <id:string>", "Filter by milestone ID")
  .option("--member <id:string>", "Filter by assignee member ID")
  .option(
    "--archived <value:string>",
    "Filter by archived state: true or false",
  )
  .option("--include-archived", "Include archived tasks alongside active ones")
  .option(
    "--include-subtasks",
    "Include subtasks in the listing (off by default — flat parent-only list).",
  )
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      const projectId = await resolveProjectId(options.project)
      const archived = options.archived !== undefined
        ? parseArchivedFlag(options.archived)
        : undefined
      const includeArchived = options.includeArchived ? "true" : undefined
      const includeSubtasks = options.includeSubtasks ? "true" : undefined

      const tasks = await fetchAllItems<TaskResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            taskApiControllerGetTasks({
              query: {
                project_id: projectId,
                offset: String(offset),
                limit: String(limit),
                ...(options.taskgroup
                  ? { task_group_id: options.taskgroup }
                  : {}),
                ...(options.milestone
                  ? { milestone_id: options.milestone }
                  : {}),
                ...(options.member ? { member_id: options.member } : {}),
                ...(archived !== undefined ? { archived } : {}),
                ...(includeArchived
                  ? { include_archived: includeArchived }
                  : {}),
                ...(includeSubtasks
                  ? { include_subtasks: includeSubtasks }
                  : {}),
              },
            }),
          )
          // Spec says `tasks`, but `items` may also be returned. Accept either.
          const raw = data as
            & { items?: TaskResponse[]; tasks?: TaskResponse[] }
            & { hasMore: boolean }
          return {
            items: raw.items ?? raw.tasks ?? [],
            hasMore: raw.hasMore,
          }
        },
      )

      if (options.json) {
        printJson({ items: tasks, hasMore: false })
        return
      }

      if (tasks.length === 0) {
        console.log("No tasks found")
        return
      }

      const cache = new MemberCache()
      const names = tasks.map((t) => {
        const v = pick(t, "name")
        return typeof v === "string" ? v : undefined
      })
      await prefetchMentions(names, cache)

      const byId = new Map<string, TaskResponse>()
      for (const t of tasks) {
        const id = pick(t, "id")
        if (typeof id === "string") byId.set(id, t)
      }
      const parentNiceId = (t: TaskResponse): string => {
        const parent = pick(t, "task")
        if (typeof parent !== "string" || parent === "") return ""
        const found = byId.get(parent)
        if (!found) return parent
        const nice = pick(found, "nice_id")
        return typeof nice === "string" ? nice : parent
      }

      const columns: TableColumn<TaskResponse>[] = [
        { header: "NICE_ID", get: (t) => stringifyValue(pick(t, "nice_id")) },
        { header: "ID", get: (t) => stringifyValue(pick(t, "id")) },
      ]
      if (includeSubtasks) {
        columns.push({ header: "PARENT", get: (t) => parentNiceId(t) })
      }
      columns.push(
        {
          header: "NAME",
          get: (t) => {
            const raw = pick(t, "name")
            const out = stringifyValue(raw)
            return typeof raw === "string" ? resolveMentions(out, cache) : out
          },
        },
        {
          header: "STATUS",
          get: (t) => stringifyValue(pick(t, "task_group")),
        },
        {
          header: "DUE",
          get: (t) => formatDate(pick(t, "due_date")),
        },
      )

      printTable<TaskResponse>(tasks, columns)
    } catch (error) {
      handleError(error, "Failed to list tasks")
    }
  })

function formatDate(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) return "-"
  return value.slice(0, 10)
}
