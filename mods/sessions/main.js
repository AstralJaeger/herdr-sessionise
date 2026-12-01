// Sessions panel for Herdr: lists the last sessions of the agent in the
// focused pane (claude-code, omp, goose, vibe, kimi, opencode) for that pane's folder,
// with one-click resume. File stores are scanned head/tail only; goose and
// kimi are listed through their own CLIs. Local machine only.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  focused, panes, spaces, terminals, run, exec, hc, readTextFile,
  watchFolder, theme, notify, checking, home, nextCommand, window,
} from "herdr";

const LIMIT = 15;
const HEAD_BYTES = 65536;
const TAIL_BYTES = 65536;
const LIVE_WINDOW_MS = 120000;

// ---------- small helpers ----------

function fmtAge(ms) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = s / 60;
  if (m < 60) return Math.floor(m) + "m ago";
  const h = m / 60;
  if (h < 24) return Math.floor(h) + "h ago";
  const d = h / 24;
  if (d < 7) return Math.floor(d) + "d ago";
  return new Date(ms).toISOString().slice(0, 10);
}

async function headOf(path) {
  const r = await exec("head", ["-c", String(HEAD_BYTES), path]);
  return r.code === 0 ? r.stdout : "";
}
async function tailOf(path) {
  const r = await exec("tail", ["-c", String(TAIL_BYTES), path]);
  return r.code === 0 ? r.stdout : "";
}

// The fs/promises shim is capability-gated (its roots don't cover $HOME agent
// stores), so directory listing/existence goes through exec instead.
async function dirExists(p) {
  const r = await exec("test", ["-d", p]);
  return r.code === 0;
}
async function listDirs(p, namePrefix) {
  const r = await exec("find", [p, "-maxdepth", "1", "-type", "d", "-name", namePrefix + "*", "-printf", "%f\n"]);
  return r.code === 0 ? r.stdout.split("\n").filter(Boolean) : [];
}

// Dir entries with mtime, newest first: [{ name, mtime }].
async function listDirsM(p, namePrefix) {
  const r = await exec("find", [p, "-maxdepth", "1", "-type", "d", "-name", namePrefix + "*", "-printf", "%T@ %f\n"]);
  if (r.code !== 0) return [];
  return r.stdout.split("\n").filter(Boolean).map(l => {
    const i = l.indexOf(" ");
    return { mtime: Number(l.slice(0, i)), name: l.slice(i + 1) };
  }).filter(e => e.name && isFinite(e.mtime)).sort((a, b) => b.mtime - a.mtime);
}

// Parses whole JSON lines; skips partial (truncated) lines silently.
function parseLines(text) {
  const out = [];
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    try { out.push(JSON.parse(l)); } catch { /* partial line */ }
  }
  return out;
}

function firstText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    for (const b of content) if (b && b.type === "text" && b.text) return b.text;
  }
  return null;
}

// One batched grep count over many files: fills row.messages (sum over row.paths,
// or row.path when it is a single file).
async function fillCounts(rows, patterns) {
  const files = [];
  const perRow = rows.map(r => {
    const fs = r.paths || (r.path ? [r.path] : []);
    files.push(...fs);
    return fs;
  });
  if (!files.length) return;
  const script = 'P1="$1"; P2="$2"; shift 2; for f in "$@"; do printf "%s\\t" "$f"; grep -c -e "$P1" -e "$P2" "$f" 2>/dev/null || true; done';
  try {
    const r = await exec("sh", ["-c", script, "sh", patterns[0], patterns[1], ...files], { timeout: 30000 });
    const byPath = {};
    for (const l of r.stdout.split("\n")) {
      if (!l) continue;
      const i = l.lastIndexOf("\t");
      if (i < 0) continue;
      byPath[l.slice(0, i)] = (byPath[l.slice(0, i)] || 0) + (Number(l.slice(i + 1)) || 0);
    }
    rows.forEach((row, i) => {
      if (!perRow[i].length) return;
      let n = 0;
      for (const f of perRow[i]) n += byPath[f] || 0;
      row.messages = n;
    });
  } catch { /* counts are optional */ }
}

async function envDefault(varName, dflt) {
  const script = 'printf %s "${' + varName + ':-$HOME/' + dflt + '}"';
  const r = await exec("sh", ["-c", script], { timeout: 5000 });
  const v = r.code === 0 ? r.stdout.trim() : "";
  return v || (home() + "/" + dflt);
}

const envCache = {};
function cachedEnv(varName, dflt) {
  if (!envCache[varName]) envCache[varName] = envDefault(varName, dflt);
  return envCache[varName];
}

// A store folder to watch; while it doesn't exist yet, its parent, filtered to it.
async function watchOrParent(dir, parent, match) {
  if (await dirExists(dir)) return [dir];
  if (!(await dirExists(parent))) return [];
  return [{ dir: parent, match: match || (p => p === parent || p === dir || p.indexOf(dir + "/") === 0) }];
}

// ---------- context: focused pane -> cwd / program / adapter ----------

const AGENT_KEYS = {
  "claude-code": "claude", "claude": "claude",
  "omp": "omp", "goose": "goose", "vibe": "vibe", "vibe-rs": "vibe",
  "kimi": "kimi", "kimi-code": "kimi", "opencode": "opencode",
};

function context() {
  const space = spaces().find((s) => s.active);
  const f = focused();
  const pane = f && f.pane ? panes().find(p => p.pane === f.pane) : null;
  const cwd = (pane && pane.cwd) || (f && f.cwd) || (space && space.folder) || null;
  const on = pane ? (space && space.machine) || null
    : f && f.terminal && f.terminal.indexOf("/") >= 0 ? f.terminal.split("/")[0]
    : (space && space.machine) || null;
  const terminal = (pane && pane.terminal) || (f && f.terminal) || null;
  let key = pane && pane.program ? pane.program.key : null;
  let app = pane && pane.app ? pane.app : null;
  let argv0 = null;
  if (terminal) {
    const t = terminals().find(x => x.address === terminal);
    if (t && Array.isArray(t.argv) && t.argv.length) argv0 = String(t.argv[0]).split("/").pop();
    if (!app && t && t.report && t.report.app) app = t.report.app;
    if (!key && t && t.program && t.program.key) key = t.program.key;
  }
  // pane.app is the agent's own report and outlives it; once the foreground
  // is a shell again, the pane is a shell.
  const liveShell = Boolean((pane && pane.program && pane.program.shell) || key === "shell");
  let agent = null;
  // program.name covers an agent that hasn't reported itself yet (key "program", name "vibe-rs").
  const pname = pane && pane.program ? pane.program.name : null;
  if (!liveShell) for (const c of [app, key, pname, argv0]) {
    if (!c) continue;
    const k = AGENT_KEYS[String(c).toLowerCase()];
    if (k) { agent = k; break; }
  }
  return {
    cwd, on, terminal, agent,
    shell: liveShell,
    programName: pane && pane.program ? pane.program.name : (key || "unknown"),
  };
}

// ---------- adapters ----------
// Each: { key, label, list(cwd, limit) -> Session[], resumeArgv(s, cwd) -> string[],
//         watchDirs(cwd) -> string[], ignorePath?(p) -> bool }
// Session = { id, agent, summary, when (ms), messages (number|null), path? }

const ADAPTERS = {};

// --- claude-code: ~/.claude/projects/<slug>/<uuid>.jsonl, slug = every
// non-alphanumeric char -> "-" (verified on this machine).
ADAPTERS.claude = {
  key: "claude", label: "claude",
  slug(cwd) { return cwd.replace(/[^a-zA-Z0-9]/gu, "-"); },
  dir(cwd) { return home() + "/.claude/projects/" + this.slug(cwd); },
  async list(cwd, limit) {
    const dir = this.dir(cwd);
    const r = await exec("find", [dir, "-maxdepth", "1", "-type", "f", "-name", "*.jsonl", "-printf", "%T@ %p\n"]);
    if (r.code !== 0) return [];
    const entries = r.stdout.split("\n").filter(Boolean).map(l => {
      const i = l.indexOf(" ");
      return { mtime: Number(l.slice(0, i)), path: l.slice(i + 1) };
    }).filter(e => e.path && isFinite(e.mtime))
      .sort((a, b) => b.mtime - a.mtime).slice(0, limit);
    const rows = await Promise.all(entries.map(async e => {
      const base = e.path.split("/").pop().replace(/\.jsonl$/, "");
      const pair = await Promise.all([headOf(e.path), tailOf(e.path)]);
      let summary = null;
      for (const j of parseLines(pair[0])) {
        if (j && j.type === "user") {
          const txt = firstText(j.message && j.message.content);
          if (txt) { summary = txt; break; }
        }
      }
      if (!summary) {
        const tail = parseLines(pair[1]).reverse();
        for (const j of tail) {
          if (j && j.type === "last-prompt" && j.lastPrompt) { summary = j.lastPrompt; break; }
          if (j && j.type === "system" && j.subtype === "away_summary" && j.content) { summary = j.content; break; }
        }
      }
      return { id: base, agent: "claude", summary: summary || "(no summary)", when: Math.round(e.mtime * 1000), messages: null, path: e.path };
    }));
    await fillCounts(rows, ['"type":"user"', '"type":"assistant"']);
    return rows;
  },
  resumeArgv(s) { return ["claude", "--resume", s.id]; },
  async watchDirs(cwd) { return watchOrParent(this.dir(cwd), home() + "/.claude/projects"); },
};

// --- omp (oh-my-pi): $PI_CODING_AGENT_DIR/sessions/<group>/<ts>_<uuid>.jsonl
// group = cwd with $HOME prefix stripped, then "/" -> "-" (dots kept).
ADAPTERS.omp = {
  key: "omp", label: "omp",
  async root() { return cachedEnv("PI_CODING_AGENT_DIR", ".omp/agent"); },
  group(cwd) {
    const h = home();
    let rel = cwd;
    if (cwd === h) rel = cwd; // unverified edge: home itself -> full-path slug
    else if (cwd.indexOf(h + "/") === 0) rel = cwd.slice(h.length);
    return rel.replace(/\//g, "-");
  },
  async findDir(cwd) {
    const root = await this.root();
    const dir = root + "/sessions/" + this.group(cwd);
    if (await dirExists(dir)) return dir;
    // fallback: match by the cwd recorded on line 2 of each group's files
    const groups = await listDirs(root + "/sessions", "");
    for (const g of groups) {
      const gd = root + "/sessions/" + g;
      const fr = await exec("find", [gd, "-maxdepth", "1", "-type", "f", "-name", "*.jsonl", "-printf", "%T@ %p\n"]);
      if (fr.code !== 0 || !fr.stdout.trim()) continue;
      const newest = fr.stdout.split("\n").filter(Boolean).sort((a, b) => Number(b.split(" ")[0]) - Number(a.split(" ")[0]))[0];
      const p = newest.slice(newest.indexOf(" ") + 1);
      const head = await headOf(p);
      for (const j of parseLines(head)) {
        if (j && j.type === "session" && j.cwd === cwd) return gd;
      }
    }
    return dir;
  },
  async list(cwd, limit) {
    const dir = await this.findDir(cwd);
    const r = await exec("find", [dir, "-maxdepth", "1", "-type", "f", "-name", "*.jsonl", "-printf", "%T@ %p\n"]);
    if (r.code !== 0) return [];
    const entries = r.stdout.split("\n").filter(Boolean).map(l => {
      const i = l.indexOf(" ");
      return { mtime: Number(l.slice(0, i)), path: l.slice(i + 1) };
    }).filter(e => e.path && isFinite(e.mtime))
      .sort((a, b) => b.mtime - a.mtime).slice(0, limit);
    const rows = await Promise.all(entries.map(async e => {
      const base = e.path.split("/").pop().replace(/\.jsonl$/, "");
      const head = await headOf(e.path);
      const tail = await tailOf(e.path);
      let id = base.split("_").pop();
      let title = null;
      let firstUser = null;
      let sid = null;
      for (const j of parseLines(head)) {
        if (j && j.type === "title" && j.title) title = j.title;
        if (j && j.type === "session" && j.id) sid = j.id;
        if (!firstUser && j && j.message && j.message.role === "user") {
          const txt = firstText(j.message.content);
          if (txt) firstUser = txt;
        }
      }
      return { id: sid || id, agent: "omp", summary: title || firstUser || "(no summary)", when: Math.round(e.mtime * 1000), messages: null, path: e.path };
    }));
    await fillCounts(rows, ['"type":"message"', '"type":"message"']);
    return rows;
  },
  resumeArgv(s) { return ["omp", "--resume=" + s.id]; },
  async watchDirs(cwd) { return watchOrParent(await this.findDir(cwd), (await this.root()) + "/sessions"); },
};

// --- goose: SQLite sessions.db, listed through the CLI only.
let gooseSessionsDir = null;
ADAPTERS.goose = {
  key: "goose", label: "goose",
  async list(cwd, limit) {
    const r = await exec("goose", ["session", "list", "--format", "json", "--working_dir", cwd.replace(/\/+$/, ""), "--limit", String(limit + 5)], { timeout: 20000 });
    if (r.code !== 0) return [];
    let arr;
    try { arr = JSON.parse(r.stdout); } catch { return []; }
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(s => s && s.working_dir === cwd) // --working_dir is a substring match; make it exact
      .map(s => ({
        id: s.id, agent: "goose",
        summary: s.name || s.last_message_snippet || "(no summary)",
        when: Date.parse(s.updated_at || s.created_at || "") || 0,
        messages: typeof s.message_count === "number" ? s.message_count : null,
      }))
      .sort((a, b) => b.when - a.when).slice(0, limit);
  },
  resumeArgv(s) { return ["goose", "session", "--resume", "--session-id", s.id]; },
  async watchDirs() {
    if (gooseSessionsDir) return [gooseSessionsDir];
    let dir = home() + "/.local/share/goose/sessions";
    try {
      const r = await exec("goose", ["info"], { timeout: 15000 });
      const m = /Sessions DB \(sqlite\):\s*(\S+)/.exec(r.stdout);
      if (m) dir = m[1].replace(/\/sessions\.db$/, "");
    } catch { /* default path */ }
    gooseSessionsDir = dir;
    return (await dirExists(dir)) ? [dir] : [];
  },
  // Listing opens the db and touches -wal/-shm (mtime), so a watch event alone
  // would relist forever. Real writes change the db or grow the WAL.
  async fingerprint() {
    const d = gooseSessionsDir;
    if (!d) return null;
    const r = await exec("sh", ["-c", 'cd "$1" && stat -c "%s %.9Y" sessions.db 2>/dev/null; stat -c "%s" sessions.db-wal 2>/dev/null; true', "sh", d], { timeout: 5000 }).catch(() => null);
    return r ? r.stdout.trim() : null;
  },
};

// --- vibe: [session_logging] save_dir/session_prefix in ~/.vibe/config.toml,
// default ~/.vibe/logs/session, dirs <prefix>_<ts>_<id8>/{messages.jsonl,meta.json}
let vibeDir = null;
let vibePrefix = "session";
let vibeCfgAsked = false;
async function refineVibeCfg() {
  if (vibeCfgAsked) return;
  vibeCfgAsked = true;
  const raw = await readTextFile(home() + "/.vibe/config.toml").catch(() => null);
  if (!raw) return;
  const sec = raw.split(/^\[/m);
  for (const s of sec) {
    if (s.indexOf("session_logging]") === 0) {
      const m1 = /save_dir\s*=\s*"([^"]+)"/.exec(s);
      if (m1) vibeDir = m1[1].replace(/^~(?=\/)/, home());
      const m2 = /session_prefix\s*=\s*"([^"]+)"/.exec(s);
      if (m2) vibePrefix = m2[1];
    }
  }
}
// The pane's cwd is physical (getcwd); stored working_directory may be
// logical (symlinked) — compare via realpath too.
async function realpathOf(p) {
  if (!p) return null;
  try { const r = await exec("realpath", [p]); if (r.code === 0) return r.stdout.trim(); } catch { /* gone */ }
  return null;
}
async function sameDir(wd, cwd, realCwd) {
  if (!wd) return false;
  if (wd === cwd || wd === realCwd) return true;
  return realCwd !== null && (await realpathOf(wd)) === realCwd;
}
async function readJson(p) {
  const raw = await readTextFile(p).catch(() => null);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

// First user text of the first `turn/start` record in a unified journal head.
// The head can end mid-line, so match the text field instead of parsing lines.
function vibeFirstTurn(head) {
  // `params.entries[].content[].text` (interactive) or `params.message[].text` (vibe -p)
  const m = /"method":"turn\/start","params":\{[^\n]*?"text":"((?:[^"\\]|\\.)*)"/.exec(head);
  if (!m) return null;
  try { return JSON.parse('"' + m[1] + '"'); } catch { return null; }
}

ADAPTERS.vibe = {
  key: "vibe", label: "vibe",
  async list(cwd, limit) {
    await refineVibeCfg();
    const dir = vibeDir || (home() + "/.vibe/logs/session");
    const realCwd = await realpathOf(cwd);
    const parts = await Promise.all([
      this.listLegacy(dir, cwd, realCwd),
      this.listUnified(dir + "/unified", cwd, realCwd),
    ]);
    const seen = {};
    return parts[0].concat(parts[1])
      .filter(s => (seen[s.id] ? false : (seen[s.id] = true)))
      .sort((a, b) => b.when - a.when).slice(0, limit);
  },
  // vibe 3.x: unified/<uuid>/{meta.json,journal/,chunks/,generations/};
  // child-* dirs are sub-agent sessions and are not resumable on their own.
  async listUnified(udir, cwd, realCwd) {
    // Newest journal file per session = last activity (end_time is unset while live).
    const r = await exec("find", [udir, "-mindepth", "3", "-maxdepth", "3", "-type", "f", "-path", "*/journal/*", "-printf", "%T@ %p\n"]);
    if (r.code !== 0) return [];
    const active = {};
    const firstJournal = {}; // journal files are sequence-numbered; lowest = session start
    for (const l of r.stdout.split("\n")) {
      const i = l.indexOf(" ");
      if (i < 0) continue;
      const t = Number(l.slice(0, i));
      const file = l.slice(i + 1);
      const sdir = file.replace(/\/journal\/[^/]+$/, "");
      const name = sdir.split("/").pop();
      if (!name || name.indexOf("child-") === 0 || !isFinite(t)) continue;
      if (!active[sdir] || active[sdir] < t) active[sdir] = t;
      if (!firstJournal[sdir] || file < firstJournal[sdir]) firstJournal[sdir] = file;
    }
    const dirs = Object.keys(active).sort((a, b) => active[b] - active[a]).slice(0, 60);
    if (!dirs.length) return [];
    const index = await readJson(udir + "/.session-index.json");
    const previews = {};
    if (index && Array.isArray(index.entries)) {
      for (const e of index.entries) {
        const s = e && e.session;
        if (s && s.id && s.preview) previews[s.id] = s.preview;
      }
    }
    const rows = await Promise.all(dirs.map(async d => {
      const meta = await readJson(d + "/meta.json");
      if (!meta || meta.archived_at || meta.parent_session_id) return null;
      const wd = (meta.environment && meta.environment.working_directory) || meta.origin_directory;
      if (!(await sameDir(wd, cwd, realCwd))) return null;
      const id = meta.session_id || d.split("/").pop();
      // The index is only rebuilt on interactive starts, so `vibe -p` sessions
      // need the first user turn from the journal head.
      let preview = previews[id] || null;
      if (!meta.title && !preview && firstJournal[d]) preview = vibeFirstTurn(await headOf(firstJournal[d]));
      if (preview) preview = preview.replace(/<\/?hc[^>]*>/g, "").trim() || null;
      const when = Math.max(Math.round(active[d] * 1000),
        Date.parse(meta.end_time || "") || 0, Date.parse(meta.start_time || "") || 0);
      return { id, agent: "vibe", summary: meta.title || preview || "(no summary)", when, messages: null, path: d };
    }));
    return rows.filter(Boolean);
  },
  // vibe < 3: <prefix>_<ts>_<id8>/{messages.jsonl,meta.json}
  async listLegacy(dir, cwd, realCwd) {
    const names = await listDirs(dir, vibePrefix + "_");
    const dirs = names.map(n => dir + "/" + n)
      .sort().reverse().slice(0, 60); // newest dir names first; enough for any cwd
    const rows = await Promise.all(dirs.map(async d => {
      const meta = await readJson(d + "/meta.json");
      if (!meta || !meta.environment) return null;
      if (!(await sameDir(meta.environment.working_directory, cwd, realCwd))) return null;
      let summary = meta.title || null;
      if (!summary) {
        const head = await headOf(d + "/messages.jsonl");
        for (const j of parseLines(head)) {
          if (j && j.role === "user" && typeof j.content === "string" && j.content) { summary = j.content; break; }
        }
      }
      return {
        id: meta.session_id || d.split("/").pop(), agent: "vibe",
        summary: summary || "(no summary)",
        when: Date.parse(meta.start_time || "") || 0,
        messages: typeof meta.total_messages === "number" ? meta.total_messages : null,
        path: d,
      };
    }));
    return rows.filter(Boolean);
  },
  resumeArgv(s) { return ["vibe", "--resume", s.id]; },
  async watchDirs() {
    await refineVibeCfg();
    const dir = vibeDir || (home() + "/.vibe/logs/session");
    return (await dirExists(dir)) ? [dir] : [];
  },
  // A live unified session rewrites chunks/ and generations/ on compaction;
  // only meta.json and journal/ (the activity log) matter for the list.
  ignorePath(p) {
    if (/\/(active|plugins)(\/|$)/.test(p)) return true;
    const u = /\/unified\/([^/]+)(\/.*)?$/.exec(p);
    if (!u) return false;
    if (u[1].indexOf("child-") === 0 || u[1].charAt(0) === ".") return true;
    return !(u[2] === undefined || u[2] === "/meta.json" || u[2].indexOf("/journal/") === 0);
  },
};

async function sha12(s) {
  const h = await exec("sh", ["-c", 'printf %s "$1" | sha256sum', "sh", s], { timeout: 5000 }).catch(() => null);
  const sha = h && h.code === 0 ? h.stdout.slice(0, 12) : "";
  return /^[0-9a-f]{12}$/.test(sha) ? sha : null;
}

// --- kimi: $KIMI_CODE_HOME/sessions/wd_<name>_<sha256(root)[:12]>/session_<uuid>/
// Listed through `kimi session list --cwd <cwd> --json` (filesystem fallback).
ADAPTERS.kimi = {
  key: "kimi", label: "kimi",
  async kHome() { return cachedEnv("KIMI_CODE_HOME", ".kimi-code"); },
  async group(cwd) {
    const kHome = await this.kHome();
    // The dir suffix is sha256(root)[:12] and the name segment is lowercased.
    // Match on the hash first: workspaces.json misses `kimi -p` roots and its
    // `root` can be stale (seen pointing a group at a different folder).
    const sha = await sha12(cwd);
    const names = await listDirs(kHome + "/sessions", "wd_");
    if (sha) {
      const hit = names.find(n => n.slice(-13) === "_" + sha);
      if (hit) return hit;
    }
    const ws = await readJson(kHome + "/workspaces.json");
    const w = ws && ws.workspaces;
    if (w) for (const k of Object.keys(w)) if (w[k] && w[k].root === cwd && names.indexOf(k) >= 0) return k;
    const base = "wd_" + (cwd.split("/").pop() || ".").toLowerCase() + "_";
    return names.find(n => n.toLowerCase().indexOf(base) === 0) || null;
  },
  // ~/.kimi-code/bin is usually only on interactive shells' PATH, not the app's.
  async cli(args) {
    const opts = { timeout: 20000 };
    const kHome = await this.kHome();
    for (const bin of [kHome + "/bin/kimi", home() + "/.kimi-code/bin/kimi", "kimi"]) {
      const r = await exec(bin, args, opts).catch(() => null);
      if (r) return r;
    }
    return null;
  },
  async list(cwd, limit) {
    const r = await this.cli(["session", "list", "--cwd", cwd, "--json", "--limit", String(limit)]);
    if (r && r.code === 0) {
      let arr = null;
      try { arr = JSON.parse(r.stdout); } catch { arr = null; }
      if (Array.isArray(arr)) {
        return arr
          .filter(s => s && s.workDir === cwd && !s.archived)
          .map(s => ({
            id: s.id, agent: "kimi",
            summary: s.title || s.lastPrompt || "(no summary)",
            when: s.updatedAt || s.createdAt || 0,
            messages: null,
          }))
          .sort((a, b) => b.when - a.when).slice(0, limit);
      }
    }
    // filesystem fallback: workspaces.json -> group dir -> session_*/state.json
    const kHome = await this.kHome();
    const group = await this.group(cwd);
    if (!group) return [];
    const gdir = kHome + "/sessions/" + group;
    const names = await listDirs(gdir, "session_");
    const rows = await Promise.all(names.map(async n => {
      const raw = await readTextFile(gdir + "/" + n + "/state.json").catch(() => null);
      if (!raw) return null;
      let st;
      try { st = JSON.parse(raw); } catch { return null; }
      if (!st || st.cwd !== cwd || st.archived) return null;
      return { id: st.id || n, agent: "kimi", summary: st.title || st.lastPrompt || "(no summary)", when: st.updatedAt || st.createdAt || 0, messages: null, path: gdir + "/" + n };
    }));
    return rows.filter(Boolean).sort((a, b) => b.when - a.when).slice(0, limit);
  },
  resumeArgv(s) { return ["kimi", "--session", s.id]; },
  async watchDirs(cwd) {
    const kHome = await this.kHome();
    const group = await this.group(cwd);
    const root = kHome + "/sessions";
    if (group && (await dirExists(root + "/" + group))) return [root + "/" + group];
    // Not created yet: its name ends in _<sha256(cwd)[:12]>.
    const sha = await sha12(cwd);
    if (!sha) return [];
    if (!(await dirExists(root))) return [];
    return [{ dir: root, match: p => p === root || p.indexOf("_" + sha) > 0 }];
  },
};

// --- opencode: SQLite ~/.local/share/opencode/opencode.db (`session_v2`
// table), listed through the CLI only — never read the db directly.
ADAPTERS.opencode = {
  key: "opencode", label: "opencode",
  async list(cwd, limit) {
    const r = await exec("opencode", ["session", "list", "--format", "json", "--max-count", String(limit + 5)], { cwd, timeout: 20000 });
    if (r.code !== 0) return [];
    let arr;
    try { arr = JSON.parse(r.stdout); } catch { return []; }
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(Boolean)
      .map(s => ({
        id: s.id, agent: "opencode",
        summary: s.title || "(no summary)",
        when: typeof s.updated === "number" ? s.updated : (Date.parse(s.updated || "") || 0),
        messages: null,
      }))
      .sort((a, b) => b.when - a.when).slice(0, limit);
  },
  resumeArgv(s) { return ["opencode", "--session", s.id]; },
  async watchDirs() {
    const dir = home() + "/.local/share/opencode";
    return (await dirExists(dir)) ? [dir] : [];
  },
  // Listing opens the sqlite db and touches -wal/-shm (mtime), so a watch
  // event alone would relist forever; real writes change size/mtime beyond that.
  async fingerprint() {
    const d = home() + "/.local/share/opencode";
    const r = await exec("sh", ["-c", 'cd "$1" && stat -c "%s %.9Y" opencode.db 2>/dev/null; stat -c "%s" opencode.db-wal 2>/dev/null; true', "sh", d], { timeout: 5000 }).catch(() => null);
    return r ? r.stdout.trim() : null;
  },
};

// ---------- the panel ----------

export default class Sessions extends View {
  init(_props, cx) {
    this.sessions = [];
    this.loading = false;
    this.error = null;
    this.ctx = null;
    this.ctxKey = null;
    this.watchMap = {};
    this.refreshSeq = 0;
    this.inflight = null;
    this.dirty = false;
    this.fingerprints = {};
    this.poke = null;
    this.pokePending = false;
    this.stale = false;
    this.ignores = [];
    if (checking()) return;
    // Every redraw comes from this task's cx (started here in init). A notify
    // from a cx further down a watch-loop task chain did not redraw the panel.
    cx.spawn(async (cx) => {
      for (;;) {
        if (!this.pokePending) await new Promise(r => { this.poke = r; });
        this.pokePending = false;
        this.poke = null;
        cx.notify();
      }
    });
    // Ages ("3m ago") move on even when nothing is written.
    cx.timer.every(60000, (cx) => { const w = window(); if (!w || w.visible) cx.notify(); });
    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "show" || cmd === "toggle") {
          run("layout.select", { stack: "panel-body", child: "sessions" });
          run("layout.show", { id: "panel" });
        } else if (cmd === "resume-first" && this.sessions.length) {
          this.resume(this.sessions[0], cx);
        }
      }
    });
  }

  async close(cx) {
    for (const dir of Object.keys(this.watchMap)) this.dropWatch(dir);
  }

  dropWatch(dir) {
    const slot = this.watchMap[dir];
    delete this.watchMap[dir];
    if (slot && slot.w) { try { slot.w.cancel(); } catch { /* already settled */ } }
  }

  pathRelevant(p) {
    for (const f of this.ignores) { if (f(p)) return false; }
    return true;
  }

  // Exactly one long-lived watch loop per folder. Re-arming with the same
  // folder keeps its loop (Herdr hands a change to only one of two pending
  // watches on a folder, so a replaced loop can swallow it); folders no longer
  // wanted are cancelled. entry: { dir, match?(path), fingerprint?() } — match
  // narrows a parent folder to the store dir; fingerprint filters out our own
  // reads' side effects.
  armWatches(cx, entries) {
    const want = {};
    for (const e of entries) want[e.dir] = e;
    for (const dir of Object.keys(this.watchMap)) if (!want[dir]) this.dropWatch(dir);
    for (const e of entries) {
      if (this.watchMap[e.dir]) { this.watchMap[e.dir].entry = e; continue; }
      const slot = { entry: e, w: null };
      this.watchMap[e.dir] = slot;
      cx.spawn(async (cx) => {
        let failures = 0;
        for (;;) {
          if (this.watchMap[e.dir] !== slot) return;
          let w;
          try { w = watchFolder(e.dir); } catch { if (this.watchMap[e.dir] === slot) delete this.watchMap[e.dir]; return; }
          slot.w = w;
          const paths = await w.then(ps => ps, () => null);
          slot.w = null;
          if (this.watchMap[e.dir] !== slot) return;
          if (paths === null) {
            if (++failures > 3) { delete this.watchMap[e.dir]; return; }
            continue;
          }
          failures = 0;
          const cur = slot.entry;
          if (!paths.some(p => (!cur.match || cur.match(p)) && this.pathRelevant(p))) continue;
          if (cur.fingerprint) {
            const fp = await cur.fingerprint().catch(() => null);
            if (this.watchMap[e.dir] !== slot) return;
            if (fp !== null && fp === this.fingerprints[e.dir]) continue;
          }
          // render() relists with its own cx (see init).
          this.stale = true;
          this.repaint();
        }
      });
    }
  }

  // fromWatch: a store changed. If a listing for the same context is already
  // running, let it finish and list once more after it (a busy store would
  // otherwise restart the listing forever and the panel would never load).
  refresh(cx, fromWatch) {
    if (checking()) return;
    const ctx = context();
    const key = JSON.stringify([ctx.cwd, ctx.on, ctx.agent, ctx.shell]);
    if (fromWatch && this.inflight === key) { this.dirty = true; return; }
    const seq = ++this.refreshSeq;
    this.dirty = false;
    // Another folder/agent: don't keep showing the old list while this one loads.
    // Same context (a store changed): keep the list up; no "Loading" flash.
    const fresh = key !== this.ctxKey;
    if (fresh) this.sessions = [];
    this.ctx = ctx;
    this.ctxKey = key;
    if (!ctx.cwd || ctx.on || (!ctx.agent && !ctx.shell)) {
      this.sessions = [];
      this.loading = false;
      this.ignores = [];
      this.inflight = null;
      this.armWatches(cx, []);
      return; // render is already running; the spawned path notifies
    }
    if (fresh) this.loading = true;
    this.inflight = key;
    cx.spawn(async (cx) => {
      try {
        // idle shell: offer every known agent's sessions for this folder
        const adapters = ctx.agent ? [ADAPTERS[ctx.agent]] : Object.keys(ADAPTERS).map(k => ADAPTERS[k]);
        // Watch before listing, so a session written while we list still refreshes.
        const wparts = await Promise.all(adapters.map(a => a.watchDirs(ctx.cwd).catch(() => [])));
        const entries = [];
        adapters.forEach((a, i) => {
          for (const w of wparts[i]) {
            const e = typeof w === "string" ? { dir: w } : w;
            if (!e || !e.dir || entries.some(x => x.dir === e.dir)) continue;
            if (a.fingerprint) e.fingerprint = () => a.fingerprint();
            entries.push(e);
          }
        });
        const ok = await Promise.all(entries.map(e => dirExists(e.dir)));
        const live = entries.filter((_e, i) => ok[i]);
        if (seq !== this.refreshSeq) return;
        this.ignores = adapters.filter(a => a.ignorePath).map(a => a.ignorePath.bind(a));
        this.armWatches(cx, live);
        // One agent: surface its error. All agents: one broken store must not hide the rest.
        const parts = await Promise.all(adapters.map(a => ctx.agent ? a.list(ctx.cwd, LIMIT) : a.list(ctx.cwd, LIMIT).catch(() => [])));
        let sessions = [];
        for (const part of parts) for (const s of part) sessions.push(s);
        sessions.sort((a, b) => b.when - a.when);
        sessions = sessions.slice(0, LIMIT);
        // Baseline after our own listing, so its side effects don't count as changes.
        const fps = await Promise.all(live.map(e => e.fingerprint ? e.fingerprint().catch(() => null) : null));
        if (seq !== this.refreshSeq) return;
        live.forEach((e, i) => { if (e.fingerprint) this.fingerprints[e.dir] = fps[i]; });
        for (const s of sessions) s.live = Boolean(ctx.agent && ctx.agent === s.agent && Date.now() - s.when < LIVE_WINDOW_MS);
        this.sessions = sessions;
        this.loading = false;
        this.error = null;
      } catch (e) {
        if (seq !== this.refreshSeq) return;
        this.error = String(e);
        this.loading = false;
      }
      if (seq === this.refreshSeq) {
        this.inflight = null;
        if (this.dirty) { this.dirty = false; this.stale = true; }
      }
      this.repaint();
    });
  }

  repaint() {
    this.pokePending = true;
    const p = this.poke;
    if (p) { this.poke = null; p(); }
  }

  // Click: the focused pane is an idle local shell -> resume right there;
  // an agent (or any other program) is running -> resume in a new space.
  resume(s, cx) {
    const a = ADAPTERS[s.agent];
    const ctx = this.ctx;
    if (!a || !ctx || !ctx.cwd || ctx.on) return;
    const argv = a.resumeArgv(s, ctx.cwd);
    if (!(ctx.shell && !ctx.agent && ctx.terminal)) {
      run("space.new", { folder: ctx.cwd, argv });
      return;
    }
    const cmd = argv.map(x => /^[A-Za-z0-9_@%+=:,./-]+$/.test(x) ? x : "'" + String(x).replace(/'/g, "'\\''") + "'").join(" ");
    const terminal = ctx.terminal;
    cx.spawn(async (cx) => {
      try {
        await hc(["send", terminal, cmd]);
        run("pane.focus", { terminal });
      } catch (e) {
        notify({ title: "Resume failed", body: String(e), level: "error" });
      }
    });
  }

  copyId(s, cx) {
    cx.spawn(async (cx) => {
      try {
        await exec("sh", ["-c", 'printf "%s" "$1" | wl-copy >/dev/null 2>&1 || printf "%s" "$1" | xclip -selection clipboard >/dev/null 2>&1 || true', "sh", s.id], { timeout: 4000 });
        notify({ title: "Session id copied", body: s.id, level: "info" });
      } catch (e) {
        notify({ title: "Copy failed", body: String(e), level: "error" });
      }
    });
  }

  btn(id, label, t, onClick) {
    return div().id(id).h(22).px(6).flex().items_center().rounded(5).border_1().border_color(t.border)
      .text_size(11).text_color(t.muted).cursor_pointer().hover((el) => el.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(label);
  }

  row(s, i, t) {
    const ctx = this.ctx || {};
    return h_flex().id("s-" + i + "-" + s.agent + "-" + s.id).h(44).flex_none().px(8).gap(8).items_center().rounded(7)
      .cursor_pointer().hover((el) => el.bg(t.hover))
      .on_click((_e, cx) => this.resume(s, cx))
      .when(s.live, (el) => el.child(div().w(6).h(6).flex_none().rounded(999).bg(t.accent).mr(2)))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().child(s.summary))
        .child(h_flex().gap(6).items_center()
          .child(div().text_size(11).text_color(t.dim).child(fmtAge(s.when)))
          .when(s.messages !== null && s.messages !== undefined, (el) => el.child(div().text_size(11).text_color(t.dim).child(s.messages + " msgs")))
          .when(!ctx.agent, (el) => el.child(div().px(4).py(0).rounded(3).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(s.agent)))))
      .child(this.btn("s-" + i + "-copy", "copy", t, (cx) => this.copyId(s, cx)));
  }

  body(t) {
    const ctx = this.ctx || context();
    if (!ctx.cwd) return div().p(8).text_size(12).text_color(t.dim).child("No folder focused");
    if (ctx.on) return div().p(8).text_size(12).text_color(t.dim)
      .child("Sessions live on the local machine — this space runs on " + ctx.on + ".");
    if (this.loading && !this.sessions.length) return div().p(8).text_size(12).text_color(t.dim).child("Loading sessions…");
    if (!ctx.agent && !ctx.shell) return div().p(8).text_size(12).text_color(t.dim)
      .child("No session list for " + ctx.programName + " here. Focus a pane running claude, omp, goose, vibe, kimi or opencode.");
    if (!this.sessions.length) return div().p(8).text_size(12).text_color(t.dim)
      .child(ctx.agent ? "No " + ADAPTERS[ctx.agent].label + " sessions in this folder yet." : "No sessions in this folder yet.");
    return v_flex().id("sessions-list").flex_1().min_h(0).overflow_y_scrollbar().p(6)
      .children(this.sessions.map((s, i) => this.row(s, i, t)));
  }

  render(cx) {
    const t = theme();
    const ctx = context();
    const key = JSON.stringify([ctx.cwd, ctx.on, ctx.agent, ctx.shell]);
    if (key !== this.ctxKey) this.refresh(cx);
    else if (this.stale) { this.stale = false; this.refresh(cx, true); }
    const shown = this.ctx || ctx;
    const label = shown.agent ? ADAPTERS[shown.agent].label : (shown.shell ? "all agents" : shown.programName);
    return v_flex().id("sessions").size_full().min_h(0).rounded(10).overflow_hidden()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Sessions"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted)
          .child(String(this.sessions.length)))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.accent).child(label))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(shown.cwd || "")))
      .child(div().flex_1().min_h(0).flex().flex_col().child(this.body(t)))
      .when(this.error, (el) => el.child(div().px(10).py(4).text_size(11).text_color(t.ansi1).child(this.error)));
  }
}
