import { assertEquals, assertRejects } from "@std/assert"
import { streamFile } from "../../../src/commands/download/download-shared.ts"
import { ApiResponseError } from "../../../src/utils/errors.ts"

interface FetchCall {
  url: string
  headers: Record<string, string>
}

interface FetchStub {
  calls: FetchCall[]
  response: Response | (() => Response)
}

function stubFetch(stub: FetchStub) {
  const original = globalThis.fetch
  globalThis.fetch = (input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url
    const headers: Record<string, string> = {}
    const rawHeaders = init?.headers ?? {}
    if (rawHeaders instanceof Headers) {
      rawHeaders.forEach((v, k) => (headers[k.toLowerCase()] = v))
    } else if (Array.isArray(rawHeaders)) {
      for (const [k, v] of rawHeaders) headers[k.toLowerCase()] = v
    } else {
      for (const [k, v] of Object.entries(rawHeaders)) {
        headers[k.toLowerCase()] = v as string
      }
    }
    stub.calls.push({ url, headers })
    return Promise.resolve(
      typeof stub.response === "function" ? stub.response() : stub.response,
    )
  }
  return () => {
    globalThis.fetch = original
  }
}

Deno.test("streamFile writes the response bytes to disk", async () => {
  const tmp = await Deno.makeTempDir()
  const path = `${tmp}/out.bin`
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const stub: FetchStub = {
    calls: [],
    response: new Response(bytes as BodyInit, {
      status: 200,
      headers: { "content-type": "image/png" },
    }),
  }
  const restore = stubFetch(stub)
  try {
    const result = await streamFile("https://example.com/d/abc", path)
    assertEquals(result.contentType, "image/png")
    const written = await Deno.readFile(path)
    assertEquals(written, bytes)
  } finally {
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("streamFile does not attach Authorization header", async () => {
  const tmp = await Deno.makeTempDir()
  const path = `${tmp}/out.bin`
  const stub: FetchStub = {
    calls: [],
    response: new Response(new Uint8Array([0x00]) as BodyInit, { status: 200 }),
  }
  const restore = stubFetch(stub)
  try {
    await streamFile("https://example.com/d/abc", path)
    assertEquals(stub.calls.length, 1)
    const headers = stub.calls[0].headers
    assertEquals("authorization" in headers, false)
    assertEquals(typeof headers["user-agent"], "string")
  } finally {
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("streamFile throws ApiResponseError on non-2xx", async () => {
  const tmp = await Deno.makeTempDir()
  const path = `${tmp}/out.bin`
  const stub: FetchStub = {
    calls: [],
    response: new Response("not found", { status: 404 }),
  }
  const restore = stubFetch(stub)
  try {
    await assertRejects(
      () => streamFile("https://example.com/d/missing", path),
      ApiResponseError,
    )
  } finally {
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})
