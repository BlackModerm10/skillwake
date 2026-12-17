---
name: skillwake
description: Show or change which plugins, skills and agents are active in this project (per-project profiles that save context). Use when the user asks what is active, wants to turn a plugin/skill/agent/profile on or off for this project or session, says a tool is missing or unnecessary, starts a new kind of project, asks what is unused or costing context, or asks to reduce context/token use.
---

# skillwake

The SessionStart hook tells you the CLI path, e.g. `node "<plugin>/scripts/skillwake.mjs"`. If it is missing, find `skillwake` in `~/.claude/plugins/installed_plugins.json` and use `<installPath>/scripts/skillwake.mjs`. Always pass the project folder (the session's working directory).

| The user wants | Run |
|---|---|
| See what is active and its context cost | `status <dir>` |
| Suggestions for this project | `detect <dir>` |
| Set the profiles | `apply <dir> <profile>...` (replaces the previous ones; add `--shared` to write the committed `.claude/settings.json` instead of the personal `settings.local.json`) |
| Turn one thing on or off | `on <dir> <item>` / `off <dir> <item>`: item = profile, plugin name, skill name or library agent |
| Undo everything skillwake did here | `reset <dir>` (`reset --all`: every configured project) |
| Which projects are configured | `list` |
| What really loaded last session, what got used, what never did, what is broken | `doctor <dir>` (reads Claude Code's own transcripts; use it before suggesting what to turn off) |
| Preview a change | add `--dry-run` to apply / on / off / reset / library |
| List profiles | `profiles` |
| Put profile-only items to sleep for every other project | `library` (changes `~/.claude/settings.json`: confirm with the user first; it backs it up) |
| Undo that | `library --undo` |
| Remove every trace before uninstalling the plugin | `uninstall` (confirm first), then the user runs `/plugin uninstall skillwake@skillwake` |

After `apply`, `on`, `off` or `reset`, tell the user to run `/reload-plugins`: plugins load at session start. Skill changes apply right away, and agents are picked up by a new session.

Custom profiles and the always-on `base` live in `~/.claude/skillwake/profiles.json`. Library agents live in `~/.claude/skillwake/agents/`. Options go in `~/.claude/skillwake/config.json`: `{"auto": true, "announce": true, "lang": "en"|"es", "agentsLibrary": "<path>"}`.

- If a plugin and a profile share a name (github, stripe, supabase…), use `plugin:<name>` or `profile:<name>`.
- `reset` also stops auto-detection in that folder until the next `apply` or `on`.

Rules:
- Pick profiles from the task as well as from the files: a redesign needs `design` even if nothing detects it.
- Never edit settings by hand for these items: use the CLI so `reset` can undo the changes cleanly.
- A hint from the prompt hook ("profile … is asleep and may fit this request") is a suggestion: offer it in one line, enable it only if the user agrees or the task clearly needs it.
- If a settings file is not valid JSON, skillwake refuses and changes nothing: show the user the error, do not rewrite the file yourself.
- Report items listed as "not installed": the user can install them with `/plugin install <name>`.
