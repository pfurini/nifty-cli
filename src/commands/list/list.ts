import { Command } from "@cliffy/command"

import { listListCommand } from "./list-list.ts"
import { listViewCommand } from "./list-view.ts"

export const listCommand = new Command()
  .description("Manage Nifty lists (kanban-style milestones)")
  .action(function () {
    this.showHelp()
  })
  .command("list", listListCommand)
  .command("view", listViewCommand)
