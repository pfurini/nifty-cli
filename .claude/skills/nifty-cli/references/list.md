# list

> Manage Nifty lists (kanban-style milestones)

In Nifty, "lists" are kanban-style buckets stored in the same underlying milestone entity. `nifty list list` returns only the kanban half of that entity — for timeline-style milestones see [`nifty milestone`](milestone.md).

> **Note:** the top-level command is `nifty list` (the noun) and its `list` subcommand is `nifty list list` (verb). That's intentional — it mirrors the way `linear team list` and `linear cycle list` look. Don't be thrown by the repetition.

## Usage

```
Usage:   nifty list

Description:

  Manage Nifty lists (kanban-style milestones)

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  list        - List kanban-style lists for a project
  view  <id>  - Show details for a list
```

## Subcommands

### list

> List kanban-style lists for a project

```
Usage:   nifty list list --project <id-or-nice-id>

Options:

  -h, --help                   - Show this help.
  --account   <slug>           - Target account (uses stored credentials)
  --project   <id-or-nice-id>  - Project ID or nice_id                     (required)
  --json                       - Output raw JSON
```

`--project` is required. Accepts the long id or the `nice_id`.

### view

> Show details for a list

```
Usage:   nifty list view <id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Long list id only.

## See also

- [`nifty milestone`](milestone.md) — timeline-style milestones (the other half of the milestone entity)
- [`nifty taskgroup`](taskgroup.md) — task groups are the **statuses** within a list, distinct from the list itself
