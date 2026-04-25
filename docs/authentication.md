# authentication

Nifty CLI uses **OAuth 2.0** (`authorization_code` + `refresh_token`) against the Nifty REST API at `https://openapi.niftypm.com`. Each user creates their own Nifty App (Profile → App Center → Integrate with API → Create a new App) and the CLI uses that App's credentials. Nothing is embedded in the binary.

## resolution precedence

The CLI resolves which account to use following this order:

1. `--account <slug>` flag (per-command)
2. `NIFTY_ACCOUNT` env var
3. `account` in project `.nifty.toml` / `nifty.toml`
4. `account` in global `~/.config/nifty/nifty.toml`
5. The default account from stored credentials

`NIFTY_ACCESS_TOKEN` is an escape hatch: when set, it bypasses keyring + refresh entirely and is used as-is for the bearer token.

## stored credentials

Public, non-sensitive metadata about each account lives in `~/.config/nifty/credentials.toml`:

```toml
default = "alice@acme"
accounts = ["alice@acme", "bob@side-project"]

[accounts_meta."alice@acme"]
client_id = "..."
authorize_url = "https://..."
redirect_uri = "https://..."

[accounts_meta."bob@side-project"]
client_id = "..."
authorize_url = "https://..."
redirect_uri = "https://..."
```

Sensitive values — `client_secret`, `access_token`, `refresh_token`, `expires_at`, `scopes` — are stored as a JSON blob per account in the OS keyring under service `nifty-cli`.

### platform requirements

- **macOS**: uses Keychain via `/usr/bin/security` (built-in)
- **Linux**: requires `secret-tool` from libsecret
  - Debian/Ubuntu: `apt install libsecret-tools`
  - Arch: `pacman -S libsecret`
- **Windows**: uses Credential Manager via `advapi32.dll` (built-in)

If the keyring is unavailable, set `NIFTY_ACCESS_TOKEN` as a fallback (no refresh).

## account slug

The `/api/v1.0/users/me` endpoint response shape is not described by the OpenAPI spec, so the CLI derives the slug from the actual response body:

1. If the response has a team / workspace URL slug (`team.url_slug`, `team.slug`, `workspace.url_slug`, `workspace.slug`): use `<email>@<teamSlug>` so the same email in different teams stays distinct.
2. Else use `email`.
3. Else fall back to the user `id`.

## commands

```bash
nifty auth login              # add an account via OAuth (interactive)
nifty auth list               # list configured accounts
nifty auth default            # interactively set default account
nifty auth default <slug>     # set default account directly
nifty auth logout <slug>      # remove an account
nifty auth logout <slug> -f   # remove without confirmation
nifty auth whoami             # show current user
nifty auth status             # whoami + storage backend info
nifty auth token              # print the resolved bearer token
```

## OAuth flow

1. Run `nifty auth login`. The CLI prompts for the four values from your Nifty App page: **Client ID, Client Secret, Authorize URL, Redirect URI**. Or supply them via flags / env vars (see below).
2. The CLI builds the authorize URL with `response_type=code`, `client_id`, `redirect_uri`, and a default `scope` (all 13 scopes from the OpenAPI `TokenResponse` enum, space-separated).
3. The CLI opens that URL in your browser and prints it as a fallback. You authorize on Nifty's site.
4. Nifty redirects to your App's HTTPS Redirect URI with `?code=...` in the address bar. Copy that code.
5. Paste the code back into the CLI prompt. The CLI exchanges it via `POST /oauth/token` (Basic auth with `client_id:client_secret`, body `{grant_type, code, redirect_uri}`).
6. The CLI calls `GET /api/v1.0/users/me` to derive the account slug, persists the token bundle to your OS keyring, and writes the public metadata row to `credentials.toml`.

### env-var-driven login (CI)

```bash
export NIFTY_CLIENT_ID="..."
export NIFTY_CLIENT_SECRET="..."
export NIFTY_AUTHORIZE_URL="https://..."
export NIFTY_REDIRECT_URI="https://..."
nifty auth login --no-browser
```

You'll still need to paste the authorization code interactively unless you wire up your own redirect listener.

## refresh

Every authenticated command goes through `getResolvedAccessToken(account?)`. If the cached `expires_at` is within 60 seconds of now, the CLI calls `POST /oauth/token` (`grant_type=refresh_token`) using `client_id` (from `credentials.toml`) and `client_secret` (from the keyring), then writes the rotated tokens back to the keyring before returning the new access token.

## creating a Nifty App

1. Sign in to Nifty
2. Profile → App Center → Integrate with API → Create a new App
3. Configure name + Redirect URI (must be an HTTPS URL you control; loopback URIs like `http://localhost` are rejected by Nifty)
4. Copy the four values into `nifty auth login` when prompted

See [Nifty's API help article](https://help.niftypm.com/en/articles/6749505-nifty-api) for the latest UI.
