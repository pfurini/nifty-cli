import { assertEquals } from "@std/assert"
import { runComments } from "../../../src/commands/comment/comment-shared.ts"
import type { MessageResponse } from "../../../src/__codegen__/types.gen.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  calls: number
  urls: string[]
  messagesBody: unknown
  memberResponses: Map<string, () => Response>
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
    if (url.includes("/api/v1.0/messages")) {
      return Promise.resolve(
        new Response(JSON.stringify(stub.messagesBody), {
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

interface ConsoleStub {
  out: string[]
  err: string[]
}

function stubConsole(stub: ConsoleStub) {
  const log = console.log
  const err = console.error
  console.log = (...args: unknown[]) => {
    stub.out.push(args.map((a) => String(a)).join(" "))
  }
  console.error = (...args: unknown[]) => {
    stub.err.push(args.map((a) => String(a)).join(" "))
  }
  return () => {
    console.log = log
    console.error = err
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

function memberUrl(id: string): string {
  return `https://openapi.niftypm.com/api/v1.0/members/${id}`
}

function memberResponse(record: Record<string, unknown>): () => Response {
  return () =>
    new Response(JSON.stringify(record), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
}

Deno.test("task comments table resolves <@id> mentions", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    messagesBody: {
      messages: [
        makeMessage({
          id: "m1",
          author: "alice",
          text: "ping <@A> and <@B>",
        }),
      ],
      has_more: false,
    },
    memberResponses: new Map([
      [
        memberUrl("A"),
        memberResponse({
          id: "A",
          name: "Alice",
          email: "alice@x",
          initials: "AL",
        }),
      ],
      [
        memberUrl("B"),
        memberResponse({
          id: "B",
          name: "Bob",
          email: "bob@x",
          initials: "BO",
        }),
      ],
    ]),
  }
  const consoleStub: ConsoleStub = { out: [], err: [] }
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
    const joined = consoleStub.out.join("\n")
    assertEquals(joined.includes("@Alice"), true)
    assertEquals(joined.includes("@Bob"), true)
    assertEquals(joined.includes("<@A>"), false)
    assertEquals(joined.includes("<@B>"), false)
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("task comments --json keeps text raw and emits members map", async () => {
  client.setConfig({ auth: () => "stub" })
  const rawText = "hi <@A>"
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    messagesBody: {
      messages: [makeMessage({ id: "m1", text: rawText })],
      has_more: false,
    },
    memberResponses: new Map([
      [
        memberUrl("A"),
        memberResponse({
          id: "A",
          name: "Alice",
          email: "alice@x",
          initials: "AL",
        }),
      ],
    ]),
  }
  const consoleStub: ConsoleStub = { out: [], err: [] }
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
    const json = JSON.parse(consoleStub.out.join("\n")) as {
      items: Array<{ text: string }>
      members: Record<string, { name: string; email: string; initials: string }>
    }
    assertEquals(json.items.length, 1)
    assertEquals(json.items[0].text, rawText)
    assertEquals(json.members.A, {
      name: "Alice",
      email: "alice@x",
      initials: "AL",
    })
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("task comments members map omits ids that aren't referenced", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    messagesBody: {
      messages: [makeMessage({ id: "m1", text: "only <@A>" })],
      has_more: false,
    },
    memberResponses: new Map([
      [
        memberUrl("A"),
        memberResponse({
          id: "A",
          name: "Alice",
          email: "a@x",
          initials: "AL",
        }),
      ],
      [
        memberUrl("B"),
        memberResponse({ id: "B", name: "Bob", email: "b@x", initials: "BO" }),
      ],
    ]),
  }
  const consoleStub: ConsoleStub = { out: [], err: [] }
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
    const json = JSON.parse(consoleStub.out.join("\n")) as {
      members: Record<string, unknown>
    }
    assertEquals(Object.keys(json.members), ["A"])
    // B was never referenced — no fetch should fire for it.
    const bFetches = fetchStub.urls.filter((u) =>
      u.endsWith("/members/B")
    ).length
    assertEquals(bFetches, 0)
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("task comments leaves unknown ids raw and warns once on stderr", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    messagesBody: {
      messages: [makeMessage({ id: "m1", text: "ping <@A> and <@B>" })],
      has_more: false,
    },
    memberResponses: new Map([
      [
        memberUrl("A"),
        memberResponse({
          id: "A",
          name: "Alice",
          email: "a@x",
          initials: "AL",
        }),
      ],
      // No B — falls through to default 404 in the fetch stub.
    ]),
  }
  const consoleStub: ConsoleStub = { out: [], err: [] }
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
    const joined = consoleStub.out.join("\n")
    assertEquals(joined.includes("@Alice"), true)
    assertEquals(joined.includes("<@B>"), true)
    const warnings = consoleStub.err.filter((l) => l.includes("member id B"))
    assertEquals(warnings.length, 1)
  } finally {
    restoreConsole()
    restoreFetch()
  }
})

Deno.test("task comments substitutes <@everyone> without an API call", async () => {
  client.setConfig({ auth: () => "stub" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    messagesBody: {
      messages: [makeMessage({ id: "m1", text: "FYI <@everyone>" })],
      has_more: false,
    },
    memberResponses: new Map(),
  }
  const consoleStub: ConsoleStub = { out: [], err: [] }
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
    const joined = consoleStub.out.join("\n")
    assertEquals(joined.includes("@everyone"), true)
    assertEquals(joined.includes("<@everyone>"), false)
    const memberCalls = fetchStub.urls.filter((u) =>
      u.includes("/api/v1.0/members/")
    ).length
    assertEquals(memberCalls, 0)
  } finally {
    restoreConsole()
    restoreFetch()
  }
})
