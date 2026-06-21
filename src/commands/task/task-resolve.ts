import { taskApiControllerGetTasks } from "../../__codegen__/sdk.gen.ts"
import type { TaskResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { NotFoundError } from "../../utils/errors.ts"
import { resolveProjectId } from "../project/project-resolve.ts"

const NICE_ID_RE = /^([A-Z0-9]{2,5})-\d+$/

export function looksLikeTaskNiceId(input: string): boolean {
  return NICE_ID_RE.test(input)
}

async function listTasks(
  projectId: string | undefined,
): Promise<TaskResponse[]> {
  return await fetchAllItems<TaskResponse>(
    async (offset, limit) => {
      const data = await unwrapSdk(
        taskApiControllerGetTasks({
          query: {
            offset: String(offset),
            limit: String(limit),
            include_subtasks: "true",
            ...(projectId ? { project_id: projectId } : {}),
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
}

function findByNiceId(
  tasks: TaskResponse[],
  upper: string,
): TaskResponse | undefined {
  return tasks.find((t) => {
    const niceId = (t as Record<string, unknown>).nice_id
    return typeof niceId === "string" && niceId.toUpperCase() === upper
  })
}

/**
 * Resolve a user-supplied identifier to a full task id. Inputs matching the
 * task nice-id shape (`PROJ-123`) are looked up against the tasks list; any
 * other input is returned unchanged so the downstream call can surface a
 * precise 404 if the id is bogus.
 *
 * When `projectId` is provided the lookup is scoped to that project; otherwise
 * it scans workspace-wide. The workspace-wide endpoint does NOT honor
 * `include_subtasks` (parents only), so when a subtask nice_id misses we
 * extract the project prefix from the input and retry scoped — the
 * project-scoped list does include subtasks.
 */
export async function resolveTaskId(
  input: string,
  options?: { projectId?: string; account?: string },
): Promise<string> {
  const match = NICE_ID_RE.exec(input)
  if (!match) return input
  const upper = input.toUpperCase()
  const projectId = options?.projectId

  let tasks = await listTasks(projectId)
  let found = findByNiceId(tasks, upper)

  // Workspace-wide search misses subtasks. Fall back to a project-scoped
  // lookup using the prefix from the nice_id (e.g. "LXP" from "LXP-99").
  if (!found && !projectId) {
    const projectNice = match[1]
    try {
      const scopedProjectId = await resolveProjectId(projectNice)
      tasks = await listTasks(scopedProjectId)
      found = findByNiceId(tasks, upper)
    } catch {
      // Project prefix didn't resolve — fall through to NotFoundError below.
    }
  }

  if (!found) {
    throw new NotFoundError("task", input, {
      suggestion: options?.account
        ? `Run \`nifty --account ${options.account} task list --project <id>\` to see available tasks.`
        : "Run `nifty task list --project <id>` to see available tasks.",
    })
  }
  const id = (found as Record<string, unknown>).id
  if (typeof id !== "string") {
    throw new NotFoundError("task", input, {
      suggestion: "Task record is missing an id field.",
    })
  }
  return id
}
