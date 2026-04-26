# file

> Manage Nifty files

A "file" in Nifty is any binary or link attachment. Files attach directly to tasks, docs, comments, or folders. The CLI is read-only: view, list comments on a file, download a single file.

## Usage

```
Usage:   nifty file

Description:

  Manage Nifty files

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  view      <id>       - Show details for a file
  comments  <file-id>  - List comments on a file
  download  <file-id>  - Download a single file to disk
```

There is **no `nifty file list`** — file listings happen through `nifty task files`, `nifty doc files`, or `nifty folder list`.

## Subcommands

### view

> Show details for a file

```
Usage:   nifty file view <id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Long file id only.

### comments

> List comments on a file

```
Usage:   nifty file comments <file-id>

Options:

  -h, --help                - Show this help.
  --account         <slug>  - Target account (uses stored credentials)
  --include-system          - Include system activity entries
  --limit           <n>     - Max comments to fetch (1..100, default 100)
  --download        <dir>   - Save attachments from these comments to <dir>
  --mkdir                   - Create the --download directory if it does not exist
  --json                    - Output raw JSON
```

Same model as `task comments` and `doc comments`:

- JSON output is **newest-first** (predictable `jq`); table output is **oldest-first** (reading order).
- `--include-system` lets through activity entries.
- `--download <dir>` fans out every comment attachment through the download pipeline.

### download

> Download a single file to disk

```
Usage:   nifty file download <file-id> --output <dir>

Options:

  -h, --help               - Show this help.
  --account        <slug>  - Target account (uses stored credentials)
  --output         <dir>   - Destination directory (required)                  (required)
  --mkdir                  - Create the output directory if it does not exist
  --prefix-id              - Save file as <id>--<name>
  --include-links          - Save cached HTML if the file is a link entry
  --no-links               - Skip the file entirely if it is a link entry
  --manifest       <path>  - Override manifest path
  --dry-run                - Plan only — write manifest, skip body fetch
  --json                   - Print the manifest JSON to stdout
```

Single-file variant of the download pipeline — **no `--concurrency` flag** because there's only one entry. The link policy (`--include-links` / `--no-links`) still applies. See [downloads](downloads.md) for manifest format.
