# Herdr mod API notes — building a "Sessions" panel in gpui-kit JavaScript

Version-accurate report for the installed Herdr app, extracted **only** from local sources:

- `~/.config/herdr-app/AGENTS.md` (1302 lines, cited as `AGENTS.md:<line>`)
- `~/.config/herdr-app/herdr.d.ts` (530 lines, cited as `herdr.d.ts:<line>`)
- `~/.config/herdr-app/gpui-kit.d.ts` (22384 lines, cited as `gpui-kit.d.ts:<line>`)
- shipped mods `mods/{changes,agents,tabs,files}/main.js` + their `mod.json` (cited as `mods/<name>/main.js:<line>`)
- `~/.config/herdr-app/layouts/main.json` (cited as `layouts/main.json:<line>`)
- `herdr-app commands` (JSON, run live) and `hc --help` / `hc send --help`

Per AGENTS.md:47-49, "the type files here are the truth" — they are rewritten on every app start to match the installed version. Where this report and `REQUIREMENTS.md` disagree, the local files win (one such case is called out in §2: `text()`/`row()`/`column()` do **not** exist).

---

## 1. Mod structure

A mod is a folder `~/.config/herdr-app/mods/<name>/` containing `main.js`, optional `link.js`, `mod.json`, and its own `*.js`/`*.svg` assets (AGENTS.md:913-921). Drop the folder in `mods/`, reference it from a layout, and the window hot-reloads it on save (REQUIREMENTS.md §1; AGENTS.md:936-941).

### 1.1 `mod.json` fields

Schema (AGENTS.md:919): `{ "place": "right" | "left" | "top" | "bottom" | "none", "size": 320 }` — `place` docks one copy into the shown layout the first time Herdr sees the folder; `"none"` means "only where a layout or another mod puts it" (AGENTS.md:936). Additional fields:

- `"title"` — shipped examples: `mods/agents/mod.json` = `{ "place": "none", "title": "Agents" }`, `mods/tabs/mod.json` = `{ "place": "none", "title": "Tabs" }`.
- `"size"` — px dock size (AGENTS.md:919).
- `"focusable": true` — lets `pane.go` move the keyboard onto a shown copy; the copy then gets `"focus"` via `nextCommand()` and should call `this.handle.focus()` and handle keys with `on_key_down`; leave with `run("pane.go", {direction})` (AGENTS.md:923-928; herdr.d.ts:503-508).
- `"overlay"` — describes the overlay `mod.open {name}` opens; width/height override the popup defaults (220×260). Shipped examples:
  - `mods/machine-add/mod.json`: `{ "place": "none", "title": "Add a machine", "overlay": { "kind": "dialog", "width": 560 } }`
  - `mods/picker/mod.json`: `{ "place": "none", "title": "Picker", "overlay": { "kind": "popup", "at": "top", "offset": 40, "width": 640, "height": 0.8 } }` (height `0.8` = a share of the window; `OverlaySpec.width/height`: "px, or up to 1: a share of the window", herdr.d.ts:437-438)
  - AGENTS.md:304 example for a custom terminal menu: `{"place":"none","overlay":{"width":280,"height":100}}`
- `"palette"` — entries added each time the command palette opens (AGENTS.md:929-936). Schema per entry: `{ "title", "command", "args", "words"?, "group"? }`; `command` is an app command with its required arguments in `args`, or this mod's own `<mod>.<command>` (needs a shown copy listening via `nextCommand()`); `group` defaults to `"Mod"`; malformed entries and duplicate command+args pairs are skipped. AGENTS.md:930 example:
  ```json
  "palette": [{ "title": "TUI sessions", "command": "mod.open", "args": { "name": "tui-sessions" }, "words": "agents" }]
  ```
  No shipped `mods/*/mod.json` uses `palette` (grepped all 19 shipped mod.json files) — the AGENTS.md example above is the only schema source.
- `"link_handlers"` — terminal Ctrl/Cmd-click link rules, AGENTS.md:290 and 972-990. Example (AGENTS.md:977):
  ```json
  {"place":"none","link_handlers":[{"kind":"file","pattern":"(?i)\\.png$"}]}
  ```
  Rules use Rust regex search; `kind: "file"` matches decoded `file:` paths, `kind: "url"` the full URI. The mod exports `handleLink(click)` from `link.js`, receives `{link, source}`, returns `"handled"` or `"pass"` (herdr.d.ts:462-485). The layout root's `"link_handlers": ["my-browser", ...]` selects which mods handle links, in order (AGENTS.md:290).

All shipped panel mods use just `"place": "none"` (changes, files) or plus `"title"` (agents, tabs, spaces, …): e.g. `mods/changes/mod.json` is exactly `{ "place": "none" }` — all panel logic lives in `main.js`.

### 1.2 `main.js` shape

`main.js` default-exports a class extending `View` (AGENTS.md:1060). From `gpui-kit.d.ts:557-576`:

```ts
export abstract class View {
  constructor(props?: import("gpui-shell").Props);
  init?(props: import("gpui-shell").Props | undefined, cx: AsyncContext): void;
  update?(props: import("gpui-shell").Props | undefined): void;
  close?(cx: AsyncContext): void | Promise<void>;
  abstract render(cx: Context): Element | Entity | string;
}
```

Rules (AGENTS.md:1060-1103):

- `init(props, cx)` runs once per copy; `render(cx)` describes the UI and runs again after `cx.notify()` and whenever Herdr's live data changes (spaces, agents, terminals, focus, theme, shared state) — don't poll those.
- Module code runs once per source version and is shared by copies; keep instance state and host calls in constructor/init, not module scope (AGENTS.md:1063-1064). (Shipped panels stash cross-copy scan state in `globalThis[Symbol.for(...)]`, e.g. `mods/changes/main.js:6`.)
- **Never keep a `cx` and use it later** — every callback gets its own: `on_click((event, cx) => …)`, `cx.spawn(async (cx) => …)`, `cx.timer.every(ms, (cx) => …)` (AGENTS.md:1066-1067).
- No `setTimeout`/`setInterval` (use `cx.timer`), no top-level `await` (use `cx.spawn` in `init`) (AGENTS.md:1072).
- Optional `async close(cx)` gets one final call when the copy's pane/tab/layout slot/overlay goes, and on app quit; not for a hidden copy or inactive tab. Cleanup budget: at most 250 ms shared across copies on quit, then tasks are cancelled. On quit use `exec(...)` and `run("terminal.kill", {terminal})` — those go out before the event loop stops (AGENTS.md:1075-1088; herdr.d.ts:490-491).
- `checking()` (herdr.d.ts:24-25) is true throughout `herdr-app check` — `init()` runs for real there, so guard side effects: `if (checking()) return;` (AGENTS.md:1018-1021).

Shipped template — `mods/changes/main.js:1-3` and the class skeleton:

```js
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window } from "herdr";

export default class Changes extends View {
  init(_props, cx) {
    this.files = []; this.rows = [];
    this.handle = cx.focus_handle();
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }
  // ...
  render(cx) { /* returns one root element */ }
}
```

(`mods/changes/main.js:88-97`, `304-331`.)

---

## 2. Element API — which module provides what

`gpui-kit.d.ts` declares several modules. The relevant split (verified by reading the `declare module` blocks at `gpui-kit.d.ts:29` (`"gpui-kit"`), `:20677` (`"gpui"`, which is just `export * from "gpui-kit"`), `:20681` (`"gpui-base"`)):

**From `"gpui-kit"`** (module block lines 29-20676; 46 top-level exports, of which the element factories and view base are):

```ts
export abstract class View { … }                       // gpui-kit.d.ts:557
export type Element = NativeElement;                    // :613
export interface NativeElement { … }                    // :615 (the fluent builder, huge)
export function div(): NativeElement;                   // :20319 "An element with no layout of its own."
export function svg(path: string): NativeElement;       // :20329 vector image from the app dir; inherits text color unless set
export function image(path: string): NativeElement;     // :20338 full-color image from the app dir
export interface ItemRange { start: number; end: number; }  // :20386
export function list(id, item_count, get_key, render): NativeElement;        // :20392
export function uniform_list(id, item_count, get_key, render): NativeElement; // :20416
```

`list`/`uniform_list` signatures (`gpui-kit.d.ts:20392-20424`):

```ts
export function list(
  id: string | number, item_count: number,
  get_key: (index: number) => string,
  render: (index: number, cx: Context) => Element,
): NativeElement;
export function uniform_list(
  id: string | number, item_count: number,
  get_key: (index: number) => string,
  render: (range: ItemRange, cx: Context) => Element[],
): NativeElement;
```

**`text()`, `row()`, `column()` DO NOT EXIST.** A repo-wide grep of `gpui-kit.d.ts` for `export (function|const) (text|row|column)(` returns nothing, in any module block. So the `REQUIREMENTS.md` §3 skeleton (`import { View, div, column, row, text } from "gpui-kit"`) is *indicative, not accurate* — settle it from the sources: **strings are elements** (`.child("hello")` is how text is written; `child` accepts `Element | Entity | string | number | boolean`, `gpui-kit.d.ts:635`), **rows are `h_flex()`**, **columns are `v_flex()`**, and those two come from **`"gpui-base"`**:

```ts
// gpui-base block, gpui-kit.d.ts:20745-20747
export function h_flex(): NativeElement;
export function v_flex(): NativeElement;
```

This matches every shipped mod: `mods/changes/main.js:1-2`, `mods/agents/main.js:3-4`, `mods/tabs/main.js:1-2`, `mods/files/main.js:2-3` all import `{ View, div, svg, image }` from `"gpui-kit"` and `{ v_flex, h_flex, … }` from `"gpui-base"`.

**From `"gpui-base"`** (block lines 20681-22098) — also `Scrollbar`, `ScrollHandle`, `VirtualListScrollHandle`, `v_virtual_list`, `h_virtual_list`, `Button`, `Checkbox`, `Switch`, `InputState` + `Input`, `TextareaState` + `Textarea`, `EditorState` + `Editor`, `TextView`, `Tabs`/`Tab`, etc. (full list: `awk 'NR>=20681 && NR<22099 && /^  export (function|class|const|interface|type)/' gpui-kit.d.ts`). Only the scrolling pieces are detailed in §2.3.

Also in `"gpui-kit"`: the `Context`/`AsyncContext` interfaces (`:290`, `:414`) with `notify(target?: Entity)` (:302), `stop_propagation()` (:316), `focus_handle(): FocusHandle` (:365), `spawn(body: (cx: AsyncContext) => unknown, opts?): Task` (:387), `sleep(ms?): Promise<void>` (:390), `readonly timer: Timer` (:393); `Timer` with `after(ms, handler, opts?)` / `every(ms, handler, opts?)` (`gpui-kit.d.ts:20666-20675`); `FocusHandle` with `focus()`, `is_focused()`, `release()` (~:20460); and the global `localStorage` (`declare const localStorage: import("gpui-kit").Storage`, `:22382`; `Storage` at `:20635`) — shared by all views of the same mod+props (AGENTS.md:1284; used by `mods/tabs/main.js:34,87`).

### 2.1 `NativeElement` builder methods (all in `gpui-kit.d.ts:615-20676`; every method returns `Self`, so chains are one expression)

Signatures below are copied from the interface; `Length = number | `${number}px` | `${number}rem` | "auto"`, `DefiniteLength = number | LengthString`, `AbsoluteLength = number | `${number}px` | `${number}rem``, `Color = `#${string}``, `MouseButton = "left" | "right" | "middle" | "back" | "forward"` (`:30-37`). Note `theme()` returns `Record<string, string>` (`herdr.d.ts:346`), which is why shipped mods pass `t.border` straight into `bg()`/`border_color()`.

| Method | Signature | Line |
|---|---|---|
| `child` | `child<Self extends Element>(this: Self, child: Element | Entity | string \| number \| boolean): Self` — "A **string is an element** … `.child("hello")` is how text is written" | :635 |
| `children` | `children<Self extends Element>(this: Self, children: Iterable<Element \| Entity \| string \| number \| boolean>): Self` | :637 |
| `when` | `when<Self extends Element>(this: Self, condition: unknown, branch: (el: Self) => Self): Self` | :729 |
| `id` | `id<Self extends Element>(this: Self, name: string): Self` (required before `on_click` etc.) | :1129 |
| `on_click` | `on_click<Self extends Element>(this: Self, handler: (event: ClickEvent, cx: Context) => void): Self` | :736 |
| `on_mouse_down` | `on_mouse_down<Self extends Element>(this: Self, button: MouseButton, handler: (event: MouseButtonEvent, cx: Context) => void): Self` | :787 |
| `on_key_down` | `on_key_down<Self extends Element>(this: Self, handler: (event: KeyEvent, cx: Context) => void): Self` | :771 |
| `track_focus` | `track_focus<Self extends Element>(this: Self, handle: FocusHandle): Self` | :1067 |
| `hover` | `hover<Self extends Element>(this: Self, declare: (el: NativeElement) => NativeElement \| void): Self` | :1316 |
| `on_size_change` | `on_size_change<Self extends Element>(this: Self, handler: (size: { width: number; height: number }, cx: Context) => void): Self` — reports logical px after first layout and on change; put on the root to learn the panel size (AGENTS.md:1073-1074) | :748 |
| `bg` | `bg<Self extends Element>(this: Self, value: Color): Self` | :1368 |
| `text_color` | `text_color<Self extends Element>(this: Self, value: Color): Self` | :1478 |
| `text_size` | `text_size<Self extends Element>(this: Self, value: AbsoluteLength): Self` | :1480 |
| `font_semibold` | `font_semibold<Self extends Element>(this: Self): Self` | :3083 |
| `border_1` | `border_1<Self extends Element>(this: Self): Self` (1px border) | :1518 |
| `border_b` / `border_t` | `border_b<Self>(this: Self, value: AbsoluteLength): Self` / `border_t…` | :1372 / :1380 |
| `border_color` | `border_color<Self extends Element>(this: Self, value: Color): Self` | :1374 |
| `rounded` | `rounded<Self extends Element>(this: Self, value: AbsoluteLength): Self` | :1456 |
| `p` / `px` / `py` / `pb` | `p<Self>(this: Self, value: DefiniteLength): Self`, `px…`, `py…`, `pb…` | :1440 / :1450 / :1452 / :1442 |
| `w` / `h` | `w<Self>(this: Self, value: Length): Self`, `h<Self>(this: Self, value: Length): Self` | :1484 / :1404 |
| `w_full` / `h_full` / `size_full` | `w_full<Self>(this: Self): Self`, `h_full…`, `size_full…` | :20027 / :5017 / :18791 |
| `flex_1` | `flex_1<Self extends Element>(this: Self): Self` | :2983 |
| `min_w` / `min_h` / `max_h` | `min_w<Self>(this: Self, value: Length): Self`, `min_h…`, `max_h…` | :1426 / :1422 / :1414 |
| `gap` | `gap<Self extends Element>(this: Self, value: DefiniteLength): Self` | :1398 |
| `flex` | `flex<Self extends Element>(this: Self): Self` (display:flex) | :2977 |
| `items_center` / `justify_between` | `items_center<Self>(this: Self): Self`, `justify_between<Self>(this: Self): Self` | :5869 / :5903 |
| `truncate` | `truncate<Self extends Element>(this: Self): Self` | :19737 |
| `cursor_pointer` | `cursor_pointer<Self extends Element>(this: Self): Self` | :2936 |
| `overflow_y_scroll` / `overflow_y_scrollbar` | `overflow_y_scroll<Self>(this: Self): Self`, `overflow_y_scrollbar<Self>(this: Self): Self` (scrollbar variant has `.mode("scrolling"\|"hover"\|"always")`, used at `mods/agents/main.js:455`) | :1135 / :1141 |
| `relative` / `absolute` / `inset_0` | `relative<Self>(this: Self): Self`, `absolute<Self>(this: Self): Self`, `inset_0<Self>(this: Self): Self` | :17393 / :1494 / :5305 |

Also used by shipped mods: `on_scroll_wheel`, `on_mouse_up("left", …)`, `on_hover((on, cx) => …)`, `on_window_mouse_move`/`on_window_mouse_up`, `track_scroll(handle)`, `tooltip(...)`, `spin(ms)`, `size(n)`, `text_right`, `whitespace_nowrap`, `flex_none`, `overflow_hidden`, `font_medium`, `font_bold`, `max_w`, `mx/mr/mt/pl/pr/pt` (all in the same interface; AGENTS.md:1105-1190 gives the summary list).

Real shipped usage — a clickable row from `mods/changes/main.js:313`:

```js
h_flex().id(`change-${f.path}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7).cursor_pointer()
  .when(this.open === f.path, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
  .on_click((_e, cx) => this.pick(f.path, cx))
  .child(div().w(14).text_size(11).text_color(t.ansi2).child(f.status))
  .child(h_flex().flex_1().min_w(0).child(div().text_color(t.dim).truncate().child(parts.join("/") + "/"))
    .child(div().max_w(260).min_w(0).truncate().child(name)))
```

### 2.2 Scrolling lists — `Scrollbar`, `v_virtual_list`, `ScrollHandle` from `"gpui-base"`

```ts
// gpui-kit.d.ts:21298
export const Scrollbar: {
  new: (id: string | number) => NativeElement;        // both axes
  horizontal: (id: string | number) => NativeElement;
  vertical: (id: string | number) => NativeElement;   // pair with a scroll area/list of the same id
};
// gpui-kit.d.ts:21364
export function v_virtual_list(
  id: string | number, item_count: number, item_sizes: number | number[],
  get_key: (index: number) => string,
  render: (range: ItemRange, cx: Context) => Element[],
): NativeElement;
export function h_virtual_list(…same, widths…): NativeElement;   // :21373
// gpui-kit.d.ts:21395-21413
export interface ScrollPosition {
  offset(): Point;            // {x, y} from content start, in the px you write, any zoom
  content_size(): Size;       // includes padding, never smaller than viewport
  viewport_size(): Size;      // area at end when offset().y + viewport_size().height >= content_size().height - 1
}
export interface ScrollHandle extends ScrollPosition {
  scroll_to_item(index: number): void;  // reveal zero-based direct child, minimal movement; runs once after layout
  release(): boolean;
}
export const ScrollHandle: { new: () => ScrollHandle };   // :21413
```

Rules from the docs and AGENTS.md:1105-1140: `v_virtual_list`/`h_virtual_list` need a **definite height from their container** (a `flex_1()` chain with no explicit `h(n)` lays out at zero and draws nothing). The list paints no scrollbar of its own — pair `Scrollbar.vertical(id)` with the same id (doc example at `gpui-kit.d.ts:21341-21346`). Inside the `render(range, cx)` callback, **no event handlers and no state** (`on_click` throws there; use the list's `on_item_click`), and `cx.notify()` is refused. `track_scroll(handle)` works on a plain `overflow_*_scroll()`/`overflow_*_scrollbar()` area and on the virtual-list pair; `list`/`uniform_list` keep their own position, so pair a `Scrollbar` of the same id instead. Event positions and `on_size_change` sizes are window px — divide by `settings().zoom` before mixing with handle values.

Shipped patterns:

```js
// mods/changes/main.js:310-318 — plain scroll area + paired Scrollbar (absolute overlay)
.child(div().flex_1().min_h(44).max_h(this.files.length * 28 + 12).relative().border_b(1).border_color(t.border)
  .child(v_flex().id("changes-list").absolute().inset_0().overflow_y_scroll().p(6).children(this.files.map((f) => { … })))
  .child(Scrollbar.vertical("changes-list").absolute().inset_0()))
//   (comment at :309: "overflow_y_scrollbar() wraps the list, so its flex sizing never reached the panel's layout")

// mods/changes/main.js:322 — virtual list for the diff
.child(v_virtual_list("changes-diff", this.rows.length, rowHeight(size), (i) => String(i),
  (range) => this.rows.slice(range.start, range.end).map((row) => this.diffRow(row, t, size))).size_full())

// mods/agents/main.js:455 — simple scrollbar list as a direct flex child
.child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows))

// mods/tabs/main.js:33,99,147 — ScrollHandle drives a horizontal scroll area
this.scroll = ScrollHandle.new();            // in init()
this.scroll.scroll_to_item(active);          // from render()
… .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3)
       .overflow_x_scrollbar().track_scroll(this.scroll) …)
```

---

## 3. The `herdr` module (all signatures from `herdr.d.ts`)

### 3.1 Live model

```ts
export function spaces(): SpaceInfo[];        // :157 — SpaceInfo: id, index, name, named, folder, machine (null = this computer), branch, active, status, tabs: TabInfo[]  (:131)
export function panes(): PaneInfo[];          // :245
export function terminals(): (Record<string, any> & TerminalSelectionState)[];  // :260 — every core terminal as `hc ls --json` describes it (address, argv, name, template, parent, labels, state, …) + status/report/program + selection
export function agents(): AgentInfo[];        // :203 — terminals whose program reports a status (OSC 7501), in space/tab/pane order
export function focused(): ({ space, tab, pane: string|null, terminal: string|null, shown: string|null, agent: string|null, cwd: string|null } & TerminalSelectionState) | null;  // :282
export function layout(): unknown;            // :289 — the shown layout tree (walk it with a find() helper, see mods/agents/main.js:7-14)
export function layouts(): string[];          // :292
export function machines(): { name: string|null; layout: "loading"|"ready"|"unavailable" }[];  // :154
export function setAgentOrder(addresses: string[]): null;  // :251 — call on render so agent.next/prev/select use your order
export function commands(): { name: string; args: { name: string; required: boolean }[]; about: string }[];  // :296 — same list as `herdr-app commands`
```

`PaneInfo` (`herdr.d.ts:217-243`):

```ts
export interface PaneInfo {
  pane: string;
  terminal: string | null;   // null for a mod pane; then `mod?: string` names it
  mod?: string;
  tab: string;
  title: string;             // terminal's title, or the mod's name
  name: string | null;       // pane.rename
  cwd: string | null;        // live folder
  branch: string | null;
  status: Status | null;     // agent status if reported
  app: string | null;        // the agent's OSC 7501 `app` report, e.g. "claude-code", "pi", "codex"
  program: Program;          // :163-175: { key, name, icon: string|null (path in app home), tint, tile: string|null, color: string|null, shell: boolean, agent: boolean }
  focused: boolean;
  zoomed: boolean;
  movable: boolean;
  scroll?: PaneScroll | null;  // { total, offset, len, from_bottom } for a terminal pane's view; null on alt-screen
}
```

`AgentInfo` (`herdr.d.ts:177-201`): `{ address, pane, space, space_name, tab, tab_index, tab_name, status, app: string|null, program: Program, title, pane_name, seq, pinned, focused }`.
`Status = "working" | "blocked" | "done" | "idle"` (:101).

Caveat: with a layout terminal block focused, `focused().pane` and `.shown` are `null` and `terminal`/`cwd` describe that block, not its source pane; `panes()` still lists only model panes — check `focused()?.pane` before offering pane controls (herdr.d.ts:268-281, AGENTS.md:1200-1205).

### 3.2 Acting: `run`, `exec`, `hc`

```ts
export function run(name: string, args?: Record<string, unknown>): null;  // :99 — the same command list keys.json binds; unknown arg names are errors listing valid names
export interface ExecResult { code: number; stdout: string; stderr: string; }  // :4
export function exec(command: string, args?: string[], options?: { cwd?: string; on?: string | null; timeout?: number }): Promise<ExecResult>;  // :14
//   "Runs a program with the user's real environment (HOME, PATH, auth). 8 MiB output.
//    `timeout`: milliseconds, defaults to 30,000, capped at 600,000 (10 minutes).
//    `on`: on that machine (a space's `machine`) through herdr-core, its home by default.
//    Rejects when it can't start (not installed, no such folder, the machine is unreachable)."
export function hc(args: string[]): Promise<ExecResult>;  // :17 — "Runs `hc` (herdr-core) with the given arguments. Add \"--json\" for machine output."
```

Exact argument names from `herdr-app commands` (run live; `run(name, args)` uses the same names):

| Command | Args (required marked `!`) |
|---|---|
| `tab.new` | `name, space, folder, argv, task, mod, props, focus` — argv = an agent to run, task = its first message; or `mod, props` for a mod-only tab |
| `pane.split` | `direction!` ("right"\|"down"), `pane, argv, mod, props` |
| `pane.focus` | `pane, terminal` |
| `terminal.open` | `argv, folder, place` ("tab" default, "right", "down"), `name` |
| `layout.select` | `stack!, child!` |
| `layout.show` / `layout.hide` / `layout.toggle` | `id!` |
| `layout.switch` | `name` (none = next) |
| `layout.clone` / `mod.clone` | `name!, as` (default `<name>-copy`; clone switches/shows) |
| `mod.open` | `name!` (again = close) |
| `overlay.close` | `id` |
| `space.new` | `name, folder, tab, argv, task, machine, focus` |

**Sending text into a running terminal from a mod:** AGENTS.md:1291 documents `hc send t3 "text"`, and `hc send --help` says: `hc send [OPTIONS] <TERMINAL> <TEXT>` — "Paste text into a terminal and press Enter (waits for a person's unfinished draft)"; `<TERMINAL>` is `t7`, a name, or `machine/t7`; options `--force`, `--if <idle|working>`, `--wait`, `--timeout <s>`. So from a mod:

```js
import { hc, exec } from "herdr";
await hc(["send", pane.terminal, `claude --resume ${sessionId}`]);   // or:
await exec("hc", ["send", pane.terminal, "claude --resume " + sessionId]);
```

No shipped mod calls `hc send` (grepped all of `mods/` — shipped `hc(...)` uses are only `hc machine ls/add --json`, see `mods/spaces/main.js:172,192`, `mods/machine-add/main.js:98,127`, `mods/picker/main.js:64`); the send path is documented in AGENTS.md:1291 and `hc --help` (`send <t> <text>` "paste text and press enter"; also `keys <t> <keys...>`, `read <t>`, `wait <t>`). `hc(args)` is the typed way; `exec("hc", …)` is equivalent. Keys can also type into the focused terminal via `"send:<text>"` in keys.json (AGENTS.md:567-568). Always act on the terminal you derived context from, not "the focused one later" (REQUIREMENTS.md §6).

### 3.3 Files

```ts
export function readTextFile(path: string, options?: { on?: string | null }): Promise<string | null>;  // :29
//   "Reads UTF-8 text (up to 1 MiB), or null if absent. Runs off the UI thread. `on`: from that machine."
export function writeTextFile(path: string, text: string, expected: string | null): Promise<null>;  // :32 — here only; CAS-style (null expected = create); rejects on stale snapshot
export function watchFolder(path: string): FolderWatch;   // :524
export interface FolderWatch extends Promise<string[]> { cancel(): void; }  // :527 — cancel() resolves with [] and releases this call
```

- `readTextFile` **caps at 1 MiB**: files larger than 1 MiB come back `null`, exactly like absent files — the shipped Changes panel reads `null` as "binary, too large, or unreadable" (`mods/changes/main.js:235-236`). So for big session JSONL, don't rely on `readTextFile` for the whole file (see head/tail below).
- `watchFolder(dir)` (here only; poll a remote space's folder — AGENTS.md:1254) resolves with the changed absolute paths the next time anything under `dir` changes. On Linux, git-ignored dirs and git objects are skipped; trees above 4096 non-ignored directories reject (use a timer fallback); at most 64 folders can have pending watches; idle watches may be reclaimed, so reload when starting a watch. A batch containing the root path means "refresh everything". Closing a mod copy cancels its pending calls (herdr.d.ts:510-530). Canonical await-loop (herdr.d.ts:522, AGENTS.md:1265):
  ```js
  cx.spawn(async (cx) => { for (;;) { await watchFolder(dir); this.reload(); cx.notify(); } });
  ```
  Shipped variant with cancel-on-switch (mods/changes/main.js:117-137):
  ```js
  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch { if (context.watch === watch) context.watch = null; }
    });
  }
  ```
- **`import * as fs from "fs/promises"` works inside a mod** — AGENTS.md:1281: "`import * as fs from \"fs/promises\"` (read in home, write under `~/.config/herdr-app`)". So reading files under `$HOME` (e.g. `~/.claude/projects/...`) via `fs.readFile(path, "utf8")` is permitted; writes only under the app home. The typed shim (`gpui-kit.d.ts:22297-22309`) declares exactly:
  ```ts
  declare module "fs/promises" {
    export function readFile(path: string): Promise<Uint8Array>;
    export function readFile(path: string, encoding: "utf8" | { encoding: "utf8" }): Promise<string>;
    export function writeFile(path: string, contents: string | Uint8Array): Promise<void>;
    export function readdir(path: string): Promise<string[]>;
    export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>;
    export function exists(path: string): Promise<boolean>;
    export function unlink(path: string): Promise<void>;
    export function rmdir(path: string): Promise<void>;
    export function mkdir(path: string, options?: { recursive?: boolean }): Promise<void>;
  }
  ```
  **There is no `open()`/`FileHandle` in the typed shim** (grepped: no `FileHandle` anywhere in `gpui-kit.d.ts`), so the version-accurate way to read only the head/tail of a big session file is **not** a `FileHandle.read` at offsets — use `exec` (8 MiB output cap, herdr.d.ts:11-14):
  ```js
  const head = await exec("head", ["-c", "65536", path]);          // first 64 KiB
  const tail = await exec("tail", ["-c", "65536", path]);          // last 64 KiB
  // or list the session dir without reading files:
  const ls = await exec("sh", ["-c", 'for p in "$1"/*.jsonl; do [ -e "$p" ] && stat -c "%Y %n" "$p"; done', "ls", dir]);
  ```
  (`readTextFile` remains the right call for files you know are ≤ 1 MiB, and it can run `on:` another machine; `exec("head"/"tail", …)` can too via `{ on }`.)

### 3.4 State, theme, window, overlays, misc

```ts
export function props(): any;                        // :493 — the props this copy was given in the layout/overlay
export function shared(key: string): unknown;       // :496 — persisted, every mod sees it
export function setShared(key: string, value: unknown): null;  // :499 — setting re-renders all mods
export function nextCommand(): Promise<string>;      // :508 — key commands for this mod ("<mod>:<command>" in keys.json; "focus" when focusable)
export function theme(): Record<string, string>;     // :346 — every color by name: background (terminals'/cards), canvas (behind cards), chrome (sidebars/bars), surface, popover, raised, hover, selected, border, input, foreground, muted, dim, accent, accent_foreground, solid, solid_foreground, selection, working, blocked, done, idle, unknown, ansi0..ansi15 (AGENTS.md:1203-1206: light and dark themes name the same colors)
export function themes(): { name: string; light: boolean; colors: Record<string, string> }[];  // :350
export function settings(): Record<string, unknown>; // :406 — zoom, font, font_size, font_family, ui_font, dark, sounds, … (layout overrides settings)
export function window(): { platform: "linux"|"macos"|"windows"; titlebar: "system"|"none"; buttons: boolean; maximized: boolean; fullscreen: boolean; active: boolean; visible: boolean } | null;  // :309 — null during `herdr-app check`; read as window()?.visible
export function placement(): { edge, align, vertical, hovered, dragging } | null;  // :333 — floating mods only
export function openOverlay(spec: OverlaySpec): string;   // :444 — returns id; mod gets props().overlay
export function closeOverlay(id: string): null;           // :448 — mods close themselves with closeOverlay(props().overlay)
export function notify(n: { title: string; body?: string; level?: "info"|"success"|"warning"|"error"; timeout?: number; icon?: string; action?: { name: string; args?: Record<string, unknown> } }): string;  // :452
export function checking(): boolean;                 // :25
export function home(): string;                      // :20
export function appHome(): string;                   // :22 — ~/.config/herdr-app or $HERDR_APP_HOME
export function knownAgents(options?: { on?: string | null }): Promise<(Program & { run: string[]; installed: boolean })[]>;  // :38
export function pickFolder(options?: { prompt?: string }): Promise<string | null>;   // :42
export function pickFiles(options?: { prompt?: string; multiple?: boolean }): Promise<string[] | null>;  // :49
export function playSound(sound: string): null;      // :53 — "done" | "blocked" | MP3 path
export function setWindowTitle(title: string | null): null;  // :322
export function setBadge(text: string | null): null;         // :328 — macOS Dock badge
```

`OverlaySpec` (herdr.d.ts:411-442): `{ mod?, props?, layout?, kind?: "dialog"|"popup"|"window", modal?, frame?: "none", key?, keep?, width?, height?, at?: "pointer" | {x,y} }`. Windows (`kind:"window"`) stay open until closed, are dragged by any press the mod doesn't stop (`cx.stop_propagation()` on controls' mouse down), `key` remembers the spot, `keep: true` + key reopens on next start; a window can hold a `layout` with terminal blocks — example at AGENTS.md:1226-1232. Esc closes the top dialog/popup. `localStorage` is a global (`gpui-kit.d.ts:22382`), shared by views of the same mod+props and persisted (AGENTS.md:1284; `mods/tabs/main.js:34`).

---

## 4. Focused-pane context (which agent is "current")

Copy the `location()` pattern from `mods/changes/main.js:49-55` (same in `mods/files/main.js:50-56`):

```js
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
```

So the focused pane's `cwd` + `terminal` + `program` are:

```js
const f = focused();
const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
const cwd = pane?.cwd ?? f?.cwd;            // live folder of the focused pane
const terminal = pane?.terminal ?? f?.terminal;   // address to `hc send` into
const program = pane?.program;              // { key, name, icon, tint, tile, color, shell, agent }
const app = pane?.app ?? null;               // agent's own OSC 7501 report, e.g. "claude-code"
```

Mapping a pane to one of the agent CLIs: `pane.program.key` is the built-in program-table key; `pane.app` / `agents()[i].app` is the agent's own report. `~/.config/herdr-app/programs.json` **does not exist on this machine** (verified: `ls programs.json` → No such file), so all entries come from the built-in table of 124 programs (AGENTS.md:897-909). The shipped icon set (`icons/`, 128 files) confirms the expected keys: `claude.svg`, `codex.svg`, `goose.svg`, `kimi.svg`, `omp.svg`, `pi.svg`, `agent.svg`, `cursor.svg`, `copilot.svg`, … — i.e. expected `program.key` values include `"claude"`, `"codex"`, `"goose"`, `"kimi"`, `"omp"`, `"pi"`; `program.agent: true` marks agent programs, `"shell"` is a shell, `"program"` is unlisted, `"agent"` is the generic agent fallback (herdr.d.ts:164-166). `agents()` entries carry `app` examples `"claude-code"`, `"pi"`, `"codex"` (herdr.d.ts:186-187). Practical mapping: `const key = pane?.program?.key ?? agents().find(a => a.address === pane?.terminal)?.app` and match against `["claude","codex","goose","kimi","omp","pi"]` (per-agent resume flags come from each CLI's `--help`, not from Herdr). `programs.json`, if the user later adds one, overrides/extends field-by-field and supports `"match": [...]` for other process/app names (AGENTS.md:911-918).

To act on that pane later: `run("pane.focus", { pane: pane.pane })` or `run("pane.focus", { terminal })` (agents mod uses `run("pane.focus", { pane: a.pane })`, `mods/agents/main.js` row on_click; sub-agents without a pane: `run("terminal.peek", { terminal: k.address })`, `mods/agents/main.js:169`).

---

## 5. Layout mechanics

`layouts/main.json` (183 lines) — the relevant right-hand panel column, lines 135-167:

```json
{
  "id": "panel", "type": "column", "hidden": true,
  "size": { "px": 368 }, "min": 280, "max": 900,
  "children": [
    {
      "id": "panel-body", "type": "stack", "active": "files",
      "children": [
        { "id": "files",   "type": "block", "content": { "mod": "files" } },
        { "id": "changes", "type": "block", "content": { "mod": "changes" } }
      ]
    }
  ]
}
```

(`layouts/main.json:135-167`; it sits beside `"main"` inside `"work-body"`, `:100-169`.) Node types: `block` (content `{ "mod": "<folder>", "props": {…} }`, `{ "terminal": "t7" }`, `{ "tab": "active" }`, `{ "agent": "focused" }`), `row`, `column`, `stack` (`"active": "<child id>"`, optional `"header"`). Any node: `id`, `size: {"px": n} | {"weight": n}`, `min`/`max` px, `hidden`, paint (`background`, `border`, `radius`, `shadow`, `focus`), `padding`, `gap`, `divider`, `resizable`, `movable`, `floating`, `window_drag`; root-only: `titlebar`, `traffic_lights`, `window_blur`, `preview`, `terminal_menu`, `link_handlers`, `toast` (AGENTS.md:228-306). Colors are theme names or `#rrggbb[aa]`.

To add a Sessions panel **without editing shipped files**:

```sh
herdr-app do layout.clone '{"name":"main","as":"my-layout"}'   # duplicates + switches; default name <name>-copy
```

then edit `layouts/my-layout.json` in the app home and add one block to the `panel-body` stack:

```json
{ "id": "sessions", "type": "block", "content": { "mod": "sessions" } }
```

and show it:

```sh
herdr-app do layout.select '{"stack":"panel-body","child":"sessions"}'   # layout.select args: stack!, child!
herdr-app do layout.show panel                                            # layout.show args: id!  (panel column is "hidden": true by default)
# toggle any node: herdr-app do layout.toggle <id>; hide: layout.hide <id>; switch layout: layout.switch {name} (ctrl-shift-l cycles)
```

The `tabs` mod already draws Files/Changes toggle buttons and remembers the open panel per space in shared state `"workspace.panels"` (default `["files","changes"]`, `mods/tabs/main.js:132`), wiring `run("layout.select", { stack: "panel-body", child: want })` + `run("layout.show", { id: "panel" })` / `run("layout.hide", { id: "panel" })` (`mods/tabs/main.js:64-88,134-143`). A palette entry in your mod's `mod.json` (schema §1.1) can run e.g. `{ "title": "Sessions panel", "command": "layout.select", "args": { "stack": "panel-body", "child": "sessions" } }` plus `layout.show` — or a keys.json binding under `"layout:my-layout"` (AGENTS.md:533-590).

---

## 6. Minimal working "hello panel"

Adapted from `mods/changes/main.js` (header :306-308, list :310-318, root :304) and `mods/agents/main.js:455`. Sizes/radii/type match the shipped panel: root `rounded(10)`, `border_1`, `text_size(13)`, header `h(42) px(14) border_b(1)`, rows `h(28) px(8) rounded(7)`.

`mods/sessions/mod.json`:

```json
{ "place": "none" }
```

`mods/sessions/main.js`:

```js
import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { focused, panes, spaces, run, theme } from "herdr";

function location() {                       // mods/changes/main.js:49-54
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, program: pane?.program ?? null, terminal: pane?.terminal ?? f?.terminal ?? null };
}

export default class Sessions extends View {
  sessions = [                              // fake data first (REQUIREMENTS.md step 3)
    { id: "abc123", summary: "Fix login redirect", when: "2h ago", messages: 42 },
    { id: "def456", summary: "Add export button", when: "yesterday", messages: 17 },
  ];

  render(cx) {
    const t = theme(), ctx = location();
    const row = (s) => h_flex().id(`s-${s.id}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
      .cursor_pointer().hover((el) => el.bg(t.hover))
      .on_click(() => run("tab.new", { folder: ctx.cwd, argv: ["claude", "--resume", s.id] }))  // per-agent adapter picks argv
      .child(div().flex_1().min_w(0).truncate().child(s.summary))
      .child(div().text_size(11).text_color(t.dim).child(s.when));
    return v_flex().id("sessions").size_full().min_h(0).rounded(10).overflow_hidden()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Sessions"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted)
          .child(`${this.sessions.length} sessions`))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(ctx.cwd ?? "No folder")))
      .child(v_flex().id("sessions-list").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.sessions.map(row))
        .when(!this.sessions.length, (e) => e.child(div().p(8).text_size(12).text_color(t.dim).child("No sessions"))))
      .child(Scrollbar.vertical("sessions-list").absolute().inset_0().w(0).opacity(0)); // see note below
  }
}
```

(Scrollbar pairing note: `agents` attaches the bar via the scrollbar-mode list alone at `mods/agents/main.js:455`; `changes` overlays `Scrollbar.vertical("changes-list")` on a `relative()` wrapper because "overflow_y_scrollbar() wraps the list, so its flex sizing never reached the panel's layout" — `mods/changes/main.js:309-318`. For a simple `flex_1().min_h(0).overflow_y_scrollbar()` child like `ag-list`, no extra `Scrollbar` child is required; if you add one, keep the wrapper `relative()` and the bar `absolute().inset_0()` as in changes.)

Then:

```sh
herdr-app check ~/.config/herdr-app/mods/sessions
herdr-app do layout.select '{"stack":"panel-body","child":"sessions"}'
herdr-app do layout.show panel
herdr-app shot /tmp/herdr-shot.png     # screenshot the window to inspect spacing/colors (AGENTS.md:67-73)
```

What `herdr-app check <mod folder>` validates (AGENTS.md:58-62, 1007-1021): loads the mod once and checks its **initial description and eager native elements, including virtual lists and motion**; validates link rules (and that `link.js` exports `handleLink` without running it); `init()` runs for real (so guard with `if (checking()) return;`, herdr.d.ts:24-25). It exits nonzero with the exact error. **Limits: it does not lay out the mod and does not run deferred rows, nested renders, or later async states** — so a passing check is necessary, not sufficient; also click through it in the app. It uses empty shared state in memory and leaves `shared.json` untouched (AGENTS.md:96). Save any file in the mod folder to hot-reload every copy live; a broken save keeps the last good version running and the reason lands in a `.error` file next to it / in `herdr-app status` (AGENTS.md:55-57, 936-941).

---

## 7. Constraints checklist

- **No `setTimeout`/`setInterval`, no polling of the live model.** Use `cx.timer.after/every(ms, cx => …)` (`gpui-kit.d.ts:20666-20675`) for data only, at the rate it changes; `watchFolder(dir)` + `cx.spawn` await-loop for files (herdr.d.ts:522-530, AGENTS.md:1265); the reactive model (`spaces()`, `panes()`, `terminals()`, `agents()`, `focused()`, `shared()`) re-renders `render(cx)` on change by itself — don't poll those (AGENTS.md:1060-1072). To pause work while hidden, check `window()?.visible` from a timer and restart in `render` (AGENTS.md:1100-1102). Animate with `.frames([...], ms)`, `.spin(ms)`, `.loop("opacity", {…})`, `.transition(…)` — never `cx.timer.every(90, () => cx.notify())` for a spinner (AGENTS.md:1091-1099).
- **No HTML, CSS, webview, Node APIs, no DOM** — mods describe GPUI elements; Rust draws (AGENTS.md:36-40, 44-49). (`fetch`, `console.log`, `localStorage`, and the `fs/promises` shim of §3.3 are the sanctioned built-ins, AGENTS.md:1283-1284.)
- **Read only head/tail of big session files.** `readTextFile` reads at most 1 MiB and returns `null` for absent *or over-cap/binary* files (herdr.d.ts:27-29; `mods/changes/main.js:235-236`). The typed `fs/promises` shim has no `open()`/`FileHandle` (`gpui-kit.d.ts:22297-22309`), so use `exec("head"|"tail", ["-c", String(n), path])` (8 MiB output cap; herdr.d.ts:11-14) or `exec("sh", ["-c", stat-loop, …])` for timestamps; `fs.readFile`/`readdir` are fine for listing `~/.claude/projects/<slug>/` (read-in-home is allowed, AGENTS.md:1281). Never read a whole multi-MB JSONL transcript on every render (REQUIREMENTS.md §6).
- **Never edit shipped files.** Shipped layouts/mods are read-only and replaced whole on every start; an edited shipped file is moved to `<name>-edited` (numbered if taken) and Herdr's version restored, with a toast (AGENTS.md:213-217). Clone first: `herdr-app do layout.clone {"name":"main","as":"my-layout"}`, `herdr-app do mod.clone {"name":"tabs","as":"my-tabs"}` (AGENTS.md:209-217). `AGENTS.md`, `herdr.d.ts`, `gpui-kit.d.ts`, `frame/` are rewritten by the app — don't edit (AGENTS.md:1288-1290). Clicks live in `layouts/.state/` — don't edit those either (AGENTS.md:226).
- **Invalid files keep the last good version and write `<name>.error`** (`layout.error`, `keys.error`, `settings.error`, `programs.error`; a broken mod save shows in `herdr-app status` and writes a `.error` next to the mod) (AGENTS.md:55-57, 936-941). `shared.json` corruption is kept as `shared.json.corrupt-<time>` (AGENTS.md:95-96).
- **Escape hatch:** `ctrl-alt-shift-escape` always works — sets the shown layout and `keys.json` aside (`*.reset-<time>`) and returns to the default `main` layout; nothing can rebind it (AGENTS.md:63-65).
- **`herdr-app check` semantics and limits:** loads the mod once, checks the initial description and eager native elements (incl. virtual lists and motion), validates link rules, runs `init()` for real (`checking()` is true; `exec`, `hc`, `writeTextFile` still run and warn) — but does **not** lay out the mod or run deferred rows, nested renders, or later async states; exits nonzero with the exact error. Never call a mod done without a passing check *and* a real click-through (AGENTS.md:58-62, 1007-1021). `window()` is `null` during a check — read it as `window()?.visible` (herdr.d.ts:309-320, AGENTS.md:1102).
- **Lifecycle:** a copy starts the first time it shows and stays alive while its block is in the layout, even hidden (timers keep running while hidden — poll gently); saving reloads in place; `async close(cx)` (≤250 ms, on pane/tab/slot/overlay close and quit) for cleanup; on quit prefer `exec(...)` and `run("terminal.kill", …)` (AGENTS.md:936-941, 1075-1088). Don't keep a `cx` past its callback; module top level runs once per source version — keep side effects out of it (AGENTS.md:1063-1067, 938-939).
- **Targeting:** pass every required argument to `run(...)` — you never get a dialog (AGENTS.md:730); unknown argument names are errors that list valid names; target ids (`id`, `pane`, `space`, `terminal`) must be strings (AGENTS.md:593). Act on the pane you derived context from, not the currently focused one (REQUIREMENTS.md §6).
- **Mods are trusted code, not sandboxed:** commands, network (`fetch`), file reads and `exec` are unrestricted — before installing someone else's mod, note whether it reaches the network, runs programs, or reads files outside its folder (AGENTS.md:1283, 490).

---

### Source index

| Source | Path |
|---|---|
| Mod/layout guide | `~/.config/herdr-app/AGENTS.md` (1302 lines) |
| `herdr` module types | `~/.config/herdr-app/herdr.d.ts` (530 lines) |
| Elements + `gpui-base` + `fs/promises` shim | `~/.config/herdr-app/gpui-kit.d.ts` (22384 lines) |
| Style template | `~/.config/herdr-app/mods/changes/main.js` + `mod.json` |
| Other shipped mods | `mods/agents/main.js`, `mods/tabs/main.js`, `mods/files/main.js` (+ `mod.json` of each) |
| Shipped layout | `~/.config/herdr-app/layouts/main.json` |
| Command reference | `herdr-app commands` (JSON); `herdr.d.ts:296 commands()` in-mod |
| Core CLI | `hc --help`, `hc send --help` (esp. `send <t> <text>`) |
| Program table | built-in (124 programs, AGENTS.md:897); `programs.json` absent on this machine; icon keys in `~/.config/herdr-app/icons/` |
