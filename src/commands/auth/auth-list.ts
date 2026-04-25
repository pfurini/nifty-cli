import { Command } from "@cliffy/command"
import { unicodeWidth } from "@std/cli"
import { getAccounts, getDefaultAccount } from "../../credentials.ts"
import { padDisplay } from "../../utils/display.ts"
import { ApiResponseError, handleError } from "../../utils/errors.ts"
import { fetchMe, getResolvedAccessToken } from "../../utils/api.ts"

interface AccountInfo {
  slug: string
  isDefault: boolean
  userName?: string
  email?: string
  error?: string
}

async function fetchAccountInfo(slug: string): Promise<AccountInfo> {
  const isDefault = getDefaultAccount() === slug
  try {
    const token = await getResolvedAccessToken(slug)
    const me = await fetchMe({ accessToken: token })
    if (typeof me !== "object" || me == null) {
      return { slug, isDefault, error: "invalid response" }
    }
    const obj = me as Record<string, unknown>
    return {
      slug,
      isDefault,
      userName: typeof obj.name === "string"
        ? obj.name
        : typeof obj.full_name === "string"
        ? obj.full_name as string
        : undefined,
      email: typeof obj.email === "string" ? obj.email : undefined,
    }
  } catch (error) {
    let errorMsg = "unknown error"
    if (error instanceof ApiResponseError) {
      if (error.status === 401 || error.status === 403) {
        errorMsg = "invalid credentials"
      } else {
        errorMsg = error.userMessage
      }
    } else if (error instanceof Error) {
      errorMsg = error.message
    }
    return { slug, isDefault, error: errorMsg }
  }
}

export const listCommand = new Command()
  .name("list")
  .description("List configured accounts")
  .action(async () => {
    try {
      const accounts = getAccounts()

      if (accounts.length === 0) {
        console.log("No accounts configured")
        console.log("Run `nifty auth login` to add an account")
        return
      }

      const infos = await Promise.all(accounts.map(fetchAccountInfo))

      const accountWidth = Math.max(
        7, // "ACCOUNT" header
        ...infos.map((i) => unicodeWidth(i.slug)),
      )
      const userWidth = Math.max(
        4, // "USER" header
        ...infos.map((i) => unicodeWidth(i.userName ?? i.error ?? "")),
      )

      const header = `  ${padDisplay("ACCOUNT", accountWidth)} ${
        padDisplay("USER", userWidth)
      } EMAIL`
      console.log(`%c${header}`, "text-decoration: underline")

      for (const info of infos) {
        const prefix = info.isDefault ? "* " : "  "
        const slug = padDisplay(info.slug, accountWidth)
        if (info.error) {
          const user = padDisplay(info.error, userWidth)
          console.log(`${prefix}${slug} %c${user}%c`, "color: red", "")
        } else {
          const user = padDisplay(info.userName ?? "", userWidth)
          const email = info.email ?? ""
          console.log(`${prefix}${slug} ${user} ${email}`)
        }
      }
    } catch (error) {
      handleError(error, "Failed to list accounts")
    }
  })
