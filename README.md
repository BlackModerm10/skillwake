<p align="center"><img src=".claude-plugin/icon.png" width="112" alt="skillwake"></p>

# skillwake

**Install every Claude Code plugin, skill and agent you like. Load only the ones each project needs.**

[![test](https://github.com/BlackModerm10/skillwake/actions/workflows/test.yml/badge.svg)](https://github.com/BlackModerm10/skillwake/actions/workflows/test.yml) · MIT · Node 18+ · no dependencies · Windows, macOS, Linux · [Español](README.es.md)

## Why

Every enabled plugin, skill and agent puts its description into the context of **every** session, whether you use it or not. Measured on a real setup:

| Installed | Always-on cost per session |
|---|---|
| Shopify toolkit | ~2,600 tokens, even while you write Rust |
| PR review toolkit | ~1,600 tokens |
| 51 listed skills in total | ~6,000 tokens, of which ~970 came from plugins never used in 6 sessions |

With skillwake, the same 21 installed plugins costs **~2,900 tokens instead of ~7,600 in a Rust project (−62%)**. A Shopify theme still gets the Shopify kit, because there it is actually needed.

Without it, you pay for all of them, all the time. Once the listing outgrows its budget (about 1% of the context window), Claude Code also starts dropping skill descriptions. And with too many options, Claude picks tools worse.

skillwake turns your collection into a **library**: everything sleeps, and each project wakes only its own tools.

## What it does

| | |
|---|---|
| 🔎 **Detects the project** | On the first session in a folder it recognises the stack (26 profiles): `Cargo.toml` → rust, `layout/theme.liquid` → shopify, `wp-config.php` → wordpress, and so on. It then turns on that profile's plugins, skills and agents **for that project only**. |
| 👀 **Tells you what is active** | Every session starts by naming the active profiles. In the terminal this is a hook message. The desktop app does not show hook messages, so there Claude says it in one line of its first reply. |
| 💡 **Notices what a prompt needs** | Ask "fix the Shopify cart drawer" inside a Rust repo and Claude is told the `shopify` profile is asleep here, so it can offer to wake it. It never turns anything on by itself. This is a local keyword match: no network, about 0.1 s. |
| 🎛️ **Lets you switch anything** | Turn any profile, plugin, skill or agent on or off for the current project, then run `/reload-plugins`. No restart needed. |
| 🩺 **Measures, not guesses** | `doctor` reads Claude Code's own session transcripts. It shows what the last session really loaded, what other plugins' hooks injected, what you used in the last 20 sessions, and what sat in context unused. |
| 🧹 **Undoes cleanly** | It remembers every key it wrote. `reset`, `library --undo` and `uninstall` put things back exactly as they were. |

## Install

Requires **Node.js 18 or newer on your PATH**, because the hooks run `node`. Check with `node -v`. The native Claude Code installer does not include Node.

In Claude Code:

```
/plugin marketplace add BlackModerm10/skillwake
/plugin install skillwake@skillwake
```

Then, once, ask Claude:

> skillwake: put my library to sleep

Claude runs `library`. It first backs up `~/.claude/settings.json`, then turns **off at user level** every plugin, skill and agent that belongs to a profile. From then on, each project wakes only what it needs. Two kinds of item stay on:
- LSP-only plugins, which cost no context, so turning them off saves nothing (MCP plugins do cost context: their server adds instructions and tools);
- your `base` items.

Open any project. On the first session, skillwake detects it, applies the profile and tells you. Run `/reload-plugins` once, or start the next session there.

> You can skip `library`. skillwake then only adds tools per project: useful, but it saves no context.

## Everyday use

Talk to Claude: *"what's active here?"*, *"turn off chrome-devtools for this project"*, *"add the design profile"*, *"what am I not using?"*. The bundled skill knows the commands. You can also run the CLI directly; the hook gives Claude its path in every session.

| Command | What it does |
|---|---|
| `status [dir]` | Active profiles, manual changes, enabled plugins, skills and agents, approximate tokens |
| `detect [dir]` | Profiles suggested for the folder |
| `apply <dir> <profile>...` | Sets the project's profiles, replacing the previous ones. `--shared` writes the committed `.claude/settings.json` (whole team) instead of your personal `.claude/settings.local.json` |
| `on <dir> <item>` / `off <dir> <item>` | Toggles a profile, plugin, skill or library agent in this project. Manual changes survive later `apply` calls. If a plugin shares its name with a profile (github, stripe…), write `plugin:github` or `profile:github` |
| `reset [dir]` | Removes everything skillwake set in that project and restores the values you had before. It also stops auto-detection there until you `apply` or `on` again. `--all` does it in every configured project |
| `list` | Projects skillwake has configured |
| `doctor [dir]` | Real context of the last session, usage, unused items, broken settings or profiles |
| `profiles` | Available profiles and what each one wakes |
| `library` / `library --undo` | Puts profile-only items to sleep at user level, or restores exactly what was there before |
| `uninstall` | Runs `reset --all` and `library --undo`, and turns auto-detection off. Afterwards run `/plugin uninstall skillwake@skillwake` |

Add `--dry-run` to any command that changes files to see the plan without touching anything.

### Example `doctor`

```
✔ settings, profiles and state OK
Last session (real): 51 skills listed ≈ 5989 tokens
  SessionStart hook SessionStart:startup injected ≈ 1242 tokens
Used in the last 6 sessions: agent:web-fetch×18, autocompact×3
Never used, from plugins, turn off the plugin: off <dir> <plugin> (≈ 967 tokens): diagram-design, ponytail, impeccable, last30days
Never used, built-in / managed: skillwake cannot change these (≈ 4761 tokens): dataviz, code-review, …
```

## Profiles

Bundled ([profiles/default.json](profiles/default.json)):
- **Web:** web, react, shopify, wordpress, laravel
- **Mobile:** mobile-expo, ios, android
- **Languages:** rust, python, go, java, cpp, dotnet, lua, ruby
- **Platforms:** windows, supabase, firebase, prisma, stripe, terraform, cloudflare, github
- **By task:** design, research

Most of them use plugins from Anthropic's official directory. If a profile names an item you have not installed, skillwake skips it and lists it, so you know what to install.

Add your own profiles, or override a bundled one, in `~/.claude/skillwake/profiles.json`:

```json
{
  "base": { "plugins": ["superpowers"], "skills": [], "agents": [] },
  "profiles": {
    "web": {
      "description": "My web stack",
      "detect": ["index.html", "**/*.astro", { "file": "package.json", "contains": "\"astro\"" }],
      "keywords": ["website", "landing page"],
      "includes": [],
      "plugins": ["chrome-devtools-mcp", "frontend-design"],
      "skills": ["my-web-checklist"],
      "agents": ["frontend-developer"]
    }
  }
}
```

| Key | Meaning |
|---|---|
| `base` | Always on everywhere. `library` never puts these to sleep |
| `detect` | Any match wakes the profile. Accepts: a file or folder name, `dir/name`, `*` wildcards, `*/sub/file` (any direct subfolder), a leading `**/` for a recursive search (depth 5; `node_modules`, `target`, `.git`, `dist`, `build`, `vendor`… are skipped), or `{ "file": …, "contains": … }` |
| `keywords` | Whole words in a prompt (any case) that suggest this profile while it is asleep. Each profile is hinted at most once per session |
| `includes` | Other profiles pulled in with this one (for example, shopify includes web). When both are detected, only the including profile is listed |
| `plugins` | Plugin names. Any marketplace matches |
| `skills` | Standalone skills in `~/.claude/skills`, switched with `skillOverrides` |
| `agents` | `.md` files in the agent library `~/.claude/skillwake/agents/`, copied into the project's `.claude/agents/` |

A user profile replaces the bundled profile with the same name. `doctor` reports these mistakes:
- unknown keys;
- a string where a list belongs;
- an included profile that does not exist;
- a `profiles.json` that is not valid JSON.

If that file is broken, the bundled profiles keep working.

Options go in `~/.claude/skillwake/config.json`:

```json
{ "auto": true, "announce": true, "lang": "en", "agentsLibrary": "~/.claude/skillwake/agents" }
```

- `auto`: detect and apply on the first session in a project.
- `announce`: Claude names the active profiles in its first reply.
- `lang`: `en` or `es`.
- `agentsLibrary`: where library agents live.

## How it works

skillwake uses only documented Claude Code settings. It patches nothing and does not depend on Claude Code internals.

```
~/.claude/settings.json                 user level: library items set to false / "off"
<project>/.claude/settings.local.json   per project, personal: the profile's items set to true / "on"
<project>/.claude/settings.json         per project, shared (only with --shared)
<project>/.claude/agents/*.md           agents copied from the library
<project>/.claude/skillwake.json        what skillwake wrote here (used to undo)
~/.claude/skillwake/                    profiles.json, config.json, agents/, library.json, backups/, projects/, paused/, hints/
```

1. **Plugins** are switched with `enabledPlugins`. A project-level value overrides the user level in both directions.
2. **Standalone skills** are switched with `skillOverrides` (`"on"` / `"off"`).
3. **Agents** are files. The library keeps them out of `~/.claude/agents`, and each project gets its own copies.
4. **A `SessionStart` hook** runs `node skillwake.mjs hook`. Both hooks use the exec form, which needs no shell, so they behave the same in Git Bash, PowerShell and sh:
   - In a project with no state, when `auto` is on, it detects the stack and applies the profile.
   - It then reports the active profiles: `systemMessage` for you, `additionalContext` for Claude.
   - In your home folder, and in folders it does not recognise, it stays silent.
5. **A `UserPromptSubmit` hook** runs `skillwake.mjs prompt-hook`. If a word in the prompt matches the `keywords` of a sleeping profile, it adds a one-line hint for Claude.
6. **Plugins load at session start**, so a change takes effect after `/reload-plugins` or in the next session. Skill changes apply right away.

### Safety

- It writes only its own keys and records each key's previous value, so undoing restores exactly what you had. Your permissions, hooks, env and other plugins are never touched. Tests cover this.
- If a settings file is not valid JSON (comments, a trailing comma), it stops with a clear error and rewrites nothing. Inside a hook, you get a one-line warning and the session goes on.
- Writes are atomic: a temp file, then a rename.
- Before `library`, it backs up `~/.claude/settings.json` (it keeps the last 10). It also stores the previous value of every key, so `--undo` restores the exact value instead of guessing.
- It never overwrites an agent file it did not create.
- Its personal files (`settings.local.json`, `skillwake.json`, copied agents) go into the repository's `info/exclude`. This also works from a subfolder, a worktree or a submodule. They are never committed, and your `.gitignore` is not changed.
- It refuses to configure your home folder.
- No network, no telemetry, no dependencies. `doctor` reads transcripts locally and only prints a summary: it never stores or sends them.

## Limits

- **Plugin skills follow their plugin.** `skillOverrides` does not apply to skills that come from marketplace plugins, so those are switched together with their plugin.
- **Built-in and managed skills** (such as `anthropic-skills:*`) cannot be switched. `doctor` lists them separately.
- **User-level MCP servers** (`claude mcp add --scope user`) are not managed. MCP servers that come from a plugin are switched with the plugin.
- **The desktop app's Settings → Plugins page shows user-level state only.** A plugin that skillwake enabled for a project still shows "Disabled" there. `status` or `/plugin` inside the project shows the real state.
- **Costs:** `status` estimates from descriptions (characters / 4). `doctor` measures the last real session, but does not count MCP tool schemas.

## FAQ

**Does it work with plugins from any marketplace?** Yes. Profiles name plugins without the `@marketplace` part.

**I want my team to get the same tools.** Run `apply <dir> <profile> --shared` and commit `.claude/settings.json`. Teammates get the plugins even without skillwake.

**I removed skillwake and a project still has plugins on.** Run `uninstall` before `/plugin uninstall`. If skillwake is already gone, delete the entries listed in that project's `.claude/skillwake.json`.

**Something looks wrong.** Run `doctor`. To see what a command would do without changing anything, add `--dry-run`.

## Development

```
npm test        # 43 tests with node:test, no dependencies
claude plugin validate .
```

CI runs the tests with Node 18, 20, 22 and 24 on Linux, Node 18 on Windows and Node 24 on macOS. See [CONTRIBUTING.md](CONTRIBUTING.md). The most useful contribution is new profiles for more stacks.

## License

[MIT](LICENSE)
