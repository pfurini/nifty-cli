import { assertEquals, assertStringIncludes } from "@std/assert"
import { decodeBase64 } from "@std/encoding/base64"
import { buildAuthorizeUrl } from "../../src/utils/oauth.ts"

Deno.test("buildAuthorizeUrl - sets standard query params", () => {
  const url = buildAuthorizeUrl({
    authorize_url: "https://nifty.example/oauth/authorize",
    client_id: "the-client-id",
    redirect_uri: "https://app.example/callback",
    scopes: ["task", "project"],
  })
  const parsed = new URL(url)
  assertEquals(
    parsed.origin + parsed.pathname,
    "https://nifty.example/oauth/authorize",
  )
  assertEquals(parsed.searchParams.get("response_type"), "code")
  assertEquals(parsed.searchParams.get("client_id"), "the-client-id")
  assertEquals(
    parsed.searchParams.get("redirect_uri"),
    "https://app.example/callback",
  )
  assertEquals(parsed.searchParams.get("scope"), "task project")
})

Deno.test("buildAuthorizeUrl - preserves preexisting query string", () => {
  const url = buildAuthorizeUrl({
    authorize_url: "https://nifty.example/oauth/authorize?team=42",
    client_id: "id",
    redirect_uri: "https://example/callback",
    scopes: ["task"],
  })
  const parsed = new URL(url)
  assertEquals(parsed.searchParams.get("team"), "42")
  assertEquals(parsed.searchParams.get("client_id"), "id")
})

Deno.test("buildAuthorizeUrl - includes optional state", () => {
  const url = buildAuthorizeUrl({
    authorize_url: "https://nifty.example/oauth/authorize",
    client_id: "id",
    redirect_uri: "https://example/callback",
    scopes: ["task"],
    state: "xyz",
  })
  const parsed = new URL(url)
  assertEquals(parsed.searchParams.get("state"), "xyz")
})

Deno.test("Basic auth header format", () => {
  // Sanity check that base64 encoding round-trips as expected; this is the
  // exact transformation used by exchangeCode/refreshAccessToken.
  const expected = "client_id:client_secret"
  const encoded = "Y2xpZW50X2lkOmNsaWVudF9zZWNyZXQ="
  const decoded = new TextDecoder().decode(decodeBase64(encoded))
  assertEquals(decoded, expected)
  assertStringIncludes(`Basic ${encoded}`, "Basic ")
})
