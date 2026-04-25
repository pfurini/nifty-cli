/**
 * User-friendly error handling for the Nifty CLI.
 *
 * Design philosophy (inspired by Rust's error handling ecosystem):
 * - User-facing messages should be clean and actionable
 * - Stack traces only shown when NIFTY_DEBUG=1
 * - Errors should explain what went wrong and suggest how to fix it
 * - Fetch / Response errors should be parsed and presented nicely
 */

import { gray, red, setColorEnabled } from "@std/fmt/colors"

export function isDebugMode(): boolean {
  const debug = Deno.env.get("NIFTY_DEBUG")
  return debug === "1" || debug === "true"
}

export class CliError extends Error {
  readonly userMessage: string
  readonly suggestion?: string

  constructor(
    userMessage: string,
    options?: { suggestion?: string; cause?: unknown },
  ) {
    super(userMessage)
    this.name = "CliError"
    this.userMessage = userMessage
    this.suggestion = options?.suggestion
    if (options?.cause) {
      this.cause = options.cause
    }
  }
}

export class NotFoundError extends CliError {
  readonly entityType: string
  readonly identifier: string

  constructor(
    entityType: string,
    identifier: string,
    options?: { suggestion?: string },
  ) {
    const message = `${entityType} not found: ${identifier}`
    super(message, options)
    this.name = "NotFoundError"
    this.entityType = entityType
    this.identifier = identifier
  }
}

export class ValidationError extends CliError {
  constructor(message: string, options?: { suggestion?: string }) {
    super(message, options)
    this.name = "ValidationError"
  }
}

export class AuthError extends CliError {
  constructor(message: string, options?: { suggestion?: string }) {
    super(message, {
      suggestion: options?.suggestion ??
        "Run `nifty auth login` to authenticate.",
      ...options,
    })
    this.name = "AuthError"
  }
}

/**
 * Error wrapping a non-2xx HTTP response from the Nifty API or its OAuth endpoint.
 * Pretty-prints status, statusText, and body.
 */
export class ApiResponseError extends CliError {
  readonly status: number
  readonly statusText: string
  readonly body: string

  constructor(
    status: number,
    statusText: string,
    body: string,
    options?: { suggestion?: string; message?: string; cause?: unknown },
  ) {
    const message = options?.message ??
      `HTTP ${status}${statusText ? " " + statusText : ""}`
    super(message, { suggestion: options?.suggestion, cause: options?.cause })
    this.name = "ApiResponseError"
    this.status = status
    this.statusText = statusText
    this.body = body
  }
}

export async function apiResponseErrorFromResponse(
  response: Response,
  options?: { suggestion?: string; message?: string },
): Promise<ApiResponseError> {
  let body = ""
  try {
    body = await response.text()
  } catch {
    body = ""
  }
  return new ApiResponseError(
    response.status,
    response.statusText,
    body,
    options,
  )
}

export function handleError(error: unknown, context?: string): never {
  setColorEnabled(Deno.stderr.isTerminal())

  if (error instanceof CliError) {
    printCliError(error, context)
  } else if (error instanceof Error) {
    printGenericError(error, context)
  } else {
    printUnknownError(error, context)
  }

  Deno.exit(1)
}

function printCliError(error: CliError, context?: string): void {
  const prefix = context ? `${context}: ` : ""
  console.error(red(`✗ ${prefix}${error.userMessage}`))

  if (error instanceof ApiResponseError && error.body) {
    const trimmed = error.body.length > 500
      ? error.body.slice(0, 500) + "..."
      : error.body
    console.error(gray(`  Response body: ${trimmed}`))
  }

  if (error.suggestion) {
    console.error(gray(`  ${error.suggestion}`))
  }

  if (isDebugMode() && error.cause) {
    printDebugInfo(error.cause)
  }
}

function printGenericError(error: Error, context?: string): void {
  const prefix = context ? `${context}: ` : ""
  console.error(red(`✗ ${prefix}${error.message}`))

  if (isDebugMode()) {
    printDebugInfo(error)
  }
}

function printUnknownError(error: unknown, context?: string): void {
  const prefix = context ? `${context}: ` : ""
  console.error(red(`✗ ${prefix}${String(error)}`))

  if (isDebugMode()) {
    console.error(gray("\nDebug info:"))
    console.error(gray(JSON.stringify(error, null, 2)))
  }
}

function printDebugInfo(error: unknown): void {
  console.error(gray("\nStack trace (NIFTY_DEBUG=1):"))
  if (error instanceof Error && error.stack) {
    console.error(gray(error.stack))
  }
}

export async function withContext<T>(
  fn: () => Promise<T>,
  context: string,
): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    if (error instanceof CliError) {
      throw new CliError(`${context}: ${error.userMessage}`, {
        suggestion: error.suggestion,
        cause: error.cause ?? error,
      })
    }
    if (error instanceof Error) {
      throw new CliError(`${context}: ${error.message}`, { cause: error })
    }
    throw new CliError(`${context}: ${String(error)}`, { cause: error })
  }
}
