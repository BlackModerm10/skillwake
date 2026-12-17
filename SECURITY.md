# Security

## What skillwake touches

It reads and writes only these files:

- `~/.claude/settings.json`, only for the `library` command, and only the `enabledPlugins` and `skillOverrides` keys. A backup is made first.
- `<project>/.claude/settings.local.json`, or `settings.json` with `--shared`. Same two keys.
- `<project>/.claude/agents/*.md`: copies of agents from your library. It never overwrites a file it did not create.
- `<project>/.claude/skillwake.json` and `.git/info/exclude`.
- `~/.claude/skillwake/`: its own data (profiles, config, agent library, backups, project registry).

It also **reads**:

- `~/.claude/plugins/installed_plugins.json`
- the skill, agent and command files of installed plugins, for their descriptions
- `~/.claude/projects/<project>/*.jsonl`, only for `doctor`, which prints counts and names. It never stores or sends transcripts.

It does **not**:

- use the network;
- run other programs;
- collect telemetry;
- read secrets or `.env` files.

## Reporting a vulnerability

Please open a [private security advisory](https://github.com/BlackModerm10/skillwake/security/advisories/new) instead of a public issue.
