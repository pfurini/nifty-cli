# Recreating & updating the `nifty-cli` skill

Provenance: the skill was first authored in a **Claude Code** session in the `niftypm`
workspace on **2026-04-25** (session `77cac19c`), modeled on the sibling `linear-cli`
skill. It was *not* created in Codex — every Codex/Claude session that "matched" on the
skill description only did so because the description is injected into each session's
available-skills list. The authoritative artifact is the on-disk skill at
`.claude/skills/nifty-cli/` (`SKILL.md` + 13 files under `references/`).

The skill has **no doc-generator script** (unlike `linear-cli`, which ships
`scripts/generate-docs.ts` and a `generate-skill-docs` deno task). Nifty's reference docs
are curated by hand: each embeds the verbatim `nifty <command> --help` output plus prose
notes on API drift, JSON shapes, and gotchas. So both recreation and updates are driven by
**running the CLI's `--help` and reading the source**, not by codegen.

---

## Part 1 — Executable prompt to recreate the skill from scratch

Paste this into a fresh Claude Code (or Codex) session opened at the root of a
`niftypm/nifty-cli` checkout. It assumes the `nifty` binary is installed (`deno task install`)
or runnable via `deno task dev`.

> **Task: author a `nifty-cli` agent skill that teaches an AI agent to drive the read-only
> Nifty PM CLI.**
>
> Create the skill under `.claude/skills/nifty-cli/` with `SKILL.md` plus a `references/`
> directory. Model the structure, tone, and depth on the existing `linear-cli` skill if one
> is present in the repo (`skills/linear-cli/`), but write everything from Nifty's actual CLI
> surface — do not copy Linear semantics.
>
> **Ground every claim in primary sources, in this order:**
> 1. `AGENTS.md` at the repo root — the canonical list of non-obvious facts (auth model,
>    OpenAPI spec drift, identifier resolution, pagination, mentions, downloads, comments,
>    errors, output conventions). Treat it as the source of truth for behavior.
> 2. The live CLI help. Enumerate every command group and subcommand and capture verbatim
>    `--help` output: run `nifty --help`, then for each group `nifty <group> --help`, then
>    each subcommand `nifty <group> <sub> --help`. (Groups today: `auth`, `project`, `label`,
>    `milestone`, `list`, `task`, `taskgroup`, `folder`, `file`, `doc`, plus `completions`.)
> 3. `src/` for anything help text leaves ambiguous — but prefer behavior described in
>    `AGENTS.md`. Do NOT read `src/__codegen__/` (generated).
>
> **`SKILL.md` requirements:**
> - YAML frontmatter: `name: nifty-cli`; a one-line `description` that names the tool, says
>   "Read-only", and lists the entity types (projects, tasks, docs, files, comments, multiple
>   accounts); `allowed-tools: Bash(nifty:*), Bash(deno:*), Bash(curl:*)`.
> - Sections (H2), in this order: Prerequisites (install/`deno task dev` check) · Authentication
>   model (OAuth 2.0 authorization_code + refresh, per-user Nifty App from Profile → App Center,
>   nothing embedded in the binary, HTTPS redirect required, public metadata in
>   `~/.config/nifty/credentials.toml`, secrets in OS keyring service `nifty-cli`, 60s refresh
>   window) · Multi-account precedence (`--account` → `NIFTY_ACCOUNT` → project TOML → global
>   TOML → stored default) · Identifier resolution: `nice_id` (regex `^[A-Z0-9]{2,5}(-\d+)?$`,
>   resolved workspace- or project-scoped; subtasks resolvable too) · JSON output conventions
>   (`{ items, hasMore }` for lists, raw object for views, manifest for downloads; preserve API
>   field names) · Member mentions (`<@id>` stays raw in JSON, resolved in tables, sidecar
>   `members` map) · Downloads (manifest-always, link policy `--include-links`/`--no-links`,
>   `--mkdir`, concurrency 1..16) · Available commands (compact table of every group+subcommand,
>   one-line each) · Reference documentation (link each `references/<group>.md`) · Discovering
>   options (`nifty <cmd> --help`) · Required/optional environment variables (`NIFTY_DEBUG`,
>   `NIFTY_ACCESS_TOKEN`, `NIFTY_ACCOUNT`, `NIFTY_CLIENT_ID/SECRET/AUTHORIZE_URL/REDIRECT_URI`) ·
>   Filtering with jq (worked `--json | jq` examples) · CI usage (prefer `NIFTY_ACCESS_TOKEN`) ·
>   OpenAPI surface (generated from `docs/niftypm-openapi.json`; no `nifty api` passthrough; use
>   `curl` with `nifty auth token`) · Best practices.
>
> **`references/` requirements** — one markdown file per command group:
> `auth.md, project.md, label.md, milestone.md, list.md, task.md, taskgroup.md, folder.md,
> file.md, doc.md, downloads.md, mentions.md, completions.md`. Each file: an H1 with the group
> name, a one-line blockquote summary, a `## Usage` block containing the **verbatim** `--help`
> output, then prose subsections for each subcommand covering flags, accepted identifier forms,
> `--json` shape, and any API-drift gotcha from `AGENTS.md` (e.g. `/files?task_id=` is ignored
> server-side and filtered client-side; `/taskgroups` needs `archived`; `--folder` required;
> subtasks flatten into the task list; `<@id>` resolution). `downloads.md` and `mentions.md`
> are cross-cutting topics, not single commands — document the shared behavior there.
>
> **Style:** match `deno.json` fmt (no semicolons, double quotes, `prose-wrap: never`).
> Keep prose dense and factual — no marketing. Every flag and JSON field name must match the
> real CLI; when unsure, run the command with `--help` or `--json` rather than guessing.
>
> When done, verify by listing the skill (`pnpm dlx skills list` or confirm
> `.claude/skills/nifty-cli/SKILL.md` frontmatter parses) and spot-check that three random
> `--help` captures in the references match current CLI output.

---

## Part 2 — Follow-up: update the skill against a newer CLI version

Run this in a session at the repo root after pulling a newer `nifty-cli`. It is a **diff-and-
reconcile** pass, not a rewrite — preserve the curated prose, refresh only what the CLI changed.

> **Task: update the existing `.claude/skills/nifty-cli/` skill to match the current CLI.**
>
> 1. **Re-capture help.** Reinstall/refresh the binary (`deno task install`, or use
>    `deno task dev`). Run `nifty --version` and record it. Enumerate the current command tree:
>    `nifty --help`, every `nifty <group> --help`, every `nifty <group> <sub> --help`.
> 2. **Diff against the skill.** For each `references/<group>.md`, compare its `## Usage`
>    verbatim block against the fresh `--help`. Flag: new/removed groups or subcommands, changed
>    or added flags, renamed options, changed defaults, new `--json` fields.
> 3. **Diff against `AGENTS.md`.** Re-read the root `AGENTS.md` and `git log`/`git diff` since the
>    skill's last update. Any new entry under "OpenAPI spec drift", "identifier resolution",
>    "pagination", "downloads", "comments", or a new command's section must be reflected in the
>    skill. `AGENTS.md` is the source of truth for behavior the help text doesn't show.
> 4. **Apply minimal edits.**
>    - New command group → add a `references/<group>.md` (same format: H1, summary blockquote,
>      verbatim `## Usage`, per-subcommand prose), add a row to the "Available commands" table in
>      `SKILL.md`, and link it under "Reference documentation".
>    - Changed flags/help → replace the verbatim `## Usage` block and update affected prose only.
>    - Removed command → delete its reference file and its `SKILL.md` rows/links.
>    - Write-capability change → the skill currently asserts "Read-only" in the frontmatter
>      description and the intro. If the CLI now has POST/PATCH/DELETE commands, update the
>      description, the "Write operations … are not yet implemented" line, and add the new
>      commands; otherwise keep the read-only framing.
>    - New/changed env vars → update the "Required environment variables" section.
> 5. **Preserve curation.** Do not regenerate prose that still holds. Keep the jq examples, best
>    practices, and drift notes unless the underlying behavior changed.
> 6. **Verify.** Re-run three random `--help` captures and confirm they byte-match the updated
>    `## Usage` blocks. Confirm `SKILL.md` frontmatter still parses and the command table lists
>    every current subcommand. Note the `nifty --version` you validated against in the commit
>    message.
>
> There is no generator script — all of the above is manual capture + targeted edits. If you
> add a generator later, mirror `linear-cli`'s `scripts/generate-docs.ts` + a
> `generate-skill-docs` deno task and wire it into `deno.json`.

---

### Notes for the maintainer
- Two on-disk copies exist: the project copy `.claude/skills/nifty-cli/` (checked in,
  committed in `27af168`) and an untracked `skills/nifty-cli/` working copy. Decide which is
  canonical before editing so you don't update the wrong one; the global install lives at
  `~/.claude/skills/nifty-cli/`.
- If you ever want to automate Part 2, the cleanest path is a `generate-docs.ts` that shells
  out to `nifty <cmd> --help` for the whole command tree and writes the `## Usage` blocks,
  leaving the hand-written prose untouched between sentinel markers — exactly how `linear-cli`
  does it.
