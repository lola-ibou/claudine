#!/usr/bin/env bash
# Install the Claude Usage Buddy extension from the current checkout.
# GNOME on Wayland only loads extension code at login, so log out and back in afterwards.
set -euo pipefail

UUID="claude-usage@lola.local"
SRC="$(cd "$(dirname "$0")" && pwd)/$UUID"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

mkdir -p "$DEST"
# --delete: files removed on this branch disappear from the installed copy too
rsync -a --delete --exclude 'schemas/gschemas.compiled' "$SRC/" "$DEST/"
glib-compile-schemas "$DEST/schemas"

branch="$(git -C "$(dirname "$0")" branch --show-current 2>/dev/null || echo '?')"
commit="$(git -C "$(dirname "$0")" rev-parse --short HEAD 2>/dev/null || echo '?')"
echo "Installed $UUID from branch '$branch' ($commit)."
echo "Log out and back in to load it:  gnome-session-quit --logout"
