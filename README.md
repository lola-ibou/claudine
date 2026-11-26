# Claudine — Claude Usage Buddy

A GNOME Shell desktop widget (Ubuntu 26.04, GNOME 50, Wayland): Clawd shows how much of
your Claude plan you've used, when the limits reset, and reacts to what Claude is doing.

- `claude-usage@lola.local/extension.js` — the widget, usage fetching, scenes, Super+C toggle
- `claude-usage@lola.local/clawd.js` — Clawd's pixel drawings (pure cairo)
- `claude-usage@lola.local/activity.js` — follows `~/.claude/projects/*/*.jsonl` to see what Claude is doing
- `claude-usage@lola.local/schemas/` — settings (the bring-to-front shortcut)

## Install / switch versions

```bash
./install.sh                 # installs whatever is checked out
gnome-session-quit --logout  # Wayland: code loads at login
```

## Try a feature, keep or drop it

```bash
git switch -c feat/<topic> main   # work on a branch
./install.sh && gnome-session-quit --logout

# don't like it? back to the previous version:
git switch main && ./install.sh && gnome-session-quit --logout

# like it? keep it:
git switch main && git merge feat/<topic>
```
