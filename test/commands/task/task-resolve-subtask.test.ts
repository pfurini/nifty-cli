import { assertEquals, assertStringIncludes } from "@std/assert"
import { resolveTaskId } from "../../../src/commands/task/task-resolve.ts"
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

Deno.test("resolveTaskId sends include_subtasks=true and resolves subtask nice_ids", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    pages: [
      {
        tasks: [
          { id: "parent-1", nice_id: "LXP-44" },
          { id: "sub-1", nice_id: "LXP-99", task: "parent-1" },
        ],
        hasMore: false,
      },
    ],
  }
  const restoreFetch = stubFetch(stub)
  try {
    const id = await resolveTaskId("LXP-99", { projectId: "proj-1" })
    assertEquals(id, "sub-1")
    assertStringIncludes(stub.urls[0], "include_subtasks=true")
  } finally {
    restoreFetch()
  }
})

Deno.test("resolveTaskId workspace-wide also passes include_subtasks=true", async () => {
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
  const restoreFetch = stubFetch(stub)
  try {
    const id = await resolveTaskId("LXP-1")
    assertEquals(id, "task-1")
    assertStringIncludes(stub.urls[0], "include_subtasks=true")
  } finally {
    restoreFetch()
  }
})
