import { Command } from "@cliffy/command"

import { projectListCommand } from "./project-list.ts"
import { projectViewCommand } from "./project-view.ts"

export const projectCommand = new Command()
  .description("Manage Nifty projects")
  .action(function () {
    this.showHelp()
  })
  .command("list", projectListCommand)
  .command("view", projectViewCommand)
