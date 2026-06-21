import { Command } from "@cliffy/command"
import { dim } from "@std/fmt/colors"
import {
  taskApiControllerGetTask,
  taskApiControllerGetTasks,
} from "../../__codegen__/sdk.gen.ts"
import type { TaskResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printViewKv, type ViewField } from "../../utils/format.ts"
import {
  MemberCache,
  prefetchMentions,
  resolveMentions,
} from "../../utils/mentions.ts"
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

function pick(obj: unknown, key: string): unknown {
  if (obj == null || typeof obj !== "object") return undefined
  return (obj as Record<string, unknown>)[key]
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  return value.slice(0, max - 1) + "…"
}

async function fetchProjectTasksWithSubtasks(
  projectId: string,
): Promise<TaskResponse[]> {
  return await fetchAllItems<TaskResponse>(async (offset, limit) => {
    const raw = await unwrapSdk(
      taskApiControllerGetTasks({
        query: {
          project_id: projectId,
          include_subtasks: "true",
          offset: String(offset),
          limit: String(limit),
        },
      }),
    )
    const data = raw as
      & { items?: TaskResponse[]; tasks?: TaskResponse[] }
      & { hasMore: boolean }
    return {
      items: data.items ?? data.tasks ?? [],
      hasMore: data.hasMore,
    }
  })
}

export async function runTaskView(
  taskId: string,
  options: { json?: boolean },
): Promise<void> {
  const task = await unwrapSdk(
    taskApiControllerGetTask({ path: { task_id: taskId } }),
  )
  const taskRec = task as Record<string, unknown>
  const parentId = typeof taskRec.task === "string" && taskRec.task !== ""
    ? taskRec.task
    : undefined
  const totalSubtasks = typeof taskRec.total_subtasks === "number"
    ? taskRec.total_subtasks
    : 0
  const projectId = typeof taskRec.project === "string"
    ? taskRec.project
    : undefined
  const taskOwnId = typeof taskRec.id === "string" ? taskRec.id : undefined

  const [parent, subtasks] = await Promise.all([
    parentId
      ? unwrapSdk(taskApiControllerGetTask({ path: { task_id: parentId } }))
      : Promise.resolve(undefined),
    totalSubtasks > 0 && projectId && taskOwnId
      ? fetchProjectTasksWithSubtasks(projectId)
        .then((all) => all.filter((c) => pick(c, "task") === taskOwnId))
      : Promise.resolve<TaskResponse[]>([]),
  ])

  if (totalSubtasks > 0 && subtasks.length === 0) {
    console.error(
      `Parent reports ${totalSubtasks} subtasks but none retrievable — your account may not have read permission, or include_subtasks was rejected.`,
    )
  }

  if (options.json) {
    const out: Record<string, unknown> = { ...taskRec }
    if (parent) out.parent = parent
    if (totalSubtasks > 0) out.subtasks = subtasks
    printJson(out)
    return
  }

  const cache = new MemberCache()
  const description = taskRec.description
  const parentName = parent ? pick(parent, "name") : undefined
  await prefetchMentions(
    [
      typeof description === "string" ? description : undefined,
      typeof parentName === "string" ? parentName : undefined,
    ],
    cache,
  )

  const human: Record<string, unknown> = { ...taskRec }
  if (typeof description === "string") {
    human.description = resolveMentions(description, cache)
  }

  const fields: ViewField[] = [...VIEW_FIELDS]

  if (parent) {
    const parentNice = pick(parent, "nice_id")
    const rawName = typeof parentName === "string" ? parentName : ""
    const resolvedName = rawName ? resolveMentions(rawName, cache) : ""
    const niceStr = typeof parentNice === "string" ? parentNice : ""
    human._parent = niceStr && resolvedName
      ? `${niceStr} — ${truncate(resolvedName, 80)}`
      : niceStr || (typeof parentId === "string" ? parentId : "")
    fields.push({ label: "Parent", path: "_parent" })
  }

  if (totalSubtasks > 0) {
    if (subtasks.length === 0) {
      human._subtasks = "(none retrievable)"
    } else {
      const lines = subtasks.map((c) => {
        const niceVal = pick(c, "nice_id")
        const nameVal = pick(c, "name")
        const completed = pick(c, "completed") === true
        const niceStr = typeof niceVal === "string" ? niceVal : ""
        const nameStr = typeof nameVal === "string"
          ? truncate(resolveMentions(nameVal, cache), 80)
          : ""
        const marker = completed ? "✓" : dim("·")
        return `  ${niceStr} ${marker} ${nameStr}`
      })
      human._subtasks = "\n" + lines.join("\n")
    }
    fields.push({
      label: `Subtasks (${subtasks.length})`,
      path: "_subtasks",
    })
  }

  printViewKv(human, fields)
}

export const taskViewCommand = new Command()
  .name("view")
  .description("Show details for a task")
  .arguments("<id-or-nice-id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, idOrNiceId) => {
    try {
      const taskId = await resolveTaskId(idOrNiceId)
      await runTaskView(taskId, { json: options.json })
    } catch (error) {
      handleError(error, "Failed to load task")
    }
  })
