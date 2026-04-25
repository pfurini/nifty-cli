import { Command } from "@cliffy/command"
import { projectApiControllerGetProjectById } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import {
  formatPercent,
  printJson,
  printViewKv,
  type ViewField,
} from "../../utils/format.ts"
import { resolveProjectId } from "./project-resolve.ts"

const VIEW_FIELDS: readonly ViewField[] = [
  { label: "ID", path: "id" },
  { label: "Nice ID", path: "nice_id" },
  { label: "Name", path: "name" },
  { label: "Description", path: "description" },
  { label: "Owner", path: "owner" },
  { label: "Subteam", path: "subteam" },
  { label: "Access type", path: "access_type" },
  { label: "Archived", path: "archived" },
  { label: "Joined", path: "joined" },
  { label: "Members", path: "members" },
  { label: "Color", path: "color" },
  { label: "Email", path: "email" },
  { label: "Repo", path: "repo" },
]

export const projectViewCommand = new Command()
  .name("view")
  .description("Show details for a project")
  .arguments("<id-or-nice-id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, idOrNiceId) => {
    try {
      const projectId = await resolveProjectId(idOrNiceId)
      const project = await unwrapSdk(
        projectApiControllerGetProjectById({
          path: { project_id: projectId },
        }),
      )
      if (options.json) {
        printJson(project)
        return
      }
      printViewKv(project, VIEW_FIELDS)
      console.log(`Progress: ${formatPercent(project.progress)}`)
    } catch (error) {
      handleError(error, "Failed to load project")
    }
  })
