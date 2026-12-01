#!/usr/bin/env bash
# Install (or update) the Claude Usage Buddy extension from this git checkout.
# GNOME on Wayland only loads extension code at login, so log out and back in afterwards.
set -euo pipefail

UUID="claude-usage@lola.local"
REPO="$(cd "$(dirname "$0")" && pwd)"
SRC="$REPO/$UUID"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

# --- checks -----------------------------------------------------------------
command -v gnome-shell >/dev/null || { echo "GNOME Shell not found: this extension only runs on GNOME." >&2; exit 1; }
command -v glib-compile-schemas >/dev/null || { echo "glib-compile-schemas not found (Ubuntu/Debian: sudo apt install libglib2.0-bin)." >&2; exit 1; }

version="$(gnome-shell --version | grep -oE '[0-9]+' | head -1)"
if ! grep -q "\"$version\"" "$SRC/metadata.json"; then
    echo "Warning: GNOME Shell $version isn't in metadata.json's shell-version list; GNOME may refuse to load it." >&2
fi
if [[ ! -f "$HOME/.claude/.credentials.json" ]]; then
    echo "Warning: ~/.claude/.credentials.json not found. Log in to Claude Code (run 'claude') or the widget will have no usage to show." >&2
fi

# --- copy -------------------------------------------------------------------
# Fresh copy each time: files removed in the checkout disappear from the installed copy too.
rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
cp -r "$SRC" "$DEST"
rm -f "$DEST/schemas/gschemas.compiled"
glib-compile-schemas "$DEST/schemas"

# --- enable -----------------------------------------------------------------
# 'gnome-extensions enable' fails until the shell has seen the extension (next login on
# Wayland), so add it to the enabled list directly; it starts at the next login.
enabled="$(gsettings get org.gnome.shell enabled-extensions)"
if [[ "$enabled" != *"'$UUID'"* ]]; then
    if [[ "$enabled" == "@as []" || "$enabled" == "[]" ]]; then
        enabled="['$UUID']"
    else
        enabled="${enabled%]}, '$UUID']"
    fi
    gsettings set org.gnome.shell enabled-extensions "$enabled"
fi
if [[ "$(gsettings get org.gnome.shell disable-user-extensions)" == "true" ]]; then
    echo "Warning: user extensions are turned off. Turn them on in the Extensions app (or: gsettings set org.gnome.shell disable-user-extensions false)." >&2
fi

branch="$(git -C "$REPO" branch --show-current 2>/dev/null || echo '?')"
commit="$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo '?')"
echo "Installed $UUID from branch '${branch:-detached}' ($commit)."
echo "Log out and back in to load it:  gnome-session-quit --logout"
