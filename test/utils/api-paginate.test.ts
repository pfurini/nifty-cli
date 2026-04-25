import { assertEquals } from "@std/assert"
import { fetchAllItems } from "../../src/utils/api.ts"

Deno.test("fetchAllItems returns single page when hasMore is false", async () => {
  let calls = 0
  const result = await fetchAllItems<number>((offset, limit) => {
    calls++
    assertEquals(offset, 0)
    assertEquals(limit, 100)
    return Promise.resolve({ items: [1, 2, 3], hasMore: false })
  })
  assertEquals(result, [1, 2, 3])
  assertEquals(calls, 1)
})

Deno.test("fetchAllItems concatenates across pages until hasMore is false", async () => {
  const pages = [
    { items: [1, 2], hasMore: true },
    { items: [3, 4], hasMore: true },
    { items: [5], hasMore: false },
  ]
  const seen: Array<{ offset: number; limit: number }> = []
  const result = await fetchAllItems<number>((offset, limit) => {
    seen.push({ offset, limit })
    return Promise.resolve(pages.shift()!)
  }, 2)
  assertEquals(result, [1, 2, 3, 4, 5])
  assertEquals(seen, [
    { offset: 0, limit: 2 },
    { offset: 2, limit: 2 },
    { offset: 4, limit: 2 },
  ])
})

Deno.test("fetchAllItems returns empty list when first page is empty", async () => {
  const result = await fetchAllItems<number>(() =>
    Promise.resolve({ items: [], hasMore: false })
  )
  assertEquals(result, [])
})

Deno.test("fetchAllItems stops on empty page even when hasMore is still true", async () => {
  let calls = 0
  const result = await fetchAllItems<number>(() => {
    calls++
    return Promise.resolve({ items: [], hasMore: true })
  })
  assertEquals(result, [])
  assertEquals(calls, 1)
})
