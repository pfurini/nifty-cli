import { Command } from "@cliffy/command"

import { taskCommentsCommand } from "./task-comments.ts"
import { taskDownloadCommand } from "./task-download.ts"
import { taskFilesCommand } from "./task-files.ts"
import { taskListCommand } from "./task-list.ts"
import { taskPersonalCommand } from "./task-personal.ts"
import { taskSubtasksCommand } from "./task-subtasks.ts"
import { taskViewCommand } from "./task-view.ts"

export const taskCommand = new Command()
  .description("Manage Nifty tasks")
  .action(function () {
    this.showHelp()
  })
  .command("list", taskListCommand)
  .command("view", taskViewCommand)
  .command("subtasks", taskSubtasksCommand)
  .command("personal", taskPersonalCommand)
  .command("files", taskFilesCommand)
  .command("comments", taskCommentsCommand)
  .command("download", taskDownloadCommand)
