import { Command } from "@cliffy/command"

import { fileViewCommand } from "./file-view.ts"

export const fileCommand = new Command()
  .description("Manage Nifty files")
  .action(function () {
    this.showHelp()
  })
  .command("view", fileViewCommand)
