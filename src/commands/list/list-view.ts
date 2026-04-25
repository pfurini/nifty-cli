import { Command } from "@cliffy/command"
import { handleError } from "../../utils/errors.ts"
import { runMilestoneView } from "../milestone/milestone-view.ts"

export const listViewCommand = new Command()
  .name("view")
  .description("Show details for a list")
  .arguments("<id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, id) => {
    try {
      await runMilestoneView(id, options.json)
    } catch (error) {
      handleError(error, "Failed to load list")
    }
  })
