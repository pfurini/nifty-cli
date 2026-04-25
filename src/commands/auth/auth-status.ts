import { Command } from "@cliffy/command"
import { getDefaultAccount } from "../../credentials.ts"
import { fetchMe, resolveAccount } from "../../utils/api.ts"
import {
  getBackendName,
  isAvailable as isKeyringAvailable,
} from "../../keyring/index.ts"
import { handleError } from "../../utils/errors.ts"

export const statusCommand = new Command()
  .name("status")
  .description("Print authentication status (account + storage backend)")
  .action(async () => {
    try {
      const slug = resolveAccount()
      const me = await fetchMe()

      console.log(`Account: ${slug}`)
      printMe(me)

      const defaultAccount = getDefaultAccount()
      if (defaultAccount) {
        console.log(`Default account: ${defaultAccount}`)
      }
      const backend = getBackendName()
      const available = await isKeyringAvailable()
      console.log(
        `Credential storage: ${backend}${available ? "" : " (unavailable)"}`,
      )
    } catch (error) {
      handleError(error, "Failed to get auth status")
    }
  })

function printMe(me: unknown): void {
  if (typeof me !== "object" || me == null) return
  const obj = me as Record<string, unknown>
  const name = pickString(obj, ["name", "full_name", "display_name"])
  const email = typeof obj.email === "string" ? obj.email : undefined
  if (name) console.log(`  Name: ${name}`)
  if (email) console.log(`  Email: ${email}`)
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
