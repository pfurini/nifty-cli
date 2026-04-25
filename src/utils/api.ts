import denoConfig from "../../deno.json" with { type: "json" }
import { NIFTY_API_BASE_URL } from "../const.ts"
import { client } from "../__codegen__/client.gen.ts"
import { getCliAccount, getOption } from "../config.ts"
import {
  getAccountMetadata,
  getAccounts,
  getAccountTokenBundle,
  getDefaultAccount,
  type TokenBundle,
  updateAccountTokens,
} from "../credentials.ts"
import { refreshAccessToken } from "./oauth.ts"
import {
  ApiResponseError,
  apiResponseErrorFromResponse,
  AuthError,
} from "./errors.ts"

export const userAgent = `nifty-cli/${denoConfig.version}`

/** Refresh tokens this many seconds before they actually expire. */
const REFRESH_LEEWAY_SECONDS = 60

/**
 * Resolve which account slug to use for an authenticated call, applying the
 * standard precedence:
 *
 *   --account flag → NIFTY_ACCOUNT env → config (project / global) → default
 *
 * Throws AuthError when no account can be resolved.
 */
export function resolveAccount(explicit?: string): string {
  const fromCli = explicit ?? getCliAccount()
  if (fromCli) return fromCli

  const fromConfig = getOption("account")
  if (fromConfig) return fromConfig

  const fallback = getDefaultAccount()
  if (fallback) return fallback

  const accounts = getAccounts()
  if (accounts.length === 0) {
    throw new AuthError("No accounts configured", {
      suggestion: "Run `nifty auth login` to add an account.",
    })
  }
  throw new AuthError("Could not determine which account to use", {
    suggestion:
      "Pass --account <slug>, set NIFTY_ACCOUNT, or run `nifty auth default <slug>`.",
  })
}

function isExpired(
  bundle: TokenBundle,
  leewaySeconds = REFRESH_LEEWAY_SECONDS,
): boolean {
  const nowSec = Math.floor(Date.now() / 1000)
  return nowSec + leewaySeconds >= bundle.expires_at
}

/**
 * Apply a fresh `TokenResponse` (from the OAuth endpoint) to an existing
 * bundle. Always replaces the refresh_token in case Nifty rotates it.
 */
export function mergeTokenResponse(
  prev: TokenBundle,
  response: {
    access_token: string
    refresh_token: string
    expires_in: number
    scope: string
  },
): TokenBundle {
  const nowSec = Math.floor(Date.now() / 1000)
  return {
    ...prev,
    access_token: response.access_token,
    refresh_token: response.refresh_token || prev.refresh_token,
    expires_at: nowSec + response.expires_in,
    scopes: response.scope || prev.scopes,
  }
}

/**
 * Resolve the access token for an account, refreshing transparently if
 * the cached one is expired (or near-expired).
 *
 * Honors the NIFTY_ACCESS_TOKEN escape hatch: when set, returns it as-is
 * with no refresh, no keyring read.
 */
export async function getResolvedAccessToken(
  account?: string,
): Promise<string> {
  const envToken = Deno.env.get("NIFTY_ACCESS_TOKEN") ??
    getOption("access_token")
  if (envToken) return envToken

  const slug = resolveAccount(account)
  const bundle = getAccountTokenBundle(slug)
  if (!bundle) {
    throw new AuthError(
      `No token bundle in keyring for account "${slug}"`,
      { suggestion: `Run \`nifty auth login\` to authenticate "${slug}".` },
    )
  }

  if (!isExpired(bundle)) {
    return bundle.access_token
  }

  const meta = getAccountMetadata(slug)
  if (!meta) {
    throw new AuthError(
      `Cannot refresh token: missing OAuth app metadata for account "${slug}"`,
      { suggestion: `Run \`nifty auth login\` to re-authenticate "${slug}".` },
    )
  }

  const fresh = await refreshAccessToken({
    client_id: meta.client_id,
    client_secret: bundle.client_secret,
    refresh_token: bundle.refresh_token,
  })
  const updated = mergeTokenResponse(bundle, fresh)
  await updateAccountTokens(slug, updated)
  return updated.access_token
}

interface ApiFetchOptions {
  method?: string
  headers?: Record<string, string>
  body?: BodyInit | null
  account?: string
  /** Bearer token to use directly, bypassing the resolver. */
  accessToken?: string
}

/**
 * Authenticated fetch against the Nifty API. Handles base URL prefixing,
 * Authorization header injection, and User-Agent.
 *
 * Path may be:
 *   - absolute URL: used as-is
 *   - "/api/...": prefixed with NIFTY_API_BASE_URL
 */
export async function apiFetch(
  path: string,
  options: ApiFetchOptions = {},
): Promise<Response> {
  const url = path.startsWith("http") ? path : `${NIFTY_API_BASE_URL}${path}`
  const token = options.accessToken ??
    await getResolvedAccessToken(options.account)

  const headers: Record<string, string> = {
    "Authorization": `Bearer ${token}`,
    "User-Agent": userAgent,
    "Accept": "application/json",
    ...options.headers,
  }

  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body ?? null,
  })

  if (!response.ok) {
    throw await apiResponseErrorFromResponse(response, {
      message: `Nifty API request failed: ${
        options.method ?? "GET"
      } ${path} (HTTP ${response.status})`,
    })
  }

  return response
}

/**
 * Convenience wrapper: GET a JSON endpoint and return the parsed body.
 */
export async function apiGetJson<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const response = await apiFetch(path, { ...options, method: "GET" })
  try {
    return await response.json() as T
  } catch (err) {
    throw new ApiResponseError(
      response.status,
      response.statusText,
      "<unparseable JSON>",
      {
        message: `Nifty API returned non-JSON response from ${path}`,
        cause: err,
      },
    )
  }
}

/**
 * Fetch /api/v1.0/users/me for an account.
 * Returns the raw JSON body; phase 1 doesn't pin a TS type because the
 * OpenAPI spec doesn't describe the response shape.
 */
export async function fetchMe(options: ApiFetchOptions = {}): Promise<unknown> {
  return await apiGetJson("/api/v1.0/users/me", options)
}

/**
 * Wire the codegen SDK client to use our token resolver. Resolves the access
 * token at request time so refresh + the NIFTY_ACCESS_TOKEN escape hatch
 * keep working. Idempotent: safe to call from globalAction on every command.
 */
export function configureSdkClient(): void {
  client.setConfig({
    auth: async () => await getResolvedAccessToken(),
  })
}

interface SdkResult<T> {
  data?: T
  error?: unknown
  response?: Response
}

/**
 * Unwrap a fields-style SDK call result: returns `data` on success, or
 * throws `ApiResponseError` constructed from the underlying Response on
 * failure. Lets command code stay flat (no per-call error branching).
 */
export async function unwrapSdk<T>(
  promise: Promise<SdkResult<T>>,
  context?: string,
): Promise<T> {
  const result = await promise
  if (result.data !== undefined && result.error === undefined) {
    return result.data
  }
  const response = result.response
  const status = response?.status ?? 0
  const statusText = response?.statusText ?? ""
  let body = ""
  if (typeof result.error === "string") {
    body = result.error
  } else if (result.error != null) {
    try {
      body = JSON.stringify(result.error)
    } catch {
      body = String(result.error)
    }
  }
  throw new ApiResponseError(status, statusText, body, {
    message: context ?? `Nifty API request failed (HTTP ${status})`,
  })
}

/** Default API page size — Nifty caps list endpoints at 100. */
export const DEFAULT_PAGE_LIMIT = 100

/**
 * Auto-paginate a Nifty list endpoint until `hasMore` is false. The caller
 * supplies a closure that maps `(offset, limit)` to a single page; the helper
 * concatenates `items` across pages and stops when the API signals no more.
 *
 * Defends against an unexpected loop (empty page with `hasMore: true`) by
 * advancing offset whenever items are empty.
 */
export async function fetchAllItems<T>(
  fetchPage: (
    offset: number,
    limit: number,
  ) => Promise<{ items: T[]; hasMore: boolean }>,
  limit: number = DEFAULT_PAGE_LIMIT,
): Promise<T[]> {
  const all: T[] = []
  let offset = 0
  while (true) {
    const page = await fetchPage(offset, limit)
    const items = page.items ?? []
    all.push(...items)
    if (!page.hasMore) break
    if (items.length === 0) break
    offset += items.length
  }
  return all
}
