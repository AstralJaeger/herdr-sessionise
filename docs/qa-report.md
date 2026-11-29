Result: PASS (0 issues)

# Phase 3 QA report, pass 6: sessions panel mod (herdr-sessionize)

**Result: PASS (0 issues).** This is an independent confirmation pass on the code that pass 5
tested (HEAD `2498b64`; the mod code is unchanged since `068c172`). Every checklist item passes
again. I also ran five probes that pass 5 did not:

- switching focus between an agent pane and a shell pane in the same folder, over and over,
  while sessions were being written;
- two spaces showing the panel for different folders;
- a folder opened through a symlink;
- a session written while the panel was hidden;
- resumes in a folder whose name has a single quote, plus a session id full of shell
  metacharacters.

No mod defect was found. With pass 5, this makes two clean passes in a row, so the project is
done.

Date: 2026-11-29 (UTC+1), 12:50–13:10. HEAD `2498b64`, installed mod `main.js` dated 12:16:59.

- QA ran against the **installed** mod in the live Herdr app, without reinstalling.
- The only repo output is this file. Nothing else in the repo was modified, nothing was
  committed, `install.sh` was not run, and nothing under `~/.config/herdr-app` was edited.

Screenshots are in
`<scratchpad>/qa6/`:

- `NN-*.png` are full 2560x1396 shots, and `h-NN-*.png` are 1000x700 crops of the right side.
- `stack-*.png` are vertical stacks of the panel area, one labelled strip per shot.
- `shots.log` logs each shot's time, focused pane and `errors`, and each fixture write's
  time. `count-*.txt` hold the raw sampler output. `created.txt` lists every fixture.

## (a) Environment summary

- **App:** `herdr-app 0.1.18`, with herdr-core via `~/.local/bin/hc`. Layout `sessionize`,
  window 2560x1396.
- **Install parity:**
  - `diff -r` of `mods/sessions` and `mods/sessionize-tabs` against `~/.config/herdr-app/mods/`
    shows only the app-written `gpui-kit.d.ts` / `jsconfig.json`.
  - `layouts/sessionize.json` is identical to the installed copy.
  - There were no `.error` files at the start or the end.
- **Static check:** `herdr-app check` passed for both mods (exit 0), at the start and the end.
  `herdr-app status` showed `errors: []` on every shot.
- **Spaces and terminals at the start:** `hora` (`t2`), `hora` (`t6`) and `herdr-sessionize`
  (`t7`, the parent claude-code). I never typed into them.
- **Test setup:**
  - A space `qa6-x` (`space.new`, folder X) with one tab per fresh `mktemp` folder:
    - X, a brand-new folder;
    - SW, split into two panes: a shell and an interactive `vibe`;
    - LINK, opened at `/tmp/herdr-qa6-link-…`, a symlink to `/tmp/herdr-qa6-real-…`;
    - QT, `/tmp/herdr-qa6-it's-…`, whose name has a single quote;
    - G (`/tmp/qa-goose`) and K (`/tmp/qa-kimi`) for the real goose and kimi data;
    - BIG, an empty folder for the large-file test;
    - U, running `top`;
    - E, `…/proj with spaces ünicode`.
  - A second space `qa6-y` (folder Y, also brand-new).
  - Helper scripts, adapted from pass 5 into `qa6/`:
    - `shot.sh` re-selects the space, tab and pane until `focused_pane` matches, then shoots.
    - `snap.sh` shoots without touching focus.
    - `count.sh` samples `ps` about every 50 ms and counts distinct `goose session list` /
      `kimi session list` PIDs.
    - `ws.sh` waits 8 s quietly, writes one fixture, then snaps at +5 s and +12 s with no
      other action.
    - `mkclaude.sh`, `mkomp.sh` and `mkvibe.sh` write synthetic fixtures. A claude fixture is
      a `.jsonl` file. An omp fixture is a `session` + `message` `.jsonl` file. A vibe
      fixture is `unified/<uuid>/{meta.json, journal/0000000000000001.jsonl}`, in the
      `vibe -p` shape `"params":{"injected":false,"message":[{"text":…`.
  - `herdr-app do sessions.resume-first` stood in for a row click.
  - The `sessions` mod has `place: none`. So until the panel had been shown once,
    `sessions.resume-first` / `sessions.show` answered "unknown command". I showed the panel
    with `layout.select {stack: panel-body, child: sessions}` + `layout.show {id: panel}`.

## (b) PASSED, with evidence

1. **Shell mode, first session in a brand-new folder** (`stack-04`).
   - X showed `Sessions 0 | all agents / No sessions in this folder yet.`
   - I wrote the first claude session at 12:52:00.955. `~/.claude/projects/-tmp-herdr-qa6-x-…`
     did not exist before.
   - At **+5 s, with no other action**, the panel showed
     `Sessions 1 / qa6 X first session — just now — 2 msgs [claude]`. +12 s was the same.
   - The sampler saw exactly 1 goose and 1 kimi listing, both at 12:52:00, and none afterwards
     (`count-X-first.txt`).
   - Y (another brand-new folder, in the second space) also showed its first session (vibe)
     at +5 s (`stack-09`).
2. **Shell mode, later sessions.**
   - **Y:** a claude write after the vibe one showed `Sessions 2` with the claude row on top at
     +5 s (`stack-09`).
   - **LINK:** after the earlier rows, vibe and omp writes each showed at +5 s, giving
     `Sessions 3`, 4 and then 5 (`stack-28`).
   - **QT:** a claude write showed at +5 s (`stack-32`).
   - **E:** a claude write showed at +5 s (`stack-76`).
3. **vibe agent mode.** An interactive `vibe` (`vibe-rs`, status idle) ran in SW's right pane.
   - Two quiet writes, 12 s apart, each showed at **+1 s** with a live dot. Each row was the
     newest, giving `Sessions 9` and then 10. The +2 s shots were identical (`stack-73`).
   - **Not masked by the 60 s timer redraw.** In shell mode, the goose/kimi listing ran in the
     same second as the write (`count-X-first.txt`), so the watch-driven render ran at once. In
     vibe mode, the row appeared at +1 s twice in a row.
   - Writes in the switch probe (item 9) also showed up live in vibe mode, with no other
     action (`stack-14`).
4. **claude agent mode.** A real `claude` waited at its trust dialog in LINK.
   - Before the writes, the panel showed `No claude sessions in this folder yet.`
   - The first write showed a live-dot row at +5 s, and the second showed `Sessions 2` at +5 s.
     The +12 s shots were identical (`stack-25`).
5. **Ages advance on a quiet panel** (`stack-55`). X was left alone with a `snap` every 30 s.
   - The newest row went from `just now` (13:02:40) to `1m ago` (13:03:10) and then
     `2m ago` (13:04:11).
   - The 10m/11m rows ticked as well.
6. **No relist loop.** Each run used `count.sh` at about 50 ms:

   | Panel state | Time | goose | kimi |
   | --- | --- | --- | --- |
   | Empty idle-shell temp folder (BIG) | 22 s | 0 | 0 |
   | X, 5 rows, across two 60 s timer ticks | 125 s | 0 | 0 |
   | SW shell pane right after the switch probe | 20 s | 0 | 0 |
   | SW vibe pane right after the switch probe | 20 s | 0 | 0 |
   | G, real goose data | 20 s | 0 | 0 |
   | K, real kimi data | 20 s | 0 | 0 |
   | Panel hidden, with one write in the window (item 11) | 20 s | 1 | 1 |

   In the hidden-panel run, the one listing of each kind ran at the moment the panel was shown
   again, not while it was hidden.
7. **Agent exit returns to shell mode.** For each agent below, the panel left agent mode once
   the foreground was `zsh` again. For claude, I checked that `herdr-app ls` still reported
   `app: claude-code` after the exit (the sticky app report), and the panel ignored it. I did
   not re-check `herdr-app ls` after the kimi, omp and vibe exits.
   - **claude:** Esc at the trust dialog in LINK. The foreground was `zsh` and the panel showed
     `all agents` with both rows (`stack-28`, top).
   - **kimi:** a `kill` after the resume in K. The header went from `kimi` to `all agents`
     (`stack-68`).
   - **omp:** a `kill` in LINK. The header went from `omp` to `all agents` (`stack-71`).
   - **vibe:** a `kill` in SW. The panel showed `all agents` with 15 rows (`stack-75`).
8. **`vibe -p` summaries.** Every vibe fixture uses the `vibe -p` journal shape
   (`"params":{"injected":false,"message":[{"text":…`). Each one showed its prompt text as the
   row summary, for example `qa6 Y vibe one` and `qa6 link vibe logical wd`. I made no
   real `vibe -p` run this pass, because pass 5 already covered one.
9. **New probe: agent pane and shell pane in the same folder, switched over and over while
   sessions were written** (`stack-14`, `stack-17`, `stack-21`).
   - **Setup:** SW was split into a shell pane and a pane running an idle interactive `vibe`.
   - **Round 1:** 22 focus switches about 1.2 s apart. At the same time, 10 writes
     (alternating vibe and claude) went in 2.7 s apart.
   - **Round 2:** 14 switches about 0.9 s apart, with 6 more writes.
   - **Results:**
     - Every mid-run shot of the vibe pane showed the vibe label and only vibe rows, and the
       count went up 1→2→3→4→5 as the writes landed. No claude row ever appeared in vibe
       mode, and no stale list from the other context ever showed.
     - Mid-run shots of the shell pane 0.5 s after a switch showed `Loading sessions…`. That is
       the designed behaviour on a context change; see the observations.
     - **Final state after round 1:**
       - vibe pane: `Sessions 5`, vibe 9/7/5/3/1;
       - shell pane: `Sessions 10`, claude 10 / vibe 9 / … with badges.
     - **Final state after round 2:**
       - shell pane: `Sessions 15`, the cap, newest `claude 16`;
       - vibe pane: `Sessions 8`.
     - Both final states are complete and correct.
   - 17 goose/kimi listings ran during round 1's 30 s, about one per switch into the shell
     pane plus the watch-triggered ones. Right afterwards there were **0** in 20 s on each
     pane, so the switching left no loop behind.
10. **New probe: two spaces, each showing the panel for a different folder** (`stack-05`,
    `stack-09`).
    - `qa6-x` showed X. I created `qa6-y` (folder Y), and its panel started hidden. I showed
      Sessions there. A round trip X → Y → X → Y showed the right folder and list each time.
    - **Write for the visible space:** with Y visible, the Y writes appeared live (item 1).
    - **Write for the space not in view:** with Y visible, I wrote a vibe session for X. Y's
      list did not change. When I switched to X, it showed `Loading sessions…` at 0.3 s and the
      new row at 3 s, next to the older one (`Sessions 2`).
    - The panel follows the active space's focused pane, so both spaces' lists stay right.
11. **New probe: write while the panel is hidden, then show it** (`stack-51`).
    - I hid the panel on X and wrote a claude session 3 s later. While the panel was hidden,
      no listing ran.
    - At **show +0.3 s**, the panel still had its old list (`Sessions 4`), with no flash.
    - At **+2 s**, it had `Sessions 5` with `qa6 X hidden write (redo)` on top.
    - The sampler logged exactly one goose and one kimi listing, at 13:02:00, the moment of the
      show. So a write while hidden marks the list stale, and showing the panel relists it.
    - The first attempt at this run was void, because focus jumped to another space (see the
      observations). Its two writes (`qa6 X written while panel hidden` and
      `qa6 X written while Files selected`) appear in `stack-51`. They count only as more
      evidence for item 10 (writes for a space not in view), not as a Files-selected test.
12. **New probe: a folder opened through a symlink** (`stack-24`, `stack-25`, `stack-28`,
    `stack-71`).
    - The tab was opened at `/tmp/herdr-qa6-link-…`, a symlink to `/tmp/herdr-qa6-real-…`.
      - In the shell, `$PWD` was the link and `pwd -P` was the real path.
      - `hc get` reported `cwd` as the link and `foreground.cwd` as the real path.
      - The panel header shows the **physical** path, `/tmp/herdr-qa6-real-…`.
    - **claude** agrees with the physical path. A real `claude` started from the link said
      `Accessing workspace: /tmp/herdr-qa6-real-…`. So fixtures under the physical slug are
      what claude itself writes, and they listed live in claude agent mode.
    - **vibe:** one fixture had `working_directory` = the **link** path, and one had the
      **real** path. Both were listed, because `sameDir` compares through `realpath`.
    - **omp:** a fixture under the physical group was listed. `resume-first` typed
      `omp --resume=a0cb454c-…`, and omp opened the session in the real folder.
13. **New probe: a folder name with a single quote** (`stack-32`, `stack-42`).
    - **Listing:** the claude fixture is stored under the slug `-tmp-herdr-qa6-it-s-…`. It
      listed live in shell mode, and the header shows `/tmp/herdr-qa6-it's-…`.
    - **Idle shell:** `resume-first` typed `claude --resume 2309b9e7-…` into **that same
      terminal** `t4h`. The space count stayed at 5. claude opened its trust dialog for
      `/tmp/herdr-qa6-it's-…`.
    - **Agent pane** (that claude still running): `resume-first` made a **new space**
      `herdr-qa6-it's-…` whose folder is the quoted path. Its terminal ran
      `zsh -ic '"$@"; exec "$0" -i' zsh claude --resume 2309b9e7-…`, with
      `cwd /tmp/herdr-qa6-it's-…`, and its panel started hidden.
    - **Shell-hostile session id:** I gave a vibe fixture in QT the `session_id`
      `qa6 it's; echo PWNED-$((6*7)); '`. `resume-first` typed it into the idle shell, quoted.
      `vibe-rs` got it as **one literal argv element** (`hc get`:
      `['vibe-rs', '--resume', "qa6 it's; echo PWNED-$((6*7)); '"]`), and vibe said
      `invalid session ID`. Nothing was injected: no `PWNED-42` was printed.
14. **Sessions button in the tab bar, and per-space memory** (`stack-38-tabbar`,
    `stack-52-tabbar`).
    - **Order:** Sessions · Files · Changes, left of the window buttons.
    - **Highlight states:**
      - Sessions selected: Sessions is highlighted.
      - Files selected: Files is highlighted.
      - Panel hidden: nothing is highlighted.
    - **New spaces:** a new space (`qa6-y`, and the space the resume created) starts with the
      panel hidden.
    - **Space round-trip:** I set the resume-created space to Files. Switching to `qa6-x`
      showed Sessions, back showed Files, and `qa6-y` showed Sessions.
15. **Click behavior.** For an idle shell, the resume is typed into the same terminal, with no
    new space. In the goose and kimi runs, focus stayed on the pane in all 3 checks, 0.7 s
    apart.
    - goose in G: `goose session --resume --session-id 20261128_1`. goose then exits with
      `No provider configured`, which is the environment.
    - kimi in K: `kimi --session session_97471e47-…`. `kimi-code` started (status idle).
    - omp in LINK: `omp --resume=a0cb454c-…`. omp opened the session.
    - claude in QT: `claude --resume 2309b9e7-…`.
    - vibe in QT: `vibe --resume '…'`, quoted (item 13).
    - From an agent pane, the resume opens a new space (item 13).
16. **All 5 agents' listing.**
    - claude, omp and vibe fixtures were listed with badges in shell mode, newest first. For
      example, LINK listed omp, vibe, vibe, claude and claude.
    - **goose:** `qa ping goose — 23h ago — 2 msgs [goose]` (`stack-63`).
    - **kimi:** two rows `(no summary) — 23h ago [kimi]`, the designed fallback.
    - Resume argv for all 5: item 15.
17. **Edge cases.**
    - **Unknown program** (`top`): `Sessions 0 | Activity` / `No session list for Activity
      here. Focus a pane running claude, omp, goose, vibe or kimi.` (`stack-63`).
    - **Spaces and Unicode in the cwd:** `…/proj with spaces ünicode` listed
      `qa6 unicode ünicode spaces — 2 msgs [claude]` live at +5 s (`stack-76`).
    - **Large file:** a 20,001-line claude `.jsonl` (6.0 MB) showed
      `qa6 big session head — 20001 msgs`. On re-entering the tab, the panel showed
      `Loading sessions…` at 0.3 s and the row at 1.5 s (`stack-57`).
    - **Zero sessions:**
      - shell mode: `No sessions in this folder yet.`;
      - claude agent mode: `No claude sessions in this folder yet.`;
      - vibe agent mode: `No vibe sessions in this folder yet.`
    - **Hide/show:** item 11.
    - The 15-row cap held (SW, item 9).
    - `errors: []` throughout. `herdr-app check` passed for both mods, and there are no `.error`
      files.
18. **Not tested:**
    - **copy:** not tested, because the clipboard is user data.
    - **Remote space:** there is no machine configured.
    - **Real mouse clicks on rows:** `sessions.resume-first` ran the same `resume()` path, as
      in pass 5.
    - **A real `vibe -p` run:** covered by pass 5. This pass used synthetic fixtures only.
    - **A write while Files is selected:** the attempt was void (item 11). Pass 5 covered
      Files selected only for the relist count.
    - **goose and kimi through a symlink:** both adapters compare the CLI's recorded folder
      with the pane's physical cwd as exact strings (`main.js:297`, `main.js:524`). Only
      claude, vibe and omp went through the symlink test.

## (c) ISSUES

None.

### Observations (not counted as issues)

- **`Loading sessions…` on every context change in shell mode.**
  - When focus moves between two panes in the same folder (agent ↔ shell), the list is cleared
    and reloaded. The shell side shows `Loading sessions…` for about 0.5–1.5 s, because the
    goose and kimi CLI listings dominate.
  - This is deliberate: `refresh()` clears the list when the context key changes,
    `mods/sessions/main.js:677-680`.
  - **Possible polish:** keep the previous list for the same `cwd` while a different mode loads.
- **Focus jumps** happened three times, and I took no action on those terminals:
  - about 6 s after the claude resume in QT, to `t7`'s pane;
  - during the first hidden-panel run, first to the BIG tab and then to `t7`'s space.
  - Other resumes (goose, kimi, omp) kept focus on the pane over 2 s of checks. The mod's own
    `pane.focus` targets the typed terminal (`main.js:762`), so these look like the
    environment's turn-boundary focus behaviour, not the mod.
  - **Side effect of the second jump:** `layout.show panel` still went to `qa6-x`, where focus
    was on the BIG pane (`46`). But the next two commands, a Files select and then a Sessions
    select meant for X, went to the `herdr-sessionize` space.
    - `47` shows that space already had its panel shown with Sessions selected before those
      commands arrived. So it ended as it started.
    - I voided that run and redid it with focus checks.
- **`place: none`:** `sessions.*` commands only exist once the panel has been shown in the
  session. This is expected for a `place: none` mod. The palette entries for `layout.select`
  and `layout.show` cover this case.
- **Sticky app report:** `herdr-app ls` still reports `claude-code` / `kimi-code` / `omp` /
  `vibe` for a shell after the agent exits. The panel handles it correctly (item 7). It may
  still be worth reporting upstream.

## (d) Cleanup

- **Spaces and tabs:**
  - I closed every tab I created with `tab.close`:
    - in `qa6-x`: X, SW (both panes), LINK, QT, G, K, BIG, U and E;
    - in `qa6-y`: its tab;
    - in the resume-created space `herdr-qa6-it's-…`: its tab.
  - All three spaces went away with their last tab. I did not use `space.close`.
  - `hc ls` is back to exactly `t2`, `t6` and `t7`: `t2` and `t6` at `turn: 0`, and `t7` at
    `turn: 223`, as at the start. `herdr-app ls` shows the original 3 spaces.
  - No `vibe-rs`, `kimi-code`, `omp`, `top` or `claude --resume` processes of mine remain.
- **claude:** removed `~/.claude/projects/-tmp-herdr-qa6-{big-mMsjWB,edge-3jHO6x-proj-with-spaces--nicode,it-s-42PeK0,real-jsUfbV,sw-Tdnemj,x-RXV6Pd,y-4XvDgt}`.
  The listing matches the pre-QA snapshot.
- **omp:** removed `~/.omp/agent/sessions/-tmp-herdr-qa6-real-jsUfbV` (my fixture, which omp
  rewrote on resume). The listing matches the snapshot.
- **vibe:** removed the 16 `unified/<uuid>` dirs whose `meta.json` has `username: "qa6"`. I
  checked each one before deleting. `unified/` and the session root match the pre-QA listings.
  The real interactive vibe runs and the failed weird-id resume created no session dirs.
- **goose and kimi:** no sessions were created.
  - `goose session list` matches the snapshot: only `20261128_1`.
  - The recursive listing of `~/.kimi-code/sessions/` is md5-identical to the snapshot.
- **Temp dirs:** removed every `/tmp/herdr-qa6-*` folder and the symlink, plus the quoted
  folder, `/tmp/qa-goose` and `/tmp/qa-kimi`, which I recreated empty for the tabs.
- **Leftovers written by the agents themselves.** These were not hand-edited, so I left them
  in place.
  - **kimi-code** rewrote `~/.kimi-code/projects.json` (13:06) and `.projects-write-lock`
    (`kimi session list` touches it).
  - **omp** updated `~/.omp/agent/agent.db` (13:07).
  - **vibe** appended to `~/.vibe/logs/vibe-rs.log`.
  - **claude:** the trust-dialog runs were exited with Esc. `~/.claude.json` has no `qa6`
    project keys.
- **Clipboard:** not touched.
- **Final state:** `herdr-app check` exit 0 for both mods, `"errors": []`, layout
  `sessionize`, no `.error` files, and `git status` shows only `docs/qa-report.md`.
