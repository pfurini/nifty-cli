# nifty-cli

A command-line interface for [Nifty PM](https://niftypm.com), built with Deno.

> **Status:** phase 1 — `auth` commands only. Data commands (tasks, projects, milestones, etc.) come in subsequent phases.

## install

Requires Deno 2.x.

```bash
deno task install
```

This generates the typed API client from `docs/niftypm-openapi.json` and installs a global `nifty` binary into `$HOME/.deno/bin` (make sure that directory is on your PATH).

## quickstart

1. Create a Nifty App: Profile → App Center → Integrate with API → Create a new App.
2. Authenticate:
   ```bash
   nifty auth login
   ```
   The CLI will prompt for your App's Client ID, Client Secret, Authorize URL, and Redirect URI; open the Authorize URL in a browser; and ask you to paste back the `?code=...` value from the redirect URL.
3. Verify:
   ```bash
   nifty auth whoami
   ```

See [`docs/authentication.md`](docs/authentication.md) for the full auth model, multi-account usage, and CI / env-var driven login.

## commands

```
nifty auth login              # add an account via OAuth
nifty auth list               # list configured accounts
nifty auth default [<slug>]   # set default account
nifty auth logout [<slug>]    # remove an account
nifty auth whoami             # current user
nifty auth status             # whoami + storage backend
nifty auth token              # print resolved bearer token
```

## development

```bash
deno task codegen     # regenerate src/__codegen__/ from the OpenAPI spec
deno task check       # type-check
deno task test        # run tests
deno task validate    # check + fmt + lint
```
