import { assertEquals } from "@std/assert"
import { folderApiControllerGetChildren } from "../../../src/__codegen__/sdk.gen.ts"
import { unwrapSdk } from "../../../src/utils/api.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  calls: number
  urls: string[]
  body: unknown
}

function stubFetch(stub: FetchStub) {
  const original = globalThis.fetch
  globalThis.fetch = (input: Request | URL | string) => {
    stub.calls++
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url
    stub.urls.push(url)
    if (!url.includes("/api/v2.0/folders")) {
      return Promise.resolve(
        new Response(JSON.stringify({ error: "unexpected" }), { status: 500 }),
      )
    }
    return Promise.resolve(
      new Response(JSON.stringify(stub.body), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    )
  }
  return () => {
    globalThis.fetch = original
  }
}

Deno.test("folder list calls v2 children endpoint with project_id and folder_id", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    body: { items: [], hasMore: false },
  }
  const restore = stubFetch(stub)
  try {
    await unwrapSdk(
      folderApiControllerGetChildren({
        query: {
          project_id: "proj-xyz",
          folder_id: "folder-abc",
          offset: 0,
          limit: 100,
        },
      }),
    )
    assertEquals(stub.calls, 1)
    const url = stub.urls[0]
    assertEquals(url.includes("/api/v2.0/folders"), true)
    assertEquals(url.includes("project_id=proj-xyz"), true)
    assertEquals(url.includes("folder_id=folder-abc"), true)
  } finally {
    restore()
  }
})

Deno.test("folder list accepts empty folder_id (project root)", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    body: { items: [], hasMore: false },
  }
  const restore = stubFetch(stub)
  try {
    await unwrapSdk(
      folderApiControllerGetChildren({
        query: {
          project_id: "proj-xyz",
          folder_id: "",
          offset: 0,
          limit: 100,
        },
      }),
    )
    const url = stub.urls[0]
    assertEquals(url.includes("project_id=proj-xyz"), true)
    assertEquals(url.includes("folder_id="), true)
  } finally {
    restore()
  }
})
