import { Command } from "@cliffy/command"
import { fileApiControllerGetFile } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printViewKv, type ViewField } from "../../utils/format.ts"

const VIEW_FIELDS: readonly ViewField[] = [
  { label: "ID", path: "id" },
  { label: "Name", path: "name" },
  { label: "Size", path: "size" },
  { label: "URL", path: "url" },
  { label: "Download", path: "download" },
  { label: "Thumbnail", path: "thumbnail" },
  { label: "Uploader", path: "uploader" },
  { label: "Project", path: "project" },
  { label: "Task", path: "task" },
  { label: "Folder", path: "folder" },
  { label: "Folder stack", path: "folder_stack" },
  { label: "Comments", path: "comments" },
  { label: "Labels", path: "labels" },
  { label: "Created at", path: "created_at" },
  { label: "Processed", path: "processed" },
]

export const fileViewCommand = new Command()
  .name("view")
  .description("Show details for a file")
  .arguments("<id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, id) => {
    try {
      const file = await unwrapSdk(
        fileApiControllerGetFile({ path: { file_id: id } }),
      )
      if (options.json) {
        printJson(file)
        return
      }
      printViewKv(file, VIEW_FIELDS)
    } catch (error) {
      handleError(error, "Failed to load file")
    }
  })
