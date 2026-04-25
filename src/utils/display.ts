import { unicodeWidth } from "@std/cli"

export function padDisplay(s: string, width: number): string {
  const w = unicodeWidth(s)
  return s + " ".repeat(Math.max(0, width - w))
}

export function stripConsoleFormat(s: string): string {
  return s.replace(/%c/g, "")
}

export function padDisplayFormatted(s: string, width: number): string {
  const plain = stripConsoleFormat(s)
  const w = unicodeWidth(plain)
  return s + " ".repeat(Math.max(0, width - w))
}

export function truncateText(text: string, maxWidth: number): string {
  if (unicodeWidth(text) <= maxWidth) {
    return text
  }

  if (maxWidth < 3) {
    return text.slice(0, maxWidth)
  }

  let truncated = ""
  let width = 0
  const maxContentWidth = maxWidth - 3

  for (const char of text) {
    const charWidth = unicodeWidth(char)
    if (width + charWidth > maxContentWidth) {
      break
    }
    truncated += char
    width += charWidth
  }

  return truncated + "..."
}
