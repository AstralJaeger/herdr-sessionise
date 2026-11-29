# Third-party notices

Everything in this repository is MIT-licensed (see `LICENSE`) except the files
below.

## Herdr (Apache License 2.0)

These files are copies of files shipped with the Herdr desktop app, made with
Herdr's own `mod.clone` / `layout.clone`, and then modified:

- `mods/sessionize-tabs/main.js`, `mods/sessionize-tabs/mod.json`,
  `mods/sessionize-tabs/win-*.svg`: a copy of Herdr's `tabs` mod (version 0.1.18).
  Changes: the two blocks marked `sessionize:` in `main.js` (adds the Sessions
  button and the `sessions` panel), and the title in `mod.json`.
- `layouts/sessionize.json`: a copy of Herdr's `main` layout. Changes: a
  `sessions` block in the `panel-body` stack, and the tab bar points at
  `sessionize-tabs`.

They stay under the Apache License 2.0; the full text is in
`licenses/Apache-2.0-Herdr.txt`.

## Lucide (ISC License)

- `mods/sessions/sessions.svg` is the `history` icon from
  [Lucide](https://lucide.dev), Copyright (c) 2026 Lucide Icons and Contributors.
  The license text is in `licenses/ISC-Lucide.txt`.
