import { assertEquals } from "@std/assert"
import {
  type AttachmentLike,
  type Manifest,
  runDownloads,
} from "../../../src/commands/download/download-shared.ts"

interface FetchStub {
  bodyCalls: number
  responses: Map<string, Response>
}

function stubFetch(stub: FetchStub) {
  const original = globalThis.fetch
  globalThis.fetch = (input: Request | URL | string) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url
    stub.bodyCalls++
    const res = stub.responses.get(url)
    if (!res) {
      return Promise.resolve(new Response("not found", { status: 404 }))
    }
    return Promise.resolve(res.clone())
  }
  return () => {
    globalThis.fetch = original
  }
}

function makeBinary(
  id: string,
  name: string,
  bytes: Uint8Array,
): { file: AttachmentLike; download: string; response: Response } {
  const download = `https://example.com/d/${id}`
  return {
    file: {
      id,
      name,
      size: bytes.length,
      download,
      uploader: "user-1",
      created_at: "2026-04-26T10:00:00Z",
      processed: true,
    },
    download,
    response: new Response(bytes as BodyInit, {
      status: 200,
      headers: { "content-type": "image/png" },
    }),
  }
}

function makeLink(id: string, url: string): AttachmentLike {
  return {
    id,
    name: url,
    size: -1,
    download: `https://example.com/d/${id}`,
    uploader: "user-1",
    created_at: "2026-04-26T10:00:00Z",
    processed: null,
  }
}

async function readManifest(path: string): Promise<Manifest> {
  return JSON.parse(await Deno.readTextFile(path)) as Manifest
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

Deno.test("runDownloads writes binaries and records links in the manifest", async () => {
  const tmp = await Deno.makeTempDir()
  const a = makeBinary("a", "alpha.png", new Uint8Array([1, 2, 3]))
  const b = makeBinary("b", "beta.pdf", new Uint8Array([4, 5, 6, 7]))
  const link = makeLink("L1", "https://www.mathcha.io/editor")
  const stub: FetchStub = {
    bodyCalls: 0,
    responses: new Map([
      [a.download, a.response],
      [b.download, b.response],
    ]),
  }
  const restore = stubFetch(stub)
  const restoreConsole = silenceConsole()
  try {
    const summary = await runDownloads({
      entries: [a.file, link, b.file],
      output: tmp,
      scope: { kind: "task", id: "task-1", nice_id: "PRJ-1" },
    })
    assertEquals(summary.binaries, 2)
    assertEquals(summary.links, 1)
    assertEquals(summary.skipped, 0)
    assertEquals(summary.errors, 0)
    assertEquals(stub.bodyCalls, 2)
    const manifest = await readManifest(summary.manifestPath)
    assertEquals(manifest.scope, {
      kind: "task",
      id: "task-1",
      nice_id: "PRJ-1",
    })
    assertEquals(manifest.entries.length, 3)
    const linkEntry = manifest.entries.find((e) => e.kind === "link")!
    assertEquals(linkEntry.url, "https://www.mathcha.io/editor")
    assertEquals(linkEntry.saved_path, undefined)
    const binA = manifest.entries.find((e) => e.id === "a")!
    assertEquals(binA.kind, "binary")
    assertEquals(binA.saved_path, "alpha.png")
    assertEquals("url" in binA, false)
  } finally {
    restoreConsole()
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("runDownloads dry-run skips body fetches and writes manifest", async () => {
  const tmp = await Deno.makeTempDir()
  const a = makeBinary("a", "alpha.png", new Uint8Array([1, 2, 3]))
  const link = makeLink("L1", "https://example.com/page")
  const stub: FetchStub = {
    bodyCalls: 0,
    responses: new Map([[a.download, a.response]]),
  }
  const restore = stubFetch(stub)
  const restoreConsole = silenceConsole()
  try {
    const summary = await runDownloads({
      entries: [a.file, link],
      output: tmp,
      scope: { kind: "task", id: "task-1" },
      dryRun: true,
    })
    assertEquals(stub.bodyCalls, 0)
    assertEquals(summary.binaries, 1)
    assertEquals(summary.links, 1)
    const manifest = await readManifest(summary.manifestPath)
    assertEquals(manifest.entries.length, 2)
    const binA = manifest.entries.find((e) => e.id === "a")!
    // saved_path is the planned path, present even in dry-run
    assertEquals(binA.saved_path, "alpha.png")
  } finally {
    restoreConsole()
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("runDownloads collisions get -1, -2 suffixes by default", async () => {
  const tmp = await Deno.makeTempDir()
  const a1 = makeBinary("a1", "foo.png", new Uint8Array([1]))
  const a2 = makeBinary("a2", "foo.png", new Uint8Array([2]))
  const a3 = makeBinary("a3", "foo.png", new Uint8Array([3]))
  const stub: FetchStub = {
    bodyCalls: 0,
    responses: new Map([
      [a1.download, a1.response],
      [a2.download, a2.response],
      [a3.download, a3.response],
    ]),
  }
  const restore = stubFetch(stub)
  const restoreConsole = silenceConsole()
  try {
    const summary = await runDownloads({
      entries: [a1.file, a2.file, a3.file],
      output: tmp,
      scope: { kind: "task", id: "task-1" },
      concurrency: 1,
    })
    const manifest = await readManifest(summary.manifestPath)
    const paths = manifest.entries.map((e) => e.saved_path)
    assertEquals(paths, ["foo.png", "foo-1.png", "foo-2.png"])
  } finally {
    restoreConsole()
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("runDownloads --prefix-id avoids suffixing", async () => {
  const tmp = await Deno.makeTempDir()
  const a1 = makeBinary("a1", "foo.png", new Uint8Array([1]))
  const a2 = makeBinary("a2", "foo.png", new Uint8Array([2]))
  const stub: FetchStub = {
    bodyCalls: 0,
    responses: new Map([
      [a1.download, a1.response],
      [a2.download, a2.response],
    ]),
  }
  const restore = stubFetch(stub)
  const restoreConsole = silenceConsole()
  try {
    const summary = await runDownloads({
      entries: [a1.file, a2.file],
      output: tmp,
      scope: { kind: "task", id: "task-1" },
      prefixId: true,
    })
    const manifest = await readManifest(summary.manifestPath)
    const paths = manifest.entries.map((e) => e.saved_path).sort()
    assertEquals(paths, ["a1--foo.png", "a2--foo.png"])
  } finally {
    restoreConsole()
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("runDownloads idempotent skip when file exists with matching size", async () => {
  const tmp = await Deno.makeTempDir()
  const bytes = new Uint8Array([1, 2, 3, 4])
  const a = makeBinary("a", "alpha.png", bytes)
  await Deno.writeFile(`${tmp}/alpha.png`, bytes)
  const stub: FetchStub = {
    bodyCalls: 0,
    responses: new Map([[a.download, a.response]]),
  }
  const restore = stubFetch(stub)
  const restoreConsole = silenceConsole()
  try {
    const summary = await runDownloads({
      entries: [a.file],
      output: tmp,
      scope: { kind: "task", id: "task-1" },
    })
    assertEquals(stub.bodyCalls, 0)
    assertEquals(summary.skipped, 1)
    assertEquals(summary.binaries, 0)
    const manifest = await readManifest(summary.manifestPath)
    assertEquals(manifest.entries[0].kind, "skipped")
  } finally {
    restoreConsole()
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("runDownloads --no-links drops links from manifest", async () => {
  const tmp = await Deno.makeTempDir()
  const a = makeBinary("a", "alpha.png", new Uint8Array([1]))
  const link = makeLink("L1", "https://example.com/page")
  const stub: FetchStub = {
    bodyCalls: 0,
    responses: new Map([[a.download, a.response]]),
  }
  const restore = stubFetch(stub)
  const restoreConsole = silenceConsole()
  try {
    const summary = await runDownloads({
      entries: [a.file, link],
      output: tmp,
      scope: { kind: "task", id: "task-1" },
      links: "exclude",
    })
    assertEquals(summary.links, 0)
    assertEquals(summary.total, 1)
    const manifest = await readManifest(summary.manifestPath)
    assertEquals(manifest.entries.length, 1)
    assertEquals(manifest.entries[0].id, "a")
  } finally {
    restoreConsole()
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("runDownloads --include-links saves cached HTML body", async () => {
  const tmp = await Deno.makeTempDir()
  const link = makeLink("L1", "https://example.com/page")
  const html = new Uint8Array([60, 104, 49, 62, 104, 105, 60, 47, 104, 49, 62])
  const stub: FetchStub = {
    bodyCalls: 0,
    responses: new Map([
      [
        link.download,
        new Response(html as BodyInit, {
          status: 200,
          headers: { "content-type": "application/octet-stream" },
        }),
      ],
    ]),
  }
  const restore = stubFetch(stub)
  const restoreConsole = silenceConsole()
  try {
    const summary = await runDownloads({
      entries: [link],
      output: tmp,
      scope: { kind: "task", id: "task-1" },
      links: "include",
    })
    assertEquals(summary.links, 1)
    assertEquals(stub.bodyCalls, 1)
    const manifest = await readManifest(summary.manifestPath)
    assertEquals(manifest.entries[0].kind, "link")
    assertEquals(typeof manifest.entries[0].saved_path, "string")
    assertEquals(manifest.entries[0].url, "https://example.com/page")
  } finally {
    restoreConsole()
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})

Deno.test("runDownloads captures fetch errors as kind:error in manifest", async () => {
  const tmp = await Deno.makeTempDir()
  const a = makeBinary("a", "alpha.png", new Uint8Array([1]))
  const stub: FetchStub = {
    bodyCalls: 0,
    responses: new Map([
      [a.download, new Response("oops", { status: 503 })],
    ]),
  }
  const restore = stubFetch(stub)
  const restoreConsole = silenceConsole()
  try {
    const summary = await runDownloads({
      entries: [a.file],
      output: tmp,
      scope: { kind: "task", id: "task-1" },
    })
    assertEquals(summary.errors, 1)
    assertEquals(summary.binaries, 0)
    const manifest = await readManifest(summary.manifestPath)
    assertEquals(manifest.entries[0].kind, "error")
    assertEquals(manifest.entries[0].saved_path, undefined)
    assertEquals(typeof manifest.entries[0].error, "string")
  } finally {
    restoreConsole()
    restore()
    await Deno.remove(tmp, { recursive: true })
  }
})
