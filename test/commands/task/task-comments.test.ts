import { assertEquals } from "@std/assert"
import { runComments } from "../../../src/commands/comment/comment-shared.ts"
import type { MessageResponse } from "../../../src/__codegen__/types.gen.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  calls: number
  urls: string[]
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
    stub.urls.push(url)
    if (!url.includes("/api/v1.0/messages")) {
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

interface ConsoleStub {
  lines: string[]
}

function stubConsole(stub: ConsoleStub) {
  const original = console.log
  console.log = (...args: unknown[]) => {
    stub.lines.push(args.map((a) => String(a)).join(" "))
  }
  return () => {
    console.log = original
  }
}

function makeMessage(overrides: Partial<MessageResponse>): MessageResponse {
  return {
    id: overrides.id ?? "msg-x",
    type: "message",
    hide_link_preview: false,
    subtype: "",
    text: "",
    url: "",
    chat: "",
    thread: "",
    task: "",
    file: "",
    document: "",
    entity_key: "",
    author: "user-1",
    replies: 0,
    repliers: [],
    tagged: [],
    seen_by: [],
    hidden: [],
    doc_attachment: "",
    attachments: [],
    is_edited: false,
    is_deleted: false,
    created_at: "2026-04-26T10:00:00Z",
    updated_at: "2026-04-26T10:00:00Z",
    annotation_id: "",
    heardBy: [],
    audio_duration: 0,
    heard: false,
    ...overrides,
  } as MessageResponse
}

Deno.test("task comments sends task_id query param and respects limit", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    body: { messages: [], has_more: false },
  }
  const consoleStub: ConsoleStub = { lines: [] }
  const restoreFetch = stubFetch(fetchStub)
  const restoreConsole = stubConsole(consoleStub)
  try {
    await runComments({
      scope: "task",
      resolvedId: "task-abc-1234",
      includeSystem: false,
      limit: 25,
      json: true,
    })
    assertEquals(fetchStub.calls, 1)
    const url = fetchStub.urls[0]
    assertEquals(url.includes("/api/v1.0/messages"), true)
    assertEquals(url.includes("task_id=task-abc-1234"), true)
    assertEquals(url.includes("limit=25"), true)
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("task comments tolerates has_more (snake) and hasMore (camel) responses", async () => {
  client.setConfig({ auth: () => "stub" })
  const consoleStub: ConsoleStub = { lines: [] }
  const restoreConsole = stubConsole(consoleStub)
  try {
    for (
      const body of [
        { messages: [makeMessage({ id: "m1" })], has_more: false },
        { messages: [makeMessage({ id: "m1" })], hasMore: false },
      ]
    ) {
      consoleStub.lines.length = 0
      const fetchStub: FetchStub = { calls: 0, urls: [], body }
      const restoreFetch = stubFetch(fetchStub)
      try {
        await runComments({
          scope: "task",
          resolvedId: "task-1",
          includeSystem: false,
          limit: 100,
          json: true,
        })
        const json = JSON.parse(consoleStub.lines.join("\n")) as {
          items: Array<{ id: string }>
        }
        assertEquals(json.items.length, 1)
        assertEquals(json.items[0].id, "m1")
      } finally {
        restoreFetch()
      }
    }
  } finally {
    restoreConsole()
  }
})

Deno.test("task comments default order reverses API order to oldest-first", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    body: {
      messages: [
        makeMessage({
          id: "m-newest",
          author: "carol",
          text: "third post",
          created_at: "2026-04-26T12:00:00Z",
        }),
        makeMessage({
          id: "m-mid",
          author: "bob",
          text: "second post",
          created_at: "2026-04-26T11:00:00Z",
        }),
        makeMessage({
          id: "m-oldest",
          author: "alice",
          text: "first post",
          created_at: "2026-04-26T10:00:00Z",
        }),
      ],
      has_more: false,
    },
  }
  const consoleStub: ConsoleStub = { lines: [] }
  const restoreFetch = stubFetch(fetchStub)
  const restoreConsole = stubConsole(consoleStub)
  try {
    await runComments({
      scope: "task",
      resolvedId: "task-1",
      includeSystem: false,
      limit: 100,
      json: false,
    })
    const bodyLines = consoleStub.lines.slice(1)
    const aliceIdx = bodyLines.findIndex((line) => line.includes("alice"))
    const bobIdx = bodyLines.findIndex((line) => line.includes("bob"))
    const carolIdx = bodyLines.findIndex((line) => line.includes("carol"))
    assertEquals(aliceIdx >= 0 && bobIdx > aliceIdx && carolIdx > bobIdx, true)
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("task comments --json preserves API order (newest-first)", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    body: {
      messages: [
        makeMessage({ id: "m-newest" }),
        makeMessage({ id: "m-mid" }),
        makeMessage({ id: "m-oldest" }),
      ],
      has_more: false,
    },
  }
  const consoleStub: ConsoleStub = { lines: [] }
  const restoreFetch = stubFetch(fetchStub)
  const restoreConsole = stubConsole(consoleStub)
  try {
    await runComments({
      scope: "task",
      resolvedId: "task-1",
      includeSystem: false,
      limit: 100,
      json: true,
    })
    const json = JSON.parse(consoleStub.lines.join("\n")) as {
      items: Array<{ id: string }>
    }
    assertEquals(json.items.map((m) => m.id), [
      "m-newest",
      "m-mid",
      "m-oldest",
    ])
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("task comments default hides system messages", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    body: {
      messages: [
        makeMessage({ id: "user-msg", subtype: "" }),
        makeMessage({ id: "sys-create", subtype: "createTask" }),
        makeMessage({ id: "sys-assign", subtype: "assignTask" }),
      ],
      has_more: false,
    },
  }
  const consoleStub: ConsoleStub = { lines: [] }
  const restoreFetch = stubFetch(fetchStub)
  const restoreConsole = stubConsole(consoleStub)
  try {
    await runComments({
      scope: "task",
      resolvedId: "task-1",
      includeSystem: false,
      limit: 100,
      json: true,
    })
    const json = JSON.parse(consoleStub.lines.join("\n")) as {
      items: Array<{ id: string }>
    }
    assertEquals(json.items.map((m) => m.id), ["user-msg"])
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("task comments --include-system keeps system entries", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    body: {
      messages: [
        makeMessage({ id: "user-msg", subtype: "" }),
        makeMessage({ id: "sys-create", subtype: "createTask" }),
      ],
      has_more: false,
    },
  }
  const consoleStub: ConsoleStub = { lines: [] }
  const restoreFetch = stubFetch(fetchStub)
  const restoreConsole = stubConsole(consoleStub)
  try {
    await runComments({
      scope: "task",
      resolvedId: "task-1",
      includeSystem: true,
      limit: 100,
      json: true,
    })
    const json = JSON.parse(consoleStub.lines.join("\n")) as {
      items: Array<{ id: string }>
    }
    assertEquals(json.items.map((m) => m.id), ["user-msg", "sys-create"])
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("doc comments uses doc_id query param", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    body: { messages: [], has_more: false },
  }
  const consoleStub: ConsoleStub = { lines: [] }
  const restoreFetch = stubFetch(fetchStub)
  const restoreConsole = stubConsole(consoleStub)
  try {
    await runComments({
      scope: "doc",
      resolvedId: "doc-xyz",
      includeSystem: false,
      limit: 100,
      json: true,
    })
    assertEquals(fetchStub.urls[0].includes("doc_id=doc-xyz"), true)
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("file comments uses file_id query param", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    body: { messages: [], has_more: false },
  }
  const consoleStub: ConsoleStub = { lines: [] }
  const restoreFetch = stubFetch(fetchStub)
  const restoreConsole = stubConsole(consoleStub)
  try {
    await runComments({
      scope: "file",
      resolvedId: "file-xyz",
      includeSystem: false,
      limit: 100,
      json: true,
    })
    assertEquals(fetchStub.urls[0].includes("file_id=file-xyz"), true)
  } finally {
    restoreConsole()
    restoreFetch()
  }
})
