import { parse, stringify } from "@std/toml"
import { dirname, join } from "@std/path"
import { ensureDir } from "@std/fs"
import { yellow } from "@std/fmt/colors"
import { deletePassword, getPassword, setPassword } from "./keyring/index.ts"

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Public, non-sensitive metadata about an account. Lives in credentials.toml.
 */
export interface AccountMetadata {
  client_id: string
  authorize_url: string
  redirect_uri: string
}

/**
 * The keyring blob: sensitive auth state for one account.
 * One JSON blob is stored per account in the system keyring under service `nifty-cli`.
 */
export interface TokenBundle {
  client_secret: string
  access_token: string
  refresh_token: string
  /** Unix seconds; computed from `expires_in` at refresh time. */
  expires_at: number
  /** Raw scope string returned by Nifty. */
  scopes: string
}

export interface Credentials {
  default?: string
  accounts: string[]
  metadata: Record<string, AccountMetadata>
}

let credentials: Credentials = { accounts: [], metadata: {} }

const tokenCache = new Map<string, TokenBundle>()

/**
 * Get the path to the credentials file.
 * Follows XDG Base Directory Specification on Unix-like systems,
 * and uses APPDATA on Windows.
 */
export function getCredentialsPath(): string | null {
  if (Deno.build.os === "windows") {
    const appData = Deno.env.get("APPDATA")
    if (appData) {
      return join(appData, "nifty", "credentials.toml")
    }
  } else {
    const xdgConfigHome = Deno.env.get("XDG_CONFIG_HOME")
    const homeDir = Deno.env.get("HOME")
    if (xdgConfigHome) {
      return join(xdgConfigHome, "nifty", "credentials.toml")
    } else if (homeDir) {
      return join(homeDir, ".config", "nifty", "credentials.toml")
    }
  }
  return null
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string")
}

function parseMetadata(value: unknown): AccountMetadata | null {
  if (typeof value !== "object" || value == null) return null
  const obj = value as Record<string, unknown>
  if (
    typeof obj.client_id !== "string" ||
    typeof obj.authorize_url !== "string" ||
    typeof obj.redirect_uri !== "string"
  ) {
    return null
  }
  return {
    client_id: obj.client_id,
    authorize_url: obj.authorize_url,
    redirect_uri: obj.redirect_uri,
  }
}

function parseCredentials(parsed: Record<string, unknown>): Credentials {
  const accounts = isStringArray(parsed.accounts)
    ? [...new Set(parsed.accounts)]
    : []

  const defaultAcc = typeof parsed.default === "string"
    ? parsed.default
    : undefined
  const defaultIsValid = defaultAcc != null && accounts.includes(defaultAcc)

  if (defaultAcc != null && !defaultIsValid) {
    console.error(
      yellow(
        `Warning: Default account "${defaultAcc}" is not in the accounts list. ` +
          `Run \`nifty auth default <account>\` to set a valid default.`,
      ),
    )
  }

  const metadata: Record<string, AccountMetadata> = {}
  const rawMeta = parsed.accounts_meta
  if (typeof rawMeta === "object" && rawMeta != null) {
    for (const [slug, value] of Object.entries(rawMeta)) {
      const meta = parseMetadata(value)
      if (meta) metadata[slug] = meta
    }
  }

  return {
    default: defaultIsValid ? defaultAcc : undefined,
    accounts,
    metadata,
  }
}

async function populateKeyringCache(accounts: string[]): Promise<void> {
  await Promise.all(accounts.map(async (slug) => {
    try {
      const raw = await getPassword(slug)
      if (raw != null) {
        try {
          const bundle = JSON.parse(raw) as TokenBundle
          tokenCache.set(slug, bundle)
        } catch (err) {
          console.error(
            yellow(
              `Warning: Keyring entry for account "${slug}" is not valid JSON: ${
                errorDetail(err)
              }. Run \`nifty auth login\` to re-authenticate.`,
            ),
          )
        }
      } else {
        console.error(
          yellow(
            `Warning: No keyring entry for account "${slug}". Run \`nifty auth login\` to re-authenticate.`,
          ),
        )
      }
    } catch (error) {
      console.error(
        yellow(
          `Warning: Failed to read keyring for account "${slug}": ${
            errorDetail(error)
          }`,
        ),
      )
    }
  }))
}

export async function loadCredentials(): Promise<Credentials> {
  const path = getCredentialsPath()
  if (!path) {
    return { accounts: [], metadata: {} }
  }

  let file: string
  try {
    file = await Deno.readTextFile(path)
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      return { accounts: [], metadata: {} }
    }
    throw new Error(
      `Failed to read credentials file at ${path}: ${errorDetail(error)}`,
    )
  }

  let parsed: Record<string, unknown>
  try {
    parsed = parse(file) as Record<string, unknown>
  } catch (error) {
    throw new Error(
      `Failed to parse credentials file at ${path}. The file may be corrupted.\n` +
        `You can delete it and re-authenticate with \`nifty auth login\`.\n` +
        `Parse error: ${errorDetail(error)}`,
    )
  }

  tokenCache.clear()

  credentials = parseCredentials(parsed)
  await populateKeyringCache(credentials.accounts)

  return credentials
}

async function saveCredentials(): Promise<void> {
  const path = getCredentialsPath()
  if (!path) {
    throw new Error("Could not determine credentials path")
  }

  const dir = dirname(path)
  await ensureDir(dir)

  // Stable serialization: default first, then sorted accounts list, then per-account metadata.
  const ordered: Record<string, unknown> = {}
  if (credentials.default != null) {
    ordered.default = credentials.default
  }
  ordered.accounts = [...credentials.accounts].sort()

  const meta: Record<string, AccountMetadata> = {}
  for (const slug of ordered.accounts as string[]) {
    const m = credentials.metadata[slug]
    if (m) meta[slug] = m
  }
  ordered.accounts_meta = meta

  await Deno.writeTextFile(path, stringify(ordered))
}

/**
 * Add or update an account.
 * If this is the first account, it becomes the default.
 */
export async function addAccount(
  slug: string,
  bundle: TokenBundle,
  metadata: AccountMetadata,
): Promise<void> {
  try {
    await setPassword(slug, JSON.stringify(bundle))
  } catch (error) {
    throw new Error(
      `Failed to store token bundle in system keyring for account "${slug}": ${
        errorDetail(error)
      }`,
    )
  }

  tokenCache.set(slug, bundle)

  const isNew = !credentials.accounts.includes(slug)
  if (isNew) {
    credentials.accounts.push(slug)
  }
  credentials.metadata[slug] = metadata

  if (isNew && credentials.accounts.length === 1) {
    credentials.default = slug
  }

  await saveCredentials()
}

/**
 * Update only the token bundle for an existing account, leaving metadata untouched.
 * Used by the refresh flow.
 */
export async function updateAccountTokens(
  slug: string,
  bundle: TokenBundle,
): Promise<void> {
  try {
    await setPassword(slug, JSON.stringify(bundle))
  } catch (error) {
    throw new Error(
      `Failed to store token bundle in system keyring for account "${slug}": ${
        errorDetail(error)
      }`,
    )
  }
  tokenCache.set(slug, bundle)
}

export async function removeAccount(slug: string): Promise<void> {
  try {
    await deletePassword(slug)
  } catch (error) {
    throw new Error(
      `Failed to remove token bundle from system keyring for account "${slug}": ${
        errorDetail(error)
      }`,
    )
  }
  tokenCache.delete(slug)

  credentials.accounts = credentials.accounts.filter((a) => a !== slug)
  delete credentials.metadata[slug]

  if (credentials.default === slug) {
    credentials.default = credentials.accounts[0]
  }

  await saveCredentials()
}

export async function setDefaultAccount(slug: string): Promise<void> {
  if (!credentials.accounts.includes(slug)) {
    throw new Error(`Account "${slug}" not found in credentials`)
  }
  credentials.default = slug
  await saveCredentials()
}

export function getAccountTokenBundle(slug?: string): TokenBundle | undefined {
  if (slug != null) {
    return tokenCache.get(slug)
  }
  if (credentials.default != null) {
    return tokenCache.get(credentials.default)
  }
  return undefined
}

export function getAccountMetadata(slug: string): AccountMetadata | undefined {
  return credentials.metadata[slug]
}

export function getDefaultAccount(): string | undefined {
  return credentials.default
}

export function getAccounts(): string[] {
  return [...credentials.accounts]
}

export function hasAccount(slug: string): boolean {
  return credentials.accounts.includes(slug)
}

/**
 * Pick an account slug from a `/users/me` response payload.
 *
 * Resolution order (per phase 1 plan):
 *   1. `<email>@<teamSlug>` if response includes a team URL slug
 *      (`team.url_slug`, `workspace.slug`, `workspace.url_slug`, `team.slug`).
 *      Mirrors Linear's workspace flavor: same email in different teams stays distinct.
 *   2. `email` if present
 *   3. `id` as last resort
 */
export function deriveAccountSlug(meResponse: unknown): string {
  if (typeof meResponse !== "object" || meResponse == null) {
    throw new Error(
      "Cannot derive account slug: /users/me response is not an object",
    )
  }
  const me = meResponse as Record<string, unknown>

  const teamSlug = pickFirstString(me, [
    ["team", "url_slug"],
    ["team", "slug"],
    ["workspace", "url_slug"],
    ["workspace", "slug"],
  ])
  const email = typeof me.email === "string" ? me.email : undefined
  if (teamSlug && email) {
    return `${email}@${teamSlug}`
  }
  if (email) return email

  if (typeof me.id === "string") return me.id
  if (typeof me.id === "number") return String(me.id)

  throw new Error(
    "Cannot derive account slug: /users/me response has no usable id, email, or team slug",
  )
}

function pickFirstString(
  obj: Record<string, unknown>,
  paths: ReadonlyArray<readonly string[]>,
): string | undefined {
  for (const path of paths) {
    let cur: unknown = obj
    let ok = true
    for (const key of path) {
      if (typeof cur !== "object" || cur == null) {
        ok = false
        break
      }
      cur = (cur as Record<string, unknown>)[key]
    }
    if (ok && typeof cur === "string" && cur.length > 0) {
      return cur
    }
  }
  return undefined
}

// Load credentials at startup
await loadCredentials()
