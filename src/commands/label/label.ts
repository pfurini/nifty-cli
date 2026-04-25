import { Command } from "@cliffy/command"

import { labelListCommand } from "./label-list.ts"
import { labelViewCommand } from "./label-view.ts"

export const labelCommand = new Command()
  .description("Manage Nifty labels (tags)")
  .action(function () {
    this.showHelp()
  })
  .command("list", labelListCommand)
  .command("view", labelViewCommand)
