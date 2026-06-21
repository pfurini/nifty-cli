# project

> Manage Nifty projects

## Usage

```
Usage:   nifty project

Description:

  Manage Nifty projects

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  list                   - List all projects
  view  <id-or-nice-id>  - Show details for a project
```

## Subcommands

### list

> List all projects

```
Usage:   nifty project list

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Lists every project visible to the active account. Output includes the long id, the `nice_id` (used for human-friendly references like `LXP`), and the project name. JSON output preserves the API field names; the live API emits `projects[]` (not `items[]`) here, but the CLI normalises to `{ items, hasMore }`.

### view

> Show details for a project

```
Usage:   nifty project view <id-or-nice-id>

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
  --json              - Output raw JSON
```

Accepts either the long id or the `nice_id` (e.g. `LXP`). The CLI resolves `^[A-Z0-9]{2,5}$` shapes to the long id by listing and matching.

## Common patterns

```bash
# Find a project by partial name
nifty project list --json | jq '.items[] | select(.name | test("foo"; "i"))'

# Get the nice_id for a project name
nifty project list --json | jq -r '.items[] | select(.name=="My Project") | .nice_id'

# View a project, then jump to its tasks
nifty task list --project LXP --json | jq '.items | length'
```
