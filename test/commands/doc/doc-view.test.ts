import { assertEquals, assertStringIncludes } from "@std/assert"
import { runDocView } from "../../../src/commands/doc/doc-view.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  calls: number
  body: unknown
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
    if (!url.includes("/api/v1.0/docs/")) {
      return Promise.resolve(
        new Response(JSON.stringify({ error: "unexpected" }), { status: 500 }),
      )
    }
    return Promise.resolve(
      new Response(JSON.stringify(stub.body), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    )
  }
  return () => {
    globalThis.fetch = original
  }
}

function captureStdout(fn: () => Promise<void>): Promise<string> {
  const original = console.log
  const lines: string[] = []
  console.log = (...args: unknown[]) => {
    lines.push(args.map((a) => typeof a === "string" ? a : String(a)).join(" "))
  }
  return fn().finally(() => {
    console.log = original
  }).then(() => lines.join("\n"))
}

const FIXTURE = {
  id: "doc-1",
  name: "Example",
  author: "user-1",
  project_id: "proj-1",
  tasks: [],
  labels: [],
  folder: "",
  created_at: "2026-01-01T00:00:00Z",
  archived: false,
  access_type: "1",
  type: "doc",
  subtype: "",
  comments: 0,
  members: [],
  content: { ops: [{ insert: "hello world" }] },
}

Deno.test("doc view default output omits raw body", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = { calls: 0, body: FIXTURE }
  const restore = stubFetch(stub)
  try {
    const output = await captureStdout(() =>
      runDocView("doc-1", { json: false, body: false })
    )
    assertEquals(stub.calls, 1)
    assertStringIncludes(output, "ID: doc-1")
    assertStringIncludes(output, "Name: Example")
    assertEquals(output.includes("hello world"), false)
    assertEquals(output.includes("Body:"), false)
  } finally {
    restore()
  }
})

Deno.test("doc view --body appends serialized content", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = { calls: 0, body: FIXTURE }
  const restore = stubFetch(stub)
  try {
    const output = await captureStdout(() =>
      runDocView("doc-1", { json: false, body: true })
    )
    assertStringIncludes(output, "ID: doc-1")
    assertStringIncludes(output, "Body:")
    assertStringIncludes(output, "hello world")
  } finally {
    restore()
  }
})
