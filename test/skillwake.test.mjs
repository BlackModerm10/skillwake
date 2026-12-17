import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skillwake-"));
process.env.SKILLWAKE_HOME = path.join(tmp, "claude");
process.env.SKILLWAKE_LANG = "en";
const S = await import("../scripts/skillwake.mjs");

const H = process.env.SKILLWAKE_HOME;
const w = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
const j = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const skill = (dir, name, desc) => w(path.join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${desc}\n---\nbody`);

let proj;
beforeEach(() => {
  fs.rmSync(H, { recursive: true, force: true });
  // two installed plugins, one with a skill
  const pdir = path.join(H, "plugins", "cache", "liquid");
  skill(path.join(pdir, "skills"), "liquid-themes", "x".repeat(400));
  w(path.join(H, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: {
    "liquid-skills@official": [{ installPath: pdir }],
    "chrome-devtools-mcp@google": [{ installPath: path.join(H, "nope") }],
  } }));
  skill(path.join(H, "skills"), "seo-check", "y".repeat(200));
  w(path.join(H, "skillwake", "agents", "frontend.md"), "---\nname: frontend\ndescription: z\n---\n");
  w(path.join(H, "skillwake", "profiles.json"), JSON.stringify({ profiles: {
    web: { detect: ["index.html"], plugins: ["chrome-devtools-mcp"], skills: ["seo-check"], agents: ["frontend"] },
    shopify: { detect: ["layout/theme.liquid"], includes: ["web"], plugins: ["liquid-skills", "not-installed"] },
  } }));
  proj = fs.mkdtempSync(path.join(tmp, "proj-"));
});

test("detect: shopify covers web; ** globs skip node_modules", () => {
  w(path.join(proj, "index.html"), "");
  w(path.join(proj, "layout", "theme.liquid"), "");
  const cat = S.catalog();
  assert.deepEqual(S.detect(cat, proj), ["shopify"]);
  const tf = fs.mkdtempSync(path.join(tmp, "tf-"));
  w(path.join(tf, "node_modules", "x", "main.tf"), "");
  assert.ok(!S.detect(cat, tf).includes("terraform"));
  w(path.join(tf, "infra", "main.tf"), "");
  assert.ok(S.detect(cat, tf).includes("terraform"));
});

test("apply writes local settings, copies agents, keeps foreign keys, reports missing", () => {
  w(path.join(proj, ".claude", "settings.local.json"), JSON.stringify({ permissions: { allow: ["Bash(ls)"] }, enabledPlugins: { "mine@x": true } }));
  const r = S.apply(proj, { profiles: ["shopify"] });
  assert.deepEqual(r.active, ["web", "shopify"]);
  assert.deepEqual(r.profiles, ["shopify"]);
  assert.deepEqual(r.missing, ["not-installed"]);
  const s = j(path.join(proj, ".claude", "settings.local.json"));
  assert.deepEqual(s.permissions, { allow: ["Bash(ls)"] });
  assert.equal(s.enabledPlugins["mine@x"], true);
  assert.equal(s.enabledPlugins["liquid-skills@official"], true);
  assert.equal(s.enabledPlugins["chrome-devtools-mcp@google"], true);
  assert.equal(s.skillOverrides["seo-check"], "on");
  assert.ok(fs.existsSync(path.join(proj, ".claude", "agents", "frontend.md")));
});

test("re-apply replaces only what skillwake set; user agent files are never touched", () => {
  w(path.join(proj, ".claude", "agents", "mine.md"), "keep");
  S.apply(proj, { profiles: ["shopify"] });
  S.apply(proj, { profiles: [] });
  const s = j(path.join(proj, ".claude", "settings.local.json"));
  assert.deepEqual(s.enabledPlugins, {});
  assert.equal(s.skillOverrides, undefined);
  assert.ok(!fs.existsSync(path.join(proj, ".claude", "agents", "frontend.md")));
  assert.equal(fs.readFileSync(path.join(proj, ".claude", "agents", "mine.md"), "utf8"), "keep");
});

test("toggle: off an item inside an active profile, on an extra, off a whole profile", () => {
  S.apply(proj, { profiles: ["shopify"] });
  S.toggle(proj, "chrome-devtools-mcp", false);
  let s = j(path.join(proj, ".claude", "settings.local.json"));
  assert.equal(s.enabledPlugins["chrome-devtools-mcp@google"], false);
  S.toggle(proj, "chrome-devtools-mcp", true);
  s = j(path.join(proj, ".claude", "settings.local.json"));
  assert.equal(s.enabledPlugins["chrome-devtools-mcp@google"], true);
  const r = S.toggle(proj, "shopify", false);
  assert.deepEqual(r.profiles, []);
  const u = S.toggle(proj, "nonsense", true);
  assert.deepEqual(u.unknown, ["nonsense"]);
});

test("library puts profile-only items to sleep at user level, base stays awake", () => {
  w(path.join(H, "agents", "frontend.md"), "a");
  fs.rmSync(path.join(H, "skillwake", "agents", "frontend.md"));
  w(path.join(H, "skillwake", "profiles.json"), JSON.stringify({ base: { skills: ["seo-check"] }, profiles: {
    web: { plugins: ["chrome-devtools-mcp"], skills: ["seo-check"], agents: ["frontend"] },
  } }));
  const slept = S.library();
  // bundled profiles (shopify → liquid-skills) are part of the catalog too
  assert.deepEqual(slept.plugins.sort(), ["chrome-devtools-mcp@google", "liquid-skills@official"]);
  assert.deepEqual(slept.skills, []);
  const s = j(path.join(H, "settings.json"));
  assert.equal(s.enabledPlugins["chrome-devtools-mcp@google"], false);
  assert.ok(fs.existsSync(path.join(H, "skillwake", "agents", "frontend.md")));
  assert.ok(!fs.existsSync(path.join(H, "agents", "frontend.md")));
});

test("footprint counts only what is enabled", () => {
  w(path.join(H, "settings.json"), JSON.stringify({ enabledPlugins: { "liquid-skills@official": false } }));
  let fp = S.footprint(proj);
  assert.equal(fp.plugins.length, 0);
  assert.equal(fp.skills.length, 1);
  S.apply(proj, { profiles: ["shopify"] });
  S.toggle(proj, "seo-check", false);
  fp = S.footprint(proj);
  const liquid = fp.plugins.find((p) => p.name === "liquid-skills");
  assert.ok(liquid.tokens >= 100);
  assert.equal(fp.plugins.find((p) => p.name === "chrome-devtools-mcp").tokens, 0);
  assert.equal(fp.skills.length, 0);
});

test("hook: auto-applies once, then only reports; quiet in unknown folders and home", () => {
  w(path.join(proj, "index.html"), "");
  const first = S.hook({ cwd: proj });
  assert.match(first.systemMessage, /profiles applied → web/);
  assert.match(first.systemMessage, /reload-plugins/);
  assert.equal(first.hookSpecificOutput.hookEventName, "SessionStart");
  const second = S.hook({ cwd: proj });
  assert.match(second.systemMessage, /active profiles → web/);
  assert.equal(S.hook({ cwd: fs.mkdtempSync(path.join(tmp, "empty-")) }), null);
  assert.equal(S.hook({ cwd: os.homedir() }), null);
});

test("apply refuses the home folder", () => {
  assert.throws(() => S.apply(os.homedir(), { profiles: ["web"] }), /home/);
});

// ---------- robustness ----------
test("invalid settings (JSONC comments / trailing comma) are never overwritten", () => {
  const f = path.join(proj, ".claude", "settings.local.json");
  const original = '{\n  // my comment\n  "permissions": {"allow": ["Bash(ls)"]},\n}\n';
  w(f, original);
  assert.throws(() => S.apply(proj, { profiles: ["web"] }), S.InvalidSettings);
  assert.equal(fs.readFileSync(f, "utf8"), original);
  assert.ok(!fs.existsSync(path.join(proj, ".claude", "skillwake.json")), "no half-applied state");
});

test("invalid user settings.json: library refuses and changes nothing", () => {
  const f = path.join(H, "settings.json");
  w(f, "{ broken");
  w(path.join(H, "agents", "frontend.md"), "a");
  assert.throws(() => S.library(), S.InvalidSettings);
  assert.equal(fs.readFileSync(f, "utf8"), "{ broken");
  assert.ok(fs.existsSync(path.join(H, "agents", "frontend.md")), "agents not moved");
});

test("writes are atomic: no temp files left behind; BOM and empty files are accepted", () => {
  w(path.join(proj, ".claude", "settings.local.json"), "\uFEFF{\"a\":1}");
  S.apply(proj, { profiles: ["web"] });
  assert.equal(j(path.join(proj, ".claude", "settings.local.json")).a, 1);
  assert.deepEqual(fs.readdirSync(path.join(proj, ".claude")).filter((n) => n.endsWith(".tmp")), []);
  const p2 = fs.mkdtempSync(path.join(tmp, "empty-settings-"));
  w(path.join(p2, ".claude", "settings.local.json"), "");
  S.apply(p2, { profiles: ["web"] });
});

test("paths with spaces and accents work", () => {
  const p = path.join(tmp, "Mi web ñandú", "tema");
  w(path.join(p, "layout", "theme.liquid"), "");
  assert.deepEqual(S.detect(S.catalog(), p), ["shopify"]);
  const r = S.apply(p, { profiles: ["shopify"] });
  assert.deepEqual(r.active, ["web", "shopify"]);
});

test("home folder is refused in any letter case (Windows is case-insensitive)", { skip: process.platform !== "win32" }, () => {
  assert.throws(() => S.apply(os.homedir().toUpperCase(), { profiles: ["web"] }), /home/);
  assert.equal(S.hook({ cwd: os.homedir().toLowerCase() }), null);
});

test("git: personal files go to .git/info/exclude, once; --shared does not touch it", () => {
  fs.mkdirSync(path.join(proj, ".git", "info"), { recursive: true });
  S.apply(proj, { profiles: ["web"] });
  S.apply(proj, { profiles: ["web"] });
  const ex = fs.readFileSync(path.join(proj, ".git", "info", "exclude"), "utf8");
  assert.equal(ex.split("\n").filter((l) => l === "/.claude/settings.local.json").length, 1);
  assert.ok(ex.includes("/.claude/skillwake.json") && ex.includes("/.claude/agents/frontend.md"));
  const p2 = fs.mkdtempSync(path.join(tmp, "shared-"));
  fs.mkdirSync(path.join(p2, ".git"));
  S.apply(p2, { profiles: ["web"], scope: "shared" });
  assert.ok(!fs.existsSync(path.join(p2, ".git", "info", "exclude")));
  assert.equal(j(path.join(p2, ".claude", "settings.json")).enabledPlugins["chrome-devtools-mcp@google"], true);
});

test("switching scope local → shared moves the entries and cleans the old file", () => {
  S.apply(proj, { profiles: ["web"] });
  S.apply(proj, { profiles: ["web"], scope: "shared" });
  assert.deepEqual(j(path.join(proj, ".claude", "settings.local.json")).enabledPlugins, {});
  assert.equal(j(path.join(proj, ".claude", "settings.json")).enabledPlugins["chrome-devtools-mcp@google"], true);
});

test("--dry-run changes nothing on disk", () => {
  const before = fs.readdirSync(proj);
  S.setDry(true);
  try {
    S.apply(proj, { profiles: ["shopify"] });
    assert.ok(S.PLAN.some((p) => p.includes("settings.local.json")));
    assert.ok(S.PLAN.some((p) => p.startsWith("copy")));
  } finally { S.setDry(false); }
  assert.deepEqual(fs.readdirSync(proj), before);
});

test("library backs up settings.json and keeps at most 10 backups", () => {
  w(path.join(H, "settings.json"), JSON.stringify({ permissions: { allow: ["x"] } }));
  for (let i = 0; i < 12; i++) S.library();
  const b = fs.readdirSync(path.join(H, "skillwake", "backups"));
  assert.equal(b.length, 10);
  assert.deepEqual(j(path.join(H, "skillwake", "backups", b[0])).permissions, { allow: ["x"] });
  assert.deepEqual(j(path.join(H, "settings.json")).permissions, { allow: ["x"] });
});

test("manual edits by the user to non-managed keys survive reset", () => {
  S.apply(proj, { profiles: ["web"] });
  const f = path.join(proj, ".claude", "settings.local.json");
  const s = j(f); s.enabledPlugins["mine@x"] = false; s.env = { A: "1" }; fs.writeFileSync(f, JSON.stringify(s));
  S.reset(proj);
  assert.deepEqual(j(f), { enabledPlugins: { "mine@x": false }, env: { A: "1" } });
  assert.equal(S.readState(proj), null);
});

// ---------- doctor (real transcripts) ----------
test("doctor reads the real listing, hook injections and usage from transcripts", () => {
  const dir = S.transcriptDir(proj);
  const line = (o) => JSON.stringify(o) + "\n";
  const listing = { attachment: { type: "skill_listing", isInitial: true, skillCount: 3, names: ["seo-check", "liquid-skills:themes", "big-unused"],
    content: "- seo-check: a\n- liquid-skills:themes: b\n- big-unused: " + "z".repeat(800) } };
  const hookLine = { attachment: { type: "hook_success", hookEvent: "SessionStart", hookName: "SessionStart:startup", content: "x".repeat(4000) } };
  const use = (skill) => ({ message: { content: [{ type: "tool_use", name: "Skill", input: { skill } }] } });
  w(path.join(dir, "a.jsonl"), line(listing) + line(hookLine) + line(use("seo-check")));
  w(path.join(dir, "b.jsonl"), line(use("liquid-skills:themes")) + line({ message: { content: [{ type: "tool_use", name: "Agent", input: { subagent_type: "frontend" } }] } }));
  w(path.join(dir, "c.jsonl"), line({ message: { content: "<command-name>/seo-check</command-name>" } }));
  const now = Date.now() / 1000;
  fs.utimesSync(path.join(dir, "a.jsonl"), now, now + 10); // a is the latest session
  const d = S.doctor(proj);
  assert.equal(d.sessions, 3);
  assert.equal(d.listing.count, 3);
  assert.equal(d.hooks[0].tokens, 1000);
  assert.equal(d.usage["seo-check"], 2);
  assert.equal(d.usage["agent:frontend"], 1);
  assert.deepEqual(d.unused.map((u) => u.name), ["big-unused"]);
  assert.equal(d.unused[0].how, "builtin");
  assert.match(S.doctorText(proj), /Never used, built-in.*big-unused/);
  process.env.SKILLWAKE_LANG = "es";
  assert.match(S.doctorText(proj), /Nunca usado, integradas.*big-unused/);
  process.env.SKILLWAKE_LANG = "en";
});

test("doctor flags invalid settings and stale managed plugins", () => {
  S.apply(proj, { profiles: ["web"] });
  w(path.join(H, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: {} }));
  w(path.join(proj, ".claude", "settings.json"), "{bad");
  const d = S.doctor(proj);
  assert.ok(d.problems.some((p) => p.includes("not valid JSON")));
  assert.ok(d.problems.some((p) => p.includes("chrome-devtools-mcp@google")));
});

// ---------- prompt hook ----------
test("prompt hook hints a sleeping profile once per session, never an active one", () => {
  w(path.join(H, "skillwake", "profiles.json"), JSON.stringify({ profiles: {
    web: { plugins: ["chrome-devtools-mcp"], keywords: ["website"] },
    shopify: { includes: ["web"], plugins: ["liquid-skills"], keywords: ["shopify", "liquid"] },
  } }));
  const a = S.promptHook({ cwd: proj, session_id: "s1", prompt: "Fix the Shopify cart drawer" });
  assert.match(a.hookSpecificOutput.additionalContext, /"shopify"/);
  assert.equal(S.promptHook({ cwd: proj, session_id: "s1", prompt: "more shopify work" }), null, "only once");
  assert.equal(S.promptHook({ cwd: proj, session_id: "s2", prompt: "liquidity pool math" }), null, "word boundaries");
  S.apply(proj, { profiles: ["shopify"] });
  assert.equal(S.promptHook({ cwd: proj, session_id: "s3", prompt: "shopify website" }), null, "already active");
});

// ---------- the real CLI process ----------
test("CLI: bad settings → clear error and exit code 1; hook never fails", async () => {
  const { spawnSync } = await import("node:child_process");
  const cli = fileURLToPath(new URL("../scripts/skillwake.mjs", import.meta.url));
  const env = { ...process.env };
  w(path.join(proj, ".claude", "settings.local.json"), "{bad");
  const r = spawnSync(process.execPath, [cli, "apply", proj, "web"], { env, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not valid JSON/);
  const h = spawnSync(process.execPath, [cli, "hook"], { env, input: "not json", encoding: "utf8" });
  assert.equal(h.status, 0);
  assert.equal(h.stdout, "");
  w(path.join(proj, "index.html"), "");
  const h2 = spawnSync(process.execPath, [cli, "hook"], { env, input: JSON.stringify({ cwd: proj }), encoding: "utf8" });
  assert.equal(h2.status, 0);
  assert.match(JSON.parse(h2.stdout).systemMessage, /not valid JSON/);
  const ph = spawnSync(process.execPath, [cli, "prompt-hook"], { env, input: JSON.stringify({ cwd: proj, prompt: "x" }), encoding: "utf8" });
  assert.equal(ph.status, 0);
});

test("detect regressions found on real projects: style.css alone is not WordPress; nested Shopify themes", () => {
  fs.rmSync(path.join(H, "skillwake", "profiles.json")); // use the bundled rules only
  const cat = S.catalog();
  const site = fs.mkdtempSync(path.join(tmp, "site-"));
  w(path.join(site, "index.html"), ""); w(path.join(site, "style.css"), "body{}");
  assert.deepEqual(S.detect(cat, site), ["web"]);
  w(path.join(site, "style.css"), "/*\nTheme Name: Twenty\n*/");
  assert.ok(S.detect(cat, site).includes("wordpress"));
  const themes = fs.mkdtempSync(path.join(tmp, "themes-"));
  w(path.join(themes, "Theme A", "layout", "theme.liquid"), "");
  assert.deepEqual(S.detect(cat, themes), ["shopify"]);
});

test("library keeps zero-cost plugins (LSP / MCP only) awake: nothing to save", () => {
  const lsp = path.join(H, "plugins", "cache", "lsp");
  w(path.join(lsp, ".lsp.json"), "{}");
  const inst = j(path.join(H, "plugins", "installed_plugins.json"));
  inst.plugins["rust-lsp@official"] = [{ installPath: lsp }];
  w(path.join(H, "plugins", "installed_plugins.json"), JSON.stringify(inst));
  const p = j(path.join(H, "skillwake", "profiles.json"));
  p.profiles.web.plugins.push("rust-lsp");
  w(path.join(H, "skillwake", "profiles.json"), JSON.stringify(p));
  const r = S.library();
  assert.deepEqual(r.kept, ["rust-lsp@official"]);
  assert.equal(j(path.join(H, "settings.json")).enabledPlugins["rust-lsp@official"], undefined);
});

test("hook asks Claude to announce active profiles, unless announce is false", () => {
  w(path.join(proj, "index.html"), "");
  assert.match(S.hook({ cwd: proj }).hookSpecificOutput.additionalContext, /first reply/);
  w(path.join(H, "skillwake", "config.json"), JSON.stringify({ announce: false }));
  assert.doesNotMatch(S.hook({ cwd: proj }).hookSpecificOutput.additionalContext, /first reply/);
});

// ---------- registry, reset --all, library undo, uninstall ----------
test("registry: list, reset --all and deleted projects", () => {
  const p2 = fs.mkdtempSync(path.join(tmp, "p2-"));
  S.apply(proj, { profiles: ["web"] });
  S.apply(p2, { profiles: ["shopify"] });
  S.apply(proj, { profiles: ["web"] }); // re-apply does not duplicate
  assert.equal(S.projects().length, 2);
  fs.rmSync(path.join(p2, ".claude", "skillwake.json")); // project removed by hand: dropped from the list
  assert.deepEqual(S.projects(), [path.resolve(proj)]);
  assert.deepEqual(S.resetAll(), [path.resolve(proj)]);
  assert.equal(S.readState(proj), null);
  assert.deepEqual(j(path.join(proj, ".claude", "settings.local.json")).enabledPlugins, {});
});

test("library --undo restores the exact previous values and the agents", () => {
  w(path.join(H, "settings.json"), JSON.stringify({ enabledPlugins: { "liquid-skills@official": true }, skillOverrides: { "seo-check": "name-only" }, permissions: { allow: ["x"] } }));
  w(path.join(H, "agents", "frontend.md"), "mine");
  fs.rmSync(path.join(H, "skillwake", "agents", "frontend.md")); // only the user's copy exists
  S.library();
  S.library(); // twice: the remembered value must still be the original, not "false"
  assert.equal(j(path.join(H, "settings.json")).enabledPlugins["liquid-skills@official"], false);
  assert.ok(!fs.existsSync(path.join(H, "agents", "frontend.md")));
  const u = S.unlibrary();
  assert.ok(u.restored >= 3);
  const s = j(path.join(H, "settings.json"));
  assert.equal(s.enabledPlugins["liquid-skills@official"], true);
  assert.equal(s.enabledPlugins["chrome-devtools-mcp@google"], undefined, "key that did not exist is removed again");
  assert.equal(s.skillOverrides["seo-check"], "name-only");
  assert.deepEqual(s.permissions, { allow: ["x"] });
  assert.equal(fs.readFileSync(path.join(H, "agents", "frontend.md"), "utf8"), "mine");
  assert.deepEqual(S.unlibrary(), { restored: 0, backup: null }, "second undo is a no-op");
});

test("library never overwrites an agent present in both places", () => {
  w(path.join(H, "agents", "frontend.md"), "user copy");
  const r = S.library();
  assert.deepEqual(r.conflicts, ["frontend"]);
  assert.equal(fs.readFileSync(path.join(H, "agents", "frontend.md"), "utf8"), "user copy");
  assert.match(fs.readFileSync(path.join(H, "skillwake", "agents", "frontend.md"), "utf8"), /name: frontend/);
});

test("uninstall (CLI) leaves no trace in projects or user settings", async () => {
  const { spawnSync } = await import("node:child_process");
  const cli = fileURLToPath(new URL("../scripts/skillwake.mjs", import.meta.url));
  w(path.join(H, "settings.json"), JSON.stringify({ permissions: { allow: ["x"] } }));
  S.apply(proj, { profiles: ["shopify"] });
  S.library();
  const r = spawnSync(process.execPath, [cli, "uninstall"], { env: process.env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 project/);
  assert.deepEqual(j(path.join(H, "settings.json")), { permissions: { allow: ["x"] } });
  assert.deepEqual(j(path.join(proj, ".claude", "settings.local.json")), { enabledPlugins: {} });
  assert.ok(!fs.existsSync(path.join(proj, ".claude", "agents", "frontend.md")));
});

test("invalid profiles.json and profile mistakes are reported, bundled profiles still work", () => {
  w(path.join(H, "skillwake", "profiles.json"), "{ nope");
  assert.ok(S.catalog().profiles.rust, "bundled profiles survive a broken user file");
  assert.ok(S.doctor(proj).problems.some((p) => p.includes("profiles.json")));
  w(path.join(H, "skillwake", "profiles.json"), JSON.stringify({ profiles: { x: { includes: ["ghost"], plugin: ["typo"], detect: "a" } } }));
  const bad = S.validateProfiles();
  assert.ok(bad.some((b) => b.includes("ghost")) && bad.some((b) => b.includes('"plugin"')) && bad.some((b) => b.includes('"detect" must be a list')));
});

test("bundled profiles are valid and every profile has a description and detection or keywords", () => {
  fs.rmSync(path.join(H, "skillwake", "profiles.json"));
  const cat = S.catalog();
  assert.deepEqual(S.validateProfiles(cat), []);
  for (const [n, p] of Object.entries(cat.profiles)) {
    assert.ok(p.description, n + " description");
    assert.ok((p.detect || []).length || (p.keywords || []).length, n + " has no way to be found");
  }
});

test("manual on/off survive a later apply of other profiles; reset clears them", () => {
  S.apply(proj, { profiles: ["web"] });
  S.toggle(proj, "seo-check", false);
  S.toggle(proj, "liquid-skills", true);
  const r = S.apply(proj, { profiles: ["web"] });
  assert.deepEqual([r.on, r.off], [["liquid-skills"], ["seo-check"]]);
  const s = j(path.join(proj, ".claude", "settings.local.json"));
  assert.equal(s.enabledPlugins["liquid-skills@official"], true);
  assert.equal(s.skillOverrides["seo-check"], "off");
  S.reset(proj);
  assert.equal(S.readState(proj), null);
  assert.deepEqual(j(path.join(proj, ".claude", "settings.local.json")), { enabledPlugins: {} });
});

// ---------- fixes from the code review ----------
test("review 1: reset pauses auto-detection; an explicit apply resumes it; uninstall turns auto off", async () => {
  w(path.join(proj, "index.html"), "");
  S.hook({ cwd: proj });
  assert.ok(S.readState(proj));
  S.reset(proj);
  assert.equal(S.hook({ cwd: proj }), null, "next session does not re-apply");
  assert.equal(S.readState(proj), null);
  S.apply(proj, { profiles: ["web"] });
  assert.equal(S.isPaused(proj), false);
  const { spawnSync } = await import("node:child_process");
  const cli = fileURLToPath(new URL("../scripts/skillwake.mjs", import.meta.url));
  spawnSync(process.execPath, [cli, "uninstall"], { env: process.env, encoding: "utf8" });
  const p2 = fs.mkdtempSync(path.join(tmp, "after-uninstall-"));
  w(path.join(p2, "index.html"), "");
  assert.equal(S.hook({ cwd: p2 }), null);
  assert.equal(S.config().auto, false);
});

test("review 2: undo restores the user's previous value instead of deleting it", () => {
  const f = path.join(proj, ".claude", "settings.local.json");
  w(f, JSON.stringify({ enabledPlugins: { "liquid-skills@official": false }, skillOverrides: { "seo-check": "name-only" } }));
  S.apply(proj, { profiles: ["shopify"] });
  assert.equal(j(f).enabledPlugins["liquid-skills@official"], true);
  assert.equal(j(f).skillOverrides["seo-check"], "on");
  S.apply(proj, { profiles: ["shopify"] }); // re-apply must still remember the original, not "true"
  S.reset(proj);
  assert.deepEqual(j(f), { enabledPlugins: { "liquid-skills@official": false }, skillOverrides: { "seo-check": "name-only" } });
});

test("review 3: a plugin named like a profile can be switched on its own", () => {
  const inst = j(path.join(H, "plugins", "installed_plugins.json"));
  inst.plugins["github@official"] = [{ installPath: path.join(H, "gh") }];
  w(path.join(H, "plugins", "installed_plugins.json"), JSON.stringify(inst));
  const p = j(path.join(H, "skillwake", "profiles.json"));
  p.profiles.github = { detect: [".github"], plugins: ["github"] };
  w(path.join(H, "skillwake", "profiles.json"), JSON.stringify(p));
  let r = S.toggle(proj, "github", false); // profile not active → the plugin
  assert.deepEqual(r.off, ["plugin:github"]);
  assert.equal(j(path.join(proj, ".claude", "settings.local.json")).enabledPlugins["github@official"], false);
  r = S.toggle(proj, "plugin:github", true);
  assert.deepEqual([r.on, r.off], [["plugin:github"], []]);
  r = S.toggle(proj, "profile:github", true);
  assert.ok(r.profiles.includes("github"));
  assert.deepEqual(S.toggle(proj, "liquid-skills:themes", true).unknown, ["liquid-skills:themes"], "plugin skills are not a kind prefix");
});

test("review 4: git exclude works from a repo subfolder and in worktrees", () => {
  const repo = fs.mkdtempSync(path.join(tmp, "repo-"));
  fs.mkdirSync(path.join(repo, ".git", "info"), { recursive: true });
  const sub = path.join(repo, "apps", "web");
  fs.mkdirSync(sub, { recursive: true });
  S.apply(sub, { profiles: ["web"] });
  const ex = fs.readFileSync(path.join(repo, ".git", "info", "exclude"), "utf8");
  assert.ok(ex.includes("/apps/web/.claude/skillwake.json"), ex);
  // worktree: .git is a file pointing into the main repo
  const wt = fs.mkdtempSync(path.join(tmp, "wt-"));
  const wtGit = path.join(repo, ".git", "worktrees", "wt1");
  w(path.join(wtGit, "commondir"), "../..\n");
  w(path.join(wt, ".git"), `gitdir: ${wtGit}\n`);
  S.apply(wt, { profiles: ["web"] });
  assert.ok(fs.readFileSync(path.join(repo, ".git", "info", "exclude"), "utf8").includes("/.claude/settings.local.json"));
});

test("review 5: CLI refuses a folder that does not exist instead of creating it", async () => {
  const { spawnSync } = await import("node:child_process");
  const cli = fileURLToPath(new URL("../scripts/skillwake.mjs", import.meta.url));
  const r = spawnSync(process.execPath, [cli, "apply", "web"], { cwd: tmp, env: process.env, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not a folder/);
  assert.ok(!fs.existsSync(path.join(tmp, "web")));
});

test("review 6: registry has one file per project (no lost entries when sessions start together)", () => {
  const ps = [0, 1, 2].map(() => fs.mkdtempSync(path.join(tmp, "multi-")));
  for (const p of ps) S.apply(p, { profiles: ["web"] });
  assert.equal(S.projects().length, 3);
  assert.equal(fs.readdirSync(path.join(H, "skillwake", "projects")).length, 3);
});

test("review 7: library --undo keeps the record of agents it could not move back", () => {
  w(path.join(H, "agents", "frontend.md"), "mine");
  fs.rmSync(path.join(H, "skillwake", "agents", "frontend.md"));
  S.library();
  w(path.join(H, "agents", "frontend.md"), "new one"); // user made a new one meanwhile
  const u = S.unlibrary();
  assert.deepEqual(u.conflicts, ["frontend"]);
  assert.deepEqual(j(path.join(H, "skillwake", "library.json")).agents, ["frontend"]);
  assert.equal(fs.readFileSync(path.join(H, "skillwake", "agents", "frontend.md"), "utf8"), "mine");
});

test("review 8 + 9: non-object settings are refused; the hook reports any failure", async () => {
  w(path.join(proj, ".claude", "settings.local.json"), "[]");
  assert.throws(() => S.apply(proj, { profiles: ["web"] }), /JSON object/);
  w(path.join(proj, ".claude", "settings.local.json"), "null");
  assert.throws(() => S.apply(proj, { profiles: ["web"] }), /JSON object/);
  const { spawnSync } = await import("node:child_process");
  const cli = fileURLToPath(new URL("../scripts/skillwake.mjs", import.meta.url));
  w(path.join(proj, "index.html"), "");
  const h = spawnSync(process.execPath, [cli, "hook"], { env: process.env, input: JSON.stringify({ cwd: proj }), encoding: "utf8" });
  assert.equal(h.status, 0);
  assert.match(JSON.parse(h.stdout).systemMessage, /JSON object/);
});

test("review 10: MCP plugins are not 'free': library puts them to sleep, LSP-only stays", () => {
  const mcp = path.join(H, "plugins", "cache", "docs-mcp");
  w(path.join(mcp, ".mcp.json"), "{}");
  const inst = j(path.join(H, "plugins", "installed_plugins.json"));
  inst.plugins["docs-mcp@official"] = [{ installPath: mcp }];
  w(path.join(H, "plugins", "installed_plugins.json"), JSON.stringify(inst));
  const p = j(path.join(H, "skillwake", "profiles.json"));
  p.profiles.web.plugins.push("docs-mcp");
  w(path.join(H, "skillwake", "profiles.json"), JSON.stringify(p));
  const r = S.library();
  assert.ok(r.plugins.includes("docs-mcp@official"));
});

test("hooks.json runs exactly as declared (exec form, no shell) and answers valid JSON", async () => {
  const { spawnSync } = await import("node:child_process");
  const root = fileURLToPath(new URL("..", import.meta.url));
  const hooks = j(path.join(root, "hooks", "hooks.json")).hooks;
  w(path.join(proj, "index.html"), "");
  const p = j(path.join(H, "skillwake", "profiles.json"));
  p.profiles.shopify.keywords = ["shopify"];
  w(path.join(H, "skillwake", "profiles.json"), JSON.stringify(p));
  const inputs = { SessionStart: { cwd: proj, hook_event_name: "SessionStart" }, UserPromptSubmit: { cwd: proj, session_id: "h1", prompt: "build a landing page for my shopify store" } };
  for (const [event, groups] of Object.entries(hooks)) {
    const h = groups[0].hooks[0];
    assert.equal(h.command, "node", event + " uses exec form");
    const args = h.args.map((a) => a.replace("${CLAUDE_PLUGIN_ROOT}", root));
    const r = spawnSync(process.execPath, args, { env: process.env, input: JSON.stringify(inputs[event]), encoding: "utf8", timeout: h.timeout * 1000 });
    assert.equal(r.status, 0, event + ": " + r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, event);
    assert.ok(out.hookSpecificOutput.additionalContext.length < 10000, "under the 10k additionalContext cap");
  }
});

test("agentsLibrary accepts ~ like the README shows", () => {
  const lib = fs.mkdtempSync(path.join(os.homedir(), ".skillwake-test-"));
  try {
    w(path.join(lib, "tilde-agent.md"), "---\nname: tilde-agent\ndescription: t\n---\n");
    w(path.join(H, "skillwake", "config.json"), JSON.stringify({ agentsLibrary: "~/" + path.basename(lib) }));
    const r = S.apply(proj, { profiles: [], on: ["tilde-agent"] });
    assert.deepEqual(r.unknown, []);
    assert.ok(fs.existsSync(path.join(proj, ".claude", "agents", "tilde-agent.md")));
  } finally { fs.rmSync(lib, { recursive: true, force: true }); }
});
