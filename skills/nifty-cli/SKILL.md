---
name: nifty-cli
description: Manage Nifty PM workspaces from the command line using the nifty cli. Read-only — list, view, and export projects, tasks, docs, files, and comments across multiple Nifty accounts.
allowed-tools: Bash(nifty:*), Bash(deno:*), Bash(curl:*)
---

# Nifty CLI

A CLI for [Nifty PM](https://niftypm.com), built with Deno 2.x against Nifty's OpenAPI surface. **Read-only at this stage** — auth, projects, labels, milestones, lists, tasks, task groups, folders, files, and documents can be listed / viewed; comments and attachments can be exported. Write operations (POST / PATCH / DELETE) are not yet implemented.

## Prerequisites

The `nifty` command must be available on PATH. To check:

```bash
nifty --version
```

If not installed, run `deno task install` from a checkout of [niftypm/nifty-cli](https://github.com/niftypm/nifty-cli) — it generates the typed SDK from the OpenAPI doc and installs a `nifty` binary into `$HOME/.deno/bin`. Requires Deno 2.x and a system keyring (macOS Keychain, Linux libsecret, or Windows Credential Manager).

To run from a source checkout without installing:

```bash
deno task dev <args>
```

## Authentication model

Nifty CLI uses **OAuth 2.0** (`authorization_code` + `refresh_token`) against `https://openapi.niftypm.com`. Each user creates **their own Nifty App** (Profile → App Center → Integrate with API → Create a new App) and supplies its Client ID, Client Secret, Authorize URL, and Redirect URI to the CLI. **Nothing is embedded in the binary** — the Redirect URI must be HTTPS (loopback URIs like `http://localhost` are rejected by Nifty).

- Public metadata (`accounts[]`, `default`, per-account `client_id`, `authorize_url`, `redirect_uri`) is stored in `~/.config/nifty/credentials.toml` (or `$XDG_CONFIG_HOME`, or `%APPDATA%`).
- Sensitive values (`client_secret`, `access_token`, `refresh_token`, `expires_at`, `scopes`) live in the OS keyring under service `nifty-cli`, keyed by account slug.
- Tokens auto-refresh when within 60 seconds of expiry.

### Multi-account workflows

Nifty CLI is multi-account-aware. The active account is resolved by precedence:

1. `--account <slug>` flag (per command)
2. `NIFTY_ACCOUNT` env var
3. `account = "..."` in `./nifty.toml` or `./.nifty.toml`
4. `account = "..."` in `~/.config/nifty/nifty.toml`
5. The stored default account

Account slugs are derived as `<email>@<team-slug>` when a workspace slug is available, else `<email>`, else the user id. Run `nifty auth list` to see configured slugs.

## Identifier resolution: nice_id

Most commands accept either the long entity id **or** the short `nice_id`:

- Project: `LXP` (regex `^[A-Z0-9]{2,5}$`)
- Task: `LXP-42` (regex `^[A-Z0-9]{2,5}-\d+$`) — subtask `nice_id`s resolve too (e.g. `LXP-99`).

The CLI transparently resolves these. **Do not** roll your own ID resolution — pass the `nice_id` through.

## JSON output

Most list / view commands accept `--json` for machine-readable output. The shape mirrors the Nifty API:

- **Lists:** `{ items: [...], hasMore: false, ...sidecar }` — sidecar may include `members` (mention map) or `download` (manifest).
- **Views:** the raw object. `task view` may add additive sidecars: `parent` (raw parent record, when the task is a subtask) and `subtasks` (raw child records, when `total_subtasks > 0`).
- **Downloads:** the manifest blob.

Field names match the API verbatim. Pipe through `jq` for filtering.

## Member mentions

Comments, task descriptions, and doc bodies use a `<@id>` shortcode for member mentions (and a literal `<@everyone>`). Human output resolves these to `@<name>` automatically. **JSON output preserves the raw `<@id>` form** and adds a sibling `members` map keyed by id, so machine consumers can re-create mentions without re-running the resolver.

## Downloads

`task download`, `doc download`, and `file download` write attachments to a directory and emit a `manifest.json` describing every entry (kind: `binary | link | skipped | error`). The manifest is always written, even on partial failure, so runs are resumable. Common flags:

```
--output <dir>          Destination directory (required)
--mkdir                 Create the output directory if it does not exist
--prefix-id             Save files as <id>--<name> to avoid collisions
--concurrency <1..16>   Parallel downloads (default 4; not on `file download`)
--include-links         Save cached HTML for link attachments (off by default)
--no-links              Drop link attachments from the manifest entirely
--manifest <path>       Override the manifest path
--dry-run               Plan only — write manifest, skip body fetches
--json                  Print the manifest JSON to stdout
```

Default behavior for link attachments is "manifest-only": the link is recorded, the body is not fetched. Existing files with matching size are skipped. `task comments`, `doc comments`, and `file comments` accept `--download <dir>` to fan out and save attachments referenced by those comments.

See [downloads](references/downloads.md) for the full model.

## Available commands

```bash
nifty auth login
nifty auth logout [account]
nifty auth list
nifty auth default [account]
nifty auth whoami
nifty auth status
nifty auth token

nifty project list
nifty project view <id-or-nice-id>

nifty label list
nifty label view <id>

nifty milestone list --project <id-or-nice-id>
nifty milestone view <id>

nifty list list --project <id-or-nice-id>
nifty list view <id>

nifty task list --project <id-or-nice-id> [--include-subtasks]
nifty task view <id-or-nice-id>
nifty task subtasks <parent-id-or-nice-id>
nifty task personal
nifty task files <task-id-or-nice-id>
nifty task comments <task-id-or-nice-id>
nifty task download <task-id-or-nice-id> --output <dir>

nifty taskgroup list --project <id-or-nice-id>
nifty taskgroup view <id>

nifty folder list --project <id-or-nice-id> --folder <id>
nifty folder view <id>

nifty file view <id>
nifty file comments <file-id>
nifty file download <file-id> --output <dir>

nifty doc list --project <id-or-nice-id> --task <id-or-nice-id>
nifty doc view <id>
nifty doc personal
nifty doc files <doc-id>
nifty doc comments <doc-id>
nifty doc download <doc-id> --output <dir>

nifty completions bash | zsh | fish
```

## Reference documentation

- [auth](references/auth.md) — Manage Nifty authentication (OAuth, multi-account, refresh)
- [project](references/project.md) — List and view projects
- [label](references/label.md) — List and view workspace labels (tags)
- [milestone](references/milestone.md) — List and view project milestones (excluding kanban lists)
- [list](references/list.md) — List and view kanban-style milestones
- [task](references/task.md) — List, view, files, comments, download, personal
- [taskgroup](references/taskgroup.md) — List and view task groups (statuses)
- [folder](references/folder.md) — List folder children, view folder details
- [file](references/file.md) — View, list comments, download a single file
- [doc](references/doc.md) — List, view, files, comments, download, personal
- [completions](references/completions.md) — Generate shell completions
- [downloads](references/downloads.md) — Cross-cutting download model and manifest format
- [mentions](references/mentions.md) — How `<@id>` member mentions are resolved

## Discovering options

To see available subcommands and flags, run `--help` on any command:

```bash
nifty --help
nifty task --help
nifty task list --help
nifty task download --help
```

Each command's help output describes all available flags. Some commands have **required flags** that aren't obvious — notable cases:

- `milestone list`, `list list`, `task list`, `taskgroup list` all require `--project <id-or-nice-id>`.
- `folder list` requires both `--project` and `--folder` (the live API ignores requests without `folder_id`).
- `doc list` requires both `--project` and `--task`.
- `task download`, `doc download`, `file download` all require `--output <dir>`.

## Required environment variables

```
NIFTY_DEBUG=1                 Show full error details including stack traces
NIFTY_ACCESS_TOKEN            Bypass keyring/refresh; use this bearer token (CI escape hatch)
NIFTY_ACCOUNT                 Default account slug (overridden by --account)
NIFTY_CLIENT_ID               OAuth Client ID (used by `auth login --no-browser` in CI)
NIFTY_CLIENT_SECRET           OAuth Client Secret
NIFTY_AUTHORIZE_URL           OAuth Authorize URL
NIFTY_REDIRECT_URI            OAuth Redirect URI
```

When `NIFTY_ACCESS_TOKEN` is set, the CLI uses it as-is — **no keyring access, no refresh**. This is the recommended path for CI.

## Filtering API responses with jq

Almost every command supports `--json`. Combine with `jq` for ad-hoc queries:

```bash
# Find all tasks assigned to a specific member in a project
nifty task list --project LXP --member <member_id> --json | jq '.items[] | {id, nice_id, name}'

# List documents for a task, grouped by parent_doc
nifty doc list --project LXP --task LXP-42 --json | jq '.items | group_by(.parent_doc)'

# Pull every comment body for a task, preserving order
nifty task comments LXP-42 --json | jq '.items | reverse | .[] | .body'

# Show only link attachments from a task's manifest after a download
nifty task download LXP-42 --output ./out --mkdir --json | jq '.entries[] | select(.kind == "link")'
```

## CI usage

For non-interactive environments, prefer `NIFTY_ACCESS_TOKEN`:

```bash
export NIFTY_ACCESS_TOKEN="<bearer>"
nifty project list --json
```

If you must run a full OAuth flow in CI, set `NIFTY_CLIENT_ID`, `NIFTY_CLIENT_SECRET`, `NIFTY_AUTHORIZE_URL`, `NIFTY_REDIRECT_URI`, then `nifty auth login --no-browser --code "<code>"` (you still need to obtain the authorization code yourself by hitting the Authorize URL).

## OpenAPI surface

The CLI is generated from `docs/niftypm-openapi.json` in the source repo (`@hey-api/openapi-ts`). Function names match the spec verbatim, including known typos. Several endpoints disagree with the spec at runtime — the CLI defends with casts at the SDK boundary; you should not encounter that drift through the CLI surface itself.

For raw API access, the CLI does **not** expose a `nifty api ...` passthrough yet. If you need to hit an unsupported endpoint, use `nifty auth token` to get a bearer and call the API with `curl`:

```bash
curl -s https://openapi.niftypm.com/api/v1.0/projects \
  -H "Authorization: Bearer $(nifty auth token)" \
  | jq '.projects[] | {id, name}'
```

## Best practices

- **Prefer `nice_id` for human-readable scripts.** `nifty task view LXP-42` reads better than passing a UUID.
- **Use `--json` with `jq` for any non-trivial filtering** — the human table output is for humans.
- **For downloads, always pass `--mkdir`** if the output directory might not exist; partial runs still produce a resumable manifest.
- **In CI, set `NIFTY_ACCESS_TOKEN`** to skip the keyring + refresh path entirely.
- **When piping `task comments` / `doc comments` JSON elsewhere**, remember `<@id>` mentions stay raw — use the sibling `members` map to resolve them downstream.
