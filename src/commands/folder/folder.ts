import { Command } from "@cliffy/command"

import { folderListCommand } from "./folder-list.ts"
import { folderViewCommand } from "./folder-view.ts"

export const folderCommand = new Command()
  .description("Manage Nifty folders")
  .action(function () {
    this.showHelp()
  })
  .command("list", folderListCommand)
  .command("view", folderViewCommand)
