# Contributing

Thanks for helping. Here is what helps most, in order:

1. **New profiles** for stacks that are not covered yet.
2. **Better detection rules** for the profiles that already exist.
3. **Bug reports** with the output of `doctor`.

## Adding a profile

Profiles live in [profiles/default.json](profiles/default.json). Each one needs:

- `description`: one line.
- `detect` (file rules) and/or `keywords` (prompt words). A profile needs at least one of the two.
- Items: `plugins`, `skills` or `agents`. Name plugins without `@marketplace`. Prefer plugins from Anthropic's official directory.

Keep detection rules cheap and specific:

- A root marker file such as `Cargo.toml` is better than a recursive `**/` search.
- A `{ "file", "contains" }` rule avoids false positives. For example, WordPress requires `Theme Name:` inside `style.css`, so a plain `style.css` does not count.

Keep keywords as whole words that rarely mean anything else: `rust`, `shopify`.

## Tests

```
npm test
claude plugin validate .
```

- Tests use `node:test` and a throwaway `SKILLWAKE_HOME`, so they never touch your real `~/.claude`.
- A test checks that every bundled profile is valid and can be found.
- CI runs Node 18 to 24 on Linux, plus Node 18 on Windows and Node 24 on macOS.

## Rules for code changes

- No dependencies. Node 18+ standard library only.
- Never write a settings key without recording it in the state, because undoing depends on that record.
- Never rewrite a file that could not be parsed.
- Hooks must never fail a session: on any error they print nothing, or a one-line warning.
- Keep the English and Spanish messages and READMEs in sync.
