import { assertEquals, assertMatch } from "@std/assert"
import {
  formatPercent,
  formatTable,
  formatViewKv,
} from "../../src/utils/format.ts"

Deno.test("formatViewKv renders scalar fields", () => {
  const lines = formatViewKv(
    { id: "abc", name: "Demo", archived: false },
    [
      { label: "ID", path: "id" },
      { label: "Name", path: "name" },
      { label: "Archived", path: "archived" },
    ],
  )
  assertEquals(lines, [
    "ID: abc",
    "Name: Demo",
    "Archived: false",
  ])
})

Deno.test("formatViewKv shows array as item count", () => {
  const lines = formatViewKv(
    { tasks: ["t1", "t2", "t3"], hidden: [] },
    [
      { label: "Tasks", path: "tasks" },
      { label: "Hidden", path: "hidden" },
    ],
  )
  assertEquals(lines, ["Tasks: 3 items", "Hidden: 0 items"])
})

Deno.test("formatViewKv resolves nested paths and uses object id when nested", () => {
  const lines = formatViewKv(
    { owner: { id: "user-42", name: "x" }, deep: { subteam: { id: "ST" } } },
    [
      { label: "Owner", path: "owner" },
      { label: "Subteam", path: "deep.subteam" },
    ],
  )
  assertEquals(lines, ["Owner: user-42", "Subteam: ST"])
})

Deno.test("formatViewKv renders missing values as dash", () => {
  const lines = formatViewKv(
    { name: "" },
    [
      { label: "Name", path: "name" },
      { label: "Missing", path: "absent" },
    ],
  )
  assertEquals(lines, ["Name: -", "Missing: -"])
})

Deno.test("formatViewKv decorates ISO dates with relative time", () => {
  const past = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()
  const lines = formatViewKv({ when: past }, [{ label: "When", path: "when" }])
  assertMatch(lines[0], /^When: .* \(3 days ago\)$/)
})

Deno.test("formatTable aligns header and rows", () => {
  const { header, lines } = formatTable(
    [
      { id: "ABC", name: "First" },
      { id: "DEFG", name: "Second" },
    ],
    [
      { header: "ID", get: (r) => r.id },
      { header: "NAME", get: (r) => r.name },
    ],
  )
  assertEquals(header, "ID    NAME")
  assertEquals(lines, ["ABC   First", "DEFG  Second"])
})

Deno.test("formatPercent rounds 0..1 progress", () => {
  assertEquals(formatPercent(0), "0%")
  assertEquals(formatPercent(0.426), "43%")
  assertEquals(formatPercent(1), "100%")
  assertEquals(formatPercent(undefined), "-")
  assertEquals(formatPercent("nope"), "-")
})
