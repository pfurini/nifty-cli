import { Command } from "@cliffy/command"
import { handleError } from "../../utils/errors.ts"
import { getResolvedAccessToken } from "../../utils/api.ts"

export const tokenCommand = new Command()
  .name("token")
  .description("Print the resolved access token")
  .action(async () => {
    try {
      const token = await getResolvedAccessToken()
      console.log(token)
    } catch (error) {
      handleError(error, "Failed to get access token")
    }
  })
