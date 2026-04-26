# label

> Manage Nifty labels (tags)

Nifty labels apply to either tasks or members and are scoped to the workspace. The CLI is read-only: list and view, no create / update / delete.

## Usage

```
Usage:   nifty label

Description:

  Manage Nifty labels (tags)

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  list        - List labels (tags) for the active workspace
  view  <id>  - Show details for a label
```

## Subcommands

### list

> List labels (tags) for the active workspace

```
Usage:   nifty label list

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --type      <type>  - Filter by type: task or member
  --json              - Output raw JSON
```

`--type task` returns task labels only; `--type member` returns member labels only. Without the flag, both types are returned.

### view

> Show details for a label

```
Usage:   nifty label view <id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Accepts the long label id only — labels do not have a `nice_id`.
