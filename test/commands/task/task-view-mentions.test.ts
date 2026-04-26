import { assertEquals, assertStringIncludes } from "@std/assert"
import { runTaskView } from "../../../src/commands/task/task-view.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  taskBody: unknown
  memberResponses: Map<string, () => Response>
  urls: string[]
}

function stubFetch(stub: FetchStub) {
  const original = globalThis.fetch
  globalThis.fetch = (input: Request | URL | string) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url
    stub.urls.push(url)
    if (url.includes("/api/v1.0/tasks/")) {
      return Promise.resolve(
        new Response(JSON.stringify(stub.taskBody), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
    }
    if (url.includes("/api/v1.0/members/")) {
      const make = stub.memberResponses.get(url)
      if (make) return Promise.resolve(make())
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

function captureStdout(): {
  output: () => string
  restore: () => void
} {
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

function memberUrl(id: string): string {
  return `https://openapi.niftypm.com/api/v1.0/members/${id}`
}

const FIXTURE = {
  id: "task-1",
  nice_id: "PRJ-1",
  name: "Hello",
  description: "Pinging <@A>",
  project: "p",
  task_group: "g",
  milestone: "",
  created_at: "2026-01-01T00:00:00Z",
  created_by: "u",
  due_date: "",
  start_date: "",
  completed: false,
  archived: false,
  assignees: [],
  labels: [],
  total_subtasks: 0,
  completed_subtasks: 0,
  comments: 0,
}

Deno.test("task view human path resolves mentions in description", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    urls: [],
    taskBody: FIXTURE,
    memberResponses: new Map([
      [
        memberUrl("A"),
        () =>
          new Response(
            JSON.stringify({
              id: "A",
              name: "Alice",
              email: "a@x",
              initials: "AL",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      ],
    ]),
  }
  const restoreFetch = stubFetch(stub)
  const capture = captureStdout()
  try {
    await runTaskView("task-1", { json: false })
    const output = capture.output()
    assertStringIncludes(output, "Description: Pinging @Alice")
    assertEquals(output.includes("<@A>"), false)
  } finally {
    capture.restore()
    restoreFetch()
  }
})

Deno.test("task view --json keeps the raw description and skips member fetch", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    urls: [],
    taskBody: FIXTURE,
    memberResponses: new Map(),
  }
  const restoreFetch = stubFetch(stub)
  const capture = captureStdout()
  try {
    await runTaskView("task-1", { json: true })
    const json = JSON.parse(capture.output()) as { description: string }
    assertEquals(json.description, "Pinging <@A>")
    const memberCalls = stub.urls.filter((u) =>
      u.includes("/api/v1.0/members/")
    ).length
    assertEquals(memberCalls, 0)
  } finally {
    capture.restore()
    restoreFetch()
  }
})
