import { Command } from "@cliffy/command"

import { docCommentsCommand } from "./doc-comments.ts"
import { docDownloadCommand } from "./doc-download.ts"
import { docFilesCommand } from "./doc-files.ts"
import { docListCommand } from "./doc-list.ts"
import { docPersonalCommand } from "./doc-personal.ts"
import { docViewCommand } from "./doc-view.ts"

export const docCommand = new Command()
  .description("Manage Nifty documents")
  .action(function () {
    this.showHelp()
  })
  .command("list", docListCommand)
  .command("view", docViewCommand)
  .command("personal", docPersonalCommand)
  .command("files", docFilesCommand)
  .command("comments", docCommentsCommand)
  .command("download", docDownloadCommand)
