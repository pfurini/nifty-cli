import { Command } from "@cliffy/command"
import { CompletionsCommand } from "@cliffy/command/completions"
import denoConfig from "../deno.json" with { type: "json" }
import { authCommand } from "./commands/auth/auth.ts"
import { docCommand } from "./commands/doc/doc.ts"
import { fileCommand } from "./commands/file/file.ts"
import { folderCommand } from "./commands/folder/folder.ts"
import { labelCommand } from "./commands/label/label.ts"
import { listCommand } from "./commands/list/list.ts"
import { milestoneCommand } from "./commands/milestone/milestone.ts"
import { projectCommand } from "./commands/project/project.ts"
import { taskCommand } from "./commands/task/task.ts"
import { taskgroupCommand } from "./commands/taskgroup/taskgroup.ts"
import { setCliAccount } from "./config.ts"
import { configureSdkClient } from "./utils/api.ts"

import "./config.ts"
import "./credentials.ts"

await new Command()
  .name("nifty")
  .version(denoConfig.version)
  .description(
    `Nifty CLI: manage Nifty PM from the command line.

Environment Variables:
  NIFTY_DEBUG=1         Show full error details including stack traces
  NIFTY_ACCESS_TOKEN    Bypass keyring/refresh and use this bearer token
  NIFTY_ACCOUNT         Default account slug (overridden by --account)`,
  )
  .globalOption(
    "--account <slug:string>",
    "Target account (uses stored credentials)",
  )
  .globalAction((options) => {
    setCliAccount(options.account)
    configureSdkClient()
  })
  .action(() => {
    console.log("Use --help to see available commands")
  })
  .command("auth", authCommand)
  .command("project", projectCommand)
  .command("label", labelCommand)
  .command("milestone", milestoneCommand)
  .command("list", listCommand)
  .command("task", taskCommand)
  .command("taskgroup", taskgroupCommand)
  .command("folder", folderCommand)
  .command("file", fileCommand)
  .command("doc", docCommand)
  .command("completions", new CompletionsCommand())
  .parse(Deno.args)
