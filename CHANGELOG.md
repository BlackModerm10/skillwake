# Changelog

## 1.0.1 (2026-12-17)

- `agentsLibrary` in `config.json` now accepts a path that starts with `~`, as the README shows.

## 1.0.0 (2026-12-16)

First public release.

- Detects the project type, with 26 bundled profiles and user profiles in `~/.claude/skillwake/profiles.json`.
- Switches plugins (`enabledPlugins`), standalone skills (`skillOverrides`) and library agents per project, in a personal or shared scope.
- `SessionStart` hook: applies the detected profiles on the first session, then reports what is active. `announce` makes Claude say it in the desktop app.
- `UserPromptSubmit` hook: hints a sleeping profile when a prompt mentions it, at most once per session.
- `doctor`: shows from transcripts what was really loaded, what hooks injected, what was used and what was not, plus broken settings and profiles.
- `library` / `library --undo`, `reset --all`, `list` and `uninstall` (leaves no trace).
- Safety:
  - refuses to rewrite invalid JSON
  - atomic writes
  - backups
  - `--dry-run`
  - `.git/info/exclude`
  - refuses the home folder
  - never overwrites foreign agent files
- English and Spanish.
- Undo restores each key's previous value.
- `reset` pauses auto-detection.
- `plugin:` / `profile:` prefixes resolve name clashes.
- Git excludes work from subfolders and worktrees.
