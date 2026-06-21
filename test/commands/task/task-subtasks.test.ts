import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert"
import {
  runTaskSubtasks,
  taskSubtasksCommand,
} from "../../../src/commands/task/task-subtasks.ts"
import { ValidationError } from "../../../src/utils/errors.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

type TaskBody = Record<string, unknown>

interface FetchStub {
  calls: number
  urls: string[]
  taskBodies: Map<string, TaskBody>
  listPages: Array<unknown>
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
    // /tasks/{id} — single task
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
  project: "proj-1",
  task_group: "tg-1",
  total_subtasks: 2,
  completed_subtasks: 0,
}

const SUB_1: TaskBody = {
  id: "sub-1",
  nice_id: "LXP-99",
  name: "Sub one",
  task: "parent-1",
  project: "proj-1",
}

const SUB_2: TaskBody = {
  id: "sub-2",
  nice_id: "LXP-100",
  name: "Sub two",
  task: "parent-1",
  project: "proj-1",
}

const UNRELATED: TaskBody = {
  id: "unrelated",
  nice_id: "LXP-200",
  name: "Other parent",
  project: "proj-1",
  task_group: "tg-1",
  total_subtasks: 0,
}

Deno.test("task subtasks lists only the parent's children", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["parent-1", PARENT]]),
    listPages: [
      { items: [PARENT, SUB_1, SUB_2, UNRELATED], hasMore: false },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await taskSubtasksCommand.parse(["parent-1"])
    const out = cap.stdout()
    assertStringIncludes(out, "LXP-99")
    assertStringIncludes(out, "LXP-100")
    assertEquals(out.includes("LXP-200"), false)
    // The list call should have include_subtasks=true
    const listUrl = stub.urls.find((u) =>
      !u.match(/\/tasks\/[^?]+/) && u.includes("/api/v1.0/tasks")
    ) ?? ""
    assertStringIncludes(listUrl, "include_subtasks=true")
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task subtasks --json returns only the children with task field set", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["parent-1", PARENT]]),
    listPages: [
      { items: [PARENT, SUB_1, SUB_2, UNRELATED], hasMore: false },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await taskSubtasksCommand.parse(["parent-1", "--json"])
    const json = JSON.parse(cap.stdout()) as {
      items: Array<Record<string, unknown>>
    }
    assertEquals(json.items.length, 2)
    for (const item of json.items) {
      assertEquals(item.task, "parent-1")
    }
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task subtasks on a parent with no subtasks prints empty + silent stderr", async () => {
  client.setConfig({ auth: () => "stub" })
  const empty = { ...UNRELATED, id: "u1" }
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["u1", empty]]),
    listPages: [
      { items: [empty], hasMore: false },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await taskSubtasksCommand.parse(["u1"])
    assertStringIncludes(cap.stdout(), "No subtasks found")
    assertEquals(cap.stderr(), "")
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task subtasks throws ValidationError when target is itself a subtask", async () => {
  client.setConfig({ auth: () => "stub" })
  const subtaskRecord = {
    id: "is-a-subtask",
    nice_id: "LXP-99",
    name: "I am a subtask",
    project: "proj-1",
    task: "parent-1",
  }
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["is-a-subtask", subtaskRecord]]),
    listPages: [],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await assertRejects(
      () => runTaskSubtasks("is-a-subtask", { json: false }),
      ValidationError,
      "Cannot list subtasks of a subtask",
    )
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task subtasks warns when total_subtasks > 0 but list returns 0 children", async () => {
  client.setConfig({ auth: () => "stub" })
  const ghostParent = {
    ...PARENT,
    id: "ghost",
    total_subtasks: 3,
  }
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    taskBodies: new Map([["ghost", ghostParent]]),
    listPages: [
      { items: [ghostParent], hasMore: false },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdio()
  try {
    await taskSubtasksCommand.parse(["ghost", "--json"])
    const json = JSON.parse(cap.stdout()) as {
      items: Array<Record<string, unknown>>
    }
    assertEquals(json.items.length, 0)
    assertStringIncludes(cap.stderr(), "Parent reports 3 subtasks")
    assertStringIncludes(cap.stderr(), "include_subtasks")
  } finally {
    cap.restore()
    restoreFetch()
  }
})
