import { assertEquals, assertStringIncludes } from "@std/assert"
import { taskListCommand } from "../../../src/commands/task/task-list.ts"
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

function captureStdout() {
  const lines: string[] = []
  const original = console.log
  console.log = (...args: unknown[]) => {
    lines.push(args.map((a) => String(a)).join(" "))
  }
  return {
    output: () => lines.join("\n"),
    restore: () => {
      console.log = original
    },
  }
}

const PARENT_A = {
  id: "parent-a",
  nice_id: "LXP-1",
  name: "Parent A",
  task_group: "tg-1",
  milestone: "m-1",
  due_date: "",
  description: "",
  total_subtasks: 1,
  completed_subtasks: 0,
}

const PARENT_B = {
  id: "parent-b",
  nice_id: "LXP-2",
  name: "Parent B",
  task_group: "tg-1",
  milestone: "m-1",
  due_date: "",
  description: "",
  total_subtasks: 0,
  completed_subtasks: 0,
}

const PARENT_C = {
  id: "parent-c",
  nice_id: "LXP-3",
  name: "Parent C",
  task_group: "tg-1",
  milestone: "m-1",
  due_date: "",
  description: "",
  total_subtasks: 1,
  completed_subtasks: 0,
}

const SUB_A1 = {
  id: "sub-a1",
  nice_id: "LXP-4",
  name: "Sub of A",
  task: "parent-a",
  description: "",
}

const SUB_C1 = {
  id: "sub-c1",
  nice_id: "LXP-5",
  name: "Sub of C",
  task: "parent-c",
  description: "",
}

Deno.test("task list without --include-subtasks omits flag and PARENT column", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    pages: [
      { items: [PARENT_A, PARENT_B, PARENT_C], hasMore: false },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdout()
  try {
    await taskListCommand.parse([
      "--project",
      "proj-real-id",
    ])
    const url = stub.urls[0]
    assertEquals(url.includes("include_subtasks"), false)
    const out = cap.output()
    assertEquals(out.includes("PARENT"), false)
    assertStringIncludes(out, "LXP-1")
    assertStringIncludes(out, "LXP-2")
    assertStringIncludes(out, "LXP-3")
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task list --include-subtasks sends flag and renders PARENT column", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    pages: [
      {
        items: [PARENT_A, PARENT_B, PARENT_C, SUB_A1, SUB_C1],
        hasMore: false,
      },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdout()
  try {
    await taskListCommand.parse([
      "--project",
      "proj-real-id",
      "--include-subtasks",
    ])
    const url = stub.urls[0]
    assertStringIncludes(url, "include_subtasks=true")
    const out = cap.output()
    assertStringIncludes(out, "PARENT")
    // Subtask rows show parent nice_id
    const subARow = out.split("\n").find((l) => l.includes("LXP-4"))
    const subCRow = out.split("\n").find((l) => l.includes("LXP-5"))
    assertEquals(subARow !== undefined, true)
    assertEquals(subCRow !== undefined, true)
    assertStringIncludes(subARow ?? "", "LXP-1")
    assertStringIncludes(subCRow ?? "", "LXP-3")
  } finally {
    cap.restore()
    restoreFetch()
  }
})

Deno.test("task list --include-subtasks --json preserves raw items including subtasks", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    pages: [
      {
        items: [PARENT_A, PARENT_B, PARENT_C, SUB_A1, SUB_C1],
        hasMore: false,
      },
    ],
  }
  const restoreFetch = stubFetch(stub)
  const cap = captureStdout()
  try {
    await taskListCommand.parse([
      "--project",
      "proj-real-id",
      "--include-subtasks",
      "--json",
    ])
    const json = JSON.parse(cap.output()) as {
      items: Array<Record<string, unknown>>
    }
    assertEquals(json.items.length, 5)
    const withTask = json.items.filter((t) => typeof t.task === "string")
    assertEquals(withTask.length, 2)
  } finally {
    cap.restore()
    restoreFetch()
  }
})
