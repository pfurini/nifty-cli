import { assertEquals, assertThrows } from "@std/assert"
import {
  type AttachmentLike,
  buildBaseEntry,
  collisionPath,
  isLinkEntry,
  resolveLinkPolicy,
  sanitiseName,
} from "../../../src/commands/download/download-shared.ts"

function makeFile(overrides: Partial<AttachmentLike>): AttachmentLike {
  return {
    id: "f-1",
    name: "file.png",
    size: 1024,
    download: "https://example.com/d/f-1",
    uploader: "user-1",
    created_at: "2026-04-26T10:00:00Z",
    processed: true,
    ...overrides,
  }
}

Deno.test("sanitiseName replaces path separators with underscore", () => {
  assertEquals(sanitiseName("foo/bar.png"), "foo_bar.png")
  assertEquals(sanitiseName("a\\b\\c"), "a_b_c")
})

Deno.test("sanitiseName strips control chars including NUL", () => {
  assertEquals(sanitiseName("foo\x00bar"), "foo_bar")
  assertEquals(sanitiseName("foo\x01\x02bar"), "foo__bar")
})

Deno.test("sanitiseName trims trailing whitespace and dots", () => {
  assertEquals(sanitiseName("foo.png   "), "foo.png")
  assertEquals(sanitiseName("foo.png..."), "foo.png")
  assertEquals(sanitiseName("foo. "), "foo")
})

Deno.test("sanitiseName replaces leading dots", () => {
  assertEquals(sanitiseName("...secret"), "secret")
  assertEquals(sanitiseName(".env"), "env")
})

Deno.test("sanitiseName falls back to 'untitled' when stripped to empty", () => {
  assertEquals(sanitiseName(""), "untitled")
  assertEquals(sanitiseName("..."), "untitled")
  assertEquals(sanitiseName("/\\/"), "___")
})

Deno.test("sanitiseName caps at 200 chars", () => {
  const long = "a".repeat(300) + ".png"
  assertEquals(sanitiseName(long).length, 200)
})

Deno.test("sanitiseName preserves accented unicode", () => {
  assertEquals(sanitiseName("Pubblicàzione.pdf"), "Pubblicàzione.pdf")
  assertEquals(sanitiseName("café-résumé.txt"), "café-résumé.txt")
})

Deno.test("collisionPath returns the name as-is when free", () => {
  const taken = new Set<string>()
  assertEquals(collisionPath("/out", "foo.png", taken), "/out/foo.png")
  assertEquals(taken.has("foo.png"), true)
})

Deno.test("collisionPath suffixes -1, -2 on collision", () => {
  const taken = new Set<string>()
  assertEquals(collisionPath("/out", "foo.png", taken), "/out/foo.png")
  assertEquals(collisionPath("/out", "foo.png", taken), "/out/foo-1.png")
  assertEquals(collisionPath("/out", "foo.png", taken), "/out/foo-2.png")
})

Deno.test("collisionPath splits at last dot for stem/extension", () => {
  const taken = new Set<string>(["a.tar.gz"])
  assertEquals(collisionPath("/out", "a.tar.gz", taken), "/out/a.tar-1.gz")
})

Deno.test("collisionPath leaves dotless names unchanged when stem-only", () => {
  const taken = new Set<string>(["README"])
  assertEquals(collisionPath("/out", "README", taken), "/out/README-1")
})

Deno.test("collisionPath honors trailing slash on dir", () => {
  const taken = new Set<string>()
  assertEquals(collisionPath("/out/", "foo.png", taken), "/out/foo.png")
})

Deno.test("isLinkEntry: processed=null marks link", () => {
  const f = makeFile({ processed: null })
  assertEquals(isLinkEntry(f), true)
})

Deno.test("isLinkEntry: processed=undefined marks link", () => {
  const { processed: _drop, ...rest } = makeFile({})
  assertEquals(isLinkEntry(rest as AttachmentLike), true)
})

Deno.test("isLinkEntry: processed=true marks binary", () => {
  assertEquals(isLinkEntry(makeFile({ processed: true })), false)
})

Deno.test("isLinkEntry: processed=true with URL name still marks binary (binary wins)", () => {
  const f = makeFile({ processed: true, name: "https://example.com/file.png" })
  assertEquals(isLinkEntry(f), false)
})

Deno.test("isLinkEntry: plain name with processed=null marks link", () => {
  const f = makeFile({ processed: null, name: "ordinary.pdf" })
  assertEquals(isLinkEntry(f), true)
})

Deno.test("buildBaseEntry maps size '-1' to null", () => {
  const f = makeFile({ size: "-1" as unknown as number })
  const entry = buildBaseEntry(f)
  assertEquals(entry.size, null)
})

Deno.test("buildBaseEntry maps numeric -1 to null", () => {
  const f = makeFile({ size: -1 })
  const entry = buildBaseEntry(f)
  assertEquals(entry.size, null)
})

Deno.test("buildBaseEntry preserves task/document/message pass-through fields", () => {
  const f = makeFile({
    task: "task-abc",
    document: "doc-xyz",
    message: "msg-1",
    folder: "folder-1",
    folder_stack: ["folder-1", "folder-2"],
    labels: ["red", "urgent"],
  })
  const entry = buildBaseEntry(f)
  assertEquals(entry.task, "task-abc")
  assertEquals(entry.document, "doc-xyz")
  assertEquals(entry.message, "msg-1")
  assertEquals(entry.folder, "folder-1")
  assertEquals(entry.folder_stack, ["folder-1", "folder-2"])
  assertEquals(entry.labels, ["red", "urgent"])
})

Deno.test("buildBaseEntry omits empty strings and empty arrays", () => {
  const f = makeFile({ task: "", folder_stack: [] })
  const entry = buildBaseEntry(f) as Record<string, unknown>
  assertEquals("task" in entry, false)
  assertEquals("folder_stack" in entry, false)
})

Deno.test("resolveLinkPolicy returns manifest-only by default", () => {
  assertEquals(resolveLinkPolicy({}), "manifest-only")
})

Deno.test("resolveLinkPolicy returns include when --include-links", () => {
  assertEquals(resolveLinkPolicy({ includeLinks: true }), "include")
})

Deno.test("resolveLinkPolicy returns exclude when --no-links", () => {
  assertEquals(resolveLinkPolicy({ noLinks: true }), "exclude")
})

Deno.test("resolveLinkPolicy include-links takes priority over no-links", () => {
  assertEquals(
    resolveLinkPolicy({ includeLinks: true, noLinks: true }),
    "include",
  )
})

Deno.test("collisionPath gives up after MAX_COLLISION_TRIES", () => {
  const taken = new Set<string>()
  taken.add("foo.png")
  for (let i = 1; i < 10_000; i++) taken.add(`foo-${i}.png`)
  assertThrows(() => collisionPath("/out", "foo.png", taken))
})
