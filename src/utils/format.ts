import { unicodeWidth } from "@std/cli"
import { padDisplay } from "./display.ts"

export interface TableColumn<T> {
  header: string
  /** Cell value for a row. May return any value; non-strings are stringified. */
  get: (row: T) => unknown
}

/**
 * Render an aligned table to a string. Returns the rendered text including
 * an underlined header row (CSS-style %c, mirroring auth-list).
 *
 * Empty rows produce a single "(none)" line so the caller can still
 * `console.log` the result without conditional branches.
 */
export function formatTable<T>(
  rows: readonly T[],
  columns: readonly TableColumn<T>[],
): { header: string; lines: string[] } {
  const cells = rows.map((row) => columns.map((col) => stringify(col.get(row))))
  const widths = columns.map((col, i) =>
    Math.max(
      unicodeWidth(col.header),
      ...cells.map((row) => unicodeWidth(row[i] ?? "")),
    )
  )
  const header = columns
    .map((col, i) =>
      i === columns.length - 1 ? col.header : padDisplay(col.header, widths[i])
    )
    .join("  ")
  const lines = cells.map((row) =>
    row
      .map((value, i) =>
        i === columns.length - 1 ? value : padDisplay(value, widths[i])
      )
      .join("  ")
  )
  return { header, lines }
}

/**
 * Print the result of `formatTable` to stdout with the header underlined
 * via console CSS formatting (matches the auth-list style).
 */
export function printTable<T>(
  rows: readonly T[],
  columns: readonly TableColumn<T>[],
): void {
  const { header, lines } = formatTable(rows, columns)
  console.log(`%c${header}`, "text-decoration: underline")
  for (const line of lines) console.log(line)
}

export interface ViewField {
  label: string
  /** Dot-path into the object, e.g. "owner.id" or "tasks". */
  path: string
}

/**
 * Render a record as `key: value` lines for the `view` commands. Per-field
 * rules:
 *   scalar → `Field: value`
 *   array  → `Field: N items`
 *   object → its `id` if present, else `[object]`
 *   null/missing → `Field: -`
 *   ISO date string → `Field: 2025-12-01T00:00:00Z (3 days ago)`
 */
export function formatViewKv(
  obj: unknown,
  fields: readonly ViewField[],
): string[] {
  const lines: string[] = []
  for (const field of fields) {
    const raw = pickPath(obj, field.path)
    lines.push(`${field.label}: ${formatViewValue(raw)}`)
  }
  return lines
}

export function printViewKv(
  obj: unknown,
  fields: readonly ViewField[],
): void {
  for (const line of formatViewKv(obj, fields)) console.log(line)
}

export function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2))
}

function stringify(value: unknown): string {
  if (value == null) return ""
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  return JSON.stringify(value)
}

function pickPath(obj: unknown, path: string): unknown {
  let current: unknown = obj
  for (const key of path.split(".")) {
    if (current == null || typeof current !== "object") return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

function formatViewValue(value: unknown): string {
  if (value == null || value === "") return "-"
  if (typeof value === "string") {
    if (looksLikeIsoDate(value)) {
      const relative = relativeTime(value)
      return relative ? `${value} (${relative})` : value
    }
    return value
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  if (Array.isArray(value)) {
    return `${value.length} item${value.length === 1 ? "" : "s"}`
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>
    if (typeof obj.id === "string") return obj.id
    return "[object]"
  }
  return String(value)
}

const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/

function looksLikeIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false
  const ms = Date.parse(value)
  return !Number.isNaN(ms)
}

function relativeTime(value: string, now: number = Date.now()): string | null {
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) return null
  const diffSec = Math.round((ms - now) / 1000)
  const abs = Math.abs(diffSec)
  const future = diffSec > 0
  const units: [number, string][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [30, "day"],
    [12, "month"],
    [Number.POSITIVE_INFINITY, "year"],
  ]
  let value2 = abs
  let unit = "second"
  for (let i = 0; i < units.length; i++) {
    const [factor, name] = units[i]
    if (value2 < factor) {
      unit = name
      break
    }
    value2 = Math.floor(value2 / factor)
    unit = units[i + 1]?.[1] ?? "year"
  }
  const plural = value2 === 1 ? "" : "s"
  return future
    ? `in ${value2} ${unit}${plural}`
    : `${value2} ${unit}${plural} ago`
}

/** Format a numeric `progress` (0..1) as a percentage like `42%`. */
export function formatPercent(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-"
  return `${Math.round(value * 100)}%`
}
