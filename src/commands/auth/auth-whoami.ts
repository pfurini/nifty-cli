import { Command } from "@cliffy/command"
import { fetchMe } from "../../utils/api.ts"
import { resolveAccount } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"

export const whoamiCommand = new Command()
  .name("whoami")
  .description("Print information about the authenticated user")
  .action(async () => {
    try {
      const slug = resolveAccount()
      const me = await fetchMe()
      console.log(`Account: ${slug}`)
      printMe(me)
    } catch (error) {
      handleError(error, "Failed to get user info")
    }
  })

function printMe(me: unknown): void {
  if (typeof me !== "object" || me == null) {
    console.log(`  (no user data returned)`)
    return
  }
  const obj = me as Record<string, unknown>
  const name = pickString(obj, ["name", "full_name", "display_name"])
  const email = typeof obj.email === "string" ? obj.email : undefined
  const id = obj.id != null ? String(obj.id) : undefined

  if (name) console.log(`  Name: ${name}`)
  if (email) console.log(`  Email: ${email}`)
  if (id) console.log(`  ID: ${id}`)

  const team = pickObject(obj, ["team", "workspace"])
  if (team) {
    const teamName = pickString(team, ["name", "title"])
    const teamSlug = pickString(team, ["url_slug", "slug"])
    if (teamName || teamSlug) {
      console.log(
        `  Team: ${teamName ?? teamSlug}${
          teamSlug && teamName ? ` (${teamSlug})` : ""
        }`,
      )
    }
  }
}

function pickString(
  obj: Record<string, unknown>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = obj[key]
    if (typeof value === "string" && value.length > 0) return value
  }
  return undefined
}

function pickObject(
  obj: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> | undefined {
  for (const key of keys) {
    const value = obj[key]
    if (typeof value === "object" && value != null) {
      return value as Record<string, unknown>
    }
  }
  return undefined
}
