import { Command } from "@cliffy/command"
import { Confirm, Select } from "@cliffy/prompt"
import {
  getAccounts,
  getDefaultAccount,
  hasAccount,
  removeAccount,
} from "../../credentials.ts"
import { AuthError, handleError, NotFoundError } from "../../utils/errors.ts"

export const logoutCommand = new Command()
  .name("logout")
  .description("Remove a Nifty account credential")
  .arguments("[account:string]")
  .option("-f, --force", "Skip confirmation prompt")
  .action(async (options, account?: string) => {
    try {
      const accounts = getAccounts()

      if (accounts.length === 0) {
        throw new AuthError("No accounts configured")
      }

      if (!account) {
        if (accounts.length === 1) {
          account = accounts[0]
        } else {
          const defaultAccount = getDefaultAccount()
          account = await Select.prompt({
            message: "Select account to remove",
            options: accounts.map((slug) => ({
              name: slug === defaultAccount ? `${slug} (default)` : slug,
              value: slug,
            })),
          })
        }
      }

      if (!hasAccount(account)) {
        throw new NotFoundError("Account", account)
      }

      if (!options.force) {
        const confirmed = await Confirm.prompt({
          message: `Remove credentials for account "${account}"?`,
          default: false,
        })

        if (!confirmed) {
          console.log("Cancelled")
          return
        }
      }

      await removeAccount(account)
      console.log(`Removed credentials for account: ${account}`)

      const remaining = getAccounts()
      if (remaining.length > 0) {
        const newDefault = getDefaultAccount()
        if (newDefault) {
          console.log(`  Default account is now: ${newDefault}`)
        }
      }
    } catch (error) {
      handleError(error, "Failed to logout")
    }
  })
