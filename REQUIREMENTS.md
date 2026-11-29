# Herdr-Sessionize

"Sessions" Panel: Concrete Build Plan

Goal: a third panel beside **Files** and **Changes** in the Herdr desktop app that lists the last sessions of the agent currently in focus, and lets you resume one.

---

## 1. The right term

The right term is a **mod**. In Herdr's desktop app (`herdr-app`), every panel you see, including Files and Changes, is a *mod*: a small JavaScript program in a folder under the app home, placed into the window by a *layout* JSON. There is no separate extension/plugin system, no store, no manifest to register: you drop a folder into `mods/`, reference it from a layout, and the window hot-reloads it.

Two programs are involved:

- **`herdr-app`**, the window: spaces, tabs, layouts, panels (this is where your mod lives).
- **herdr-core (`hc`)**, which runs every terminal and agent and keeps them alive.

## 2. How the built-in Files/Changes panels work

The shipped `main` layout puts them in a hidden-by-default right column containing a stack:

```json
{
  "id": "panel",
  "type": "column",
  "hidden": true,
  "size": { "px": 368 },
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

- The `tabs` mod draws the toggle buttons in the tab bar; which panels are open is remembered per space via shared state `"workspace.panels"`.
- `changes/mod.json` is just `{ "place": "none" }`. All the panel logic is in `main.js`.

So your panel is: one new block (`sessions`) added to the `panel-body` stack of a cloned layout, drawn by one new mod (`mods/sessions/`).

## 3. Requirements

**Environment**

- Herdr desktop app installed (with its `herdr-app` CLI on PATH) and herdr-core (`hc`).
- The app home: on Linux `~/.config/herdr-app/` (run `herdr-app status` to confirm). Key files written there on every start:
  - `AGENTS.md`: the full, version-accurate layout and mod guide (the single most important doc).
  - `herdr.d.ts` and `gpui-kit.d.ts`: the complete mod API for *your installed version*. These are the truth, not web tutorials.
- No build tooling needed: mods are plain JavaScript files, hot-reloaded on save.

**Mod runtime constraints (from the official guide)**

- Mods are JavaScript using **gpui-kit**: you describe GPUI elements (`div()`, flex, children, `.on_click`); Rust draws. No DOM.
- You **cannot** use HTML, CSS, a web view, Node APIs, or `setTimeout`.
- You **can**: run programs (`exec`), fetch URLs, read/watch files (`watchFolder(path)` returns an awaitable promise with `cancel()`), run any app command (`run(...)`), keep state per mod or shared (`shared(...)`), open overlays, and read the live model: `spaces()`, `panes()`, `terminals()`, `agents()`, `focused()`, `props()`.
- Mods are trusted code, not sandboxed: they can read files and run programs. Fine for your own panel, worth knowing if you later install someone else's.

**Per-agent knowledge**

- Herdr itself does **not** keep a list of past agent conversations. Session history belongs to each agent CLI, and "resume" is each CLI's own flag. Your mod must read one of the sources below.

## 4. Key design decision: where session data comes from

| Option                                             | What it is                                                                                                                                                                                     | Pros                                                                                                                      | Cons                                                                                                                                                                 |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Agent CLI session files** (recommended start) | Claude Code writes every session as a JSONL transcript under `~/.claude/projects/<cwd-slug>/`; Codex under `~/.codex/sessions/YYYY/MM/DD/`. The mod lists these for the focused pane's folder. | Works retroactively, no extra tooling, per-session summary text and timestamps are in the files                           | Needs one small adapter per agent CLI; file layouts are undocumented and can change                                                                                  |
| **B. `hc` labels via agent hooks**                 | A SessionStart hook (like the community `hc-agent-resume` / `herdr-agent-resume` tools) records each session id on its `hc` terminal as a label; `terminals()` exposes labels live.            | Agent-agnostic terminal-to-session mapping; marks which session is the *live* one in each pane; doubles as reboot-restore | Only sees sessions started after installing the hook; requires the agent's hook mechanism                                                                            |
| **C. Herdr native restore**                        | Official integrations report a session reference (OSC 7501/7577) so the app/core can resume after restart.                                                                                     | Built-in                                                                                                                  | There is no public "list past sessions" API in the app yet; carrying a resume reference in OSC 7501 is still an open feature request (herdr-core issues #13 and #15) |

Recommended: **A for the list, B to mark the current/live session**. For the "current agent", use the focused pane: `focused()` / `panes()` give you the pane, its terminal, its `cwd`, and the running program (claude, codex, pi, cursor agent CLI, ...). Sessions are then the transcripts stored for that `cwd` by that program.

## 5. Step-by-step guide

### Step 0: Read the local, version-accurate docs (30 min)

Read, in this order, in the app home:

1. `AGENTS.md` (the whole thing; especially "Layouts", "The model", and the mod code section).
2. `herdr.d.ts`: exact signatures of `exec`, `run`, `shared`, `watchFolder`, `focused`, `panes`, `terminals`, file-reading helpers.
3. `gpui-kit.d.ts`: element API.
4. At least one shipped mod as a working example, e.g. `mods/changes/main.js` and `mods/agents/main.js` in the repo (they ship read-only inside the app).

### Step 1: Clone the layout (do not edit shipped files)

Shipped layouts and mods are read-only and replaced on every app start. Clone instead:

```sh
herdr-app do layout.clone '{"name":"main","as":"my-layout"}'
```

Then edit `layouts/my-layout.json` in the app home and add your block to the `panel-body` stack:

```json
{ "id": "sessions", "type": "block", "content": { "mod": "sessions" } }
```

The layout switches to the clone immediately; `ctrl-shift-l` cycles back.

### Step 2: Scaffold the mod

Create `mods/sessions/` in the app home:

```
mods/sessions/
  mod.json    -> { "place": "none" }
  main.js     -> the panel (below)
```

`"place": "none"` means it is not an overlay; it only appears where a layout places it. Save reloads it live; if it is invalid, the app keeps the last good version and writes the reason to a `.error` file next to it.

### Step 3: First render with fake data

Prove the pipeline before touching real session files. Skeleton (verify every signature against your local `herdr.d.ts`; names below are indicative):

```js
import { View, div, column, row, text } from "gpui-kit";
import { props, focused, panes, run, shared, watchFolder } from "herdr";

export default class Sessions extends View {
  // Fake data first; swap in a real adapter once this renders.
  sessions = [
    { id: "abc123", summary: "Fix login redirect", when: "2h ago", messages: 42 },
    { id: "def456", summary: "Add export button", when: "yesterday", messages: 17 },
  ];

  currentContext() {
    // The focused pane decides "the current agent".
    const f = focused();
    const pane = (panes() || []).find(p => p.focused) || f;
    return { cwd: pane?.cwd, program: pane?.program, terminal: pane?.terminal };
  }

  sessionRow(s) {
    return row().id(s.id)
      .child(text(s.summary).weight(500))
      .child(text(s.when).opacity(0.6))
      .on_click(() => {
        // v1 action: resume in a new tab in the same folder.
        run("tab.new", {
          folder: this.currentContext().cwd,
          argv: ["claude", "--resume", s.id], // per-agent adapter picks this
        });
      });
  }

  render() {
    const ctx = this.currentContext();
    if (!ctx?.cwd) return div().child(text("No terminal focused"));
    return column().id("sessions")
      .child(text(`Sessions in ${ctx.cwd}`).opacity(0.7))
      .children(this.sessions.map(s => this.sessionRow(s)));
  }
}
```

Check it:

```sh
herdr-app check ~/.config/herdr-app/mods/sessions
herdr-app do layout.select '{"stack":"panel-body","child":"sessions"}'
herdr-app do layout.show panel   # the right column is hidden by default
```

Iterate: save, watch the window follow within a second, check `.error` files, and screenshot the window with `herdr-app shot` to inspect spacing and colors.

### Step 4: Real data adapter (Claude Code first)

1. Map the focused pane's `cwd` to Claude's project folder: `~/.claude/projects/` + the path with `/` (and `\`, `.`) replaced by `-` (verify on your machine).
2. `watchFolder` that directory so new/updated sessions appear live; cancel the watch when the shown folder changes.
3. For each `*.jsonl`, read only the head (first user message or `summary` entries) and tail (last timestamp, message count), not the whole file.
4. Sort by last-modified, take the last 10-15, and render: summary line, age, message count. Mark the session that a live label (Option B) or the pane's own terminal is currently running.

Add adapters for other agents the same way (Codex: `~/.codex/sessions/...`, resume via `codex resume <id>`; check each CLI's `--help` for the resume flag).

### Step 5: Actions

- **Click a session**: `run("tab.new", {folder: cwd, argv: [agent, "--resume", id]})`, or, if the focused pane is an idle shell, `exec("hc", ["send", terminal, ...])` to type the resume command into it (the dev.to walkthrough confirms `exec` + `hc` works from mods; check argument syntax in `herdr.d.ts`).
- **Secondary**: copy session id, open the transcript file, resume in a split (`pane.split` with `argv`).
- Optional v2: a SessionStart hook that labels each terminal with its session id (copy the approach from `hc-agent-resume`), so the panel can badge the live session and survive reboots.

### Step 6: Make it feel built-in

- Add palette entries in your `mod.json` (`palette` list) so "Sessions panel" is toggleable from the command palette, or bind a key in `keys.json` under the `layout:my-layout` section, e.g. `{"command": "layout.select", "args": {"stack": "panel-body", "child": "sessions"}}` plus `layout.show panel`.
- For a real Files/Changes-style toggle button in the tab bar, clone the `tabs` mod (`herdr-app do mod.clone '{"name":"tabs","as":"my-tabs"}'`), add a Sessions button that writes to `shared("workspace.panels")` the same way Files/Changes do, and point your layout at `my-tabs`. Do this last; it is the most fragile part against updates.
- Match the look of shipped panels: read their sizes, radii and type from `changes/main.js` and reuse theme color names (`border`, `surface`, `accent`) rather than hex.

### Step 7: Verify and share (optional)

- `herdr-app check` must pass, plus a real click-through in the app (the check does not run deferred rows or later async states).
- If you want to publish: package the folder as `sessions/mods/sessions/` plus `README.md`, `RECIPE.md` (the build brief) and `preview.png` in a public GitHub repo with topic `herdr-mod`; it then shows up on herdr.dev/mods.

## 6. Pitfalls

- **Never edit shipped layouts/mods in place**: your changes are moved aside on the next start. Always clone.
- **No polling**: there is no `setTimeout`. Use `watchFolder` for files and Herdr's reactive model (`panes()`, `terminals()`) for live state; re-render happens when the model changes.
- **Parse only the edges of big JSONL transcripts**: reading entire session files on every render will visibly stutter.
- **Windows/remote quirks**: forward slashes, spaces and Unicode in `cwd` slugs; on remote spaces, session files live on the other machine, so v1 should limit itself to the local machine (`spaces()[i].machine`), or shell out via `hc --on <machine>`.
- **Wrong terminal**: always act on the pane you derived the context from (`focused()`/`props().pane`), not "the focused one later".
- **If the window breaks**: `ctrl-alt-shift-escape` is the escape hatch; it sets the shown layout and `keys.json` aside and returns the default `main` layout.
- **The API moves fast**: the repo lands commits daily (Nov 2026). Trust your local `AGENTS.md` and `herdr.d.ts` over any blog post, including the details in this plan.

## 7. Suggested milestones

1. **M1 (an evening)**: clone layout, scaffold mod, fake list renders in the panel stack, check passes.
2. **M2**: real Claude Code adapter for the focused pane's folder, live updates via `watchFolder`.
3. **M3**: resume action works end-to-end for Claude; add Codex adapter.
4. **M4**: palette entry / keybinding, live-session badge via labels, optional tabs-bar button; RECIPE.md if sharing.

## 8. Links

- herdrdev org: [https://github.com/herdrdev](https://github.com/herdrdev) (app, core, layout examples)
- herdr-app: [https://github.com/herdrdev/herdr-app](https://github.com/herdrdev/herdr-app)
- The full mod/layout guide (also written into your app home on every start): [https://github.com/herdrdev/herdr-app/blob/master/defaults/AGENTS.md](https://github.com/herdrdev/herdr-app/blob/master/defaults/AGENTS.md)
- Mod docs and `watchFolder`: [https://github.com/herdrdev/herdr-app/blob/master/docs/mods.md](https://github.com/herdrdev/herdr-app/blob/master/docs/mods.md)
- App command reference (`layout.select`, `tab.new`, `pane.split`, ...): [https://github.com/herdrdev/herdr-app/blob/master/docs/commands.md](https://github.com/herdrdev/herdr-app/blob/master/docs/commands.md)
- Shipped mod sources (files, changes, agents, tabs): [https://github.com/herdrdev/herdr-app/tree/master/defaults/mods](https://github.com/herdrdev/herdr-app/tree/master/defaults/mods)
- Label conventions (`herdr.seen`, `herdr.pinned`): [https://github.com/herdrdev/herdr-app/blob/master/docs/labels.md](https://github.com/herdrdev/herdr-app/blob/master/docs/labels.md)
- gpui-kit background: [https://gpui-kit.com](https://gpui-kit.com)
- Community session-restore tools (Option B patterns): [https://github.com/roldan/hc-agent-resume](https://github.com/roldan/hc-agent-resume) and the discussion in [https://github.com/herdrdev/herdr-core/issues/13](https://github.com/herdrdev/herdr-core/issues/13)
- A full walkthrough of building a similar panel mod: [https://dev.to/gde/herdr-in-practice-build-your-own-herdr-mod-create-a-pending-review-queue-with-labels-to-5b83](https://dev.to/gde/herdr-in-practice-build-your-own-herdr-mod-create-a-pending-review-queue-with-labels-to-5b83)
- herdr.dev (layouts and mods others share): [https://herdr.dev](https://herdr.dev)
