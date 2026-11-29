# herdr-sessionise

A [Herdr](https://github.com/herdrdev/herdr-app) panel mod, `sessions`, that sits
beside the built-in **Files** and **Changes** panels and lists the last sessions of
the agent running in the focused pane — **claude-code, omp, goose, vibe, kimi** —
for that pane's folder, newest first, with one-click resume.

## Install

```sh
git clone https://github.com/AstralJaeger/herdr-sessionise.git
cd herdr-sessionise
./install.sh          # copies mods/sessions, mods/sessionize-tabs + layouts/sessionize.json into ~/.config/herdr-app
herdr-app do layout.switch '{"name":"sessionize"}'
herdr-app check ~/.config/herdr-app/mods/sessions
```

`install.sh` plain-copies (no symlinks — Herdr does not hot-reload symlinked mod
folders). `HERDR_APP_HOME` overrides the app home if yours is elsewhere.
Then switch to the `sessionize` layout (`ctrl-shift-l` cycles layouts) and click
**Sessions** in the tab bar, next to **Files** and **Changes**. The palette has three entries: **Sessions: show panel** (`sessions.show`),
**Sessions: select panel** (`layout.select` on the `panel-body` stack), and
**Sessions: show side panel** (`layout.show panel`).

## Dev loop

```
edit mods/sessions/main.js in this repo
  -> ./install.sh                                  # reinstall into the app home
  -> herdr-app do layout.switch '{"name":"main"}'; herdr-app do layout.switch '{"name":"sessionize"}'
                                                   # layout cycle reloads the mod module
  -> herdr-app check ~/.config/herdr-app/mods/sessions
  -> herdr-app shot /tmp/shot.png                   # screenshot for visual checks
```

Watch `~/.config/herdr-app/` for `.error` files if something looks off. The QA
checklist lives in `docs/install-and-qa.md`; the Phase 1 research reports are
`docs/herdr-api-notes.md`, `docs/agent-adapters.md`, `docs/install-and-qa.md`,
and the test results in `docs/qa-report.md`.

## Using the panel

- Focus a pane running one of the five agents: the panel lists that agent's
  sessions for the pane's folder (max 15), each row showing summary, age,
  message count, and a live dot when the session was touched in the last 2 minutes.
- Focus an idle shell: the panel aggregates all five agents' sessions for that
  folder, each row badged with its agent.
- Click a row to resume it (`claude --resume <id>`, `omp --resume=<id>`,
  `goose session --resume --session-id <id>`, `vibe --resume <id>`, `kimi --session <id>`):
  - the focused pane is an idle shell: the command runs **in that pane** (`hc send`);
  - an agent or any other program runs there: it opens in a **new space** for the
    same folder (`space.new`).
- **copy** puts the session id on the clipboard.
- The panel refreshes itself with `watchFolder` on the agent's session store, and
  follows the focused pane automatically. Each space's panel remembers its own
  selected tab in the layout's `panel-body` stack.

## What it touches (disclosure per the Herdr mod guide)

- **Runs programs**: `exec` for `head`/`tail`/`find`/`test`/`realpath`/`sh`,
  `goose session list`, `kimi session list`, `wl-copy`/`xclip` (clipboard), and
  `hc send` (resume in the focused shell). It opens spaces via `space.new`.
- **Reads files outside its own folder**: the agents' session stores under `$HOME`
  (`~/.claude/projects/…`, `$PI_CODING_AGENT_DIR/sessions/…`,
  `~/.local/share/goose/sessions/…` via the goose CLI only — the SQLite file is
  never read directly, `~/.vibe/logs/session/…`, `$KIMI_CODE_HOME/sessions/…` via
  the kimi CLI). Large JSONL transcripts are read **head/tail only** (64 KiB each).
- It never writes to those stores and never touches the network.
- **Tab bar**: `mods/sessionize-tabs` is a `mod.clone` of the shipped `tabs` mod
  (Herdr 0.1.18), which hard-codes the Files/Changes buttons. The clone adds the
  **Sessions** button and lets the tab bar remember the sessions panel per space.
  Clones don't get Herdr's updates; to refresh it, re-clone `tabs` and re-apply the
  two `sessionize:` edits in its `main.js`.

## Limits (v1)

- Local machine only: on a remote space the panel shows a "local sessions only"
  note.
- Only the five agents above; any other program gets a friendly empty state.
- Session stores, slugs and resume flags were verified on this machine in
  November 2026 (`docs/agent-adapters.md`); the CLIs change often — if a resume
  flag differs, the local `--help` wins.

## Repo layout

```
├── REQUIREMENTS.md          # the original build brief
├── README.md                # this file
├── RECIPE.md                # brief to rebuild the mod from scratch
├── LICENSE                  # MIT (with the exceptions below)
├── THIRD-PARTY-NOTICES.md   # Herdr (Apache-2.0) and Lucide (ISC) files
├── licenses/                # their license texts
├── install.sh               # one-command install into ~/.config/herdr-app
├── layouts/
│   └── sessionize.json      # clone of the shipped "main" layout + a "sessions"
│                            # block in the panel-body stack next to files/changes;
│                            # its tab bar uses mods/sessionize-tabs
├── mods/
│   ├── sessions/
│   │   ├── mod.json         # place: none + palette entries
│   │   ├── sessions.svg     # tab bar icon
│   │   └── main.js          # the panel: context detection, 5 adapters, actions
│   └── sessionize-tabs/     # clone of the shipped tabs mod + a Sessions button
└── docs/
    ├── herdr-api-notes.md   # Phase 1: Herdr mod API report
    ├── agent-adapters.md    # Phase 1: per-agent session store + resume verification
    ├── install-and-qa.md    # Phase 1: dev loop + manual QA checklist
    └── qa-report.md         # Phase 3: QA results
```

## License

MIT, see [`LICENSE`](LICENSE). The copied Herdr tab bar and layout
(`mods/sessionize-tabs/`, `layouts/sessionize.json`) stay under Herdr's Apache
License 2.0, and the Sessions icon is Lucide's (ISC). Details in
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).
