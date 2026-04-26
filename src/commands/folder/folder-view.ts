import { Command } from "@cliffy/command"
import { folderApiControllerGetFolderbyId } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printViewKv, type ViewField } from "../../utils/format.ts"

const VIEW_FIELDS: readonly ViewField[] = [
  { label: "ID", path: "id" },
  { label: "Name", path: "name" },
  { label: "Project", path: "project_id" },
  { label: "Folder stack", path: "folder_stack" },
  { label: "Content", path: "content" },
  { label: "Created at", path: "created_at" },
  { label: "Created by", path: "created_by" },
]

export const folderViewCommand = new Command()
  .name("view")
  .description("Show details for a folder")
  .arguments("<id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, id) => {
    try {
      const folder = await unwrapSdk(
        folderApiControllerGetFolderbyId({ path: { folderId: id } }),
      )
      if (options.json) {
        printJson(folder)
        return
      }
      printViewKv(folder, VIEW_FIELDS)
    } catch (error) {
      handleError(error, "Failed to load folder")
    }
  })
