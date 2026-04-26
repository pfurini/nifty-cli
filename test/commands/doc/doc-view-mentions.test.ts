import { assertEquals, assertStringIncludes } from "@std/assert"
import { runDocView } from "../../../src/commands/doc/doc-view.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  docBody: unknown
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
    if (url.includes("/api/v1.0/docs/")) {
      return Promise.resolve(
        new Response(JSON.stringify(stub.docBody), {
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
  content: {
    ops: [
      { insert: "Hi <@A>" },
      { insert: "\n", attributes: { header: 1 } },
    ],
  },
}

Deno.test("doc view --body resolves mentions inside string insert ops", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    urls: [],
    docBody: FIXTURE,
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
    await runDocView("doc-1", { json: false, body: true })
    const output = capture.output()
    assertStringIncludes(output, "Body:")
    assertStringIncludes(output, "Hi @Alice")
    assertEquals(output.includes("Hi <@A>"), false)
  } finally {
    capture.restore()
    restoreFetch()
  }
})

Deno.test("doc view --json keeps the raw body content", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    urls: [],
    docBody: FIXTURE,
    memberResponses: new Map(),
  }
  const restoreFetch = stubFetch(stub)
  const capture = captureStdout()
  try {
    await runDocView("doc-1", { json: true, body: false })
    const json = JSON.parse(capture.output()) as {
      content: { ops: Array<{ insert: unknown }> }
    }
    assertEquals(json.content.ops[0].insert, "Hi <@A>")
    const memberCalls = stub.urls.filter((u) =>
      u.includes("/api/v1.0/members/")
    ).length
    assertEquals(memberCalls, 0)
  } finally {
    capture.restore()
    restoreFetch()
  }
})
