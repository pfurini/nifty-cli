import { Command } from "@cliffy/command"
import { labelApiControllerGetLabel } from "../../__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../utils/api.ts"
import { handleError } from "../../utils/errors.ts"
import { printJson, printViewKv, type ViewField } from "../../utils/format.ts"

const VIEW_FIELDS: readonly ViewField[] = [
  { label: "ID", path: "id" },
  { label: "Name", path: "name" },
  { label: "Type", path: "type" },
  { label: "Color", path: "color" },
  { label: "Default", path: "default" },
  { label: "Team", path: "team" },
  { label: "Created by", path: "created_by" },
]

export const labelViewCommand = new Command()
  .name("view")
  .description("Show details for a label")
  .arguments("<id:string>")
  .option("--json", "Output raw JSON")
  .action(async (options, id) => {
    try {
      const label = await unwrapSdk(
        labelApiControllerGetLabel({ path: { label_id: id } }),
      )
      if (options.json) {
        printJson(label)
        return
      }
      printViewKv(label, VIEW_FIELDS)
    } catch (error) {
      handleError(error, "Failed to load label")
    }
  })
