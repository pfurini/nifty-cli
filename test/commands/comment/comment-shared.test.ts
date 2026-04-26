import { assertEquals } from "@std/assert"
import {
  extractMessagesPage,
  filterComments,
  isSystemMessage,
  previewText,
} from "../../../src/commands/comment/comment-shared.ts"
import type { MessageResponse } from "../../../src/__codegen__/types.gen.ts"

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

Deno.test("previewText returns (no text) for missing/empty/whitespace bodies", () => {
  assertEquals(previewText(undefined), "(no text)")
  assertEquals(previewText(null), "(no text)")
  assertEquals(previewText(""), "(no text)")
  assertEquals(previewText("   "), "(no text)")
  assertEquals(previewText("\n\n"), "(no text)")
})

Deno.test("previewText collapses newlines and CRs to single spaces", () => {
  assertEquals(previewText("hello\nworld"), "hello world")
  assertEquals(previewText("line1\r\nline2"), "line1 line2")
  assertEquals(previewText("a\n\n\nb"), "a b")
})

Deno.test("previewText caps at 80 chars and suffixes ellipsis when truncated", () => {
  const exactly80 = "a".repeat(80)
  assertEquals(previewText(exactly80), exactly80)
  assertEquals(previewText(exactly80).length, 80)

  const tooLong = "a".repeat(81)
  const truncated = previewText(tooLong)
  assertEquals(truncated.length, 81)
  assertEquals(truncated.endsWith("…"), true)
  assertEquals(truncated.slice(0, 80), "a".repeat(80))
})

Deno.test("isSystemMessage flags entries with non-empty subtype", () => {
  assertEquals(isSystemMessage(makeMessage({ subtype: "createTask" })), true)
  assertEquals(isSystemMessage(makeMessage({ subtype: "moveTask" })), true)
  assertEquals(isSystemMessage(makeMessage({ subtype: "" })), false)
  assertEquals(
    isSystemMessage(
      makeMessage({ subtype: null as unknown as string }),
    ),
    false,
  )
})

Deno.test("filterComments default behaviour drops system messages", () => {
  const messages = [
    makeMessage({ id: "user-a", subtype: "" }),
    makeMessage({ id: "sys-a", subtype: "createTask" }),
    makeMessage({ id: "user-b", subtype: "" }),
    makeMessage({ id: "sys-b", subtype: "assignTask" }),
  ]
  const filtered = filterComments(messages, false)
  assertEquals(filtered.map((m) => m.id), ["user-a", "user-b"])
})

Deno.test("filterComments keeps system messages when includeSystem=true", () => {
  const messages = [
    makeMessage({ id: "user-a", subtype: "" }),
    makeMessage({ id: "sys-a", subtype: "createTask" }),
  ]
  const filtered = filterComments(messages, true)
  assertEquals(filtered.map((m) => m.id), ["user-a", "sys-a"])
})

Deno.test("extractMessagesPage accepts has_more (live API spelling)", () => {
  const page = extractMessagesPage({
    messages: [makeMessage({ id: "m1" })],
    has_more: true,
  })
  assertEquals(page.messages.length, 1)
  assertEquals(page.hasMore, true)
})

Deno.test("extractMessagesPage falls back to hasMore when present", () => {
  const page = extractMessagesPage({
    messages: [makeMessage({ id: "m1" })],
    hasMore: true,
  })
  assertEquals(page.hasMore, true)
})

Deno.test("extractMessagesPage defaults messages and hasMore safely", () => {
  const page = extractMessagesPage({})
  assertEquals(page.messages, [])
  assertEquals(page.hasMore, false)
})
