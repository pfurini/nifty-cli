import { assertEquals, assertRejects } from "@std/assert"
import {
  looksLikeTaskNiceId,
  resolveTaskId,
} from "../../../src/commands/task/task-resolve.ts"
import { NotFoundError } from "../../../src/utils/errors.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  calls: number
  urls: string[]
  pages: Array<{ items?: unknown[]; tasks?: unknown[]; hasMore: boolean }>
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
    if (!url.includes("/api/v1.0/tasks")) {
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

Deno.test("looksLikeTaskNiceId matches PROJ-N identifiers", () => {
  assertEquals(looksLikeTaskNiceId("LXP-1"), true)
  assertEquals(looksLikeTaskNiceId("EPL-123"), true)
  assertEquals(looksLikeTaskNiceId("AB12-99"), true)
  assertEquals(looksLikeTaskNiceId("LXP"), false)
  assertEquals(looksLikeTaskNiceId("lxp-1"), false)
  assertEquals(looksLikeTaskNiceId("LXP-"), false)
  assertEquals(looksLikeTaskNiceId("abc-def-1234567890"), false)
})

Deno.test("resolveTaskId returns full id unchanged when input is not a nice_id", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = { calls: 0, urls: [], pages: [] }
  const restore = stubFetch(stub)
  try {
    const fullId = "task-abc-1234567890xyz"
    const id = await resolveTaskId(fullId)
    assertEquals(id, fullId)
    assertEquals(stub.calls, 0)
  } finally {
    restore()
  }
})

Deno.test("resolveTaskId resolves nice_id to full id (workspace-wide)", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    pages: [
      {
        tasks: [
          { id: "task-other", nice_id: "LXP-2" },
          { id: "task-target", nice_id: "LXP-1" },
        ],
        hasMore: false,
      },
    ],
  }
  const restore = stubFetch(stub)
  try {
    const id = await resolveTaskId("LXP-1")
    assertEquals(id, "task-target")
    assertEquals(stub.calls, 1)
    // No project_id sent when no project hint provided
    const url = stub.urls[0]
    assertEquals(url.includes("project_id"), false)
  } finally {
    restore()
  }
})

Deno.test("resolveTaskId scopes lookup with project_id when provided", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    pages: [
      {
        tasks: [{ id: "task-1", nice_id: "LXP-1" }],
        hasMore: false,
      },
    ],
  }
  const restore = stubFetch(stub)
  try {
    const id = await resolveTaskId("LXP-1", { projectId: "proj-xyz" })
    assertEquals(id, "task-1")
    const url = stub.urls[0]
    assertEquals(url.includes("project_id=proj-xyz"), true)
  } finally {
    restore()
  }
})

Deno.test("resolveTaskId throws NotFoundError when nice_id is not in workspace", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    pages: [
      {
        tasks: [{ id: "task-other", nice_id: "LXP-99" }],
        hasMore: false,
      },
    ],
  }
  const restore = stubFetch(stub)
  try {
    await assertRejects(
      () => resolveTaskId("LXP-1"),
      NotFoundError,
      "task not found: LXP-1",
    )
  } finally {
    restore()
  }
})
