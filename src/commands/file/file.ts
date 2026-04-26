import { Command } from "@cliffy/command"

import { fileCommentsCommand } from "./file-comments.ts"
import { fileDownloadCommand } from "./file-download.ts"
import { fileViewCommand } from "./file-view.ts"

export const fileCommand = new Command()
  .description("Manage Nifty files")
  .action(function () {
    this.showHelp()
  })
  .command("view", fileViewCommand)
  .command("comments", fileCommentsCommand)
  .command("download", fileDownloadCommand)
