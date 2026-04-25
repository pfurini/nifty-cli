import { Command } from "@cliffy/command"
import { Select } from "@cliffy/prompt"
import {
  getAccounts,
  getDefaultAccount,
  hasAccount,
  setDefaultAccount,
} from "../../credentials.ts"
import { AuthError, handleError, NotFoundError } from "../../utils/errors.ts"

export const defaultCommand = new Command()
  .name("default")
  .description("Set the default account")
  .arguments("[account:string]")
  .action(async (_options, account?: string) => {
    try {
      const accounts = getAccounts()

      if (accounts.length === 0) {
        throw new AuthError("No accounts configured", {
          suggestion: "Run `nifty auth login` to add an account",
        })
      }

      if (accounts.length === 1) {
        console.log(`Only one account configured: ${accounts[0]}`)
        return
      }

      const currentDefault = getDefaultAccount()

      if (!account) {
        account = await Select.prompt({
          message: "Select default account",
          options: accounts.map((slug) => ({
            name: slug === currentDefault ? `${slug} (current)` : slug,
            value: slug,
          })),
        })
      }

      if (!hasAccount(account)) {
        throw new NotFoundError("Account", account, {
          suggestion: `Available accounts: ${accounts.join(", ")}`,
        })
      }

      if (account === currentDefault) {
        console.log(`"${account}" is already the default account`)
        return
      }

      await setDefaultAccount(account)
      console.log(`Default account set to: ${account}`)
    } catch (error) {
      handleError(error, "Failed to set default account")
    }
  })
