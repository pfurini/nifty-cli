import { assertEquals, assertStringIncludes } from "@std/assert"
import { runTaskView } from "../../../src/commands/task/task-view.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

type TaskBody = Record<string, unknown>

interface FetchStub {
  calls: number
  urls: string[]
  taskBodies: Map<string, TaskBody>
  listPages: unknown[]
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
    const single = url.match(/\/api\/v1\.0\/tasks\/([^?]+)/)
    if (single) {
      const id = single[1]
      const body = stub.taskBodies.get(id)
      if (!body) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: "not found" }), {
            status: 404,
          }),
        )
      }
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
    }
    if (url.includes("/api/v1.0/tasks")) {
      const page = stub.listPages.shift() ?? { items: [], hasMore: false }
      return Promise.resolve(
        new Response(JSON.stringify(page), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
    }
    if (url.includes("/api/v1.0/members/")) {
      return Promise.resolve(
        new Response(JSON.stringify({ error: "missing" }), { status: 404 }),
      )
    }
    return Promise.resolve(
      new Response(JSON.stringify({ error: "unexpected" }), { status: 500 }),
    )
  }
  return () => {
    globalThis.fetch = original
  }
}

function captureStdio() {
  const out: string[] = []
  const err: string[] = []
  const origLog = console.log
  const origErr = console.error
  console.log = (...args: unknown[]) => {
    out.push(args.map((a) => String(a)).join(" "))
  }
  console.error = (...args: unknown[]) => {
    err.push(args.map((a) => String(a)).join(" "))
  }
  return {
    stdout: () => out.join("\n"),
    stderr: () => err.join("\n"),
    restore: () => {
      console.log = origLog
      console.error = origErr
    },
  }
}

const PARENT: TaskBody = {
  id: "parent-1",
  nice_id: "LXP-44",
  name: "Parent task",
  description: "",
  project: "proj-1",
  task_group: "tg-1",
  milestone: "m-1",
  total_subtasks: 1,
  completed_subtasks: 0,
  comments: 0,
}

const CHILD: TaskBody = {
  id: "child-1",
  nice_id: "LXP-99",
  name: "I am a child",
  description: "",
  project: "proj-1",
  task: "parent-1",
  total_subtasks: 0,
  completed_subtasks: 0,
  comments: 0,
}

const ORPHAN: TaskBody = {
  id: "orphan-1",
  nice_id: "LXP-50",
  name: "No parent here",
  description: "",
  project: "proj-1",
  task_group: "tg-1",
  total_subtasks: 0,
  completed_subtasks: 0,
  comments: 0,
}

Deno.test("task view child renders Parent line", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([
      ["child-1", CHILD],
      ["parent-1", PARENT],
    ]),
    listPages: [],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await runTaskView("child-1", { json: false })
    const out = cap.stdout()
    assertStringIncludes(out, "Parent: LXP-44")
    assertStringIncludes(out, "Parent task")
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task view child --json adds parent sidecar with raw record", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([
      ["child-1", CHILD],
      ["parent-1", PARENT],
    ]),
    listPages: [],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await runTaskView("child-1", { json: true })
    const json = JSON.parse(cap.stdout()) as Record<string, unknown> & {
      parent: Record<string, unknown>
      _parent?: unknown
    }
    assertEquals(json.task, "parent-1")
    assertEquals(json.parent.nice_id, "LXP-44")
    assertEquals(json.parent.name, "Parent task")
    assertEquals("_parent" in json, false)
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task view orphan does not fetch a parent and has no Parent line", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["orphan-1", ORPHAN]]),
    listPages: [],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await runTaskView("orphan-1", { json: false })
    const out = cap.stdout()
    assertEquals(out.includes("Parent:"), false)
    // Only one /tasks/ fetch (for the viewed task) — no parent fetch
    const taskGetCalls = stub.urls.filter((u) =>
      /\/api\/v1\.0\/tasks\/[^?]+/.test(u)
    ).length
    assertEquals(taskGetCalls, 1)
  } finally {
    cap.restore()
    restoreFetch()
  }
})
