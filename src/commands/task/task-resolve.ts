import { taskApiControllerGetTasks } from "../../__codegen__/sdk.gen.ts"
import type { TaskResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { NotFoundError } from "../../utils/errors.ts"

const NICE_ID_RE = /^[A-Z0-9]{2,5}-\d+$/

export function looksLikeTaskNiceId(input: string): boolean {
  return NICE_ID_RE.test(input)
}

/**
 * Resolve a user-supplied identifier to a full task id. Inputs matching the
 * task nice-id shape (`PROJ-123`) are looked up against the tasks list; any
 * other input is returned unchanged so the downstream call can surface a
 * precise 404 if the id is bogus.
 *
 * When `projectId` is provided the lookup is scoped to that project; otherwise
 * it scans workspace-wide.
 */
export async function resolveTaskId(
  input: string,
  options?: { projectId?: string; account?: string },
): Promise<string> {
  if (!looksLikeTaskNiceId(input)) return input
  const projectId = options?.projectId
  const tasks = await fetchAllItems<TaskResponse>(
    async (offset, limit) => {
      const data = await unwrapSdk(
        taskApiControllerGetTasks({
          query: {
            offset: String(offset),
            limit: String(limit),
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
  const upper = input.toUpperCase()
  const match = tasks.find((t) => {
    const niceId = (t as Record<string, unknown>).nice_id
    return typeof niceId === "string" && niceId.toUpperCase() === upper
  })
  if (!match) {
    throw new NotFoundError("task", input, {
      suggestion: options?.account
        ? `Run \`nifty --account ${options.account} task list --project <id>\` to see available tasks.`
        : "Run `nifty task list --project <id>` to see available tasks.",
    })
  }
  const id = (match as Record<string, unknown>).id
  if (typeof id !== "string") {
    throw new NotFoundError("task", input, {
      suggestion: "Task record is missing an id field.",
    })
  }
  return id
}
