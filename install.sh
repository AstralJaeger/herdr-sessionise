#!/bin/sh
# install.sh — plain-copy the sessions mod + sessionize layout into the
# running Herdr app. NOT a symlink: Herdr hot-reloads files saved in place
# under mods/, but not symlinked mod folders, so the dev loop is:
#   edit in repo -> ./install.sh -> window follows within a second
set -eu

REPO="${REPO:-$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)}"
APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"

[ -f "$REPO/mods/sessions/mod.json" ]  || { echo "missing $REPO/mods/sessions/mod.json" >&2; exit 1; }
[ -f "$REPO/mods/sessions/main.js" ]   || { echo "missing $REPO/mods/sessions/main.js" >&2; exit 1; }
[ -f "$REPO/mods/sessionize-tabs/main.js" ] || { echo "missing $REPO/mods/sessionize-tabs/main.js" >&2; exit 1; }
[ -f "$REPO/layouts/sessionize.json" ] || { echo "missing $REPO/layouts/sessionize.json" >&2; exit 1; }

# rm -rf the destination first so stale files can't linger; then plain-copy.
rm -rf "$APP_HOME/mods/sessions"
cp -r  "$REPO/mods/sessions" "$APP_HOME/mods/sessions"

# Clone of the shipped tabs mod with a Sessions button next to Files/Changes.
rm -rf "$APP_HOME/mods/sessionize-tabs"
cp -r  "$REPO/mods/sessionize-tabs" "$APP_HOME/mods/sessionize-tabs"

rm -f  "$APP_HOME/layouts/sessionize.json"
cp     "$REPO/layouts/sessionize.json" "$APP_HOME/layouts/sessionize.json"

echo "installed:"
echo "  $APP_HOME/mods/sessions/          (mod.json, main.js)"
echo "  $APP_HOME/mods/sessionize-tabs/   (tab bar with a Sessions button)"
echo "  $APP_HOME/layouts/sessionize.json"
echo "next (if the layout is not shown yet):"
echo "  herdr-app do layout.switch '{\"name\":\"sessionize\"}'"
echo "check:"
echo "  herdr-app check $APP_HOME/mods/sessions"
echo "  herdr-app check $APP_HOME/mods/sessionize-tabs"
