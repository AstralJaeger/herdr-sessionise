# Agent adapters: session stores and resume for five agent CLIs

Verified on this machine on 2026-11-28 against the real stores in `$HOME` plus throwaway
sessions in `/tmp` (all probes removed afterwards). All five CLIs are installed:
`claude` (`~/.local/bin/claude`, v2.1.332), `omp` (v18.14.1), `goose` (v1.61.1,
`~/.local/bin/goose` — **not preinstalled; installed during orientation via Block's
official install script**), `vibe` (`~/.local/bin/vibe`, process name `vibe-rs`),
`kimi` (`~/.kimi-code/bin/kimi`, process name `kimi-code`).

`~/.config/herdr-app/programs.json` does **not** exist — only the app's built-in
124-program table applies (see `AGENTS.md` §"Programs: programs.json"). The
program identity below was measured empirically: each CLI was started with
`hc run --bg --cwd /tmp/probe-hc -- <cli>`, then read via `hc ls --json` (field
`agent`, ≈ Herdr `program.key`) and `hc get <t> --json` (field `status.app` =
OSC 7501 app string, `foreground.name` = process name), then `hc kill <t>`.

## Summary table

| agent | Herdr program.key (`hc ls` agent) / app (OSC 7501) | store path | list method | resume argv |
|---|---|---|---|---|
| claude | `claude-code` / `claude-code` (fg proc `claude`) | `~/.claude/projects/<cwd-slug>/<uuid>.jsonl` | glob `*.jsonl`, sort by mtime | `claude --resume <id>` (`-r <id>`), latest: `claude -c`/`--continue` |
| omp | `omp` / `omp` (fg proc `omp`) | `$PI_CODING_AGENT_DIR/sessions/<group>/<ts>_<uuid>.jsonl` (default `~/.omp/agent/sessions/...`) | glob group dir; cwd is in line 2 of each file | `omp -r <id-prefix\|path>` (`--resume=<v>`, picker if omitted), latest: `omp -c`/`--continue`; crash-recovery: `omp --restore <path>` |
| goose | `goose` / none observed (fg proc `goose`) | SQLite `~/.local/share/goose/sessions/sessions.db` (never read from the mod) | `goose session list --format json --working_dir <cwd> --limit <n>` | `goose session --resume --session-id <id>` (exact id), latest: `goose session -r` |
| vibe | `vibe` / `vibe` (fg proc `vibe-rs`) | `~/.vibe/logs/session/session_<YYYYMMDD_HHMMSS>_<id8>/{messages.jsonl,meta.json}` (`save_dir`/`session_prefix` in `~/.vibe/config.toml`) | glob `session_*` dirs; read `meta.json` (small) per session | `vibe --resume <SESSION_ID>` (picker if omitted), latest: `vibe -c`/`--continue` |
| kimi | `kimi` / none observed (fg proc `kimi-code`) | `$KIMI_CODE_HOME/sessions/wd_<name>_<sha256(root)[:12]>/session_<uuid>/` (default `~/.kimi-code`) | `kimi session list --cwd <cwd> --json --limit <n>` (or `workspaces.json` + `session_index.jsonl`) | `kimi -S <id>` / `--session <id>` (picker if omitted), latest: `kimi -c`/`--continue` |

Parsing rule used throughout: only `head -c` / `tail -c` (≤64 KiB, less for small
files) of session files; `grep -m/-c` for cheap pattern counts; `ls -la`/`du -sh` for
sizes and counts. No real session file was ever written or edited.

---

## 1. claude-code

### (a) Verified fact table

| fact | value |
|---|---|
| store path | `~/.claude/projects/<slug>/<session-uuid>.jsonl` (plus a `memory/` subdir) |
| slug algorithm | **every character not in `[a-zA-Z0-9]` becomes `-`** (so `/`, `.`, space, unicode each → one `-`). Verified: probe cwd `/tmp/probe-claude/a.b c/d€` produced dir `-tmp-probe-claude-a-b-c-d-`. Real dirs: `/home/user/ws` → `-home-user-ws` |
| session id | filename basename (uuid v4) = `sessionId` field on every line; e.g. `9d4a521d-a90b-4db0-9269-6bef1eab1663.jsonl` |
| grouping by cwd | one dir per cwd; `cwd` also repeated on every message line |
| listing | `ls -t ~/.claude/projects/<slug>/*.jsonl`; cheap summary = first `"type":"user"` line's `message.content` (string) or last `"type":"last-prompt"` line's `lastPrompt` |
| resume argv | `claude --resume <session-id>` / `-r <id>` (also accepts a name; picker with search if value omitted); latest in cwd: `claude -c` / `--continue` — all confirmed in `claude --help` |
| timestamp field | `timestamp` (ISO-8601, e.g. `2026-11-24T22:37:37.250Z`) on message lines |
| message count | count of lines with `"type":"user"` + `"type":"assistant"` (44 in the example), or `wc -l` (142) |
| store size | 13 project dirs, 45 `.jsonl` files, 113 MB |

### (b) Commands and key output

```
$ claude --help | grep -A3 -E '^\s+(-c, --continue|-r, --resume)'
  -c, --continue      Continue the most recent conversation in the current directory
  -r, --resume [value]  Resume a conversation by session ID or name, or pick from a list
                        (optionally with a search term)
$ ls ~/.claude/projects/          # 13 dirs, e.g. -home-user-ws
$ mkdir -p "/tmp/probe-claude/a.b c/d€" && cd "/tmp/probe-claude/a.b c/d€" \
    && claude -p "hello" --dangerously-skip-permissions
Hi! What can I help you with today?
$ ls ~/.claude/projects/ | grep probe   # -> -tmp-probe-claude-a-b-c-d-
```
Probe session file (print mode, 37 lines, 507975 bytes) head:
`{"type":"session-owner",...,"sessionId":"c2c8193f-..."}` then
`{"type":"queue-operation","operation":"enqueue","timestamp":"2026-11-28T10:34:36.538Z",...,"content":"hello"}`
Real session `~/.claude/projects/-home-user-ws/9d4a521d-...jsonl` (637719 bytes,
142 lines) head: `{"type":"last-prompt","leafUuid":...,"sessionId":"9d4a521d-..."}`,
`{"type":"mode",...}`, `{"type":"permission-mode",...}`, `{"type":"session-owner",...}`,
then an attachment line with `"type":"hook_success"`. Tail: a `"type":"system","subtype":"away_summary"`
line, `{"type":"cost-state",...}`, `{"type":"file-history-snapshot",...}`,
`{"type":"last-prompt","lastPrompt":"done! double check",...}`, `cost-state` again.
First user message (grep -m1 '"type":"user"'):
`{"type":"user","message":{"role":"user","content":"I just messed up my dns config, pls help! ..."},
"uuid":"61decca9-...","timestamp":"2026-11-24T22:37:37.250Z",...,"cwd":"/home/user/ws","sessionId":"9d4a521d-...","version":"2.1.331"}`

### (c) Example session row (real)

```json
{"id":"9d4a521d-a90b-4db0-9269-6bef1eab1663",
 "summary":"help me fix the failing CI build ...",
 "when":"2026-11-24T22:37:37.250Z (first msg) .. 2026-11-24T23:13:41.014Z (last)",
 "messages":44}
```
(15 `user` + 29 `assistant` lines out of 142 total lines.)

### (d) Corrections to the assumptions

- Slug is **not** just `/` and `.` → `-`: *all* non-alphanumerics (spaces, unicode like `€`) map to `-`, one char each.
- There is generally **no `"type":"summary"` line** in current transcripts (v2.1.331/332). Summaries appear as `{"type":"system","subtype":"away_summary","content":"..."}`. Cheapest title: first user message, or `lastPrompt` from the last `last-prompt` line.
- `-r/--resume` takes an optional value (picker if omitted); `--resume <session-id>` also works.

---

## 2. omp (oh-my-pi, v18.14.1)

### (a) Verified fact table

| fact | value |
|---|---|
| store path | `$PI_CODING_AGENT_DIR/sessions/…` with default `~/.omp/agent/sessions/<group>/<file>.jsonl`. `--session-dir=<dir>` overrides per run; `--profile` isolates the whole dir. `~/.oh-omp` does not exist; no XDG override observed |
| group dir (cwd slug) | cwd with `$HOME` prefix **stripped** (if under home), then each `/` → `-`; **dots are kept**. Verified: `/tmp/probe-omp-x.y` → `-tmp-probe-omp-x.y`; real: `/home/user/ws/projects/myapp` → `-ws-projects-myapp`, `/tmp` → `-tmp` |
| session file | `<group>/<ISO-ts>_<uuid>.jsonl` plus a sibling **directory** of the same basename holding artifacts/subagent transcripts (`PiAgent.jsonl`, `OhMyPi.jsonl`, `local/`, `url-search/`, …) |
| session id | uuid in filename = `id` in line 2: `{"type":"session","version":3,"id":"01a18e3e-...","timestamp":"2026-10-30T19:16:47.676Z","cwd":"/home/user/ws/projects/myapp"}` — **cwd is inside the file**, so grouping needs no index |
| listing | glob `<group>/*.jsonl`, sort by mtime; title from line 1 `{"type":"title","title":"...","updatedAt":...}` or `history.db` table `session_titles(session_id,title,updated_at)`; recaps in `session_recaps(session_id,cwd,recap,created_at)` |
| resume argv | `omp -r <value>` / `--resume=<value>` — ID **prefix**, file path, or picker if omitted; latest: `omp -c` / `--continue`; crash recovery: `omp --restore <path>` (confirmed in `omp --help`) |
| timestamp | `timestamp` ISO-8601 on every event line; epoch-ms inside `message.message.timestamp` |
| message count | `grep -c '"type":"message"'` (84 in the example) |
| store size | 57 `.jsonl` files, 55 MB, 4 group dirs (`-tmp` empty) |

### (b) Commands and key output

```
$ omp --help | grep -iE 'resume|continue|session-dir|PI_CODING'
  -c, --continue            Continue previous session
  -r, --resume=<value>      Resume a session (by ID prefix, path, or picker if omitted)
      --restore=<value>     Resume ... then go on with what its last process left unfinished
      --session-dir=<value> Directory for session storage and lookup
  PI_CODING_AGENT_DIR       Session storage directory (default: ~/.omp/agent)
$ find ~/.omp/agent/sessions -maxdepth 1 -type d
  -tmp  -ws-projects-notes  -ws-projects-myapp  -ws-projects-acme
$ mkdir -p /tmp/probe-omp-x.y && cd /tmp/probe-omp-x.y && omp -p "say hi" --auto-approve
  (LLM call failed - no key for default model in print mode - but the group dir appeared:)
$ ls ~/.omp/agent/sessions/ | grep probe   # -> -tmp-probe-omp-x.y
$ head -2 ~/.omp/agent/sessions/-ws-projects-myapp/2026-10-30T19-16-47-676Z_01a18e3e-...jsonl
{"type":"title","v":1,"title":"PLAN: Continue myapp plan","source":"auto","updatedAt":"2026-10-30T19:28:52.345Z",...}
{"type":"session","version":3,"id":"01a18e3e-43bc-7302-b5d8-2419ead805e1","timestamp":"2026-10-30T19:16:47.676Z","cwd":"/home/user/ws/projects/myapp"}
$ grep -m1 '"role":"user"' <file>   # first user message:
{"type":"message","id":"5d4a9974",...,"message":{"role":"user","content":[{"type":"text","text":"I would like to continue the working on the plan for myapp"}]},...}
$ wc -l <file>; grep -c '"type":"message"' <file>   # 140 ; 84
$ sqlite3 ~/.omp/agent/history.db "SELECT session_id,title FROM session_titles LIMIT 3;"
  01a18e3e-...|PLAN: Continue myapp plan  (etc.)
```

### (c) Example session row (real)

```json
{"id":"01a18e3e-43bc-7302-b5d8-2419ead805e1",
 "summary":"PLAN: Continue myapp plan",
 "when":"2026-10-30T19:16:47.676Z (session) / last event 2026-10-30T19:48:41.932Z",
 "messages":84}
```

### (d) Corrections to the assumptions

- Group dirs are **not** the same slug as claude: `$HOME` prefix is stripped and dots/spaces are kept (only `/` → `-`).
- There is **no `--session` alias**; the flag is `-r, --resume=<value>` and it accepts an **ID prefix or a path**, not just an id. `--continue`/`-c` continues the previous session for the cwd.
- `omp sessions` as a list subcommand does not exist; `omp session` is only pack/unpack/moved/lease. Listing = globbing the tree (cwd is in each file's `session` line).
- Note: `omp -p` in a fresh dir without a usable API key errors out after creating the (empty) group dir.

---

## 3. goose (v1.61.1 — installed during orientation via Block's official install script, not preinstalled)

### (a) Verified fact table

| fact | value |
|---|---|
| store path | SQLite `~/.local/share/goose/sessions/sessions.db` (printed by `goose info` as "Sessions DB (sqlite)"). **Never read the DB from the mod — list through the CLI** |
| session id | `YYYYMMDD_N` (e.g. `20261128_1`), generated at creation (`%Y%m%d_` prefix + counter; source `crates/goose/src/session/session_manager.rs`) |
| grouping by cwd | `sessions.working_dir` column; CLI filter `--working_dir` is a **case-insensitive substring match** applied client-side after listing all sessions (source `crates/goose-cli/src/commands/session.rs`: `retain(... contains(pat_lower))`). Verified: `-w /tmp/probe` matched `/tmp/probe-goose`; `-w /tmp/probe-goose/` (trailing slash) matched **nothing** |
| listing | `goose session list --format json --working_dir <cwd> --limit <n>` (short flags `-f json -w <cwd> -l <n>`, `--ascending`; text format prints `20261128_1 - probe: hello goose - 2026-11-28 10:00:05 UTC - /tmp/probe-goose`) |
| resume argv | `goose session --resume --session-id <id>` — **exact id only**: `get_session` is `WHERE id = ?` (source verified), error "Cannot resume session … no such session exists" otherwise. Bare `goose session -r`/`--resume` resumes the most recent user session; `--name <n>` also selects; `--fork`, `--edit`, `--history` modifiers. `goose run` accepts the same `--resume/--session-id` |
| JSON schema of `session list --format json` | array of objects: `id, working_dir, name, user_set_name, session_type, created_at, updated_at, extension_data{enabled_extensions.v0.extensions[]}, usage{input_tokens,output_tokens,total_tokens,cache_*}, accumulated_usage, accumulated_cost, schedule_id, recipe, user_recipe_values, conversation, message_count, last_message_at, provider_name, model_config, goose_mode, archived_at, project_id, parent_session_id, last_message_snippet, system_prompt_override, system_prompt_extras, container` |
| empty store | DB existed but `goose session list --format json` printed `[]`; a probe session was created without an LLM key via `goose session import <file>` (accepts a goose export JSON or Claude/Codex/Pi `.jsonl`; a 2-line Claude-style jsonl was detected as "Claude Code", name = first user message, working_dir = the `cwd` field). Probe row removed afterwards; DB is empty again |

### (b) Commands and key output

```
$ goose --version            # 1.61.1
$ goose info | grep -i sessions
  Sessions DB (sqlite):  /home/user/.local/share/goose/sessions/sessions.db
$ goose session list --format json        # []
$ goose session list --help
  -f, --format <FORMAT>   text|json (default text);  --ascending;  -w, --working_dir <DIR>;  -l, --limit <N>
$ goose session --help | grep -B1 -A3 resume
  --session-id <SESSION_ID>  Specify a session by ID. With goose session or goose run, must be used with --resume.
  -r, --resume   Continue from a previous session. If --name or --session-id is provided, resumes that
                 specific session. Otherwise, resumes the most recently used session.
$ goose session import /tmp/probe-goose/sess.jsonl
  Detected format: Claude Code
  Session imported: 20261128_1 - probe: hello goose
$ goose session list -f json -w /tmp/probe-goose | head -c 400
  [{"id":"20261128_1","working_dir":"/tmp/probe-goose","name":"probe: hello goose","user_set_name":false,
    "session_type":"user","created_at":"2026-11-28T10:45:09Z","updated_at":"2026-11-28T10:45:09Z", ...
    "message_count":2,"last_message_at":"2026-11-28T10:00:05Z", ...}]
$ goose session list -f json -w /tmp/probe        # matches (substring)
$ goose session list -f json -w /tmp/probe-goose/ # []  (trailing slash breaks the substring)
```
Source cross-check (shallow clone of `block/goose` @ v1.61.1, removed afterwards):
`crates/goose-cli/src/session/builder.rs` `resolve_session_id()` → `get_session(session_id)`;
`crates/goose/src/session/session_manager.rs` `get_session` → `WHERE id = ?` (exact, no prefix);
`crates/goose-cli/src/commands/session.rs` `handle_session_list()` → client-side `contains` filter.

### (c) Example session row (throwaway, since the real DB was empty)

```json
{"id":"20261128_1","summary":"probe: hello goose","when":"created 2026-11-28T10:45:09Z, last_message_at 2026-11-28T10:00:05Z, working_dir /tmp/probe-goose","messages":2}
```

### (d) Corrections to the assumptions

- `--working_dir` is **not** an exact/prefix path match — it is a case-insensitive **substring** filter on the stored string; a trailing slash makes it miss.
- `--resume --session-id` does **not** take a prefix — exact id only (SQL `WHERE id = ?`).
- Resume is `goose session --resume --session-id <id>` (alias `goose s`); bare `goose session --resume` continues the latest session.

---

## 4. vibe (Mistral Vibe CLI)

### (a) Verified fact table

| fact | value |
|---|---|
| store path | `[session_logging] save_dir = "~/.vibe/logs/session"`, `session_prefix = "session"` in `~/.vibe/config.toml` (lines 170-172) → `~/.vibe/logs/session/session_<YYYYMMDD_HHMMSS>_<id8>/` containing `messages.jsonl` + `meta.json`. The older `~/.vibe/logs/sessions/` layout does **not** exist here. (`logs/session/active/` and `logs/session/unified/` hold lock files / child-session logs of the currently running vibe — not resumable top-level sessions) |
| session id | `meta.json` `session_id` (uuid v4-ish); the dir suffix `id8` is its **first 8 chars** (verified: dir `session_20260605_211011_0b4f69d6` ↔ `session_id "0b4f69d6-323c-cf28-12a1-06156599198d"`) |
| grouping by cwd | `meta.json` → `environment.working_directory` (no index file; one meta.json per session dir, small enough to read whole) |
| listing | glob `session_*` dirs, sort by dir-name timestamp (or `start_time`), read `meta.json` for title/time/count |
| title/summary | `meta.json` `title` (+ `title_source: "auto"`, truncated first prompt) |
| resume argv | `vibe --resume [<SESSION_ID>]` (interactive picker if omitted), latest: `vibe -c` / `--continue` — confirmed in `vibe --help`. Whether `--resume` also accepts the 8-char dir suffix: **UNVERIFIED** (testing it would append to a real session's `messages.jsonl`; help says `SESSION_ID`) |
| format | `messages.jsonl`: one JSON per line `{"role":"user"\|"assistant",...,"injected":bool,"message_id":uuid}` (assistant lines also carry `reasoning_message_id` etc.); `meta.json`: `session_id, parent_session_id, start_time, end_time, git_commit, git_branch, environment.working_directory, username, title, title_source, stats{steps,...}, total_messages, tools_available[...]` |
| timestamps | `start_time`/`end_time` RFC-3339 with offset in meta.json |
| message count | `meta.json` `total_messages` (or `wc -l messages.jsonl`) |
| store size | 1 session dir here, `du -sh ~/.vibe/logs/session` = 20 MB (mostly `active/`+`unified/` logs) |

### (b) Commands and key output

```
$ sed -n '170,173p' ~/.vibe/config.toml
[session_logging]
save_dir = "/home/user/.vibe/logs/session"
session_prefix = "session"
$ vibe --help | grep -B1 -A2 -E 'resume|continue'
  -c, --continue          Continue from the most recent saved session
      --resume [<RESUME>] Resume a session. Without SESSION_ID, shows an interactive picker
$ ls ~/.vibe/logs/session/     # active  plugins  session_20260605_211011_0b4f69d6  unified
$ cat .../session_20260605_211011_0b4f69d6/meta.json   (54819 bytes, read in full)
  { "session_id": "0b4f69d6-323c-cf28-12a1-06156599198d", "start_time": "2026-06-05T21:10:11.877167+00:00",
    "end_time": "2026-06-05T21:12:59.170557+00:00", "environment": {"working_directory": "/home/user/Workspace/webshop"},
    "title": "Please review @README.md and help me figure out ho…", "title_source": "auto",
    "stats": {"steps": 2, ...}, "total_messages": 2, ... }
$ head -c 300 .../messages.jsonl
  {"role": "user", "content": "Please review README.md and help me figure out how the amout one single coffee is woth ...", "injected": false, "message_id": "46b195db-..."}
$ wc -l .../messages.jsonl    # 2
```

### (c) Example session row (real)

```json
{"id":"0b4f69d6-323c-cf28-12a1-06156599198d","dir":"session_20260605_211011_0b4f69d6",
 "summary":"Please review @README.md and help me figure out ho…",
 "when":"2026-06-05T21:10:11+00:00 .. 2026-06-05T21:12:59+00:00","messages":2}
```

### (d) Corrections to the assumptions

- Only one real session dir exists on this machine; the store layout matches the assumption (`save_dir`/`session_prefix` confirmed in config), but the legacy `logs/sessions/` variant is absent.
- Session id for `--resume` is the full `session_id` from `meta.json`; the dir name carries only the first 8 chars (prefix acceptance UNVERIFIED, see above).

---

## 5. kimi (Kimi Code CLI)

### (a) Verified fact table

| fact | value |
|---|---|
| store path | `$KIMI_CODE_HOME/sessions/` (env var confirmed in the binary; default `~/.kimi-code/sessions/`) |
| workspace (cwd) group dir | `wd_<name>_<hash12>` where `name` = basename of the root path (`.` stays `.`) and `hash12` = **first 12 hex chars of SHA-256 of the root path string**. Verified: sha256("/tmp")[:12]=`e9671acd2448` → `wd_tmp_e9671acd2448`; sha256("/home/user")[:12]=`b98d692c4574`; sha256("/home/user/Workspace/acme")[:12]=`27f0bde8b7b4`; `wd_workspace_cdb4ee2aea69` ↔ root `"."`. Mapping root→dir is in `~/.kimi-code/workspaces.json` (`{"workspaces":{"wd_…":{"root":…,"name":…,"created_at":…,"last_opened_at":…}}}`) |
| session dir | `<group>/session_<uuid>/{state.json, agents/main/wire.jsonl, agents/main/file-history/, logs/, notify/}`; `~/.kimi-code/session_index.jsonl` (append-only) maps `sessionId → sessionDir, workDir` |
| session id | `session_<uuid>` (dir name = `state.json` `id`) |
| listing | preferred: `kimi session list --cwd <path> [--all] [--json] [--limit n] [--archived]`; JSON row: `{id,title,lastPrompt,workDir,sessionDir,createdAt,updatedAt,archived,metadata,lastTurnReason}` (createdAt/updatedAt are epoch ms). Text format: `2026-10-21 23:00  session_c00ec7fe-...  <first messages snippet>`. Filesystem fallback: workspaces.json + session_index.jsonl |
| resume argv | `kimi -S <id>` / `--session <id>` (interactive picker if no id), latest for the cwd: `kimi -c` / `--continue` — confirmed in `kimi --help`. `kimi session list --cwd` defaults to the current directory |
| format | `state.json` (510 B in example, read whole): `{"id","version":2,"cwd","createdAt","updatedAt","archived","title","titleKind","lastPrompt","lastTurnReason","agents":{...}}`. `agents/main/wire.jsonl`: line 1 `{"type":"metadata","protocol_version":"1.5","created_at":<ms>}`, then ACP-style events; messages are `{"type":"agent.message.appended","message":{...},"time":<epoch ms>,"kind":"event"}`, turns `{"type":"turn.ended",...}`; ISO strings appear in some events (`finishedAt`) |
| timestamps | epoch-ms `time`/`createdAt`/`updatedAt`; ISO-8601 in select fields |
| message count | `grep -c '"type":"agent.message.appended"' wire.jsonl` (or `wc -l`) |
| store size | 7 workspace dirs, 28 sessions (28 index lines), 40 MB |

### (b) Commands and key output

```
$ kimi --help | grep -B1 -A2 -E 'session|continue'
  -S, --session [id]   Resume a session. With ID: resume that session. Without ID: interactively pick.
  -c, --continue       Continue the previous session for the working directory.
$ kimi session list --help
  --cwd <path> --all --archived --limit <n> --json
$ python3 -c sha256 checks   # /tmp->e9671acd2448, /home/user->b98d692c4574, ...
$ head -c 300 ~/.kimi-code/workspaces.json
  {"version":1,"workspaces":{"wd_user_b98d692c4574":{"root":"/home/user","name":"user",...}, ...}}
$ head -1 ~/.kimi-code/session_index.jsonl
  {"sessionId":"session_2889471d-64a5-43ae-85fc-c13d327d3a14",
   "sessionDir":"/home/user/.kimi-code/sessions/wd_api_26b22cf192ee/session_2889471d-...",
   "workDir":"/home/user/Workspace/acme/api"}
$ timeout 30 kimi session list --all --json --limit 1
  [ { "id": "session_fa3344d1-77bc-4130-8e5f-a5c26be97bcd", "title": "Draft a blog article",
      "lastPrompt": "Don't waste your time on fixing the build system!@",
      "workDir": "/home/user/Workspace/acme/docs",
      "sessionDir": ".../wd_docs_59143f5caa45/session_fa3344d1-...",
      "createdAt": 1793009426117, "updatedAt": 1793016646985, "archived": false,
      "metadata": {}, "lastTurnReason": "completed" } ]
$ cat .../session_2889471d-.../state.json
  {"id":"session_2889471d-64a5-43ae-85fc-c13d327d3a14","version":2,
   "cwd":"/home/user/Workspace/acme/api","createdAt":1790106449236,"updatedAt":1790106579840,
   "archived":false, ... "lastPrompt":"/mcp-config linear.app with oauth","title":"/mcp-config",
   "titleKind":"replaceable","lastTurnReason":"completed","isCustomTitle":false}
$ head -c 200 .../agents/main/wire.jsonl
  {"type":"metadata","protocol_version":"1.5","created_at":1790106449280}
  {"type":"runtime.set_binding","workspaceId":"wd_api_26b22cf192ee","runtimeId":"local","agentId":"main","time":1790106449293}
$ wc -l .../agents/main/wire.jsonl    # 107
```

### (c) Example session row (real)

```json
{"id":"session_2889471d-64a5-43ae-85fc-c13d327d3a14",
 "summary":"/mcp-config (lastPrompt: /mcp-config linear.app with oauth)",
 "when":"createdAt 1790106449236 (2026-09-22T19:27:29Z), updatedAt 1790106579840 (2026-09-22T19:49:39Z)",
 "messages":107}
```
(107 wire lines total; per-turn messages counted via `agent.message.appended`.)

### (d) Corrections to the assumptions

- The group-dir hash is sha256(root)[:12] hex, and the `name` segment is the basename — both confirmed against `workspaces.json`; the assumption "wd_<name>_<hash>" is right, the hash function is now pinned down.
- A ready-made list command exists: `kimi session list --cwd <path> --json` (plus `--all/--limit/--archived`), so the mod need not parse `session_index.jsonl` (kept as fallback).
- Resume flags confirmed as `-S/--session [id]` and `-c/--continue`; there is no separate `--resume` flag.

---

## Herdr program identity (empirical)

Method: `hc run --bg --cwd /tmp/probe-hc -- <cli>`, then `hc ls --json` (`agent` field)
and `hc get <t> --json` (`status.app` = OSC 7501, `foreground.name` = process), then
`hc kill <t>`. All probe terminals were killed; `hc ls` is back to the pre-existing
`t2/t6/t7` only.

| cli | `hc ls` agent (≈ program.key) | `status.app` (OSC 7501) | `foreground.name` |
|---|---|---|---|
| claude | `claude-code` | `claude-code` | `claude` |
| omp | `omp` | `omp` | `omp` |
| goose | `goose` | none observed after ~8 s | `goose` |
| vibe | `vibe` | `vibe` | `vibe-rs` (binary under `…/mistral-vibe/…/vibe/_bin/vibe-rs`) |
| kimi | `kimi` | none observed after ~8 s | `kimi-code` |

Notes: `~/.config/herdr-app/programs.json` does not exist, so these come from the app's
built-in table. `goose` and `kimi` did not emit an OSC 7501 app string within the
observation window — the program key still resolves from the process name, so the
mod can rely on `program.key`; treat `app` as optional. If a CLI cannot start without
API keys, the expected key follows the binary name (claude → Anthropic auth,
goose → provider config in `~/.config/goose/config.yaml`, kimi → `~/.kimi-code/credentials`,
omp → many `*_API_KEY` env vars per `omp --help`).

## Cleanup performed

Removed: `/tmp/probe-claude`, `/tmp/probe-omp-x.y`, `/tmp/probe-goose`, `/tmp/probe-hc`,
the shallow goose source clone and scratch files under `/tmp`, the throwaway claude
project dir `~/.claude/projects/-tmp-probe-claude-a-b-c-d-`, the empty omp group dirs
`~/.omp/agent/sessions/-tmp-probe-omp-x.y` and `-tmp-probe-hc`, and the imported goose
probe session `20261128_1` (DB back to `[]`). All `hc` probe terminals killed.
No shipped file under `~/.config/herdr-app` was modified; no real session file was written.
