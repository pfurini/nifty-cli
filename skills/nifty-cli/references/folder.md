# folder

> Manage Nifty folders

Folders organize files and documents within a project. The live `/folders` endpoint requires a `folder_id` even for the project root, so the CLI exposes `--folder` as required on `list`.

## Usage

```
Usage:   nifty folder

Description:

  Manage Nifty folders

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  list        - List folder children for a project
  view  <id>  - Show details for a folder
```

## Subcommands

### list

> List folder children for a project

```
Usage:   nifty folder list --project <id-or-nice-id> --folder <id>

Options:

  -h, --help                   - Show this help.
  --account   <slug>           - Target account (uses stored credentials)
  --project   <id-or-nice-id>  - Project ID or nice_id                     (required)
  --folder    <id>             - Folder ID (required by the live API)      (required)
  --json                       - Output raw JSON
```

Both `--project` and `--folder` are required — the live API ignores requests without `folder_id`. To list the project root's children, pass the root folder's id (visible from the project view or another folder listing).

### view

> Show details for a folder

```
Usage:   nifty folder view <id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Long folder id only.
