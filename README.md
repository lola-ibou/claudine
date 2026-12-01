# Claudine — Claude Usage Buddy

A GNOME Shell desktop widget (Ubuntu 26.04, GNOME 50, Wayland): Clawd shows how much of
your Claude plan you've used, when the limits reset, and reacts to what Claude is doing.

<p>
  <img src="screenshots/widget.png" alt="The widget: Clawd with a coffee says Good morning, session 7% used, weekly 13% used, with reset times" width="310">
  <img src="screenshots/activity.png" alt="Clawd reading a book while Claude reads files, then celebrating when Claude is done" width="310">
</p>

<details>
<summary>All of Clawd's poses</summary>

<img src="screenshots/poses.png" alt="Sprite sheet of every Clawd animation: idle, sweating, napping, thinking, typing, reading, celebrating, sleeping in a nightcap, coffee and more" width="150">

</details>

- `claude-usage@lola.local/extension.js` — the widget, usage fetching, scenes, Super+C toggle
- `claude-usage@lola.local/clawd.js` — Clawd's pixel drawings (pure cairo)
- `claude-usage@lola.local/activity.js` — follows `~/.claude/projects/*/*.jsonl` to see what Claude is doing
- `claude-usage@lola.local/lockscreen.js` — Clawd on the lock screen (see below)
- `claude-usage@lola.local/schemas/` — settings (the bring-to-front shortcut)

## Lock screen

When the screen is locked, the desktop card hides and Clawd moves under the lock-screen
clock to show what Claude Code is doing while you're away:

| Claude Code | Clawd | Line |
|---|---|---|
| a session is working | types on the laptop | Claude is still working… |
| a session waits for your OK | raises a hand | Claude needs your OK ✋ |
| a turn finished (last 20 min) | celebrates | All done 🎉 |
| nothing running | naps | Clawd is napping 💤 |
| nothing running, 23:00–6:00 | sleeps in a nightcap under a pixel moon | Shh… Clawd is asleep 🌙 |
| nothing running, 6:00–10:00 | has a coffee | Good morning! ☕ |
| nothing running, session ≥ 80% used and resetting within 3 h | has a coffee | Session resets in ~40 min, perfect time for a break ☕ |

While Claude is working near the session limit, the coffee-break line shows as a smaller second line.

When you start typing your password, a second Clawd above the prompt wakes up and waves.

The lock screen is public, so it never shows project or session names, file names,
prompts or usage numbers: only Clawd's pose and those generic lines. The coffee-break hint only
gives a rounded time to the reset (~10 min steps, then whole hours), never a percentage.

How it works: `metadata.json` declares `"session-modes": ["user", "unlock-dialog"]`, so the
extension stays enabled while locked and follows `Main.sessionMode` `updated` to swap the
card for the lock-screen Clawd (Super+C does nothing while locked). The Clawds are inserted
into GNOME 50's `UnlockDialog` (`_clock`, `_promptBox`, private API): after a GNOME upgrade,
check `js/ui/unlockDialog.js` still has them (`gresource extract
/usr/lib/gnome-shell/libshell-*.so /org/gnome/shell/ui/unlockDialog.js`). If they're gone,
the lock-screen Clawd quietly doesn't appear; the desktop card is unaffected.

## Install

Needs GNOME Shell 48–50 and [Claude Code](https://claude.com/claude-code) logged in
(the widget reads `~/.claude/.credentials.json`).

```bash
git clone <repo-url> claudine && cd claudine
./install.sh                 # copies, compiles the settings schema, enables the extension
gnome-session-quit --logout  # Wayland: code loads at login
```

Update: `git pull && ./install.sh`, then log out and back in.
Uninstall: `gnome-extensions uninstall claude-usage@lola.local`.

## Switch versions

```bash
./install.sh                 # installs whatever is checked out
gnome-session-quit --logout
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
