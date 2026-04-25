import { assertEquals, assertRejects } from "@std/assert"
import {
  looksLikeNiceId,
  resolveProjectId,
} from "../../../src/commands/project/project-resolve.ts"
import { NotFoundError } from "../../../src/utils/errors.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  calls: number
  pages: Array<{ items: unknown[]; hasMore: boolean }>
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
    if (!url.includes("/api/v1.0/projects")) {
      return Promise.resolve(
        new Response(JSON.stringify({ error: "unexpected" }), { status: 500 }),
      )
    }
    const page = stub.pages.shift() ?? { items: [], hasMore: false }
    return Promise.resolve(
      new Response(JSON.stringify(page), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    )
  }
  return () => {
    globalThis.fetch = original
  }
}

Deno.test("looksLikeNiceId matches short uppercase identifiers", () => {
  assertEquals(looksLikeNiceId("MK"), true)
  assertEquals(looksLikeNiceId("ABCDE"), true)
  assertEquals(looksLikeNiceId("AB12"), true)
  assertEquals(looksLikeNiceId("A"), false)
  assertEquals(looksLikeNiceId("ABCDEF"), false)
  assertEquals(looksLikeNiceId("abc"), false)
  assertEquals(looksLikeNiceId("abc-def-1234567890"), false)
})

Deno.test("resolveProjectId returns full id unchanged when input is not a nice_id", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = { calls: 0, pages: [] }
  const restore = stubFetch(stub)
  try {
    const fullId = "abc-def-1234567890xyz"
    const id = await resolveProjectId(fullId)
    assertEquals(id, fullId)
    assertEquals(stub.calls, 0)
  } finally {
    restore()
  }
})

Deno.test("resolveProjectId resolves nice_id to full id", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    pages: [
      {
        items: [
          { id: "proj-other", nice_id: "OT" },
          { id: "proj-mk", nice_id: "MK" },
        ],
        hasMore: false,
      },
    ],
  }
  const restore = stubFetch(stub)
  try {
    const id = await resolveProjectId("MK")
    assertEquals(id, "proj-mk")
    assertEquals(stub.calls, 1)
  } finally {
    restore()
  }
})

Deno.test("resolveProjectId throws NotFoundError when nice_id is not in workspace", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    pages: [
      {
        items: [{ id: "proj-other", nice_id: "OT" }],
        hasMore: false,
      },
    ],
  }
  const restore = stubFetch(stub)
  try {
    await assertRejects(
      () => resolveProjectId("MK"),
      NotFoundError,
      "project not found: MK",
    )
  } finally {
    restore()
  }
})
