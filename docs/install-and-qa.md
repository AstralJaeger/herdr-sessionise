# Sessions panel mod — install, dev loop, and QA plan

This document describes the development loop and QA plan for the **sessions**
panel mod for the Herdr desktop app. The canonical source lives in this repo;
the running app consumes plain copies from its app home.

- Canonical repo: `$HOME/src/herdr-sessionize`
- App home: `~/.config/herdr-app` (override with `HERDR_APP_HOME`; confirm with `herdr-app status`)
- Everything under `~/.config/herdr-app` is **read-only for shipped files** —
  Herdr rewrites its own files there on every start. We only ever *copy into*
  it (personal mods/layouts), never edit shipped ones.

Sources of truth for everything below: `REQUIREMENTS.md` (this repo) and the
version-accurate `AGENTS.md`, `herdr.d.ts`, `gpui-kit.d.ts` written into the
app home on every app start, plus `herdr-app commands` / `herdr-app --help`.

---

## 1. Repo layout and install

### 1.1 Canonical source in this repo

```
herdr-sessionize/
├── REQUIREMENTS.md            # the build brief
├── docs/
│   └── install-and-qa.md      # this file
├── layouts/
│   └── sessionize.json        # clone of the shipped "main" layout + the sessions block
└── mods/
    └── sessions/
        ├── mod.json           # { "place": "none" } (+ optional "palette" entries)
        └── main.js            # the panel mod (default-exports a View)
```

(As of this writing the repo working tree contains `REQUIREMENTS.md` and
`docs/`; `mods/sessions/` and `layouts/sessionize.json` are the canonical
paths the build produces and that `install.sh` below installs.)

### 1.2 What lives in the app home

| App-home path | Role |
|---|---|
| `~/.config/herdr-app/mods/sessions/` | the installed mod (`mod.json`, `main.js`) |
| `~/.config/herdr-app/layouts/sessionize.json` | the installed layout (clone of `main` + sessions block) |
| `~/.config/herdr-app/layouts/.state/` | click state (sizes, hidden, stack child) per layout — written by Herdr, don't edit |
| `~/.config/herdr-app/mods/<name>.error` | written next to a mod folder whose save broke |
| `~/.config/herdr-app/shared.json` | shared mod state, incl. `"workspace.panels"` |

**Shipped vs. personal files.** AGENTS.md: "Herdr's own layouts and mods are
read-only. They are replaced whole on every start." If you edit a shipped file
anyway, the next start moves it to `<name>-edited`, restores Herdr's version and
shows a toast. **Clones are yours and never updated** — personal layouts/mods
(such as `sessionize` / `sessions`) survive app starts and updates untouched.

**Hot reload and symlinks.** AGENTS.md guarantees: "Saving any file reloads
every copy in place" under `mods/<name>/` (except files the app writes:
`jsconfig.json`, `.d.ts`, hidden files, `node_modules`). It says nothing about
symlinked folders, and per the project brief Herdr does **not** hot-reload
symlinked mod folders. Conclusion: **do not symlink** the repo into the app
home. The dev loop is plain copy + re-run `install.sh` (the freshly copied
files under `mods/sessions/` are saved in place, so the running window reloads
the mod within a second; a broken save keeps the last good version running and
records the reason — see §3).

### 1.3 `install.sh` (copy-paste ready)

Save as `install.sh` at the repo root (or anywhere; set `REPO` if it lives
elsewhere) and run it after every edit in the repo:

```sh
#!/bin/sh
# install.sh — plain-copy the sessions mod + sessionize layout into the
# running Herdr app. NOT a symlink: Herdr hot-reloads files saved in place
# under mods/, but not symlinked mod folders, so the loop is:
#   edit in repo -> ./install.sh -> window follows within a second
set -eu

REPO="${REPO:-$HOME/src/herdr-sessionize}"
APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"

[ -f "$REPO/mods/sessions/mod.json" ]   || { echo "missing $REPO/mods/sessions/mod.json" >&2; exit 1; }
[ -f "$REPO/mods/sessions/main.js" ]    || { echo "missing $REPO/mods/sessions/main.js" >&2; exit 1; }
[ -f "$REPO/layouts/sessionize.json" ]  || { echo "missing $REPO/layouts/sessionize.json" >&2; exit 1; }

# rm -rf the destination first so stale files can't linger; then plain-copy.
rm -rf "$APP_HOME/mods/sessions"
cp -r  "$REPO/mods/sessions" "$APP_HOME/mods/sessions"

rm -f  "$APP_HOME/layouts/sessionize.json"
cp     "$REPO/layouts/sessionize.json" "$APP_HOME/layouts/sessionize.json"

echo "installed:"
echo "  $APP_HOME/mods/sessions/          (mod.json, main.js)"
echo "  $APP_HOME/layouts/sessionize.json"
echo "next (if the layout is not shown yet):"
echo "  herdr-app do layout.switch '{\"name\":\"sessionize\"}'"
```

Run it:

```sh
chmod +x install.sh
./install.sh                 # or: REPO=/path/to/repo ./install.sh
herdr-app status             # layout should become/be "sessionize" after switch; errors: []
```

Layout files apply **live**: editing (or re-copying) `layouts/sessionize.json`
makes the window follow within a second; an invalid file keeps the last good
version and writes the reason to a `.error` file (§3.3).

### 1.4 Uninstall (exact paths)

```sh
herdr-app do layout.switch '{"name":"main"}'          # leave the clone first
rm -rf ~/.config/herdr-app/mods/sessions               # the mod folder
rm -f  ~/.config/herdr-app/mods/sessions.error         # error file, if a broken save left one
rm -f  ~/.config/herdr-app/layouts/sessionize.json     # the layout
rm -f  ~/.config/herdr-app/layouts/.state/sessionize.json   # its click state (optional)
rm -f  ~/.config/herdr-app/layouts/sessionize.error    # if present
herdr-app status                                       # errors: [] again
```

Deleting the files removes the layout; `ctrl-shift-l` cycles back to the
shipped `main` regardless.

---

## 2. Layout dev loop (verified commands)

Command signatures below are from `herdr-app commands` on the installed build
(required args marked `*`):

```
layout.clone  ( name*, as )        duplicate a layout (default <name>-copy), then switch to it
layout.switch ( name )             show layouts/<name>.json, or cycle to the next one
layout.select ( stack*, child* )   show one child of a stack
layout.show   ( id* )              show a hidden layout node
layout.hide   ( id* )              hide a node
layout.toggle ( id* )              hide or show a node
layout.resize ( id*, px | weight )
mod.clone     ( name*, as )
```

CLI arg style (`herdr-app --help`): `herdr-app do <command> --name value ...`,
or one JSON object: `herdr-app do layout.clone '{"name":"main","as":"sessionize"}'`.

### 2.1 Clone the shipped layout (once)

```sh
herdr-app do layout.clone '{"name":"main","as":"sessionize"}'
```

- The clone lands at **`~/.config/herdr-app/layouts/sessionize.json`** and
  `layout.clone` **switches to it immediately** (`ctrl-shift-l` cycles back).
- Click state for it lives in `~/.config/herdr-app/layouts/.state/sessionize.json`
  (written by Herdr; don't edit). The clone records `cloned_from: {name, version}`.
- In this repo's flow the clone is then *overwritten from the repo* by
  `install.sh` (`cp layouts/sessionize.json ~/.config/herdr-app/layouts/sessionize.json`),
  which is how the repo's `layouts/sessionize.json` is installed and reinstalled.
  Layout edits apply live; `herdr-app status` reports `"layout": "sessionize"`.

### 2.2 Add the sessions block to the panel stack

The shipped `layouts/main.json` (read from the app home) places Files/Changes
in a hidden-by-default right column containing a stack — the real structure:

```json
{
  "id": "panel",
  "type": "column",
  "hidden": true,
  "size": { "px": 368 },
  "min": 280,
  "max": 900,
  "children": [
    {
      "id": "panel-body",
      "type": "stack",
      "active": "files",
      "children": [
        { "id": "files",   "type": "block", "content": { "mod": "files" } },
        { "id": "changes", "type": "block", "content": { "mod": "changes" } }
      ]
    }
  ]
}
```

(This `panel` node is a child of the `work-body` row, beside the `main` tab
block.) In the clone — i.e. in this repo's `layouts/sessionize.json` — add one
child to the `panel-body` stack:

```json
{ "id": "sessions", "type": "block", "content": { "mod": "sessions" } }
```

so `panel-body.children` becomes `[files, changes, sessions]`. The mod's
`mod.json` is `{ "place": "none" }` (same as `changes`), so it appears only
where the layout places it. Re-run `./install.sh` to reinstall the edited
layout (edits apply live on save).

### 2.3 Switch layout, select the stack child, show the panel column

```sh
herdr-app do layout.switch '{"name":"sessionize"}'                       # show the clone (clone already switched once)
herdr-app do layout.select '{"stack":"panel-body","child":"sessions"}'    # which stack child is active
herdr-app do layout.show   '{"id":"panel"}'                               # un-hide the right column (hidden: true by default)
# equivalents: layout.toggle '{"id":"panel"}', layout.hide '{"id":"panel"}',
# layout.resize '{"id":"panel","px":420}'
herdr-app shot /tmp/qa-layout.png                                         # screenshot the result
```

Which panels are open is remembered **per space** via shared state
`"workspace.panels"` (set by the welcome screen; the `tabs` mod draws the
toggle buttons in the tab bar) — so the panel-open state is per space, not
global. `herdr-app do ...` prints `{"ok": true}` on success (verified) or
`{"error": "..."}` and exits 1.

---

## 3. QA commands

### 3.1 `herdr-app check <mod folder>` — semantics and limits

```sh
herdr-app check ~/.config/herdr-app/mods/sessions
```

From AGENTS.md ("Changing things safely" + "Check before you finish"):

- Loads the mod **once** and checks its initial description and **eager native
  elements**, including virtual lists and motion; validates link rules; for
  link mods verifies `link.js` exports `handleLink` without running it.
- **`init()` runs for real during a check.** Import `checking` from `"herdr"`
  and guard side effects: `if (checking()) return;` before starting helpers
  or writing files. `checking()` is true throughout a check, false in a live
  window. `exec`, `hc` and `writeTextFile` **still run** during checks and
  warn when called — keep them behind the guard too.
- It uses **empty shared state in memory** and leaves `shared.json` untouched;
  `window()` is null during a check (use `window()?.visible`).
- **It does NOT lay out the mod, and does not run deferred rows, nested
  renders, or later async states.** Never call a mod done without a passing
  check *and* a real try in the app.
- Exits nonzero with the exact error. Run it after every change:
  `./install.sh && herdr-app check ~/.config/herdr-app/mods/sessions`.

### 3.2 `herdr-app shot [file.png]`

Saves the current window frame as a PNG and prints its absolute path (default
`herdr-shot.png` in the current folder). Captures the app, not the desktop, at
the window's physical pixel size, even when covered or minimized; no
screen-recording permission needed. Herdr must be running; before its first
frame or during GPU recovery it reports an error instead of a PNG.
`HERDR_APP_HOME` selects which running window to ask. Use it at every visual
QA step: `herdr-app shot /tmp/qa/01-panel.png`.

### 3.3 `.error` files and `herdr-app status`

- If a saved file is invalid, the app **keeps the last good version** and
  writes why to a `<name>.error` file next to it: for a mod folder that's
  **`~/.config/herdr-app/mods/sessions.error`**, for a layout
  `layouts/sessionize.error`, for top-level files `keys.error`,
  `settings.error`, `programs.error` in the home. Read it with
  `cat ~/.config/herdr-app/mods/sessions.error`.
- A broken mod save also shows in **`herdr-app status`** under `"errors"`
  ("errors from files and mods"). `herdr-app status` prints JSON: zoom, font
  sizes, current `space`, `tab`, `focused_pane`, `layout`, `agent`, `floats`,
  `overlays`, `errors`. Check `errors: []` after every install/save.
- Escape hatch if the window breaks: `ctrl-alt-shift-escape` sets the shown
  layout and `keys.json` aside (`*.reset-<time>`) and returns to the default
  `main` layout.

### 3.4 The rest of the CLI

```sh
herdr-app ls          # spaces -> tabs -> terminals (ids, folder, machine, active,
                      # settled, pane, status, app, sub_agents) in the open window
herdr-app status      # what's on screen + errors (JSON; see 3.3)
herdr-app commands    # every app command, its args (required marked), what it does
herdr-app do <command> [args]   # run a command: --name value..., or one JSON object;
                      # prints what it made ({"space","tab","terminal"} / {"pane","terminal"}
                      # / {"ok":true}) or {"error":"..."} and exits 1
herdr-app shot [file.png]
herdr-app check <mod folder>
herdr-app --skill     # manual for driving the window; hc --skill for herdr-core
```

`hc` (herdr-core) drives the terminals themselves:
`hc run --cwd <dir> [--label k=v] [--keep] -- <cmd>`, `hc ls --json`,
`hc read <t>`, `hc send <t> "text"`, `hc wait <t>`, `hc kill <t>`,
`hc exec --on <machine> <cmd>`.

---

## 4. Manual click-through checklist

Setup (throwaway data only, cleaned up at the end):

```sh
T=$(mktemp -d /tmp/herdr-qa-XXXXXX)          # temp repo
mkdir -p "$T/proj with spaces ünicode"       # also covers the spaces/Unicode case
git -C "$T" init -q 2>/dev/null || true
mkdir -p /tmp/qa                             # screenshots: herdr-app shot /tmp/qa/NN-name.png
```

Per-agent facts (verified on this machine; re-verify with `<agent> --help` when
the CLI updates — the adapters must too):

| Agent | Session store for a cwd | Slug / layout | Resume argv |
|---|---|---|---|
| `claude` | `~/.claude/projects/<slug>/*.jsonl` | cwd with `/`, `.`, `\` → `-`, leading `-` (e.g. `/tmp/x` → `-tmp-x`) | `claude --resume <id>` |
| `omp` | `~/.omp/agent/sessions/<slug>/` | same `-` slug | `omp -r <id-prefix>` (`--resume`) |
| `goose` | `~/.local/share/goose/sessions/sessions.db` (SQLite; list via `goose session list -f json --working-dir <cwd>`) | per working dir inside the db | `goose session --resume --session-id <id>` (or `goose run -r --session-id <id>`) |
| `vibe` | `~/.vibe/logs/session/session_<ts>_<id>/{messages.jsonl,meta.json}` (+ `active` pointer) | per-session dirs | `vibe --resume <id>` |
| `kimi` | `~/.kimi-code/sessions/wd_<slug>_<hash>/session_<uuid>/` + `~/.kimi-code/session_index.jsonl` (maps workDir → sessionDir) | per-cwd dirs | `kimi -S <id>` (`--session <id>`) |

### 4.1 Per agent (claude, omp, goose, vibe, kimi) — repeat for each

1. **Create a throwaway session in the temp folder** with the agent's one-shot
   mode (run with cwd = `$T`), then confirm the session file exists:
   ```sh
   (cd "$T" && claude -p "qa ping")          # omp: omp -p "qa ping"; goose: printf 'qa ping' | goose run;
                                             # vibe: vibe "qa ping"; kimi: one-shot flag per `kimi --help`
   ls ~/.claude/projects/-tmp-*              # (per-agent store from the table)
   ```
2. **Focus a Herdr pane in that folder:**
   ```sh
   herdr-app do tab.new '{"folder":"'"$T"'"}'                  # new tab, default shell, cwd=$T (shown at once)
   herdr-app ls                                                # note the tab id and its terminal (tN) / pane id
   herdr-app do pane.focus '{"terminal":"tN"}'                 # ensure that pane has focus
   # alternative: hc run --cwd "$T" --keep -- bash   (core terminal; to appear in Herdr it
   # needs labels: hc run --keep --label herdr.space=<space-id> --label herdr.tab=<tab-id> -- ...)
   ```
3. **Open the panel:**
   ```sh
   herdr-app do layout.switch '{"name":"sessionize"}'
   herdr-app do layout.select '{"stack":"panel-body","child":"sessions"}'
   herdr-app do layout.show   '{"id":"panel"}'
   herdr-app shot /tmp/qa/10-<agent>-panel.png
   ```
4. **Verify the list** (screenshot `/tmp/qa/11-<agent>-list.png`): real sessions
   for `$T`, **newest first**, each row showing summary + age + message count;
   the live session (the one the focused pane's terminal is running, if any)
   is marked. Cross-check ordering against the agent's own listing
   (`ls -t ~/.claude/projects/-tmp-*/*.jsonl`, `goose session list -w "$T"`,
   `kimi session list`, …).
5. **Click a row** → a **new tab opens in the same folder** with the right argv.
   Verify:
   ```sh
   herdr-app ls        # new tab exists; its terminal argv == e.g. ["claude","--resume","<id>"]; folder == $T
   herdr-app shot /tmp/qa/12-<agent>-resumed.png
   ```
6. **Secondary actions:** copy session id (clipboard contains the bare id);
   resume-here on an idle shell — with a plain shell focused, the panel types
   `<agent> --resume <id>` into that terminal via `exec("hc",["send",terminal,…])`;
   verify from the shell: `hc read tN | tail` shows the command line.

### 4.2 Edge cases

1. **Focused pane is a plain shell** (`program` = `shell`, no agent status):
   panel still lists the folder's sessions (all known agents) or shows its
   designed fallback; no crash, `herdr-app status` errors stay `[]`. Shot.
2. **Folder with zero sessions:** open the panel with a pane focused in an
   empty temp dir → designed empty state ("no sessions yet"), no error. Shot.
3. **cwd with spaces and Unicode:** use `"$T/proj with spaces ünicode"` as the
   pane folder; the slug mapping must handle spaces/Unicode exactly like the
   agent CLI does (compare the agent's own project dir name). Shot.
4. **Unknown program in the focused pane** (e.g. `htop`): panel shows the
   designed "unknown program" state or all-agent listing; no exception in
   `herdr-app status`. Shot.
5. **Very large session file** (create one: `for i in $(seq 1 20000); do echo '{"type":"user","message":"…"}'; done > <a .jsonl>`):
   the mod must read only head/tail (first user message / summary entries,
   last timestamp + count), never the whole file — rendering must not stutter;
   the window never blocks: all slow work goes through `cx.spawn`/`exec`/
   `fetch`, render stays synchronous and cheap, no `setTimeout` (use `cx.timer`,
   or `.frames()`/`.loop()` for animation). Shot + eyeball responsiveness.
6. **Remote space** (`spaces()[i].machine` non-null): session files live on
   the other machine; `watchFolder` is local-only, so v1 shows the designed
   "local sessions only" state for remote spaces (or poll via `exec` with
   `{ on: machine }` / `hc exec --on <machine>`). Verify the state shows, no
   error. Shot.
7. **Panel open state remembered per space:** with the panel open in space A,
   switch to space B (`herdr-app do space.select …`) → panel state follows
   shared `"workspace.panels"` per space; switch back → still open. Shot both.
8. **Hidden copy stays alive:** hide the panel (`layout.hide '{"id":"panel"}'`)
   — the mod copy stays alive while its block is in the layout (timers keep
   running while hidden, so poll gently); show again → state as it was.
9. **`herdr-app check` + `.error` hygiene:** after the run,
   `herdr-app check ~/.config/herdr-app/mods/sessions` exits 0; no
   `mods/sessions.error`; `herdr-app status` shows `"errors": []`.

### 4.3 Cleanup (required)

```sh
herdr-app do tab.close '{"id":"<qa-tab-id>","confirmed":true}'   # each throwaway tab/space
rm -rf /tmp/herdr-qa-* /tmp/qa
# throwaway agent sessions created in step 4.1 stay in the agents' own stores;
# remove them with each CLI's own remove command if desired
# (claude: claude rm <id>; goose: goose session remove <id>; kimi: kimi session …)
```

---

## 5. Sharing-assets checklist

For publishing the mod/layout (per REQUIREMENTS.md step 7 and AGENTS.md
"Layouts and mods other people made"; listings appear at
[herdr.dev/mods](https://herdr.dev/mods) / `herdr.dev/layouts` within the hour):

- [ ] Public GitHub repo containing the shareable folder laid out like an app
      home — for this project: `mods/sessions/` (`mod.json` + `main.js`),
      `layouts/sessionize.json`, plus the docs at the root. (One folder per
      item if there are several; AGENTS.md: "put that folder in a public GitHub
      repo (one folder each if there are several)".)
- [ ] `README.md` at the repo root: what it is, how to install (the
      `install.sh` from §1.3), how to open the panel (the three
      `herdr-app do layout.*` commands from §2.3).
- [ ] `RECIPE.md` — the brief another agent builds it from, written from the
      real files, with exactly these 6 sections in order:
      1. `# Name` — one paragraph of what the person sees, plus `![Name](preview.png)`
      2. **What you see** — regions top-to-bottom/left-to-right, sizes, colors,
         type, what each shows
      3. **How it behaves** — every agent status and how it looks; what clicks,
         keys, hovers do; what moves
      4. **Built from** — the layout node tree and blocks, each mod and its
         `props`, shipped mods used, `herdr` functions and commands called,
         programs it runs, its art
      5. **Watch out** — what tripped the build up, limits, controls that do
         nothing yet, setup assumptions
      6. **Done when** — checks that prove a build works (`herdr-app check`
         passing + the click-through from §4)
      Exact over vague (`#ab7748`, 29px, `agent.focus`); nothing the build
      doesn't do; code only in Built from / Watch out.
- [ ] `preview.png` — a real screenshot of the panel in the window, taken with
      `herdr-app shot preview.png` (panel open, a folder with sessions focused).
- [ ] GitHub repo **topic `herdr-mod`** (and `herdr-layout` for the layout) —
      this is what makes it show up on herdr.dev.
- [ ] If the mod runs programs / reads files outside its own folder / touches
      the network, say so plainly in the README — AGENTS.md requires telling the
      person before installing someone else's mod.
- [ ] Sanity: recipients install by copying `mods/sessions/` → `mods/` and
      `layouts/sessionize.json` → `layouts/` (never overwriting an existing
      name — rename on clash), then `herdr-app check` each mod and
      `herdr-app do layout.switch '{"name":"sessionize"}'`.
