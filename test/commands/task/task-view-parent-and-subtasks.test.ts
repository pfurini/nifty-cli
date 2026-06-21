import { assertEquals, assertStringIncludes } from "@std/assert"
import { runTaskView } from "../../../src/commands/task/task-view.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

type TaskBody = Record<string, unknown>

interface TaskEntry {
  body: TaskBody
  delayMs?: number
}

interface FetchStub {
  taskBodies: Map<string, TaskEntry>
  listPages: Array<{ body: unknown; delayMs?: number }>
  urls: string[]
}

function stubFetch(stub: FetchStub) {
  const original = globalThis.fetch
  globalThis.fetch = async (input: Request | URL | string) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url
    stub.urls.push(url)
    const single = url.match(/\/api\/v1\.0\/tasks\/([^?]+)/)
    if (single) {
      const id = single[1]
      const entry = stub.taskBodies.get(id)
      if (!entry) {
        return new Response(JSON.stringify({ error: "not found" }), {
          status: 404,
        })
      }
      if (entry.delayMs) {
        await new Promise((r) => setTimeout(r, entry.delayMs))
      }
      return new Response(JSON.stringify(entry.body), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }
    if (url.includes("/api/v1.0/tasks")) {
      const entry = stub.listPages.shift() ??
        { body: { items: [], hasMore: false } }
      if (entry.delayMs) {
        await new Promise((r) => setTimeout(r, entry.delayMs))
      }
      return new Response(JSON.stringify(entry.body), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }
    return new Response(JSON.stringify({ error: "unexpected" }), {
      status: 500,
    })
  }
  return () => {
    globalThis.fetch = original
  }
}

function captureStdio() {
  const out: string[] = []
  const origLog = console.log
  console.log = (...args: unknown[]) => {
    out.push(args.map((a) => String(a)).join(" "))
  }
  return {
    stdout: () => out.join("\n"),
    restore: () => {
      console.log = origLog
    },
  }
}

const TARGET: TaskBody = {
  id: "target",
  nice_id: "LXP-50",
  name: "Both ways",
  description: "",
  project: "proj-1",
  task: "real-parent",
  total_subtasks: 1,
  completed_subtasks: 0,
}

const REAL_PARENT: TaskBody = {
  id: "real-parent",
  nice_id: "LXP-1",
  name: "Real parent",
  project: "proj-1",
  task_group: "tg-1",
  total_subtasks: 1,
}

const TARGET_CHILD: TaskBody = {
  id: "target-child",
  nice_id: "LXP-77",
  name: "Target's child",
  project: "proj-1",
  task: "target",
  completed: false,
}

Deno.test("task view renders both Parent line and Subtasks block when both apply", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    taskBodies: new Map([
      ["target", { body: TARGET }],
      ["real-parent", { body: REAL_PARENT }],
    ]),
    listPages: [
      { body: { items: [TARGET, TARGET_CHILD], hasMore: false } },
    ],
    urls: [],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await runTaskView("target", { json: false })
    const out = cap.stdout()
    assertStringIncludes(out, "Parent: LXP-1")
    assertStringIncludes(out, "Subtasks (1)")
    assertStringIncludes(out, "LXP-77")
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task view --json includes both parent and subtasks sidecars", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    taskBodies: new Map([
      ["target", { body: TARGET }],
      ["real-parent", { body: REAL_PARENT }],
    ]),
    listPages: [
      { body: { items: [TARGET, TARGET_CHILD], hasMore: false } },
    ],
    urls: [],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await runTaskView("target", { json: true })
    const json = JSON.parse(cap.stdout()) as Record<string, unknown> & {
      parent: Record<string, unknown>
      subtasks: Array<Record<string, unknown>>
    }
    assertEquals(json.parent.nice_id, "LXP-1")
    assertEquals(json.subtasks.length, 1)
    assertEquals(json.subtasks[0].nice_id, "LXP-77")
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task view fetches parent and subtasks list in parallel", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    taskBodies: new Map([
      ["target", { body: TARGET }],
      ["real-parent", { body: REAL_PARENT, delayMs: 50 }],
    ]),
    listPages: [
      {
        body: { items: [TARGET, TARGET_CHILD], hasMore: false },
        delayMs: 50,
      },
    ],
    urls: [],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    const start = performance.now()
    await runTaskView("target", { json: true })
    const elapsed = performance.now() - start
    // Serialised would be 100+ ms; parallel should be < 90 ms.
    if (elapsed >= 90) {
      throw new Error(`Expected parallel fetches (<90ms), got ${elapsed}ms`)
    }
  } finally {
    cap.restore()
    restoreFetch()
  }
})
