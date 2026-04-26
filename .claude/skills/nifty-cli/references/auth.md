# auth

> Manage Nifty authentication

## Usage

```
Usage:   nifty auth

Description:

  Manage Nifty authentication

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)

Commands:

  login               - Add a Nifty account credential via OAuth
  logout   [account]  - Remove a Nifty account credential
  list                - List configured accounts
  default  [account]  - Set the default account
  whoami              - Print information about the authenticated user
  status              - Print authentication status (account + storage backend)
  token               - Print the resolved access token
```

## OAuth flow (high level)

Each user creates **their own Nifty App** (Profile → App Center → Integrate with API → Create a new App). The CLI takes that App's Client ID, Client Secret, Authorize URL, and Redirect URI — nothing is embedded in the binary. The Redirect URI must be HTTPS (loopback URIs like `http://localhost` are rejected by Nifty).

1. The CLI builds an authorize URL with `response_type=code`, `client_id`, `redirect_uri`, and a default `scope` (all 13 scopes from the OpenAPI `TokenResponse` enum, space-separated).
2. The CLI opens the URL in your browser (unless `--no-browser`) and prints it as a fallback.
3. Nifty redirects to your App's HTTPS Redirect URI with `?code=...`. Copy that code.
4. Paste the code back into the CLI prompt (or pass `--code <code>`). The CLI exchanges it via `POST /oauth/token` (Basic auth, `grant_type=authorization_code`).
5. The CLI calls `GET /api/v1.0/users/me`, derives the account slug, persists the token bundle to your OS keyring, and writes public metadata to `credentials.toml`.

## Storage

- **Public metadata** in `~/.config/nifty/credentials.toml` (or `$XDG_CONFIG_HOME`, or `%APPDATA%`):
  ```toml
  default = "alice@acme"
  accounts = ["alice@acme", "bob@side-project"]

  [accounts_meta."alice@acme"]
  client_id = "..."
  authorize_url = "https://..."
  redirect_uri = "https://..."
  ```
- **Sensitive `TokenBundle`** (`client_secret`, `access_token`, `refresh_token`, `expires_at`, `scopes`) lives in the OS keyring under service `nifty-cli`, keyed by account slug.
- **Backends:** macOS Keychain (`/usr/bin/security`, built-in) | Linux libsecret (`secret-tool` via `libsecret-tools`) | Windows Credential Manager (`advapi32.dll`, built-in).
- **No keyring?** Set `NIFTY_ACCESS_TOKEN` as a fallback (no refresh).

## Refresh

Every authenticated command goes through token resolution. If the cached `expires_at` is within 60 seconds of now, the CLI calls `POST /oauth/token` (`grant_type=refresh_token`) and writes the rotated tokens back before returning the new access token.

`NIFTY_ACCESS_TOKEN` short-circuits this path entirely — no keyring access, no refresh.

## Subcommands

### login

> Add a Nifty account credential via OAuth

```
Usage:   nifty auth login

Options:

  -h, --help                 - Show this help.
  --account        <slug>    - Target account (uses stored credentials)
  --client-id      <id>      - OAuth Client ID
  --client-secret  <secret>  - OAuth Client Secret
  --authorize-url  <url>     - OAuth Authorize URL
  --redirect-uri   <uri>     - OAuth Redirect URI
  --code           <code>    - Authorization code from the redirect URL (skips the paste prompt)
  --no-browser               - Do not open the authorize URL automatically
```

The four OAuth values can also come from `NIFTY_CLIENT_ID`, `NIFTY_CLIENT_SECRET`, `NIFTY_AUTHORIZE_URL`, `NIFTY_REDIRECT_URI` env vars. `--code` lets you bypass the interactive paste prompt for fully scripted flows (you still need to obtain the code by hitting the Authorize URL yourself).

#### CI-friendly login

```bash
export NIFTY_CLIENT_ID="..."
export NIFTY_CLIENT_SECRET="..."
export NIFTY_AUTHORIZE_URL="https://..."
export NIFTY_REDIRECT_URI="https://..."
nifty auth login --no-browser
```

You'll still need to paste the authorization code interactively unless you wire up your own redirect listener and pass `--code`.

### logout

> Remove a Nifty account credential

```
Usage:   nifty auth logout [account]

Options:

  -h, --help           - Show this help.
  --account    <slug>  - Target account (uses stored credentials)
  -f, --force          - Skip confirmation prompt
```

If `[account]` is omitted and only one account is configured, that account is removed (after confirmation). With multiple accounts, the CLI prompts for which to remove. Use `-f` to skip the confirmation in scripts.

### list

> List configured accounts

```
Usage:   nifty auth list

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
```

Shows all account slugs registered in `credentials.toml`, with a marker on the default.

### default

> Set the default account

```
Usage:   nifty auth default [account]

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
```

If `[account]` is provided, that slug is set as the default. Otherwise the CLI prompts interactively.

### whoami

> Print information about the authenticated user

```
Usage:   nifty auth whoami

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
```

Calls `GET /api/v1.0/users/me` and prints the user's identity (email, name, team / workspace context). Useful for verifying that login succeeded and that the right account is active.

### status

> Print authentication status (account + storage backend)

```
Usage:   nifty auth status

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
```

Combines `whoami` with diagnostic info about which keyring backend is in use and where credentials.toml lives.

### token

> Print the resolved access token

```
Usage:   nifty auth token

Options:

  -h, --help          - Show this help.
  --account   <slug>  - Target account (uses stored credentials)
```

Prints the bearer token after refresh (if needed). Useful for hitting the API with `curl` directly:

```bash
curl -s https://openapi.niftypm.com/api/v1.0/projects \
  -H "Authorization: Bearer $(nifty auth token)" | jq
```

Be careful piping this anywhere durable — the token is sensitive and short-lived (typically 1h before refresh).
