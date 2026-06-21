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
  name: "Parent",
  description: "",
  project: "proj-1",
  task_group: "tg-1",
  total_subtasks: 3,
  completed_subtasks: 1,
  comments: 0,
}

const CHILD_DONE: TaskBody = {
  id: "child-done",
  nice_id: "LXP-99",
  name: "Done child",
  description: "",
  project: "proj-1",
  task: "parent-1",
  completed: true,
  assignees: ["alice"],
}

const CHILD_OPEN_1: TaskBody = {
  id: "child-open-1",
  nice_id: "LXP-100",
  name: "Open child 1",
  description: "",
  project: "proj-1",
  task: "parent-1",
  completed: false,
  assignees: [],
}

const CHILD_OPEN_2: TaskBody = {
  id: "child-open-2",
  nice_id: "LXP-101",
  name: "Open child 2",
  description: "",
  project: "proj-1",
  task: "parent-1",
  completed: false,
  assignees: [],
}

const UNRELATED: TaskBody = {
  id: "unrelated",
  nice_id: "LXP-200",
  name: "Other",
  project: "proj-1",
  task_group: "tg-1",
  total_subtasks: 0,
}

const PARENT_NO_SUBS: TaskBody = {
  id: "lonely",
  nice_id: "LXP-1",
  name: "Lonely",
  description: "",
  project: "proj-1",
  task_group: "tg-1",
  total_subtasks: 0,
  completed_subtasks: 0,
}

Deno.test("task view parent renders Subtasks block with check/dot markers", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["parent-1", PARENT]]),
    listPages: [
      {
        items: [PARENT, CHILD_DONE, CHILD_OPEN_1, CHILD_OPEN_2, UNRELATED],
        hasMore: false,
      },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await runTaskView("parent-1", { json: false })
    const out = cap.stdout()
    assertStringIncludes(out, "Subtasks (3)")
    assertStringIncludes(out, "LXP-99")
    assertStringIncludes(out, "Done child")
    assertStringIncludes(out, "LXP-100")
    assertStringIncludes(out, "Open child 1")
    assertStringIncludes(out, "LXP-101")
    assertStringIncludes(out, "✓")
    // Don't fan in unrelated tasks
    assertEquals(out.includes("LXP-200"), false)
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task view parent --json adds subtasks sidecar with raw children only", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["parent-1", PARENT]]),
    listPages: [
      {
        items: [PARENT, CHILD_DONE, CHILD_OPEN_1, CHILD_OPEN_2, UNRELATED],
        hasMore: false,
      },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await runTaskView("parent-1", { json: true })
    const json = JSON.parse(cap.stdout()) as Record<string, unknown> & {
      subtasks: Array<Record<string, unknown>>
    }
    // Top-level original fields are preserved byte-identical
    assertEquals(json.id, "parent-1")
    assertEquals(json.total_subtasks, 3)
    assertEquals(json.completed_subtasks, 1)
    assertEquals(json.subtasks.length, 3)
    for (const child of json.subtasks) {
      assertEquals(child.task, "parent-1")
      // Raw fields preserved
      assertEquals(typeof child.nice_id, "string")
      assertEquals(typeof child.name, "string")
    }
    assertEquals("_subtasks" in json, false)
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task view with total_subtasks: 0 skips the list call entirely", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["lonely", PARENT_NO_SUBS]]),
    listPages: [],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await runTaskView("lonely", { json: false })
    const out = cap.stdout()
    assertEquals(out.includes("Subtasks ("), false)
    // Only single-task GET, no list call
    const listCalls = stub.urls.filter((u) =>
      u.includes("/api/v1.0/tasks") && !/\/api\/v1\.0\/tasks\/[^?]+/.test(u)
    ).length
    assertEquals(listCalls, 0)
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task view warns when parent reports children but list returns 0", async () => {
  client.setConfig({ auth: () => "stub" })
  const ghost = {
    ...PARENT,
    id: "ghost",
    total_subtasks: 5,
  }
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["ghost", ghost]]),
    listPages: [
      { items: [ghost], hasMore: false },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await runTaskView("ghost", { json: true })
    const json = JSON.parse(cap.stdout()) as { subtasks: unknown[] }
    assertEquals(json.subtasks.length, 0)
    assertStringIncludes(cap.stderr(), "Parent reports 5 subtasks")
    assertStringIncludes(cap.stderr(), "include_subtasks")
  } finally {
    cap.restore()
    restoreFetch()
  }
})
