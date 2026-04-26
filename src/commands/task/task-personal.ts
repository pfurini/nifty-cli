import { Command } from "@cliffy/command"
import { taskApiControllerGetPersonalTasks } from "../../__codegen__/sdk.gen.ts"
import type { TaskResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printTable } from "../../utils/format.ts"
import {
  MemberCache,
  prefetchMentions,
  resolveMentions,
} from "../../utils/mentions.ts"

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

export const taskPersonalCommand = new Command()
  .name("personal")
  .description("List personal tasks for the authenticated user")
  .option("--json", "Output raw JSON")
  .action(async (options) => {
    try {
      const tasks = await fetchAllItems<TaskResponse>(
        async (offset, limit) => {
          const data = await unwrapSdk(
            taskApiControllerGetPersonalTasks({
              query: {
                offset: String(offset),
                limit: String(limit),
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
        console.log("No personal tasks found")
        return
      }

      const cache = new MemberCache()
      const names = tasks.map((t) => {
        const v = pick(t, "name")
        return typeof v === "string" ? v : undefined
      })
      await prefetchMentions(names, cache)

      printTable<TaskResponse>(tasks, [
        { header: "ID", get: (t) => stringifyValue(pick(t, "id")) },
        {
          header: "NAME",
          get: (t) => {
            const raw = pick(t, "name")
            const out = stringifyValue(raw)
            return typeof raw === "string" ? resolveMentions(out, cache) : out
          },
        },
        { header: "DUE", get: (t) => formatDate(pick(t, "due_date")) },
        {
          header: "COMPLETED",
          get: (t) => stringifyValue(pick(t, "completed")),
        },
      ])
    } catch (error) {
      handleError(error, "Failed to list personal tasks")
    }
  })
