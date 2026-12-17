#!/usr/bin/env node
// skillwake: keep a big library of Claude Code plugins, skills and agents asleep,
// and wake up only what each project needs. No dependencies; Node 18+.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKIP = new Set(["node_modules", "target", ".git", "dist", "build", ".next", ".venv", "venv", "vendor", "Pods"]);

export const home = () => process.env.SKILLWAKE_HOME || path.join(os.homedir(), ".claude");
const dataDir = () => path.join(home(), "skillwake");

// ---------- small helpers ----------
const readJson = (f, dflt = {}) => {
  try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch { return dflt; }
};
// Settings we are about to rewrite: a file that exists but does not parse (comments, trailing comma…)
// must stop us, or rewriting it would wipe the user's permissions and hooks.
export class InvalidSettings extends Error {}
const readSettings = (f) => {
  if (!fs.existsSync(f)) return {};
  const raw = fs.readFileSync(f, "utf8").replace(/^﻿/, "");
  if (!raw.trim()) return {};
  let v;
  try { v = JSON.parse(raw); } catch (e) { throw new InvalidSettings(`${f} is not valid JSON (${e.message}); fix it first, nothing was changed`); }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new InvalidSettings(`${f} must contain a JSON object; fix it first, nothing was changed`);
  return v;
};

// --dry-run: every write goes to PLAN instead of the disk
let DRY = false;
export const PLAN = [];
export const setDry = (v) => { DRY = v; PLAN.length = 0; };
const writeJson = (f, data) => {
  if (DRY) return void PLAN.push(`write ${f}`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`; // atomic: a crash never leaves half a settings file
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  try {
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, f); return; }
      catch (e) { // Windows: another program may hold the file for a moment
        if (i >= 4 || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      }
    }
  } finally { fs.rmSync(tmp, { force: true }); }
};
const copy = (src, dst) => {
  if (DRY) return void PLAN.push(`copy ${src} -> ${dst}`);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
};
const remove = (f) => (DRY ? fs.existsSync(f) && PLAN.push(`delete ${f}`) : fs.rmSync(f, { force: true }));
const move = (src, dst) => (DRY ? PLAN.push(`move ${src} -> ${dst}`) : (fs.mkdirSync(path.dirname(dst), { recursive: true }), fs.renameSync(src, dst)));
const uniq = (a) => [...new Set(a)];
// Windows paths are case-insensitive
const norm = (p) => (process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p));
const samePath = (a, b) => norm(a) === norm(b);
const isHome = (root) => samePath(root, os.homedir()) || samePath(root, path.join(home(), ".."));

const MSG = {
  en: {
    applied: (p) => `skillwake: profiles applied → ${p}`,
    reload: "Run /reload-plugins to load them in this session.",
    active: (p) => `skillwake: active profiles → ${p}`,
    none: "(none)",
    missing: (m) => `Not installed (skipped): ${m}`,
    unknown: (m) => `Unknown (not a profile, installed plugin, skill or library agent): ${m}`,
    resetAll: (d) => `skillwake: reset ${d.length} project(s)${d.length ? ":\n  " + d.join("\n  ") : ""}`,
    noProjects: "skillwake: no configured projects yet.",
    uninstalled: (n, r) => `skillwake: removed from ${n} project(s), ${r} user-level item(s) restored. Now run /plugin uninstall skillwake@skillwake.`,
  },
  es: {
    applied: (p) => `skillwake: perfiles aplicados → ${p}`,
    reload: "Ejecuta /reload-plugins para cargarlos en esta sesión.",
    active: (p) => `skillwake: perfiles activos → ${p}`,
    none: "(ninguno)",
    missing: (m) => `Sin instalar (omitidos): ${m}`,
    unknown: (m) => `Desconocidos (no son perfil, plugin instalado, skill ni agente de la biblioteca): ${m}`,
    resetAll: (d) => `skillwake: ${d.length} proyecto(s) restablecidos${d.length ? ":\n  " + d.join("\n  ") : ""}`,
    noProjects: "skillwake: todavía no hay proyectos configurados.",
    uninstalled: (n, r) => `skillwake: quitado de ${n} proyecto(s), ${r} elemento(s) de usuario restaurados. Ahora ejecuta /plugin uninstall skillwake@skillwake.`,
  },
};
export const config = () => ({ auto: true, lang: "en", ...readJson(path.join(dataDir(), "config.json")) });
const t = () => MSG[process.env.SKILLWAKE_LANG || config().lang] || MSG.en;

// ---------- catalog ----------
export function catalog() {
  const bundled = readJson(path.join(HERE, "..", "profiles", "default.json"));
  let user = {};
  try { user = readSettings(path.join(dataDir(), "profiles.json")); } catch { /* reported by doctor / validateProfiles */ }
  return {
    base: { plugins: [], skills: [], agents: [], ...bundled.base, ...user.base },
    profiles: { ...bundled.profiles, ...user.profiles },
  };
}

export function expand(cat, names) {
  const out = [];
  const add = (n) => {
    if (!cat.profiles[n] || out.includes(n)) return;
    (cat.profiles[n].includes || []).forEach(add);
    out.push(n);
  };
  names.forEach(add);
  return out;
}

// ---------- detection ----------
function globHit(root, pattern, depth = 0) {
  // supports "name", "dir/name", "*.ext" and a leading "**/" (recursive, max depth 5)
  if (pattern.startsWith("**/")) {
    if (globHit(root, pattern.slice(3))) return true;
    if (depth >= 5) return false;
    let entries = [];
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return false; }
    return entries.some((e) => e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith(".") &&
      globHit(path.join(root, e.name), pattern, depth + 1));
  }
  if (!pattern.includes("*")) return fs.existsSync(path.join(root, pattern));
  const [first, ...rest] = pattern.split("/");
  if (rest.length && first.includes("*")) { // "*/sub/file": any direct subfolder
    let dirs = [];
    try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP.has(e.name)); } catch {}
    return dirs.some((d) => globHit(path.join(root, d.name), rest.join("/")));
  }
  const dir = path.join(root, path.dirname(pattern));
  const re = new RegExp("^" + path.basename(pattern).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$", "i");
  try { return fs.readdirSync(dir).some((n) => re.test(n)); } catch { return false; }
}

function ruleHit(root, rule) {
  if (typeof rule === "string") rule = { file: rule };
  if (!globHit(root, rule.file)) return false;
  if (!rule.contains) return true;
  try { return fs.readFileSync(path.join(root, rule.file), "utf8").includes(rule.contains); } catch { return false; }
}

export function detect(cat, root) {
  const hits = Object.entries(cat.profiles).filter(([, p]) => (p.detect || []).some((r) => ruleHit(root, r))).map(([n]) => n);
  // a profile that includes another already covers it
  return hits.filter((n) => !hits.some((m) => m !== n && expand(cat, [m]).includes(n)));
}

// ---------- what is installed ----------
export function installedPlugins() {
  const map = readJson(path.join(home(), "plugins", "installed_plugins.json")).plugins || {};
  return Object.entries(map).map(([id, v]) => ({ id, name: id.split("@")[0], dir: v?.[0]?.installPath }));
}
const resolvePlugin = (name) => installedPlugins().find((p) => p.id === name || p.name === name)?.id;
const skillExists = (name, root) => [path.join(home(), "skills", name), path.join(root, ".claude", "skills", name)].some((d) => fs.existsSync(path.join(d, "SKILL.md")));
const tilde = (p) => (p && /^~(?=$|[\\/])/.test(p) ? path.join(os.homedir(), p.slice(1)) : p);
const agentLib = () => tilde(config().agentsLibrary) || path.join(dataDir(), "agents");
const agentInLib = (name) => fs.existsSync(path.join(agentLib(), `${name}.md`));

// ---------- per-project state ----------
const stateFile = (root) => path.join(root, ".claude", "skillwake.json");
const settingsFile = (root, scope) => path.join(root, ".claude", scope === "shared" ? "settings.json" : "settings.local.json");
export const readState = (root) => readJson(stateFile(root), null);

const KINDS = ["profile", "plugin", "skill", "agent"];
/** "plugin:github" → ["plugin", "github"]; plain names → [null, name]. Plugin skills like "x:y" are not kinds. */
const parseItem = (item) => { const i = item.indexOf(":"); return i > 0 && KINDS.includes(item.slice(0, i)) ? [item.slice(0, i), item.slice(i + 1)] : [null, item]; };

function classify(item, cat, root) {
  const [kind, name] = parseItem(item);
  if (kind) {
    const ok = { profile: () => cat.profiles[name], plugin: () => resolvePlugin(name), skill: () => skillExists(name, root), agent: () => agentInLib(name) }[kind]();
    return ok ? [kind, name] : [null, name];
  }
  return [classifyName(item, cat, root), item];
}
function classifyName(item, cat, root) {
  if (cat.profiles[item]) return "profile";
  if (resolvePlugin(item)) return "plugin";
  if (skillExists(item, root)) return "skill";
  if (agentInLib(item)) return "agent";
  return null;
}

function itemsOf(cat, profiles) {
  const out = { plugins: [], skills: [], agents: [] };
  for (const n of expand(cat, profiles)) for (const k of Object.keys(out)) out[k].push(...(cat.profiles[n][k] || []));
  return out;
}

/** Hide skillwake's personal files from git without touching the committed .gitignore. */
function gitDirOf(root) {
  for (let d = root; ; d = path.dirname(d)) {
    const g = path.join(d, ".git");
    try {
      const st = fs.statSync(g);
      let dir = g;
      if (st.isFile()) { // worktree or submodule: "gitdir: <path>"
        const m = fs.readFileSync(g, "utf8").match(/^gitdir:\s*(.+?)\s*$/m);
        if (!m) return null;
        dir = path.resolve(d, m[1]);
        const common = path.join(dir, "commondir"); // worktrees share info/exclude with the main repo
        if (fs.existsSync(common)) dir = path.resolve(dir, fs.readFileSync(common, "utf8").trim());
      }
      return { top: d, dir };
    } catch {}
    if (path.dirname(d) === d) return null;
  }
}
function gitExclude(root, rels) {
  const g = gitDirOf(root);
  if (!g) return;
  const info = path.join(g.dir, "info");
  const f = path.join(info, "exclude");
  const have = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  const prefix = path.relative(g.top, root).split(path.sep).filter(Boolean).join("/");
  const add = rels.map((r) => "/" + (prefix ? prefix + "/" : "") + r.replace(/\\/g, "/")).filter((r) => !have.split(/\r?\n/).includes(r));
  if (!add.length) return;
  if (DRY) return void PLAN.push(`exclude from git: ${add.join(", ")}`);
  fs.mkdirSync(info, { recursive: true });
  fs.appendFileSync(f, (have && !have.endsWith("\n") ? "\n" : "") + "# skillwake\n" + add.join("\n") + "\n");
}

/** Apply profiles (+ manual on/off items) to a project, replacing what skillwake set before. */
export function apply(root, { profiles = [], on, off, scope } = {}) {
  root = path.resolve(root);
  if (isHome(root)) throw new Error("refusing to configure the home folder");
  const cat = catalog();
  const prev = readState(root);
  // manual on/off changes are kept unless the caller replaces them
  on = on ?? prev?.on ?? [];
  off = off ?? prev?.off ?? [];
  scope = scope || prev?.scope || "local";
  const prevFile = prev ? settingsFile(root, prev.scope) : null;
  const f = settingsFile(root, scope);
  // validate everything we will touch before writing anything
  const prevSettings = prevFile ? readSettings(prevFile) : null;
  let s = readSettings(f);

  // 1. undo what we did before (only our own entries)
  if (prev) {
    const p = prevFile === f ? s : prevSettings;
    const before = prev.managed?.prev || { plugins: {}, skills: {} };
    const restore = (obj, k, v) => { if (v === undefined || v === null) delete obj[k]; else obj[k] = v; };
    for (const id of prev.managed?.plugins || []) if (p.enabledPlugins) restore(p.enabledPlugins, id, before.plugins?.[id]);
    for (const n of prev.managed?.skills || []) if (p.skillOverrides) restore(p.skillOverrides, n, before.skills?.[n]);
    if (p.skillOverrides && !Object.keys(p.skillOverrides).length) delete p.skillOverrides;
    if (prevFile !== f) writeJson(prevFile, p);
    for (const a of prev.managed?.agents || []) remove(path.join(root, ".claude", "agents", `${a}.md`));
  }

  // 2. what we want now
  const want = itemsOf(cat, profiles);
  const unknown = [];
  const offSet = { plugins: [], skills: [], agents: [] };
  for (const [list, target] of [[on, want], [off, offSet]]) {
    for (const item of list) {
      const [kind, name] = classify(item, cat, root);
      if (kind === "profile") { const x = itemsOf(cat, [name]); for (const k of Object.keys(x)) target[k].push(...x[k]); }
      else if (kind) target[kind + "s"].push(name);
      else unknown.push(item);
    }
  }
  for (const k of Object.keys(want)) want[k] = uniq(want[k]).filter((x) => !offSet[k].includes(x));
  for (const k of Object.keys(offSet)) offSet[k] = uniq(offSet[k]);

  // 3. write settings
  // what the user had before we touch a key, so undo puts it back instead of deleting it
  const managed = { plugins: [], skills: [], agents: [], prev: { plugins: {}, skills: {} } };
  const missing = [];
  s.enabledPlugins = s.enabledPlugins || {};
  const keep = (kind, k, v) => { if (!(k in managed.prev[kind])) managed.prev[kind][k] = v === undefined ? null : v; };
  for (const [names, value] of [[want.plugins, true], [uniq(offSet.plugins), false]]) {
    for (const n of names) {
      const id = resolvePlugin(n);
      if (!id) { if (value) missing.push(n); continue; }
      keep("plugins", id, s.enabledPlugins[id]);
      s.enabledPlugins[id] = value;
      managed.plugins.push(id);
    }
  }
  for (const [names, value] of [[want.skills, "on"], [uniq(offSet.skills), "off"]]) {
    for (const n of names) {
      if (value === "on" && !skillExists(n, root)) { missing.push(n); continue; }
      keep("skills", n, s.skillOverrides?.[n]);
      (s.skillOverrides = s.skillOverrides || {})[n] = value;
      managed.skills.push(n);
    }
  }
  writeJson(f, s);

  // 4. agents: copied from the library into the project
  for (const a of want.agents) {
    const src = path.join(agentLib(), `${a}.md`);
    const dst = path.join(root, ".claude", "agents", `${a}.md`);
    if (fs.existsSync(dst) && !(prev?.managed?.agents || []).includes(a)) continue; // user's own file: leave it
    if (!fs.existsSync(src)) { if (!fs.existsSync(path.join(home(), "agents", `${a}.md`))) missing.push(a); continue; }
    copy(src, dst);
    managed.agents.push(a);
  }

  const state = { profiles: uniq(profiles).filter((p) => cat.profiles[p]), on: uniq(on), off: uniq(off), scope, managed };
  writeJson(stateFile(root), state);
  register(root, true);
  pause(root, false); // an explicit apply/on/off resumes a paused project
  if (scope === "local") gitExclude(root, [".claude/settings.local.json", ".claude/skillwake.json", ...managed.agents.map((a) => `.claude/agents/${a}.md`)]);
  return { ...state, active: expand(cat, state.profiles), missing: uniq(missing), unknown };
}

export function reset(root) {
  root = path.resolve(root);
  if (readState(root)) apply(root, { profiles: [], on: [], off: [] }); // nothing to undo in an unconfigured folder
  remove(stateFile(root));
  register(root, false);
  pause(root, true);
}

// ---------- registry of configured projects (for list / reset --all / uninstall) ----------
// one small file per project, so two sessions starting at once cannot overwrite each other's entry
const regFile = (dir, root) => path.join(dataDir(), dir, crypto.createHash("sha1").update(norm(root)).digest("hex").slice(0, 16) + ".json");
const regList = (dir) => { try { return fs.readdirSync(path.join(dataDir(), dir)).map((n) => readJson(path.join(dataDir(), dir, n), null)?.root).filter(Boolean); } catch { return []; } };
export const projects = () => regList("projects").filter((p) => fs.existsSync(stateFile(p)));
function register(root, add) { add ? writeJson(regFile("projects", root), { root }) : remove(regFile("projects", root)); }
/** After reset, auto-detection must not bring the profiles back next session. */
export const isPaused = (root) => fs.existsSync(regFile("paused", root));
const pause = (root, on) => (on ? writeJson(regFile("paused", root), { root }) : remove(regFile("paused", root)));
export function resetAll() {
  const done = [];
  for (const p of projects()) { reset(p); done.push(p); }
  return done;
}

/** Toggle one item for this project (profile, plugin, skill or library agent). */
export function toggle(root, item, enable) {
  if (!item) throw new Error("missing item: on|off <dir> <profile|plugin|skill|agent>");
  const st = readState(root) || { profiles: [], on: [], off: [] };
  let { profiles, on, off } = st;
  const cat = catalog();
  let [kind, name] = parseItem(item);
  if (!kind && cat.profiles[name]) {
    kind = "profile";
    // "off github" with the github profile not active means the github plugin
    if (!enable && !profiles.includes(name) && resolvePlugin(name)) { kind = "plugin"; item = "plugin:" + name; }
  }
  if (kind === "profile") {
    item = name;
    profiles = enable ? uniq([...profiles, item]) : profiles.filter((p) => p !== item);
    on = on.filter((x) => x !== item); off = off.filter((x) => x !== item);
  } else if (enable) { on = uniq([...on, item]); off = off.filter((x) => x !== item); }
  else { off = uniq([...off, item]); on = on.filter((x) => x !== item); }
  return apply(root, { profiles, on, off, scope: st.scope });
}

function backup(f) {
  if (DRY || !fs.existsSync(f)) return null;
  const dir = path.join(dataDir(), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const dst = path.join(dir, `${path.basename(f, ".json")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.copyFileSync(f, dst);
  const old = fs.readdirSync(dir).sort().slice(0, -10); // keep the last 10
  for (const o of old) fs.rmSync(path.join(dir, o), { force: true });
  return dst;
}

/** User level: put every profile-only item to sleep, so it loads only where a profile wakes it. */
export function library() {
  const cat = catalog();
  const all = itemsOf(cat, Object.keys(cat.profiles));
  const f = path.join(home(), "settings.json");
  const s = readSettings(f);
  const slept = { plugins: [], skills: [], agents: [], kept: [], conflicts: [], backup: null };
  const recFile = path.join(dataDir(), "library.json");
  // what each key was before skillwake touched it, so undo restores exactly that (first value wins)
  const rec = readJson(recFile, { plugins: {}, skills: {}, agents: [] });
  const remember = (kind, k, v) => { if (!(k in rec[kind])) rec[kind][k] = v === undefined ? null : v; };
  const byId = Object.fromEntries(installedPlugins().map((p) => [p.id, p]));
  for (const n of uniq(all.plugins).filter((x) => !cat.base.plugins.includes(x))) {
    const id = resolvePlugin(n);
    if (!id) continue;
    const c = pluginCost(byId[id] || {});
    // LSP-only plugins put nothing in the context: sleeping them saves nothing and loses features
    if (byId[id]?.dir && fs.existsSync(byId[id].dir) && !c.tokens && !c.hooks && !c.mcp) { slept.kept.push(id); continue; }
    remember("plugins", id, s.enabledPlugins?.[id]);
    (s.enabledPlugins = s.enabledPlugins || {})[id] = false; slept.plugins.push(id);
  }
  for (const n of uniq(all.skills).filter((x) => !cat.base.skills.includes(x))) {
    if (fs.existsSync(path.join(home(), "skills", n, "SKILL.md"))) { remember("skills", n, s.skillOverrides?.[n]); (s.skillOverrides = s.skillOverrides || {})[n] = "off"; slept.skills.push(n); }
  }
  slept.backup = backup(f);
  writeJson(f, s);
  for (const n of uniq(all.agents).filter((x) => !cat.base.agents.includes(x))) {
    const src = path.join(home(), "agents", `${n}.md`);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(agentLib(), `${n}.md`);
    if (fs.existsSync(dst)) { slept.conflicts.push(n); continue; } // never overwrite either copy
    move(src, dst); slept.agents.push(n);
    if (!rec.agents.includes(n)) rec.agents.push(n);
  }
  writeJson(recFile, rec);
  return slept;
}

/** Undo library(): restore every user-level key it changed and move the agents back. */
export function unlibrary() {
  const recFile = path.join(dataDir(), "library.json");
  const rec = readJson(recFile, null);
  if (!rec) return { restored: 0, backup: null };
  const f = path.join(home(), "settings.json");
  const s = readSettings(f);
  let restored = 0;
  for (const [kind, key] of [["plugins", "enabledPlugins"], ["skills", "skillOverrides"]]) {
    for (const [k, v] of Object.entries(rec[kind] || {})) {
      if (!s[key]) s[key] = {};
      if (v === null) delete s[key][k]; else s[key][k] = v;
      restored++;
    }
    if (s[key] && !Object.keys(s[key]).length) delete s[key];
  }
  const b = backup(f);
  writeJson(f, s);
  const conflicts = [];
  for (const n of rec.agents || []) {
    const src = path.join(agentLib(), `${n}.md`), dst = path.join(home(), "agents", `${n}.md`);
    if (!fs.existsSync(src)) continue;
    if (fs.existsSync(dst)) { conflicts.push(n); continue; } // both exist: keep both, report it
    move(src, dst); restored++;
  }
  if (conflicts.length) writeJson(recFile, { plugins: {}, skills: {}, agents: conflicts });
  else remove(recFile);
  return { restored, backup: b, conflicts };
}

// ---------- footprint (what really sits in context) ----------
function description(file) {
  try {
    const fm = fs.readFileSync(file, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || "";
    const m = fm.match(/^description:\s*([\s\S]*?)(?=\r?\n[\w-]+:|$)/m);
    return (m?.[1] || "") + (fm.match(/^name:\s*(.*)$/m)?.[1] || "");
  } catch { return ""; }
}
const mdFiles = (dir, nested) => {
  try {
    return fs.readdirSync(dir).map((n) => (nested ? path.join(dir, n, "SKILL.md") : path.join(dir, n))).filter((f) => f.endsWith(".md") && fs.existsSync(f));
  } catch { return []; }
};

/** Listing tokens a plugin adds (skills, agents, commands), and whether it injects text through hooks. */
function pluginCost(p) {
  if (!p.dir) return { tokens: 0, hooks: false };
  const chars = [...mdFiles(path.join(p.dir, "skills"), true), ...mdFiles(path.join(p.dir, "agents")), ...mdFiles(path.join(p.dir, "commands"))].reduce((n, f) => n + description(f).length, 0);
  const manifest = readJson(path.join(p.dir, ".claude-plugin", "plugin.json"));
  return { tokens: Math.round(chars / 4), hooks: fs.existsSync(path.join(p.dir, "hooks", "hooks.json")) || !!manifest.hooks,
    mcp: fs.existsSync(path.join(p.dir, ".mcp.json")) || !!manifest.mcpServers }; // MCP servers add instructions and tools
}

export function footprint(root) {
  const layers = [path.join(home(), "settings.json"), settingsFile(root, "shared"), settingsFile(root, "local")].map((f) => readJson(f));
  const enabled = Object.assign({}, ...layers.map((l) => l.enabledPlugins || {}));
  const overrides = Object.assign({}, ...layers.map((l) => l.skillOverrides || {}));
  const res = { plugins: [], skills: [], agents: [] };
  for (const p of installedPlugins()) {
    if (!enabled[p.id] || !p.dir) continue;
    res.plugins.push({ name: p.name, ...pluginCost(p) });
  }
  for (const dir of [path.join(home(), "skills"), path.join(root, ".claude", "skills")]) {
    for (const f of mdFiles(dir, true)) {
      const name = path.basename(path.dirname(f));
      const o = overrides[name] || "on";
      if (o === "off" || o === "user-invocable-only") continue;
      res.skills.push({ name, tokens: Math.round((o === "name-only" ? name.length : description(f).length) / 4) });
    }
  }
  for (const dir of [path.join(home(), "agents"), path.join(root, ".claude", "agents")]) {
    for (const f of mdFiles(dir)) res.agents.push({ name: path.basename(f, ".md"), tokens: Math.round(description(f).length / 4) });
  }
  res.total = [...res.plugins, ...res.skills, ...res.agents].reduce((n, x) => n + x.tokens, 0);
  return res;
}

export function statusText(root) {
  const st = readState(root);
  const fp = footprint(root);
  const list = (a) => a.map((x) => x.name).join(", ") || "-";
  return [
    t().active(st?.profiles?.join(", ") || t().none),
    st?.on?.length ? `+ ${st.on.join(", ")}` : null,
    st?.off?.length ? `- ${st.off.join(", ")}` : null,
    `plugins (${fp.plugins.length}): ${list(fp.plugins)}`,
    `skills (${fp.skills.length}): ${list(fp.skills)}`,
    `agents (${fp.agents.length}): ${list(fp.agents)}`,
    `≈ ${fp.total} tokens`,
  ].filter(Boolean).join("\n");
}

// ---------- doctor: real context and real usage, read from Claude Code's own transcripts ----------
export const transcriptDir = (root) => path.join(home(), "projects", path.resolve(root).replace(/[^A-Za-z0-9]/g, "-"));

function transcripts(root, limit) {
  const dir = transcriptDir(root);
  try {
    return fs.readdirSync(dir).filter((n) => n.endsWith(".jsonl")).map((n) => path.join(dir, n))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).slice(0, limit);
  } catch { return []; }
}

function* entries(file, needles) {
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!needles.some((n) => line.includes(n))) continue; // cheap prefilter: transcripts can be large
    try { yield JSON.parse(line); } catch {}
  }
}

/** What the last session really loaded, what got used across recent sessions, and what is broken. */
export function doctor(root, { sessions = 20 } = {}) {
  root = path.resolve(root);
  const out = { problems: [], listing: null, hooks: [], usage: {}, sessions: 0, unused: [] };
  for (const f of [path.join(home(), "settings.json"), settingsFile(root, "shared"), settingsFile(root, "local"), path.join(dataDir(), "profiles.json")]) {
    try { readSettings(f); } catch (e) { out.problems.push(e.message); }
  }
  out.problems.push(...validateProfiles());
  const st = readState(root);
  const ids = installedPlugins().map((p) => p.id);
  for (const id of st?.managed?.plugins || []) if (!ids.includes(id)) out.problems.push(`managed plugin no longer installed: ${id}`);
  const files = transcripts(root, sessions);
  out.sessions = files.length;
  // last session: the skill listing the model actually saw, and what SessionStart hooks injected
  if (files[0]) {
    for (const e of entries(files[0], ['"skill_listing"', '"hook_success"'])) {
      const a = e.attachment;
      if (a?.type === "skill_listing" && a.isInitial && !out.listing) {
        const lines = (a.content || "").split("\n").filter((l) => l.startsWith("- "));
        out.listing = { count: a.skillCount ?? lines.length, tokens: Math.round((a.content || "").length / 4),
          items: lines.map((l) => ({ name: l.slice(2, l.indexOf(":", 2) > 0 ? l.indexOf(":", 2) : undefined), tokens: Math.round(l.length / 4) })) };
        // plugin skills are listed as "plugin:skill"; the separator inside names is ":" too, so rebuild names from a.names
        if (Array.isArray(a.names)) out.listing.items = a.names.map((n, i) => ({ name: n, tokens: out.listing.items[i]?.tokens ?? 0 }));
      }
      if (a?.type === "hook_success" && a.hookEvent === "SessionStart" && a.content) out.hooks.push({ name: a.hookName, tokens: Math.round(a.content.length / 4) });
    }
  }
  // usage across recent sessions: Skill tool calls, subagents and typed slash commands
  for (const f of files) {
    for (const e of entries(f, ['"Skill"', '"Agent"', "<command-name>"])) {
      for (const c of e.message?.content || []) {
        if (c?.type === "tool_use" && c.name === "Skill" && c.input?.skill) out.usage[c.input.skill] = (out.usage[c.input.skill] || 0) + 1;
        if (c?.type === "tool_use" && c.name === "Agent" && c.input?.subagent_type) out.usage["agent:" + c.input.subagent_type] = (out.usage["agent:" + c.input.subagent_type] || 0) + 1;
      }
      const text = typeof e.message?.content === "string" ? e.message.content : "";
      for (const m of text.matchAll(/<command-name>\/?([^<\s]+)<\/command-name>/g)) out.usage[m[1]] = (out.usage[m[1]] || 0) + 1;
    }
  }
  if (out.listing && out.sessions >= 3) {
    const used = new Set(Object.keys(out.usage).flatMap((k) => [k, k.split(":").pop()]));
    const plugins = new Set(installedPlugins().map((p) => p.name));
    out.unused = out.listing.items.filter((i) => !used.has(i.name) && !used.has(i.name.split(":").pop()))
      .map((i) => ({ ...i, how: i.name.includes(":") ? (plugins.has(i.name.split(":")[0]) ? "plugin" : "builtin") : skillExists(i.name, root) ? "skill" : "builtin" }))
      .sort((a, b) => b.tokens - a.tokens);
  }
  return out;
}

/** Mistakes in profile definitions that would otherwise fail silently. */
export function validateProfiles(cat = catalog()) {
  const bad = [];
  const KEYS = new Set(["description", "detect", "includes", "plugins", "skills", "agents", "keywords"]);
  for (const [n, p] of Object.entries(cat.profiles)) {
    if (!p || typeof p !== "object") { bad.push(`profile "${n}" is not an object`); continue; }
    for (const k of Object.keys(p)) if (!KEYS.has(k)) bad.push(`profile "${n}": unknown key "${k}"`);
    for (const k of ["detect", "includes", "plugins", "skills", "agents", "keywords"]) if (p[k] !== undefined && !Array.isArray(p[k])) bad.push(`profile "${n}": "${k}" must be a list`);
    for (const i of Array.isArray(p.includes) ? p.includes : []) if (!cat.profiles[i]) bad.push(`profile "${n}" includes unknown profile "${i}"`);
  }
  return bad;
}

const DOC = {
  en: { ok: "✔ settings, profiles and state OK", problems: "⚠ problems:", noTx: "No transcripts for this folder yet: open a session here, then run doctor again.",
    last: (c, t) => `Last session (real): ${c} skills listed ≈ ${t} tokens`, hook: (n, t) => `  SessionStart hook ${n} injected ≈ ${t} tokens`,
    used: (s, x) => `Used in the last ${s} sessions: ${x}`, nothing: "(nothing)", never: (l, t, x) => `Never used, ${l} (≈ ${t} tokens): ${x}`,
    skill: "standalone skills, turn off with: off <dir> <skill>", plugin: "from plugins, turn off the plugin: off <dir> <plugin>", builtin: "built-in / managed: skillwake cannot change these" },
  es: { ok: "✔ settings, perfiles y estado correctos", problems: "⚠ problemas:", noTx: "Aún no hay transcripts de esta carpeta: abre una sesión aquí y vuelve a ejecutar doctor.",
    last: (c, t) => `Última sesión (real): ${c} skills en el listado ≈ ${t} tokens`, hook: (n, t) => `  El hook ${n} inyectó ≈ ${t} tokens`,
    used: (s, x) => `Usado en las últimas ${s} sesiones: ${x}`, nothing: "(nada)", never: (l, t, x) => `Nunca usado, ${l} (≈ ${t} tokens): ${x}`,
    skill: "skills sueltas, apágalas con: off <dir> <skill>", plugin: "de plugins, apaga el plugin: off <dir> <plugin>", builtin: "integradas / gestionadas: skillwake no puede cambiarlas" },
};

export function doctorText(root, opts) {
  const T = DOC[process.env.SKILLWAKE_LANG || config().lang] || DOC.en;
  const d = doctor(root, opts);
  const L = [];
  L.push(d.problems.length ? `${T.problems}\n  - ${d.problems.join("\n  - ")}` : T.ok);
  if (!d.sessions) return [...L, T.noTx].join("\n");
  if (d.listing) L.push(T.last(d.listing.count, d.listing.tokens));
  for (const h of d.hooks) L.push(T.hook(h.name, h.tokens));
  const top = Object.entries(d.usage).sort((a, b) => b[1] - a[1]).slice(0, 10);
  L.push(T.used(d.sessions, top.map(([k, n]) => `${k}×${n}`).join(", ") || T.nothing));
  for (const how of ["skill", "plugin", "builtin"]) {
    const label = T[how];
    const g = d.unused.filter((u) => u.how === how);
    if (!g.length) continue;
    const names = how === "plugin" ? uniq(g.map((u) => u.name.split(":")[0])) : g.map((u) => u.name);
    L.push(T.never(label, g.reduce((n, i) => n + i.tokens, 0), names.slice(0, 12).join(", ") + (names.length > 12 ? ` +${names.length - 12}` : "")));
  }
  return L.join("\n");
}

// ---------- UserPromptSubmit hook: a sleeping profile the prompt seems to need ----------
const kwHit = (text, kw) => new RegExp(`(^|[^\\p{L}\\p{N}])${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(text);

export function promptHook(input) {
  const root = path.resolve(input.cwd || process.cwd());
  if (isHome(root) || !input.prompt) return null;
  const cat = catalog();
  const active = new Set(expand(cat, readState(root)?.profiles || []));
  const seenFile = path.join(dataDir(), "hints", `${String(input.session_id || "x").replace(/[^\w-]/g, "")}.json`);
  const seen = readJson(seenFile, []);
  const hits = Object.entries(cat.profiles)
    .filter(([n, p]) => !active.has(n) && !seen.includes(n) && (p.keywords || []).some((k) => kwHit(input.prompt, k)))
    .map(([n]) => n);
  if (!hits.length) return null;
  writeJson(seenFile, [...seen, ...hits]); // hint each profile once per session
  try { // forget hints of sessions older than a week
    const dir = path.dirname(seenFile);
    for (const n of fs.readdirSync(dir)) if (Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > 7 * 864e5) fs.rmSync(path.join(dir, n), { force: true });
  } catch {}
  const cli = `node "${fileURLToPath(import.meta.url)}"`;
  return { hookSpecificOutput: { hookEventName: "UserPromptSubmit",
    additionalContext: `skillwake: profile(s) ${hits.map((h) => `"${h}" (${cat.profiles[h].description || ""})`).join(", ")} are asleep in this project and may fit this request. If the task needs them, offer to enable: ${cli} on "${root}" <profile>, then /reload-plugins.` } };
}

// ---------- SessionStart hook ----------
export function hook(input) {
  const root = path.resolve(input.cwd || process.cwd());
  if (isHome(root)) return null;
  const cat = catalog();
  let changed = false;
  const notes = [];
  if (!readState(root) && config().auto && !isPaused(root)) {
    const hits = detect(cat, root);
    if (!hits.length) return null; // not a project we recognise: stay quiet
    const r = apply(root, { profiles: hits });
    changed = true;
    if (r.missing.length) notes.push(t().missing(r.missing.join(", ")));
  }
  if (!readState(root)) return null;
  const st = readState(root);
  const head = changed ? t().applied(st.profiles.join(", ")) : t().active(st.profiles.join(", ") || t().none);
  const cli = `node "${fileURLToPath(import.meta.url)}"`;
  return {
    systemMessage: [head, ...notes, changed ? t().reload : null].filter(Boolean).join("\n"),
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: `${head}. To change them use the skillwake skill; CLI: ${cli} <status|detect|apply|on|off|reset|doctor> "${root}".` +
        // some clients (the desktop app) do not display systemMessage, so let Claude say it
        (config().announce === false ? "" : " In your first reply of this session, mention in one short line, in the user's language, which skillwake profiles are active (and if any listed item still needs /reload-plugins)."),
    },
  };
}

// ---------- CLI ----------
function main(argv) {
  const [cmd, ...rest] = argv;
  const flags = rest.filter((a) => a.startsWith("--"));
  const args = rest.filter((a) => !a.startsWith("--"));
  const root = args[0] || process.cwd();
  const scope = flags.includes("--shared") ? "shared" : undefined;
  setDry(flags.includes("--dry-run"));
  const needsDir = ["apply", "on", "off", "status", "detect", "doctor"].includes(cmd) || (cmd === "reset" && !flags.includes("--all"));
  if (needsDir && !(fs.existsSync(root) && fs.statSync(root).isDirectory())) throw new Error(`not a folder: ${root} (usage: ${cmd} <dir> ...)`);
  const report = (r) => {
    if (DRY) return console.log(["dry run, nothing changed:", ...PLAN.map((p) => "  " + p)].join("\n"));
    console.log(statusText(root));
    if (r?.missing?.length) console.log(t().missing(r.missing.join(", ")));
    if (r?.unknown?.length) console.log(t().unknown(r.unknown.join(", ")));
    console.log(t().reload);
  };
  switch (cmd) {
    case "hook": {
      let raw = "";
      try { raw = fs.readFileSync(0, "utf8"); } catch {}
      let input;
      try { input = raw ? JSON.parse(raw) : {}; } catch { return; } // not called by Claude Code: say nothing
      try {
        const out = hook(input);
        if (out) process.stdout.write(JSON.stringify(out));
      } catch (e) { // a hook must never break the session, but the user should know nothing was applied
        process.stdout.write(JSON.stringify({ systemMessage: "skillwake: " + e.message,
          hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: "skillwake could not apply profiles: " + e.message + " Tell the user in one line." } }));
      }
      return;
    }
    case "prompt-hook": {
      let raw = "";
      try { raw = fs.readFileSync(0, "utf8"); } catch {}
      try {
        const out = promptHook(raw ? JSON.parse(raw) : {});
        if (out) process.stdout.write(JSON.stringify(out));
      } catch {}
      return;
    }
    case "doctor": return console.log(doctorText(root));
    case "detect": {
      const cat = catalog();
      for (const n of detect(cat, root)) console.log(`${n}: ${cat.profiles[n].description || ""}`);
      return;
    }
    case "apply": return report(apply(root, { profiles: args.slice(1), scope }));
    case "on": case "off": return report(toggle(root, args[1], cmd === "on"));
    case "reset": {
      if (flags.includes("--all")) {
        const done = resetAll();
        return console.log(DRY ? ["dry run, nothing changed:", ...PLAN.map((p) => "  " + p)].join("\n") : t().resetAll(done));
      }
      reset(root);
      return console.log(DRY ? ["dry run, nothing changed:", ...PLAN.map((p) => "  " + p)].join("\n") : statusText(root));
    }
    case "list": {
      const ps = projects();
      if (!ps.length) return console.log(t().noProjects);
      for (const p of ps) console.log(`${p}  →  ${readState(p).profiles.join(", ") || t().none}`);
      return;
    }
    case "uninstall": {
      // everything skillwake ever changed, in every project and at user level
      const done = resetAll();
      const u = unlibrary();
      // until /plugin uninstall runs, new sessions must not set things up again
      if (!DRY) writeJson(path.join(dataDir(), "config.json"), { ...readJson(path.join(dataDir(), "config.json")), auto: false });
      if (DRY) return console.log(["dry run, nothing changed:", ...PLAN.map((p) => "  " + p)].join("\n"));
      return console.log(t().uninstalled(done.length, u.restored));
    }
    case "status": return console.log(statusText(root));
    case "profiles": {
      const cat = catalog();
      for (const [n, p] of Object.entries(cat.profiles)) console.log(`${n}: ${p.description || ""} [${[...(p.plugins || []), ...(p.skills || []), ...(p.agents || [])].join(", ")}]`);
      return;
    }
    case "library": {
      const r = flags.includes("--undo") ? unlibrary() : library();
      if (DRY) return console.log(["dry run, nothing changed:", ...PLAN.map((p) => "  " + p)].join("\n"));
      return console.log(JSON.stringify(r, null, 2));
    }
    default:
      console.log(`skillwake <command> [project] [...]
  status   [dir]                 active profiles and context footprint
  detect   [dir]                 profiles suggested for the project
  apply    <dir> <profile>...    set the project's profiles (replaces previous) [--shared]
  on|off   <dir> <item>          toggle a profile, plugin, skill or library agent (prefix plugin:/profile:/skill:/agent: if names clash)
  reset    [dir]                 remove everything skillwake set in the project and stop auto-detecting it
  doctor   [dir]                 real context of the last session, usage, unused items, problems
  profiles                       list available profiles
  list                           projects configured by skillwake
  library [--undo]               put profile-only items to sleep at user level (backs up settings.json), or undo it
  reset --all                    reset every configured project
  uninstall                      reset --all + library --undo: leaves no trace (then /plugin uninstall)
  --dry-run                      with apply/on/off/reset/library/uninstall: show what would change`);
  }
}

if (process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  try { main(process.argv.slice(2)); }
  catch (e) { console.error("skillwake: " + e.message); process.exitCode = 1; }
}
