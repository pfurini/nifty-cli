# doc

> Manage Nifty documents

Docs are rich-text documents attached to tasks. The body is stored as Quill JSON; `--body` on `view` returns the raw content for downstream parsing.

## Usage

```
Usage:   nifty doc

Description:

  Manage Nifty documents

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  list                - List documents for a task
  view      <id>      - Show details for a document
  personal            - List personal documents for the authenticated user
  files     <doc-id>  - List files attached to a document
  comments  <doc-id>  - List comments on a document
  download  <doc-id>  - Download files attached to a document to disk
```

## Subcommands

### list

> List documents for a task

```
Usage:   nifty doc list --project <id-or-nice-id> --task <id-or-nice-id>

Options:

  -h, --help                     - Show this help.
  --account     <slug>           - Target account (uses stored credentials)
  --project     <id-or-nice-id>  - Project ID or nice_id                     (required)
  --task        <id-or-nice-id>  - Task ID or nice_id                        (required)
  --folder      <id>             - Filter by folder ID
  --parent-doc  <id>             - Filter by parent document ID
  --json                         - Output raw JSON
```

Both `--project` and `--task` are required. `--folder` and `--parent-doc` further narrow the result.

### view

> Show details for a document

```
Usage:   nifty doc view <id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --body              - Include the raw document content (JSON)
  --json              - Output raw JSON
```

Without `--body`, the view shows metadata + a rendered text summary (with `<@id>` mentions resolved). With `--body`, the raw Quill ops are included so you can re-render or migrate the doc elsewhere. `--json` always implies the metadata; combine with `--body` to also include the raw content in JSON.

### personal

> List personal documents for the authenticated user

```
Usage:   nifty doc personal

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Personal docs are docs the active user owns outside any task / project.

### files

> List files attached to a document

```
Usage:   nifty doc files <doc-id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Note that `/files?doc_id=...` is **ignored by the live API** — the CLI fetches the project-wide file list and filters client-side.

### comments

> List comments on a document

```
Usage:   nifty doc comments <doc-id>

Options:

  -h, --help                - Show this help.
  --account         <slug>  - Target account (uses stored credentials)
  --include-system          - Include system activity entries
  --limit           <n>     - Max comments to fetch (1..100, default 100)
  --download        <dir>   - Save attachments from these comments to <dir>
  --mkdir                   - Create the --download directory if it does not exist
  --json                    - Output raw JSON
```

Same model as `task comments`. JSON newest-first / table oldest-first; `--download <dir>` fans out comment attachments through the download pipeline.

### download

> Download files attached to a document to disk

```
Usage:   nifty doc download <doc-id> --output <dir>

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

Downloads every file directly attached to the document. To also pull comment attachments, run `nifty doc comments <id> --download <dir>` separately. See [downloads](downloads.md) for manifest details.

## Common patterns

```bash
# Export every doc body for migration
for doc_id in $(nifty doc list --project LXP --task LXP-42 --json | jq -r '.items[].id'); do
  nifty doc view "$doc_id" --body --json > "/tmp/doc-$doc_id.json"
done

# Pull all docs for every task in a project
for task in $(nifty task list --project LXP --json | jq -r '.items[].nice_id'); do
  nifty doc list --project LXP --task "$task" --json
done | jq -s 'map(.items) | add'
```
