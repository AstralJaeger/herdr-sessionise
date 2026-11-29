# Sessions

A Herdr side panel that lists the last sessions of the coding agent in the focused
pane — claude-code, omp, goose, vibe or kimi — for that pane's folder, newest
first, and resumes any of them with one click in a new tab in the same folder (or
in the focused shell). It ships with a cloned layout, `sessionize`, that puts the
panel in the side `panel-body` stack next to the built-in Files and Changes panels.


## What you see

The right-hand panel column (368 px wide in the layout, resizable 280–900, hidden
until shown) holds a stack with three blocks: `files`, `changes`, `sessions`. The
sessions block is a full-size rounded-10 card, `theme().background` with a 1 px
`theme().border`, 13 px `theme().foreground` text, exactly like the shipped
`changes`/`files` panels:

- Header, 42 px, bottom border: the word **Sessions**, a count pill
  (`<n>` in a 10 px rounded-4 bordered chip), an agent chip (the agent's label in
  `theme().accent`, or `all agents` on an idle shell, or the program name), and the
  pane's cwd right-aligned in 12 px `theme().dim`, truncated.
- Body, scrollable: one 44 px row per session, rounded-7, hover `theme().hover`.
  A row shows the session summary (truncated, one line), then a 11 px `theme().dim`
  line with the age (`just now` / `5m ago` / `3h ago` / `2d ago` / ISO date), the
  message count (`12 msgs`) when known, and — when the focused pane is a shell, not
  an agent — a small bordered badge with the agent's name. A 6 px `theme().accent`
  dot marks a session touched in the last 2 minutes. Two small bordered buttons sit
  at the right: **copy** (copies the session id) and, on shell rows, **here**
  (sends the resume command to that terminal).
- Empty/edge states are single 12 px `theme().dim` lines: "No folder focused",
  "Sessions live on the local machine — this space runs on \<machine\>." (remote
  space), "Loading sessions…", "No session list for \<program\> here…" (unknown
  program), "No \<agent\> sessions in this folder yet." An error, if any, is a
  11 px `theme().ansi1` footer line.

## How it behaves

- The panel derives its context from the focused pane on every render:
  `focused()` + `panes()` give the pane's `cwd`, `terminal` and `program`
  (`program.key`/`program.shell`, with `terminals()` argv0/report as fallback);
  `spaces()` gives the space's `machine` (remote ⇒ the "local sessions only"
  state) and folder. Program keys `claude-code`/`claude`, `omp`, `goose`,
  `vibe`/`vibe-rs`, `kimi`/`kimi-code` (and argv0 `app` fallbacks aside) map to the
  five adapters; anything else is the unknown-program state. A pane whose program
  is a shell (`program.shell === true`) aggregates all five agents' lists for the
  cwd, sorted by time, top 15.
- Each list is capped at 15 rows, sorted newest first. After listing, the mod
  arms `watchFolder` on the adapter's session directory/ies; any relevant change
  re-runs the list (stale watches are cancelled when the cwd changes, and the
  watcher gives up after repeated failures). No polling, no `setTimeout`.
- Clicking a row runs the `tab.new` command with `{folder: <pane cwd>, argv:
  adapter.resumeArgv(session)}` — `claude --resume <id>`, `omp --resume=<id>`,
  `goose session --resume --session-id <id>`, `vibe --resume <id>`,
  `kimi --session <id>`. On a shell, **here** instead sends the same command line
  to the focused terminal with `hc(["send", terminal, cmd])` and toasts the result;
  **copy** pipes the id to `wl-copy` (fallback `xclip`) and toasts.
- Palette commands (declared in `mod.json`): `sessions.show` / `sessions.toggle`
  (handled in a `nextCommand()` loop) run `layout.select {stack: "panel-body",
  child: "sessions"}` + `layout.show {id: "panel"}`; `sessions.resume-first`
  resumes the newest row.
- The stack remembers the selected child per space, so each space can keep Files,
  Changes or Sessions showing independently.

## Built from

- `layouts/sessionize.json`: a clone of the shipped `main` layout (0.1.18) via
  `layout.clone`, with one added block `{"id":"sessions","type":"block","content":{"mod":"sessions"}}`
  in the `panel-body` stack beside `files` and `changes`. No shipped file edited.
- `mods/sessions/mod.json`: `{ "place": "none" }` plus the three palette entries
  above.
- `mods/sessions/main.js`: one `View` subclass. gpui-kit `div`/`View`, gpui-base
  `h_flex`/`v_flex`; herdr functions `focused, panes, terminals, spaces, run, exec,
  hc, readTextFile, watchFolder, theme, notify, checking, home, nextCommand`.
- Five adapters behind `{ list(cwd, limit), resumeArgv(s), watchDirs(cwd) }`:
  - **claude**: scans `~/.claude/projects/<slug>/*.jsonl` (slug = every
    non-alphanumeric char of the cwd → `-`) via `exec find -printf '%T@ %p'`,
    sorted by mtime; summary = first `type:"user"` message text from the file
    head, else `last-prompt`/`away_summary` from the tail; message count via one
    batched `grep -c`. Resume `claude --resume <id>`.
  - **omp**: `$PI_CODING_AGENT_DIR/sessions/<group>/` (default `~/.omp/agent`;
    group = cwd minus `$HOME` prefix with `/`→`-`; fallback scans group files'
    `type:"session"` cwd line); title from `type:"title"`, else first user message.
    Resume `omp --resume=<id>`.
  - **goose**: never reads the SQLite db — `exec goose session list --format json
    --working_dir <cwd> --limit N`, filtered to exact `working_dir` client-side
    (the flag is a substring match); summary from `name`/`last_message_snippet`.
    Resume `goose session --resume --session-id <id>`. Watch dir from
    `goose info` ("Sessions DB (sqlite): …").
  - **vibe**: `[session_logging] save_dir`/`session_prefix` parsed from
    `~/.vibe/config.toml` (default `~/.vibe/logs/session`, prefix `session`),
    scans `session_*` dirs' `meta.json` via `readTextFile`, matching
    `environment.working_directory` against the pane cwd **and** `realpath` of
    both (physical vs logical cwd, symlinked folders); summary from `meta.title`
    else first user message in `messages.jsonl` head. Resume `vibe --resume <id>`.
  - **kimi**: `exec kimi session list --cwd <cwd> --json --limit N` (exact
    `workDir` + not archived), with a filesystem fallback through
    `$KIMI_CODE_HOME/workspaces.json` → `sessions/wd_<base>_<sha>/session_*/state.json`.
    Resume `kimi --session <id>`.
- Programs it runs: `find`, `head`, `tail`, `grep`, `test`, `realpath`, `sh`,
  `goose session list` / `goose info`, `kimi session list`, `wl-copy`/`xclip`,
  and `hc send` for resume-here; it reads the agents' stores under `$HOME` (never
  writes them) and opens tabs via the `tab.new` command. No network.

## Watch out

- The `fs/promises` shim inside mods is capability-gated: `readdir`/`exists` on
  `$HOME` agent stores throw "outside every granted read root". Directory
  listing/existence therefore goes through `exec` (`find`/`test`), and small file
  reads through herdr's `readTextFile` (ungated, 1 MiB cap). Do not reintroduce
  `fs.*` for the stores.
- Read only the head and tail (64 KiB each) of session JSONL files — whole-file
  reads stutter the UI on big transcripts. Partial (truncated) lines are skipped
  by the JSONL parser.
- Pane `cwd` is physical (getcwd) while vibe stores a possibly logical path —
  always compare via `realpath` on both sides.
- goose's `--working_dir` is a substring match — filter to exact equality.
- Session paths/slugs break on spaces and Unicode by design (each agent slugs
  them); the mod passes cwd through unchanged and matches what the agent wrote.
- Resume flags and store layouts were verified on one machine in Nov 2026
  (`docs/agent-adapters.md`); the CLIs change often — trust the local `--help`.
  Claude deletes session files after ~30 days by default.
- `notify()` must not be called synchronously during render — list results arrive
  in a `cx.spawn` and end with `cx.notify()`.
- v1 is local-only by design: remote spaces show the "local sessions only" state
  instead of shelling out over ssh.
- Headless QA quirk: focus can flip back to the driving agent's own pane at turn
  boundaries, so live checks should verify `herdr-app status` before screenshotting.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/sessions` passes.
- `layout.switch {"name":"sessionize"}` shows the panel beside Files and Changes;
  the palette's Sessions entries select/show it; the stack remembers the choice
  per space.
- With a pane of each of the five agents focused in a folder that has real
  sessions, the panel lists them newest first with summary, age and message count.
- Clicking a row opens a new tab in the same folder running the right resume argv
  for that agent (verified live for each agent); **here** on a shell sends the
  command to that terminal; **copy** puts the id on the clipboard.
- Edge states render instead of crashing: plain shell (aggregated list), zero
  sessions, spaces/Unicode cwd, unknown program, remote space, huge session file.
- `./install.sh` reinstalls mod + layout from a clean checkout in one command.
- `docs/qa-report.md` records two consecutive clean QA passes.
