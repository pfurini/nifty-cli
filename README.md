# nifty-cli

A command-line interface for [Nifty PM](https://niftypm.com), built with Deno.

> **Status:** read-only. Auth, projects, labels, milestones, lists, tasks, task groups, folders, files, and documents are listable / viewable; comments and attachments can be exported. Write operations are not yet implemented.

## install

Requires Deno 2.x and a system keyring (macOS Keychain, Linux libsecret, or Windows Credential Manager).

```bash
deno task install
```

This generates the typed SDK from `docs/niftypm-openapi.json` and installs a global `nifty` binary into `$HOME/.deno/bin`. Make sure that directory is on your `PATH`.

To uninstall:

```bash
deno task uninstall
```

## quickstart

1. **Create a Nifty App.** In Nifty: Profile → App Center → Integrate with API → Create a new App. Configure an HTTPS Redirect URI you control (loopback URIs like `http://localhost` are rejected).
2. **Authenticate:**
   ```bash
   nifty auth login
   ```
   The CLI prompts for your App's Client ID, Client Secret, Authorize URL, and Redirect URI, opens the Authorize URL in a browser, and asks you to paste back the `?code=...` value from the redirect URL.
3. **Verify:**
   ```bash
   nifty auth whoami
   ```

See [`docs/authentication.md`](docs/authentication.md) for the full auth model, multi-account usage, refresh behavior, and CI / env-var driven login.

## global flags and environment

```
--account <slug>        Target account (overrides default; per-command)
```

| variable                | purpose                                                              |
| ----------------------- | -------------------------------------------------------------------- |
| `NIFTY_DEBUG=1`         | Show full error details including stack traces                       |
| `NIFTY_ACCESS_TOKEN`    | Bypass keyring/refresh and use this bearer token (CI escape hatch)   |
| `NIFTY_ACCOUNT`         | Default account slug (overridden by `--account`)                     |
| `NIFTY_CLIENT_ID`       | OAuth Client ID (used by `auth login --no-browser` in CI)            |
| `NIFTY_CLIENT_SECRET`   | OAuth Client Secret                                                  |
| `NIFTY_AUTHORIZE_URL`   | OAuth Authorize URL                                                  |
| `NIFTY_REDIRECT_URI`    | OAuth Redirect URI                                                   |

Account resolution precedence: `--account` flag → `NIFTY_ACCOUNT` env → `account` in `./nifty.toml` / `./.nifty.toml` → `account` in `~/.config/nifty/nifty.toml` → stored default account.

## commands

Most list / view commands accept `--json` for machine-readable output. Project arguments (`--project`) and task arguments accept either the full id or the short `nice_id` (e.g. `LXP` for a project, `LXP-42` for a task) — the CLI resolves them transparently.

### auth

```bash
nifty auth login                # add an account via OAuth (interactive)
nifty auth login --no-browser   # don't auto-open the browser
nifty auth login --code <code>  # skip the paste prompt (advanced)
nifty auth list                 # list configured accounts
nifty auth default              # interactively pick the default account
nifty auth default <slug>       # set default account directly
nifty auth logout [<slug>]      # remove an account (prompts if multiple)
nifty auth logout <slug> -f     # remove without confirmation
nifty auth whoami               # current user
nifty auth status               # whoami + storage backend
nifty auth token                # print the resolved bearer token
```

`auth login` also accepts `--client-id`, `--client-secret`, `--authorize-url`, `--redirect-uri` flags (or the matching `NIFTY_*` env vars) to skip the interactive prompts.

### project

```bash
nifty project list                 # list projects
nifty project view <id|nice_id>    # show project details
```

### label

```bash
nifty label list                   # list workspace labels (tags)
nifty label list --type task       # filter by type: task or member
nifty label view <id>              # show label details
```

### milestone

```bash
nifty milestone list --project <id|nice_id>   # milestones for a project
nifty milestone view <id>                     # milestone details
```

Excludes lists (kanban-style milestones); see `nifty list` for those.

### list (kanban-style milestones)

```bash
nifty list list --project <id|nice_id>        # kanban lists for a project
nifty list view <id>                          # list details
```

### task

```bash
nifty task list --project <id|nice_id>            # tasks for a project
nifty task list --project LXP --taskgroup <id>    # filter by status (task group)
nifty task list --project LXP --milestone <id>    # filter by milestone
nifty task list --project LXP --member <id>       # filter by assignee
nifty task list --project LXP --archived true     # only archived tasks
nifty task list --project LXP --include-archived  # active + archived
nifty task view <id|nice_id>                      # task details
nifty task personal                               # personal tasks for the authenticated user
nifty task files <id|nice_id>                     # list attached files
nifty task comments <id|nice_id>                  # list comments (newest-first JSON, oldest-first table)
nifty task comments <id> --include-system         # include activity entries (createTask, etc.)
nifty task comments <id> --limit <1..100>         # cap fetched comments (default 100)
nifty task comments <id> --download <dir> --mkdir # also save attachments from the comments
nifty task download <id|nice_id> --output <dir>   # download attached files (see "downloads")
```

### taskgroup (statuses)

```bash
nifty taskgroup list --project <id|nice_id>       # task groups (statuses) for a project
nifty taskgroup list --project LXP --archived     # include archived task groups
nifty taskgroup view <id>                         # task group details
```

### folder

```bash
nifty folder list --project <id|nice_id> --folder <id>   # folder children
nifty folder view <id>                                   # folder details
```

`--folder` is required by the live API; it scopes the listing to one folder.

### file

```bash
nifty file view <id>                              # file details
nifty file comments <id>                          # comments on a file
nifty file comments <id> --download <dir> --mkdir # save comment attachments
nifty file download <id> --output <dir>           # download a single file
```

### doc

```bash
nifty doc list --project <id|nice_id> --task <id|nice_id>   # docs for a task
nifty doc list --project LXP --task LXP-1 --folder <id>     # filter by folder
nifty doc list --project LXP --task LXP-1 --parent-doc <id> # filter by parent doc
nifty doc view <id>                                         # doc details
nifty doc view <id> --body                                  # also include the raw Quill content
nifty doc personal                                          # personal documents
nifty doc files <id>                                        # files attached to a doc
nifty doc comments <id>                                     # comments on a doc
nifty doc download <id> --output <dir>                      # download attached files
```

### completions

```bash
nifty completions <shell>          # bash | zsh | fish — print shell completion script
```

## downloads

`task download`, `doc download`, and `file download` write attachments to a directory and emit a `manifest.json` describing every entry. Common flags:

```
--output <dir>          Destination directory (required)
--mkdir                 Create the output directory if it does not exist
--prefix-id             Save files as <id>--<name> to avoid collisions
--concurrency <1..16>   Parallel downloads (default 4; not on `file download`)
--include-links         Save cached HTML for link attachments (off by default)
--no-links              Drop link attachments from the manifest entirely
--manifest <path>       Override the manifest path
--dry-run               Plan only — write the manifest, skip body fetches
--json                  Print the manifest JSON to stdout
```

The default behavior is "manifest-only" for link attachments: the link is recorded in the manifest but the body is not fetched. Existing files with matching size are skipped. A partial run still produces a resumable manifest.

`task comments`, `doc comments`, and `file comments` accept `--download <dir>` to fan out and save the attachments referenced by those comments.

## member mentions

Comments, task descriptions, and doc bodies use a `<@id>` shortcode for member mentions (and a literal `<@everyone>`). Human output resolves these to `@<name>` automatically. JSON output preserves the raw `<@id>` form and adds a sibling `members` map keyed by id, so machine consumers can re-create mentions without re-running the resolver.

## development

```bash
deno task dev <args>     # run the CLI from source (re-runs codegen first)
deno task codegen        # regenerate src/__codegen__/ from docs/niftypm-openapi.json
deno task check          # type-check
deno task test           # run tests
deno task snapshot       # update test snapshots
deno task validate       # check + fmt + lint
```

## contributing

Bug reports and patches are welcome. The project tries to stay small, dependency-light, and faithful to Nifty's published OpenAPI surface.

### prerequisites

- Deno 2.x (no Node toolchain required)
- A system keyring for end-to-end auth tests (macOS / Linux libsecret / Windows)
- A Nifty App if you want to exercise the live API

### project layout

```
src/
  main.ts                  # cliffy entrypoint, wires top-level commands
  commands/                # one folder per top-level command
    <command>/             #   <command>.ts groups subcommands
    ...
  __codegen__/             # generated from docs/niftypm-openapi.json — do not edit
  utils/                   # shared helpers (api, errors, format, mentions, oauth, pool)
  keyring/                 # OS-specific credential storage backends
  config.ts                # config + env var loader (TOML)
  credentials.ts           # accounts file + keyring orchestration
  const.ts                 # API base URL, default OAuth scopes
test/                      # mirrors src/commands and src/utils
docs/
  authentication.md
  niftypm-openapi.json     # source of truth for the SDK
plans/                     # migration-style numbered phase plans
```

### workflow

1. Fork and branch.
2. If your change touches the API surface, update `docs/niftypm-openapi.json` and run `deno task codegen`. Commit the regenerated `src/__codegen__/` along with your code change so reviewers don't have to regenerate locally.
3. Add or update tests under `test/`, mirroring the source path (e.g. `src/commands/task/task-list.ts` → `test/commands/task/task-list.test.ts`). Use `NO_COLOR=1` for snapshot tests to keep ANSI escapes out of fixtures.
4. Run `deno task validate` and `deno task test` before sending the PR.
5. Phase-style plans live under `plans/` with a migration-style filename: `<YYYYMMDDHHMMSS>_<slug>.md`. Substantial features get a plan; small fixes don't need one.

### conventions

- **Errors:** throw `CliError` / `NotFoundError` / `ValidationError` / `AuthError` from `src/utils/errors.ts` and wrap command actions in `try { ... } catch (e) { handleError(e, "Failed to <action>") }`. Stack traces are gated behind `NIFTY_DEBUG=1`.
- **Output:** human output goes through `printTable` / `printViewKv` from `src/utils/format.ts`; `--json` output preserves the API's field names and pagination shape (`items` + `hasMore`).
- **Pagination:** use `fetchAllItems` from `src/utils/api.ts` to drain a list endpoint; pass a closure that maps `(offset, limit)` to one page.
- **Identifiers:** commands that take an entity id should accept the short `nice_id` form too via `resolveProjectId` / `resolveTaskId`. Don't build new ad-hoc resolvers.
- **Mentions:** when rendering text that may contain `<@id>` mentions, prefetch with `prefetchMentions` and resolve at the formatting boundary; never mutate the underlying record.
- **Style:** Deno's built-in formatter (`deno fmt`) is canonical. No semicolons, double quotes, 2-space indent — see `deno.json`.
- **No `any`:** prefer `unknown` + narrowing. The codegen output uses defensive casts for response shape drift; keep that pattern at the SDK boundary, not deeper in command code.

### releasing

The package metadata lives in `deno.json`. Bumping `version` and tagging is currently a manual step; CI publishing is not wired up yet.

## license

MIT — see the `license` field in [`deno.json`](deno.json).
