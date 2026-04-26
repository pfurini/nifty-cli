# task

> Manage Nifty tasks

Tasks are the central work unit. Most commands accept either the long task id or the short `nice_id` (e.g. `LXP-42`).

## Usage

```
Usage:   nifty task

Description:

  Manage Nifty tasks

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  list                            - List tasks for a project
  view      <id-or-nice-id>       - Show details for a task
  personal                        - List personal tasks for the authenticated user
  files     <task-id-or-nice-id>  - List files attached to a task
  comments  <task-id-or-nice-id>  - List comments on a task
  download  <task-id-or-nice-id>  - Download files attached to a task to disk
```

## Subcommands

### list

> List tasks for a project

```
Usage:   nifty task list --project <id-or-nice-id>

Options:

  -h, --help                           - Show this help.
  --account           <slug>           - Target account (uses stored credentials)
  --project           <id-or-nice-id>  - Project ID or nice_id                         (required)
  --taskgroup         <id>             - Filter by task group (status) ID
  --milestone         <id>             - Filter by milestone ID
  --member            <id>             - Filter by assignee member ID
  --archived          <value>          - Filter by archived state: true or false
  --include-archived                   - Include archived tasks alongside active ones
  --json                               - Output raw JSON
```

`--project` is required. Filters compose: `--taskgroup`, `--milestone`, `--member`, `--archived` and `--include-archived` can be combined.

- `--archived true` returns *only* archived tasks.
- `--archived false` returns *only* active tasks (the default behaviour).
- `--include-archived` returns active **and** archived together (different semantics from `--archived`).

The CLI auto-paginates internally — no `--limit` flag here.

### view

> Show details for a task

```
Usage:   nifty task view <id-or-nice-id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Accepts the long id or `nice_id`. Description / activity rendering resolves `<@id>` member mentions automatically — JSON output preserves the raw form (see [mentions](mentions.md)).

### personal

> List personal tasks for the authenticated user

```
Usage:   nifty task personal

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Personal tasks are tasks the active user owns outside any project. No `--project` flag here.

### files

> List files attached to a task

```
Usage:   nifty task files <task-id-or-nice-id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Lists every file attached directly to the task (not files attached via comments — those are visible through `task comments`). Note that `/files?task_id=...` is **ignored by the live API** — the CLI fetches the project-wide file list and filters client-side.

### comments

> List comments on a task

```
Usage:   nifty task comments <task-id-or-nice-id>

Options:

  -h, --help                - Show this help.
  --account         <slug>  - Target account (uses stored credentials)
  --include-system          - Include system activity entries (createTask, etc.)
  --limit           <n>     - Max comments to fetch (1..100, default 100)
  --download        <dir>   - Save attachments from these comments to <dir>
  --mkdir                   - Create the --download directory if it does not exist
  --json                    - Output raw JSON
```

- **`--include-system`** lets through system messages (`createTask`, `moveTask`, …). Without it, only user-authored comments are returned.
- **JSON output is newest-first** (preserves API order, predictable for `jq`). Table output is **oldest-first** (natural reading order).
- **`--download <dir>`** flattens `messages.attachments[]` and routes them through the same download pipeline as `task download` — see [downloads](downloads.md). Pair with `--mkdir` if the directory might not exist.

### download

> Download files attached to a task to disk

```
Usage:   nifty task download <task-id-or-nice-id> --output <dir>

Options:

  -h, --help               - Show this help.
  --account        <slug>  - Target account (uses stored credentials)
  --output         <dir>   - Destination directory (required)                     (required)
  --mkdir                  - Create the output directory if it does not exist
  --prefix-id              - Save files as <id>--<name> to avoid collisions
  --concurrency    <n>     - Parallel downloads (1..16, default 4)
  --include-links          - Also save cached HTML for link attachments
  --no-links               - Skip link attachments entirely (drop from manifest)
  --manifest       <path>  - Override manifest path
  --dry-run                - Plan only — write manifest, skip body fetches
  --json                   - Print the manifest JSON to stdout
```

Downloads every file directly attached to the task. To also pull files referenced from comments, use `nifty task comments <id> --download <dir>` separately. See [downloads](downloads.md) for the full link / binary / skipped / error model and manifest format.

## Common patterns

```bash
# All open tasks assigned to me in a project
nifty task list --project LXP --member <my-id> --json | jq '.items | length'

# Backup every comment on a task as JSON
nifty task comments LXP-42 --json > /tmp/LXP-42-comments.json

# Pull every attachment a task has, including from comments
nifty task download LXP-42 --output ./out/LXP-42 --mkdir --prefix-id
nifty task comments LXP-42 --download ./out/LXP-42 --mkdir

# Find tasks moved into a particular status
nifty task list --project LXP --taskgroup <status-id> --json | jq '.items[].nice_id'
```
