# mentions

> How Nifty `<@id>` member mentions are resolved.

Comments, task descriptions, and doc bodies use a `<@id>` shortcode for member mentions, plus a literal `<@everyone>` for broadcast mentions. The CLI handles these consistently across every text-rendering command (`task view`, `task comments`, `doc view`, `doc comments`, `file comments`).

## Regex

```
MENTION_RE = /<@([A-Za-z0-9_!]+|everyone)>/g
```

Note the `!` is part of the shortid charset Nifty uses — it's not a delimiter.

## Human output

Mentions render as `@<name>`:

- `<@5fab12!a>` → `@Alice`
- `<@everyone>` → `@everyone` (no API call — literal expansion)

Unresolved ids stay raw — they are **never silently dropped**. Examples of unresolved cases:

| API status     | behaviour                                                  |
| -------------- | ---------------------------------------------------------- |
| 200            | Cached and rendered as `@<name>`                           |
| 404            | Cached as null and rendered as the raw `<@id>`             |
| 5xx / network  | Logged once per id, not cached, rendered as raw `<@id>`    |

## JSON output

JSON output **preserves the raw `<@id>` form** in the body and adds a sibling `members` map keyed by id, so machine consumers can re-create mentions without re-running the resolver:

```json
{
  "items": [
    {
      "id": "...",
      "body": "Hey <@5fab12!a>, can you take a look?",
      "...": "..."
    }
  ],
  "hasMore": false,
  "members": {
    "5fab12!a": { "id": "5fab12!a", "name": "Alice", "email": "alice@..." }
  }
}
```

This shape is **stable** — downstream consumers (migration scripts, reporting tools) depend on round-trippability.

## Caching

The mention cache is **per-CLI invocation** — each `nifty` run starts fresh. Lookups hit `/members/{id}` lazily; the bulk endpoint is unreliable. Resolution happens in parallel ahead of rendering via `prefetchMentions(texts)`.

## Other angle-bracket prefixes (out of scope)

Nifty also uses other angle-bracket shortcodes that the CLI does **not** currently resolve:

- `<~id>` — task references
- `<^id>` — doc references
- `<??id>` — role references

These pass through verbatim in both human and JSON output.
