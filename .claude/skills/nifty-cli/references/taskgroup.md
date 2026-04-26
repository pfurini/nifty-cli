# taskgroup

> Manage Nifty task groups (statuses)

Task groups are the **statuses** within a list (e.g. "To Do", "In Progress", "Done"). They scope to a project. The CLI is read-only.

## Usage

```
Usage:   nifty taskgroup

Description:

  Manage Nifty task groups (statuses)

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  list        - List task groups (statuses) for a project
  view  <id>  - Show details for a task group
```

## Subcommands

### list

> List task groups (statuses) for a project

```
Usage:   nifty taskgroup list --project <id-or-nice-id>

Options:

  -h, --help                   - Show this help.
  --account   <slug>           - Target account (uses stored credentials)
  --project   <id-or-nice-id>  - Project ID or nice_id                     (required)
  --archived                   - Include archived task groups
  --json                       - Output raw JSON
```

`--project` is required. The live API requires the `archived` query param even for the default case — the CLI sends it for you. Pass `--archived` to include archived task groups in the result.

### view

> Show details for a task group

```
Usage:   nifty taskgroup view <id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Long task group id only.

## Common patterns

```bash
# Map task group ids to readable names for use with `nifty task list --taskgroup`
nifty taskgroup list --project LXP --json | jq '.items[] | {id, name}'
```

## See also

- [`nifty task list --taskgroup <id>`](task.md) — filter tasks by status
- [`nifty list`](list.md) — kanban-style milestones; task groups live under a list
