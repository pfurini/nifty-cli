import { Command } from "@cliffy/command"

import { taskgroupListCommand } from "./taskgroup-list.ts"
import { taskgroupViewCommand } from "./taskgroup-view.ts"

export const taskgroupCommand = new Command()
  .description("Manage Nifty task groups (statuses)")
  .action(function () {
    this.showHelp()
  })
  .command("list", taskgroupListCommand)
  .command("view", taskgroupViewCommand)
