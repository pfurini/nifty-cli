import { projectApiControllerGetProejcts } from "../../__codegen__/sdk.gen.ts"
import type { ProjectResponse } from "../../__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../utils/api.ts"
import { NotFoundError } from "../../utils/errors.ts"

const NICE_ID_RE = /^[A-Z0-9]{2,5}$/

export function looksLikeNiceId(input: string): boolean {
  return NICE_ID_RE.test(input)
}

/**
 * Resolve a user-supplied identifier to a full project id. Inputs matching
 * the nice-id shape (`[A-Z0-9]{2,5}`) are looked up against the projects
 * list; any other input is returned unchanged so the downstream call can
 * surface a precise 404 if the id is bogus.
 */
export async function resolveProjectId(
  input: string,
  account?: string,
): Promise<string> {
  if (!looksLikeNiceId(input)) return input
  const projects = await fetchAllItems<ProjectResponse>(
    async (offset, limit) => {
      const data = await unwrapSdk(
        projectApiControllerGetProejcts({
          query: { offset: String(offset), limit: String(limit) },
        }),
      )
      // Spec says `items`, but the live API returns `projects`. Accept either.
      const raw = data as
        & { items?: ProjectResponse[]; projects?: ProjectResponse[] }
        & { hasMore: boolean }
      return {
        items: raw.items ?? raw.projects ?? [],
        hasMore: raw.hasMore,
      }
    },
  )
  const upper = input.toUpperCase()
  const match = projects.find((p) =>
    typeof p.nice_id === "string" && p.nice_id.toUpperCase() === upper
  )
  if (!match) {
    throw new NotFoundError("project", input, {
      suggestion: account
        ? `Run \`nifty --account ${account} project list\` to see available projects.`
        : "Run `nifty project list` to see available projects.",
    })
  }
  return match.id
}
