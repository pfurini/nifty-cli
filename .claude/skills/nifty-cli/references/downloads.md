# downloads

> Cross-cutting model for `task download`, `doc download`, `file download`, and the `--download <dir>` flag on `*-comments` commands.

## Manifest

Every download (or `--download`) writes a `manifest.json` into the output directory, even on partial failure. The manifest is **always written** — runs are resumable.

The manifest's `entries[]` array describes every attempted file with one of four kinds:

| kind     | meaning                                                           |
| -------- | ----------------------------------------------------------------- |
| `binary` | A real file body — fetched and saved.                             |
| `link`   | A link entry (URL bookmark in Nifty). See "Link policy" below.    |
| `skipped`| Target file already exists with matching size; left untouched.    |
| `error`  | Fetch failed; an `error` field carries the cause.                 |

Each entry includes the original Nifty file id, the URL fetched (when applicable), the saved path (when applicable), the size, and any error.

## Link policy

Nifty distinguishes binary uploads from "link" attachments (URL bookmarks). The CLI supports three modes via mutually exclusive flags:

| flag              | behaviour                                                                |
| ----------------- | ------------------------------------------------------------------------ |
| *(default)*       | **manifest-only**: link is recorded, body is not fetched.                |
| `--include-links` | Save cached HTML for the link target as if it were a binary attachment.  |
| `--no-links`      | Drop link attachments from the manifest entirely.                        |

A file is classified as a link when `processed === null | undefined` on the entry (`processed: true | false` always means binary, regardless of name).

## Concurrency

`task download` and `doc download` fetch in parallel. `--concurrency <n>` accepts `1..16` (default `4`). `file download` has no `--concurrency` (single entry).

## Filename collisions

- Default: a numeric suffix `-1`, `-2`, … is appended on collision.
- `--prefix-id`: each file is saved as `<file_id>--<sanitised_name>` to avoid collisions deterministically.
- `sanitiseName` strips `\x00-\x1f`, `\\`, `/`, leading dots, trailing whitespace, and caps at 200 chars; falls back to `untitled`.

## Skipped (resume)

If the target file already exists at the destination path with the same byte size, the entry is marked `skipped` and not re-fetched. This makes partial runs safely resumable — re-run the same command and only missing files are fetched.

## Pre-signed URL detail

The CLI deliberately omits the bearer `Authorization` header when streaming a file body — the pre-signed URL hash is the capability. Sending a bearer token either gets ignored or misinterpreted by the storage layer, so authenticated requests for the file body would fail.

## Combining commands for a complete export

To pull *everything* attached to a task — direct attachments **and** comment attachments — run two commands into the same directory:

```bash
nifty task download LXP-42 --output ./export/LXP-42 --mkdir --prefix-id
nifty task comments  LXP-42 --download ./export/LXP-42 --mkdir
```

`--prefix-id` on the first call avoids collisions if the same file id appears in both. The two manifests share a directory but are written by separate commands; merge them downstream if you need a single manifest.

## Examples

```bash
# Plan-only (dry run): see what would be downloaded without fetching
nifty task download LXP-42 --output ./out --mkdir --dry-run --json | jq '.entries[] | {kind, name, url}'

# Backup links as cached HTML alongside binaries
nifty task download LXP-42 --output ./out --mkdir --include-links

# Drop link attachments entirely
nifty task download LXP-42 --output ./out --mkdir --no-links

# Cap parallelism for a slow connection
nifty doc download <doc-id> --output ./out --mkdir --concurrency 1
```

## See also

- [task](task.md) — `nifty task download` and `nifty task comments --download`
- [doc](doc.md) — `nifty doc download` and `nifty doc comments --download`
- [file](file.md) — `nifty file download` (single-entry variant)
