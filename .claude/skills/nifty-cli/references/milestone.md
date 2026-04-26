# milestone

> Manage Nifty milestones

In Nifty, "milestones" and "lists" share the same underlying entity — milestones are timeline-style markers, lists are kanban-style buckets. **`nifty milestone list` excludes kanban lists** — see [`nifty list`](list.md) for those.

## Usage

```
Usage:   nifty milestone

Description:

  Manage Nifty milestones

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  list        - List milestones for a project (excludes lists)
  view  <id>  - Show details for a milestone
```

## Subcommands

### list

> List milestones for a project (excludes lists)

```
Usage:   nifty milestone list --project <id-or-nice-id>

Options:

  -h, --help                   - Show this help.
  --account   <slug>           - Target account (uses stored credentials)
  --project   <id-or-nice-id>  - Project ID or nice_id                     (required)
  --json                       - Output raw JSON
```

`--project` is required. Accepts either the long project id or the `nice_id` (e.g. `LXP`).

### view

> Show details for a milestone

```
Usage:   nifty milestone view <id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Long milestone id only.

## See also

- [`nifty list`](list.md) — kanban-style milestones (the other half of the milestone entity)
- [`nifty task list --milestone <id>`](task.md) — filter tasks by milestone
