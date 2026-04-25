import { Command } from "@cliffy/command"

import { milestoneListCommand } from "./milestone-list.ts"
import { milestoneViewCommand } from "./milestone-view.ts"

export const milestoneCommand = new Command()
  .description("Manage Nifty milestones")
  .action(function () {
    this.showHelp()
  })
  .command("list", milestoneListCommand)
  .command("view", milestoneViewCommand)
