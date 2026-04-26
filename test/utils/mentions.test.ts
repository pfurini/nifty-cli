import { assertEquals } from "@std/assert"
import {
  buildMembersMap,
  collectMentionIds,
  extractMentionIds,
  MemberCache,
  resolveMentions,
} from "../../src/utils/mentions.ts"
import { client } from "../../src/__codegen__/client.gen.ts"

interface FetchStub {
  calls: number
  urls: string[]
  responses: Map<string, () => Response>
}

function stubFetch(stub: FetchStub) {
  const original = globalThis.fetch
  globalThis.fetch = (input: Request | URL | string) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url
    stub.calls++
    stub.urls.push(url)
    const make = stub.responses.get(url)
    if (make) return Promise.resolve(make())
    return Promise.resolve(
      new Response(JSON.stringify({ error: "unexpected" }), { status: 500 }),
    )
  }
  return () => {
    globalThis.fetch = original
  }
}

function silenceStderr(): () => void {
  const original = console.error
  console.error = () => {}
  return () => {
    console.error = original
  }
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

function notFound(): () => Response {
  return () =>
    new Response(JSON.stringify({ error: "missing" }), { status: 404 })
}

function serverError(): () => Response {
  return () => new Response(JSON.stringify({ error: "boom" }), { status: 503 })
}

Deno.test("extractMentionIds returns shortids and skips everyone", () => {
  assertEquals(
    extractMentionIds("Hi <@IpF9I1plNPT4sX> and <@2Lp5VY4HbytZ9y>"),
    ["IpF9I1plNPT4sX", "2Lp5VY4HbytZ9y"],
  )
  assertEquals(extractMentionIds("FYI <@everyone>"), [])
  assertEquals(extractMentionIds(""), [])
})

Deno.test("extractMentionIds handles repeats and adjacent tags", () => {
  assertEquals(
    extractMentionIds("<@A><@B><@A>"),
    ["A", "B", "A"],
  )
})

Deno.test("extractMentionIds ignores other angle-bracket prefixes", () => {
  assertEquals(
    extractMentionIds(
      "see <~_QIyY1w38aoe>, <^iGJYP5iSw_xN6>, <??IoOR43RR8KRKWy>",
    ),
    [],
  )
})

Deno.test("extractMentionIds accepts the `!` shortid character", () => {
  assertEquals(extractMentionIds("ping <@f2f!94tEmI8OFO>"), ["f2f!94tEmI8OFO"])
})

Deno.test("resolveMentions replaces known ids and leaves unknown raw", () => {
  client.setConfig({ auth: () => "stub" })
  const cache = new MemberCache()
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    responses: new Map([
      [
        memberUrl("A"),
        memberResponse({ id: "A", name: "Alice", email: "a@x", initials: "A" }),
      ],
    ]),
  }
  const restore = stubFetch(stub)
  const restoreErr = silenceStderr()
  try {
    return cache.get("A").then(() => {
      assertEquals(
        resolveMentions("hi <@A> and <@B>", cache),
        "hi @Alice and <@B>",
      )
    }).finally(() => {
      restoreErr()
      restore()
    })
  } catch (e) {
    restoreErr()
    restore()
    throw e
  }
})

Deno.test("resolveMentions substitutes <@everyone> without a lookup", () => {
  const cache = new MemberCache()
  assertEquals(resolveMentions("<@everyone> ping", cache), "@everyone ping")
})

Deno.test("resolveMentions leaves non-mention `<` characters alone", () => {
  const cache = new MemberCache()
  assertEquals(
    resolveMentions("a < b > c <@everyone> d", cache),
    "a < b > c @everyone d",
  )
})

Deno.test("MemberCache.get fetches once per id and serves repeats from cache", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    responses: new Map([
      [
        memberUrl("A"),
        memberResponse({ id: "A", name: "Alice", email: "a@x", initials: "A" }),
      ],
    ]),
  }
  const restore = stubFetch(stub)
  const restoreErr = silenceStderr()
  try {
    const cache = new MemberCache()
    const first = await cache.get("A")
    const second = await cache.get("A")
    assertEquals(first?.name, "Alice")
    assertEquals(second?.name, "Alice")
    assertEquals(stub.calls, 1)
  } finally {
    restoreErr()
    restore()
  }
})

Deno.test("MemberCache.get coalesces concurrent calls to a single inflight fetch", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    responses: new Map([
      [
        memberUrl("A"),
        memberResponse({ id: "A", name: "Alice", email: "a@x", initials: "A" }),
      ],
    ]),
  }
  // Fetch increments `calls` for every invocation; if the cache properly
  // dedupes concurrent get(id) calls into a single inflight promise we'll
  // see exactly one network round-trip.
  const restore = stubFetch(stub)
  const restoreErr = silenceStderr()
  try {
    const cache = new MemberCache()
    const [a, b] = await Promise.all([cache.get("A"), cache.get("A")])
    assertEquals(a?.name, "Alice")
    assertEquals(b?.name, "Alice")
    assertEquals(stub.calls, 1)
  } finally {
    restoreErr()
    restore()
  }
})

Deno.test("MemberCache caches null on 404 and warns once per id", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    responses: new Map([[memberUrl("X"), notFound()]]),
  }
  const stderrLines: string[] = []
  const original = console.error
  console.error = (...args: unknown[]) => {
    stderrLines.push(args.map((a) => String(a)).join(" "))
  }
  const restore = stubFetch(stub)
  try {
    const cache = new MemberCache()
    const first = await cache.get("X")
    const second = await cache.get("X")
    assertEquals(first, null)
    assertEquals(second, null)
    // Cached: 404 should not re-fetch.
    assertEquals(stub.calls, 1)
    assertEquals(cache.getKnown("X"), null)
    const matches = stderrLines.filter((l) => l.includes("X")).length
    assertEquals(matches, 1)
  } finally {
    console.error = original
    restore()
  }
})

Deno.test("MemberCache does not cache 5xx errors and re-fetches on retry", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    responses: new Map([[memberUrl("Y"), serverError()]]),
  }
  const restore = stubFetch(stub)
  const restoreErr = silenceStderr()
  try {
    const cache = new MemberCache()
    const a = await cache.get("Y")
    const b = await cache.get("Y")
    assertEquals(a, null)
    assertEquals(b, null)
    assertEquals(stub.calls, 2)
    // No persisted state (still considered "never queried" by the resolver).
    assertEquals(cache.getKnown("Y"), undefined)
  } finally {
    restoreErr()
    restore()
  }
})

Deno.test("MemberCache.getKnown reports the right state per case", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    responses: new Map([
      [
        memberUrl("A"),
        memberResponse({ id: "A", name: "Alice", email: "a@x", initials: "A" }),
      ],
      [memberUrl("B"), notFound()],
    ]),
  }
  const restore = stubFetch(stub)
  const restoreErr = silenceStderr()
  try {
    const cache = new MemberCache()
    assertEquals(cache.getKnown("never"), undefined)
    await cache.get("A")
    assertEquals(cache.getKnown("A")?.name, "Alice")
    await cache.get("B")
    assertEquals(cache.getKnown("B"), null)
  } finally {
    restoreErr()
    restore()
  }
})

Deno.test("buildMembersMap only emits resolved ids and the three published fields", async () => {
  client.setConfig({ auth: () => "stub" })
  const stub: FetchStub = {
    calls: 0,
    urls: [],
    responses: new Map([
      [
        memberUrl("A"),
        memberResponse({
          id: "A",
          name: "Alice",
          email: "alice@example.com",
          initials: "AL",
          theme: "dark",
          calendar_id: "ignore-me",
        }),
      ],
      [memberUrl("B"), notFound()],
    ]),
  }
  const restore = stubFetch(stub)
  const restoreErr = silenceStderr()
  try {
    const cache = new MemberCache()
    await cache.get("A")
    await cache.get("B")
    const map = buildMembersMap(cache, ["A", "B", "everyone"])
    assertEquals(Object.keys(map), ["A"])
    assertEquals(map.A, {
      name: "Alice",
      email: "alice@example.com",
      initials: "AL",
    })
  } finally {
    restoreErr()
    restore()
  }
})

Deno.test("collectMentionIds dedupes across messages", () => {
  const ids = collectMentionIds([
    "first <@A> <@everyone>",
    null,
    undefined,
    "again <@A> and <@B>",
  ])
  assertEquals([...ids].sort(), ["A", "B"])
})
