import { assertEquals } from "@std/assert"
import { runComments } from "../../../src/commands/comment/comment-shared.ts"
import type {
  FileChildResponse,
  MessageResponse,
} from "../../../src/__codegen__/types.gen.ts"
import { client } from "../../../src/__codegen__/client.gen.ts"

interface FetchStub {
  calls: number
  urls: string[]
  messagesBody: unknown
  fileResponses: Map<string, () => Response>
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
    const make = stub.fileResponses.get(url)
    if (make) return Promise.resolve(make())
    return Promise.resolve(
      new Response(JSON.stringify({ error: "unexpected" }), { status: 500 }),
    )
  }
  return () => {
    globalThis.fetch = original
  }
}

function silenceConsole(): () => void {
  const log = console.log
  const error = console.error
  console.log = () => {}
  console.error = () => {}
  return () => {
    console.log = log
    console.error = error
  }
}

function makeAttachment(
  overrides: Partial<FileChildResponse>,
): FileChildResponse {
  return {
    id: overrides.id ?? "att-1",
    name: overrides.name ?? "file.png",
    size: overrides.size ?? 4,
    url: overrides.url ?? "https://example.com/u/att-1",
    download: overrides.download ?? "https://example.com/d/att-1",
    thumbnail: "",
    uploader: "user-1",
    comments: 0,
    created_at: "2026-04-26T10:00:00Z",
    googleId: "",
    googleType: "",
    processed: overrides.processed ?? true,
  } as FileChildResponse
}

function makeMessage(overrides: Partial<MessageResponse>): MessageResponse {
  return {
    id: overrides.id ?? "msg-1",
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
    attachments: overrides.attachments ?? [],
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

Deno.test("task comments --download fans attachments to the manifest", async () => {
  client.setConfig({ auth: () => "stub" })
  const tmp = await Deno.makeTempDir()
  const bytes = new Uint8Array([1, 2, 3, 4])
  const att = makeAttachment({
    id: "att-1",
    name: "screenshot.png",
    size: bytes.length,
    download: "https://example.com/d/att-1",
  })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    messagesBody: {
      messages: [
        makeMessage({ id: "msg-7", attachments: [att] }),
      ],
      has_more: false,
    },
    fileResponses: new Map([
      [
        "https://example.com/d/att-1",
        () =>
          new Response(bytes as BodyInit, {
            status: 200,
            headers: { "content-type": "image/png" },
          }),
      ],
    ]),
  }
  const restoreFetch = stubFetch(fetchStub)
  const restoreConsole = silenceConsole()
  try {
    await runComments({
      scope: "task",
      resolvedId: "task-1",
      includeSystem: false,
      limit: 100,
      json: false,
      download: { dir: tmp, mkdir: false },
    })
    const manifestRaw = await Deno.readTextFile(`${tmp}/manifest.json`)
    const manifest = JSON.parse(manifestRaw) as {
      scope: { kind: string; id: string }
      entries: Array<{
        id: string
        message?: string
        kind: string
        saved_path?: string
      }>
    }
    assertEquals(manifest.scope, { kind: "comments", id: "task-1" })
    assertEquals(manifest.entries.length, 1)
    assertEquals(manifest.entries[0].id, "att-1")
    assertEquals(manifest.entries[0].message, "msg-7")
    assertEquals(manifest.entries[0].kind, "binary")
    assertEquals(manifest.entries[0].saved_path, "screenshot.png")
    const written = await Deno.readFile(`${tmp}/screenshot.png`)
    assertEquals(written, bytes)
  } finally {
    restoreConsole()
    restoreFetch()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("task comments without --download skips downloads entirely", async () => {
  client.setConfig({ auth: () => "stub" })
  const att = makeAttachment({ id: "att-1", name: "ignore.png" })
  const fetchStub: FetchStub = {
    calls: 0,
    urls: [],
    messagesBody: {
      messages: [makeMessage({ id: "m1", attachments: [att] })],
      has_more: false,
    },
    fileResponses: new Map(),
  }
  const restoreFetch = stubFetch(fetchStub)
  const restoreConsole = silenceConsole()
  try {
    await runComments({
      scope: "task",
      resolvedId: "task-1",
      includeSystem: false,
      limit: 100,
      json: true,
    })
    // Only the messages call. No download fetches.
    assertEquals(fetchStub.urls.filter((u) => u.includes("/d/")).length, 0)
  } finally {
    restoreConsole()
    restoreFetch()
  }
})
