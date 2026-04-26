import { assertEquals } from "@std/assert"
import { taskApiControllerGetTasks } from "../../../src/__codegen__/sdk.gen.ts"
import type { TaskResponse } from "../../../src/__codegen__/types.gen.ts"
import { fetchAllItems, unwrapSdk } from "../../../src/utils/api.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  calls: number
  urls: string[]
  pages: Array<unknown>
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

/**
 * Mirrors the response-shape fallback used by task-list: spec says
 * `tasks`, but `items` may also appear. Production code passes the same
 * adapter into fetchAllItems.
 */
async function fetchTasks(projectId: string): Promise<TaskResponse[]> {
  return await fetchAllItems<TaskResponse>(
    async (offset, limit) => {
      const data = await unwrapSdk(
        taskApiControllerGetTasks({
          query: {
            project_id: projectId,
            offset: String(offset),
            limit: String(limit),
          },
        }),
      )
      const raw = data as
        & { items?: TaskResponse[]; tasks?: TaskResponse[] }
        & { hasMore: boolean }
      return {
        items: raw.items ?? raw.tasks ?? [],
        hasMore: raw.hasMore,
      }
    },
  )
}

Deno.test("task list paginates across multiple pages with `tasks` key", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    pages: [
      {
        tasks: [{ id: "t1" }, { id: "t2" }],
        hasMore: true,
      },
      {
        tasks: [{ id: "t3" }],
        hasMore: false,
      },
    ],
  }
  const restore = stubFetch(stub)
  try {
    const items = await fetchTasks("proj-1")
    assertEquals(items.length, 3)
    assertEquals(stub.calls, 2)
    assertEquals(stub.urls[0].includes("project_id=proj-1"), true)
  } finally {
    restore()
  }
})

Deno.test("task list accepts `items` key as fallback", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    pages: [
      {
        items: [{ id: "t1" }],
        hasMore: false,
      },
    ],
  }
  const restore = stubFetch(stub)
  try {
    const items = await fetchTasks("proj-1")
    assertEquals(items.length, 1)
    assertEquals((items[0] as Record<string, unknown>).id, "t1")
  } finally {
    restore()
  }
})
