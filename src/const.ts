export const NIFTY_API_BASE_URL = "https://openapi.niftypm.com"

export const DEFAULT_SCOPES = [
  "file",
  "label",
  "doc",
  "milestone",
  "message",
  "subtask",
  "project",
  "task_group",
  "task",
  "subteam",
  "member",
  "folder",
  "time_tracking",
] as const

export type NiftyScope = typeof DEFAULT_SCOPES[number]

export function joinScopes(scopes: readonly string[]): string {
  return scopes.join(" ")
}
