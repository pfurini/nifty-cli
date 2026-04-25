# Nifty CLI — Phase 1: project scaffold + `auth` commands

## Context

The folder `/Users/paolof/Developer/niftypm` contains two sibling projects:

- `linear-cli/` — a working, opinionated Deno + Cliffy CLI for Linear's GraphQL API. It has a polished structure: typed codegen, multi-workspace credentials backed by the OS keyring, layered config (env → project TOML → global TOML), a custom error class hierarchy, and well-organized command files under `src/commands/<noun>/<noun>-<verb>.ts`.
- `nifty-cli/` — an empty git repo with only `.gitignore`, `docs/niftypm-openapi.json`, and a `.tokensave/` index.

The goal is to build a Nifty CLI that mirrors `linear-cli`'s structure and ergonomics, against the Nifty REST API documented in `docs/niftypm-openapi.json` (host `https://openapi.niftypm.com`). Nifty uses **OAuth 2.0 (`authorization_code` + `refresh_token`)** rather than static API keys, which is the main structural difference from Linear.

**Phase 1** delivers a runnable project foundation plus a complete `auth` command tree, ready for subsequent waves to add data commands (tasks, projects, milestones, docs, etc.).

### Key design decisions (already chosen, do not revisit)

1. **Auth UX:** manual paste-the-code flow. CLI opens the Authorize URL in a browser, user authorizes on Nifty's site, gets redirected to their App's HTTPS redirect URL with `?code=...`, copies the code from the address bar, pastes into the CLI prompt. Avoids loopback, which Nifty's HTTPS-secure redirect rule blocks.
2. **OAuth app provisioning:** each user creates their own Nifty App (Profile → App Center → Integrate with API → Create a new App). On `nifty auth login` the CLI prompts for the four values from that App page: **Client ID, Client Secret, Authorize URL, Redirect URI**. Nothing is embedded in the binary.
3. **Multi-account model:** mirror linear-cli — `~/.config/nifty/credentials.toml` lists accounts plus a default; system keyring (macOS `security`, Linux `secret-tool`, Windows `advapi32`) holds per-account secrets; global `--account` flag selects one for a single command. The slug `linear-cli` calls "workspace" we call **"account"** here (since a Nifty token represents a user-in-team, not a workspace key).
4. **Storage split:** non-sensitive values (`account` slug, `default`, `client_id`, `authorize_url`, `redirect_uri`) live in `credentials.toml`; sensitive values (`client_secret`, `access_token`, `refresh_token`, `expires_at`, `scopes`) live as one JSON blob per account in the system keyring under service `nifty-cli`.
5. **Project config:** include `src/config.ts` now (env vars + global `~/.config/nifty/nifty.toml` + project `./.nifty.toml` / `./nifty.toml`). Pre-define an option schema with `account`, `client_id`, `client_secret`, `authorize_url`, `redirect_uri` so CI can drive auth via env vars without a TTY.
6. **Auth subcommands shipped in phase 1:** `login`, `logout`, `list`, `default`, `whoami`, `token`, `status`. Skip `migrate` (no legacy format yet).
7. **API typing:** generate a full typed client with `@hey-api/openapi-ts` from `docs/niftypm-openapi.json` into `src/__codegen__/`. Wire up a `deno task codegen`. Phase 1 exercises the generated client only via `/users/me`, but the whole client is generated so phase 2+ can call any endpoint without re-running setup.

## Phase 1 deliverables

A `nifty-cli/` repo where:

- `deno task install` installs a global `nifty` binary.
- `nifty auth login` runs the full OAuth `authorization_code` flow end-to-end against real Nifty, stores tokens in the OS keyring, and confirms the user via `/api/v1.0/users/me`.
- `nifty auth logout`, `auth list`, `auth default`, `auth whoami`, `auth status`, `auth token` work against stored credentials.
- An access-token-resolving helper (`getResolvedAccessToken`) transparently refreshes expired tokens via `POST /oauth/token` (`grant_type=refresh_token`).
- Project structure, error handling, codegen, and tests follow `linear-cli`'s conventions, so phase 2 can add commands by copying the existing patterns.

## Project layout

Create these files inside `/Users/paolof/Developer/niftypm/nifty-cli/`. Locations parallel `linear-cli/` exactly except where Linear-specific (graphql/) is replaced with REST equivalents.

```
nifty-cli/
├── deno.json
├── codegen.ts                          # @hey-api/openapi-ts config
├── docs/
│   ├── niftypm-openapi.json            # already exists
│   └── authentication.md               # rewritten for OAuth
├── src/
│   ├── main.ts                         # CLI entrypoint, command tree
│   ├── const.ts                        # NIFTY_API_BASE_URL, SERVICE name, helpers
│   ├── config.ts                       # env + TOML config loader (port from linear)
│   ├── credentials.ts                  # accounts.toml + keyring blob storage
│   ├── keyring/
│   │   ├── index.ts                    # backend selector (port from linear)
│   │   ├── macos.ts                    # /usr/bin/security shell-out
│   │   ├── linux.ts                    # secret-tool
│   │   └── windows.ts                  # advapi32 FFI
│   ├── utils/
│   │   ├── errors.ts                   # CliError/AuthError/etc. (near-direct port)
│   │   ├── api.ts                      # access-token resolver, hey-api client factory, refresh logic
│   │   ├── oauth.ts                    # token endpoint + scope helpers
│   │   └── display.ts                  # padDisplay etc. (direct port)
│   ├── __codegen__/                    # generated by `deno task codegen` — gitignored
│   └── commands/
│       └── auth/
│           ├── auth.ts
│           ├── auth-login.ts
│           ├── auth-logout.ts
│           ├── auth-list.ts
│           ├── auth-default.ts
│           ├── auth-whoami.ts
│           ├── auth-status.ts
│           └── auth-token.ts
├── test/
│   └── commands/auth/
│       ├── auth-login.test.ts
│       ├── auth-list.test.ts
│       └── auth-whoami.test.ts
├── .editorconfig                       # copy from linear-cli
├── .gitattributes                      # copy from linear-cli
├── .gitignore                          # extend existing (add src/__codegen__/, .env)
└── README.md                           # short stub; full docs come later
```

## Auth design

### Token bundle (the keyring blob)

Stored in the system keyring under service `nifty-cli`, account = the account slug, password = `JSON.stringify(TokenBundle)`.

```ts
interface TokenBundle {
  client_secret: string
  access_token: string
  refresh_token: string
  expires_at: number // unix seconds; computed from expires_in at refresh time
  scopes: string // raw scope string returned by Nifty
}
```

### Public metadata in `~/.config/nifty/credentials.toml`

```toml
default = "alice@acme"
[[accounts]]
slug = "alice@acme"
client_id = "..."
authorize_url = "https://..."
redirect_uri = "https://..."

[[accounts]]
slug = "bob@side-project"
...
```

(Implementation may simplify to a `accounts = ["..."]` array + per-account `[accounts.<slug>]` table — pick whatever round-trips cleanly through `@std/toml`'s `parse`/`stringify`. Either shape is fine; pick one and document it in `docs/authentication.md`.)

### Account slug

The `/api/v1.0/users/me` response shape is **not described** in the OpenAPI spec ("Success Response" with no schema). At impl time, call the endpoint with a fresh token and inspect the JSON. Pick the slug-resolution rule in this order:

1. If response includes a team URL slug (e.g. `team.url_slug`, `workspace.slug`), use `<userEmail>@<teamSlug>` (mirrors Linear's `workspace` flavor and supports the same email in multiple teams).
2. Else use `email`.
3. Else fall back to `id`.

Encode the rule in a single `deriveAccountSlug(meResponse)` helper in `src/credentials.ts`. Document the chosen rule in `docs/authentication.md`. **Do not** hard-code field names in the plan — pick after reading a real `/users/me` response.

### OAuth flow in `auth-login.ts`

1. Resolve OAuth app values: prompt unless already supplied via `--client-id`, `--client-secret`, `--authorize-url`, `--redirect-uri` flags or `NIFTY_*` env vars (config layer handles env-var precedence).
2. Build the full authorize URL by appending `response_type=code`, `client_id`, `redirect_uri`, and a default `scope` value (space-joined: `file label doc milestone message subtask project task_group task subteam member folder time_tracking` — every scope from the `TokenResponse` enum, so future commands work without re-auth).
3. Use `@opensrc/deno-open` (already in linear-cli's import map) to launch the URL. Print it as a clickable terminal hyperlink as a fallback.
4. Prompt with `Secret.prompt({ message: "Paste the code from the redirect URL" })`. Trim and strip the same junk-character set linear-cli strips (line 61 of `linear-cli/src/commands/auth/auth-login.ts`).
5. POST `https://openapi.niftypm.com/oauth/token` with header `Authorization: Basic ${base64(client_id + ":" + client_secret)}` and JSON body `{ grant_type: "authorization_code", code, redirect_uri }`. The OpenAPI spec marks all four `GenerateRefreshToken` properties as required, but Nifty almost certainly tolerates omitting `refresh_token` on the initial exchange — if it 400s, send `refresh_token: ""` and document the quirk.
6. Verify the access token by calling `GET /api/v1.0/users/me`. Use the response to derive the account slug.
7. Persist: write account row to `credentials.toml`, write `TokenBundle` JSON to keyring. If this is the first account, set it as default. If it already existed, treat as "Updated".
8. Print the same kind of summary `linear auth login` prints (account, user name+email, "Set as default" line if applicable).

Wrap all of this in `try { ... } catch (e) { handleError(e, "Failed to login") }` per `linear-cli`'s convention.

### Refresh logic in `src/utils/api.ts`

Pure helper — every command that needs an authenticated client goes through it.

```
getResolvedAccessToken(account?: string): Promise<string>
  1. Resolve account: --account flag → NIFTY_ACCOUNT env → config.account → credentials default.
  2. Read TokenBundle from keyring; throw AuthError if missing.
  3. If now() + 60s < expires_at, return access_token unchanged.
  4. Otherwise POST /oauth/token with grant_type=refresh_token,
     Authorization: Basic <client_id:client_secret>, body { refresh_token }.
  5. Replace access_token, refresh_token (Nifty rotates), expires_at, scopes
     in the bundle. Persist back to keyring.
  6. Return the new access_token.

createApiClient(account?: string): hey-api Client
  Uses @hey-api/openapi-ts's runtime client, configured with:
    - baseUrl = NIFTY_API_BASE_URL (https://openapi.niftypm.com)
    - a request interceptor that calls getResolvedAccessToken() and
      sets Authorization: Bearer <token>
    - a User-Agent of `nifty-cli/${denoConfig.version}`
```

`@hey-api/openapi-ts`'s default client supports interceptors / a per-request `headers` callback; see its README to pick the cleanest hook. If the chosen runtime makes per-request token resolution awkward, fall back to passing `Authorization` directly into each call site — phase 1 only has one call (`/users/me`), so this is a low-risk decision.

### Other auth subcommands

All near-direct ports of `linear-cli/src/commands/auth/*.ts` with these substitutions:

| linear-cli concept    | nifty-cli equivalent                                         |
| --------------------- | ------------------------------------------------------------ |
| `workspace` (slug)    | `account` (slug)                                             |
| `apiKey` (string)     | `tokenBundle` (object) — call `bundle.access_token` for use  |
| `--workspace` flag    | `--account` flag                                             |
| `LINEAR_API_KEY` env  | `NIFTY_ACCESS_TOKEN` env (escape hatch; bypasses refresh)    |
| `getResolvedApiKey`   | `getResolvedAccessToken` (async, refreshes)                  |
| `addCredential`       | `addAccount(slug, bundle, metadata)`                         |
| `removeCredential`    | `removeAccount(slug)`                                        |
| `setDefaultWorkspace` | `setDefaultAccount(slug)`                                    |
| `getCredentialApiKey` | `getAccountTokenBundle(slug)` (returns bundle, not just key) |

Per-command notes:

- **`auth-list.ts`**: parallel-fetch `/users/me` for each account (refresh first if needed). Show columns: ACCOUNT, USER, EMAIL. Use `padDisplay` from `src/utils/display.ts`. If a refresh fails (e.g. revoked refresh_token), show `<account> invalid credentials` in red, same as `linear-cli/src/commands/auth/auth-list.ts:52-66`.
- **`auth-whoami.ts`**: single call to `/users/me` for the resolved account; print user fields and account slug.
- **`auth-status.ts`**: same as whoami plus the keyring backend identity (`macOS Keychain` / `libsecret` / `Windows Credential Manager`) and "default account: X". Mirror linear's `auth-status.ts` shape.
- **`auth-token.ts`**: `console.log(await getResolvedAccessToken())`. One line.
- **`auth-default.ts` / `auth-logout.ts`**: direct ports — replace `workspace` strings with `account`.
- **`auth.ts`**: Cliffy command tree wiring: `.command("login", loginCommand).command("logout", logoutCommand)…`.

## Files to create or copy

### Direct ports (copy from linear-cli, replace `linear`/`workspace` tokens with `nifty`/`account` and adjust imports)

- `src/keyring/index.ts` — change `SERVICE` const to `"nifty-cli"`.
- `src/keyring/macos.ts`, `linux.ts`, `windows.ts` — straight copies.
- `src/utils/errors.ts` — straight copy; rename `LINEAR_DEBUG` → `NIFTY_DEBUG`, drop the GraphQL-specific helpers (`extractGraphQLMessage`, `isNotFoundError`, `isClientError`, `printGraphQLError`, `handleNotFound`) since we don't have GraphQL. Replace the GraphQL branch in `handleError` with a `Response`-error branch that pretty-prints `{status, statusText, body}` from a fetch error, plus a generic-Error branch.
- `src/utils/display.ts` — straight copy.
- `.editorconfig`, `.gitattributes`, basic Cliffy `main.ts` skeleton — copy structure.

### Adapted (port with structural changes)

- `src/credentials.ts` — same XDG-aware path resolution (`~/.config/nifty/credentials.toml` on Unix, `%APPDATA%/nifty/credentials.toml` on Windows) and same `loadCredentials()` / `saveCredentials()` / cache pattern, but caches `TokenBundle` instead of `string`. Drop the inline-format / migration code paths entirely (keyring is required from day 1; if the keyring fails, error with a clear message). Add `addAccount(slug, bundle, metadata)`, `getAccountTokenBundle(slug)`, `getAccountMetadata(slug)`, `setDefaultAccount(slug)`, `removeAccount(slug)`, plus `deriveAccountSlug(meResponse)` per the slug rules above.
- `src/config.ts` — port the loader logic and env-var precedence (`./.nifty.toml`, `./nifty.toml`, `<git-root>/.nifty.toml`, `<git-root>/.config/nifty.toml`, `~/.config/nifty/nifty.toml`). `OptionsSchema` has fields `account`, `client_id`, `client_secret`, `authorize_url`, `redirect_uri`, `access_token` (env-only escape hatch). `ALLOWED_ENV_VAR_PREFIXES` becomes `["NIFTY_", "GH_", "GITHUB_"]`. Drop linear-specific fields (`team_id`, `issue_sort`, `vcs`, etc.).
- `src/main.ts` — top-level Cliffy `Command` with `.name("nifty").version(denoConfig.version)`, global option `--account <slug:string>`, and a `.command("auth", authCommand)`. Don't add other command groups yet.

### New files

- `src/const.ts` — `export const NIFTY_API_BASE_URL = "https://openapi.niftypm.com"`. Plus a `DEFAULT_SCOPES` array (the 13 enum values from `TokenResponse`) and a `joinScopes()` helper.
- `src/utils/api.ts` — `getResolvedAccessToken`, `createApiClient`, `userAgent`. Holds the refresh logic.
- `src/utils/oauth.ts` — pure helpers: `buildAuthorizeUrl({ authorize_url, client_id, redirect_uri, scopes })`, `exchangeCode({ ... })`, `refreshAccessToken({ ... })`. No state; takes config in, returns parsed `TokenResponse`. Both POST helpers Base64-encode `client_id:client_secret` for the `Authorization: Basic …` header.
- `codegen.ts` — `@hey-api/openapi-ts` config pointing at `docs/niftypm-openapi.json`, output `src/__codegen__/`. Use the `legacy/fetch` or current default client variant — pick the one that works against Deno without bundler hacks. (`@hey-api/openapi-ts` ships ESM and is Deno-friendly via `npm:` specifiers.)

### `deno.json`

Mirror `linear-cli/deno.json` with these substitutions:

```jsonc
{
  "name": "@<your-scope>/nifty-cli",
  "version": "0.0.1",
  "exports": "./src/main.ts",
  "tasks": {
    "dev": "deno task codegen && deno run --allow-all --quiet src/main.ts ",
    "install": "deno task codegen && deno install -c ./deno.json --allow-all --quiet -g -f -n nifty ./src/main.ts",
    "uninstall": "deno uninstall -g nifty",
    "codegen": "deno run --allow-all npm:@hey-api/openapi-ts -i docs/niftypm-openapi.json -o src/__codegen__",
    "check": "deno check src/main.ts",
    "test": "deno test --allow-all --quiet",
    "snapshot": "deno test --allow-all -- --update",
    "validate": "deno task check && deno fmt && deno lint"
  },
  "imports": {
    "@cliffy/command": "jsr:@cliffy/command@^1.0.0",
    "@cliffy/prompt": "jsr:@cliffy/prompt@^1.0.0",
    "@cliffy/testing": "jsr:@cliffy/testing@^1.0.0",
    "@opensrc/deno-open": "jsr:@opensrc/deno-open@^1.0.0",
    "@std/assert": "jsr:@std/assert@^1.0.19",
    "@std/cli": "jsr:@std/cli@^1.0.28",
    "@std/dotenv": "jsr:@std/dotenv@^0.225.6",
    "@std/encoding": "jsr:@std/encoding@^1.0.10",
    "@std/fmt": "jsr:@std/fmt@^1.0.9",
    "@std/fs": "jsr:@std/fs@^1.0.23",
    "@std/path": "jsr:@std/path@^1.1.4",
    "@std/testing": "jsr:@std/testing@^1.0.17",
    "@std/toml": "jsr:@std/toml@^1.0.11",
    "valibot": "npm:valibot@^1.3.1",
    "@hey-api/openapi-ts": "npm:@hey-api/openapi-ts@^0.x"
  },
  "fmt": {
    "exclude": ["src/__codegen__/"],
    "proseWrap": "never",
    "semiColons": false
  },
  "lint": { "exclude": ["src/__codegen__/"] },
  "unstable": ["sloppy-imports"]
}
```

Pin `@hey-api/openapi-ts` to whatever the latest stable major is at impl time (don't trust this plan's version selector).

### `.gitignore` extensions

Append to existing `.gitignore`:

```
src/__codegen__/
.env
*.tsbuildinfo
```

## Verification

End-to-end checks before closing phase 1:

1. `deno task codegen` succeeds; `src/__codegen__/` populated; `deno task check` passes.
2. `deno task install` succeeds; `which nifty` resolves to a Deno-installed binary.
3. **Real-API auth flow** (manual; needs a registered Nifty App): from a fresh `~/.config/nifty/`, run `nifty auth login`. Confirm:
   - prompts for client_id, client_secret, authorize_url, redirect_uri
   - opens the authorize URL in a browser
   - accepts a pasted code, exchanges it, prints `Logged in to account: <slug>` plus user name+email
   - inspect `~/.config/nifty/credentials.toml`: contains the account slug, default = that slug, plus public values; does NOT contain client_secret or tokens
   - inspect macOS Keychain Access ("nifty-cli" service): contains the JSON bundle
4. `nifty auth whoami` prints user info for the default account.
5. `nifty auth status` includes `Credential storage: macOS Keychain` (or platform equivalent) and the default account slug.
6. `nifty auth token` prints a non-empty bearer string. `curl -H "Authorization: Bearer $(nifty auth token)" https://openapi.niftypm.com/api/v1.0/users/me` returns 200.
7. **Token refresh path:** manually edit the keyring bundle's `expires_at` to a past unix timestamp. Re-run `nifty auth whoami`. Confirm via the Nifty side that a `/oauth/token` call with `grant_type=refresh_token` was made (or instrument the helper temporarily). Bundle in keyring should have a fresh `access_token` and updated `expires_at`.
8. **Multi-account:** run `nifty auth login` a second time with a different App / Nifty user. `nifty auth list` shows both with `*` next to the default. `nifty --account <other> auth whoami` returns the other user.
9. `nifty auth logout <slug>` removes the keyring entry and the row in `credentials.toml`. If the removed account was the default, `auth list` shows the new default (the next remaining account).
10. `deno task test` passes. Tests cover: token bundle round-trip through a stubbed keyring backend; `getResolvedAccessToken` triggering a refresh when expired (mock `fetch`); `auth list` rendering a snapshot under `NO_COLOR=1`.

## Deferred to later phases (do not include in phase 1)

- All non-`auth` command groups (tasks, projects, milestones, docs, files, members, etc.).
- Project `.nifty.toml` schema beyond the auth-related options (no `team_id`/`workspace` analogs yet, since we don't know what concept maps best — Nifty has projects but no obvious "team scope" analog).
- VCS integration (`linear-cli`'s git/jj awareness, `issue start`, etc.).
- Skill bundle (`linear-cli/skills/`).
- Release tooling (`dist-workspace.toml`, GitHub Actions, Homebrew tap, npm wrapper).
- README and `docs/usage.md` beyond a stub.
- `auth migrate` (no legacy format yet).
- `--json` output mode for `auth list` / `whoami` (add when the wider command surface needs it).

## Critical files referenced

These existing `linear-cli` files are the reference for porting; read them at impl time:

- `linear-cli/src/main.ts` — Cliffy command tree wiring
- `linear-cli/src/credentials.ts` — keyring split + cache + XDG paths (port without inline/migrate paths)
- `linear-cli/src/config.ts` — env + TOML precedence (direct port, change prefixes & schema)
- `linear-cli/src/keyring/index.ts`, `macos.ts`, `linux.ts`, `windows.ts` — copy verbatim, change `SERVICE`
- `linear-cli/src/utils/errors.ts` — copy, drop GraphQL helpers, add a `Response`/fetch-error pretty-printer
- `linear-cli/src/utils/display.ts` — direct copy
- `linear-cli/src/commands/auth/*.ts` — pattern for each auth subcommand
- `linear-cli/docs/authentication.md` — pattern for the new docs/authentication.md (rewrite for OAuth)
- `linear-cli/AGENTS.md` (= CLAUDE.md) — pattern for a future `nifty-cli/AGENTS.md` (deno-specific lints, error-handling rules, flag-collision rules) — recommend creating this at the end of phase 1 so phase 2 inherits the conventions.

## Open items to resolve at impl time (call out, don't pre-decide)

1. **`/users/me` response shape** — drives `deriveAccountSlug`. Confirm by calling the live endpoint with a working token before wiring the slug logic.
2. **`@hey-api/openapi-ts` runtime client choice** — pick `@hey-api/client-fetch` (or whatever the current recommended runtime is) and make sure its interceptor API plays nicely with our `getResolvedAccessToken` async refresh. If interceptors are awkward, pass `Authorization` per-call.
3. **Refresh-token rotation behavior** — confirm whether Nifty rotates `refresh_token` on each refresh (most providers do). Either way, always overwrite `bundle.refresh_token` with whatever comes back.
4. **`grant_type=authorization_code` body shape** — the OpenAPI spec marks `refresh_token` as required even on the initial exchange, which is almost certainly wrong. Test with the field omitted; if it 400s, send `""`.
5. **Scope encoding** — the OpenAPI spec types `scope` as a single enum value, but standard OAuth scope is space-separated. Send space-separated when building the authorize URL; store whatever the server echoes back. If Nifty rejects multi-scope strings, fall back to one scope at login (`member`) and document the limitation.
