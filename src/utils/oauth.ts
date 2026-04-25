import { encodeBase64 } from "@std/encoding/base64"
import { NIFTY_API_BASE_URL } from "../const.ts"
import { ApiResponseError, apiResponseErrorFromResponse } from "./errors.ts"

export interface TokenResponse {
  access_token: string
  token_type: string
  refresh_token: string
  expires_in: number
  scope: string
}

interface BasicAuthInputs {
  client_id: string
  client_secret: string
}

interface BuildAuthorizeUrlInputs {
  authorize_url: string
  client_id: string
  redirect_uri: string
  scopes: readonly string[]
  state?: string
}

/**
 * Build the user-facing OAuth authorize URL with our default query parameters.
 * Preserves any query string the user supplied in `authorize_url`.
 */
export function buildAuthorizeUrl(inputs: BuildAuthorizeUrlInputs): string {
  const url = new URL(inputs.authorize_url)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("client_id", inputs.client_id)
  url.searchParams.set("redirect_uri", inputs.redirect_uri)
  url.searchParams.set("scope", inputs.scopes.join(" "))
  if (inputs.state) {
    url.searchParams.set("state", inputs.state)
  }
  return url.toString()
}

function basicAuthHeader(inputs: BasicAuthInputs): string {
  return "Basic " + encodeBase64(`${inputs.client_id}:${inputs.client_secret}`)
}

function getOAuthTokenEndpoint(): string {
  return `${NIFTY_API_BASE_URL}/oauth/token`
}

async function postOAuthToken(
  body: Record<string, unknown>,
  basicAuth: BasicAuthInputs,
): Promise<TokenResponse> {
  const response = await fetch(getOAuthTokenEndpoint(), {
    method: "POST",
    headers: {
      "Authorization": basicAuthHeader(basicAuth),
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    throw await apiResponseErrorFromResponse(response, {
      message: `OAuth token request failed (HTTP ${response.status})`,
    })
  }

  let data: unknown
  try {
    data = await response.json()
  } catch (err) {
    throw new ApiResponseError(
      response.status,
      response.statusText,
      "<unparseable JSON>",
      {
        message: "OAuth token endpoint returned non-JSON response",
        cause: err,
      },
    )
  }

  return validateTokenResponse(data)
}

function validateTokenResponse(data: unknown): TokenResponse {
  if (typeof data !== "object" || data == null) {
    throw new Error("OAuth token response was not an object")
  }
  const obj = data as Record<string, unknown>
  if (
    typeof obj.access_token !== "string" ||
    typeof obj.token_type !== "string" ||
    typeof obj.refresh_token !== "string" ||
    typeof obj.expires_in !== "number"
  ) {
    throw new Error(
      `OAuth token response missing required fields (got: ${
        JSON.stringify(Object.keys(obj))
      })`,
    )
  }
  const scope = typeof obj.scope === "string" ? obj.scope : ""
  return {
    access_token: obj.access_token,
    token_type: obj.token_type,
    refresh_token: obj.refresh_token,
    expires_in: obj.expires_in,
    scope,
  }
}

interface ExchangeCodeInputs extends BasicAuthInputs {
  code: string
  redirect_uri: string
}

/**
 * Exchange an authorization_code for an access token + refresh token.
 *
 * Nifty's OpenAPI marks `refresh_token` as required on `GenerateRefreshToken`
 * even for the initial exchange, which is almost certainly an OpenAPI mistake.
 * We try without it first; if the server returns 400 we retry with `refresh_token: ""`.
 */
export async function exchangeCode(
  inputs: ExchangeCodeInputs,
): Promise<TokenResponse> {
  const { code, redirect_uri, client_id, client_secret } = inputs
  try {
    return await postOAuthToken(
      { grant_type: "authorization_code", code, redirect_uri },
      { client_id, client_secret },
    )
  } catch (err) {
    if (err instanceof ApiResponseError && err.status === 400) {
      return await postOAuthToken(
        {
          grant_type: "authorization_code",
          code,
          redirect_uri,
          refresh_token: "",
        },
        { client_id, client_secret },
      )
    }
    throw err
  }
}

interface RefreshAccessTokenInputs extends BasicAuthInputs {
  refresh_token: string
}

export async function refreshAccessToken(
  inputs: RefreshAccessTokenInputs,
): Promise<TokenResponse> {
  const { refresh_token, client_id, client_secret } = inputs
  return await postOAuthToken(
    { grant_type: "refresh_token", refresh_token },
    { client_id, client_secret },
  )
}
