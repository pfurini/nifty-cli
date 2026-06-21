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

  list                              - List tasks for a project
  view      <id-or-nice-id>         - Show details for a task
  subtasks  <parent-id-or-nice-id>  - List subtasks of a parent task
  personal                          - List personal tasks for the authenticated user
  files     <task-id-or-nice-id>    - List files attached to a task
  comments  <task-id-or-nice-id>    - List comments on a task
  download  <task-id-or-nice-id>    - Download files attached to a task to disk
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
  --include-subtasks                   - Include subtasks in the listing (off by default — flat parent-only list).
  --json                               - Output raw JSON
```

`--project` is required. Filters compose: `--taskgroup`, `--milestone`, `--member`, `--archived`, `--include-archived` and `--include-subtasks` can be combined.

- `--archived true` returns _only_ archived tasks.
- `--archived false` returns _only_ active tasks (the default behaviour).
- `--include-archived` returns active **and** archived together (different semantics from `--archived`).
- `--include-subtasks` adds subtask records to the listing — by default the list is parent-only (flat). When set, a `PARENT` column appears showing each subtask's parent `nice_id` (empty for parent rows). In `--json`, subtask records are interleaved into `items` and carry a `task` field (the parent's id); parent rows omit `task` and `task_group`. Filter for subtasks with `jq '.items[] | select(.task)'`.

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

Accepts the long id or `nice_id` — **including subtask `nice_id`s** (e.g. `nifty task view LXP-99` works even though `LXP-99` is a subtask). Description / activity rendering resolves `<@id>` member mentions automatically — JSON output preserves the raw form (see [mentions](mentions.md)).

`task view` always fans out across the parent/child boundary (no flag, on by default):

- **If the task is a subtask** (its `task` field is set), the view fetches the parent and adds a `Parent` line (`<parent.nice_id> — <name>`). In `--json`, the raw parent record is attached under a sibling `parent: {...}` key.
- **If the task has subtasks** (`total_subtasks > 0`), the view fetches the project's tasks once with subtasks included and adds a `Subtasks (N)` block listing each child as `LXP-N ✓|· <name>` (✓ = completed). In `--json`, the raw child records are attached under a sibling `subtasks: [...]` array.

Both sidecars are **additive** — the original `TaskResponse` keys (including `task`, `total_subtasks`, `completed_subtasks`) are untouched, so round-trip consumers stay byte-identical. No fetch happens when `total_subtasks === 0` and `task` is unset (zero overhead for the common case).

### subtasks

> List subtasks of a parent task

```
Usage:   nifty task subtasks <parent-id-or-nice-id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Lists only the direct children of a parent task. Accepts the long id or `nice_id` (e.g. `nifty task subtasks LXP-44`). Internally it fetches the project's task list with subtasks included and filters to `t.task === <parent id>` — there is no per-parent endpoint on the live API. `--json` emits `{ items, hasMore: false }` where every item has its `task` field set to the parent's id.

- Calling `subtasks` on a record that is **itself a subtask** errors — Nifty does not support nested subtasks.
- If the parent reports `total_subtasks > 0` but no children come back, a warning is printed to stderr (the `include_subtasks` flag may have been rejected or you lack read permission); exit code stays 0.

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

# List only the subtasks across a whole project
nifty task list --project LXP --include-subtasks --json | jq '[.items[] | select(.task)] | length'

# Children of one parent, with their completion state
nifty task subtasks LXP-44 --json | jq '.items[] | {nice_id, name, completed}'

# Walk a parent and its children in one call (subtasks[] sidecar)
nifty task view LXP-44 --json | jq '.subtasks[].nice_id'
```
