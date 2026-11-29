// Claude Usage Buddy — a little desktop widget that shows how much of your
// Claude plan is left and when the limits reset, with Clawd reacting to what
// Claude is doing.
//
// Usage data: the same endpoint Claude Code's /usage uses, authenticated with
// the OAuth token Claude Code keeps in ~/.claude/.credentials.json. The widget
// only reads that file; it never refreshes or rewrites the token (Claude Code
// does that whenever it runs).
//
// Activity: see activity.js (follows Claude transcripts).
// Drawings: see clawd.js.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {drawClawd, ANIMATED} from './clawd.js';
import {ActivityWatcher} from './activity.js';
import {LockClawd} from './lockscreen.js';

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const CLAUDE_DIR = GLib.build_filenamev([GLib.get_home_dir(), '.claude']);
const CREDENTIALS = GLib.build_filenamev([CLAUDE_DIR, '.credentials.json']);
const PROJECTS_DIR = GLib.build_filenamev([CLAUDE_DIR, 'projects']);

const CARD_WIDTH = 280;
const INNER_WIDTH = CARD_WIDTH - 36;
const MARGIN_RIGHT = 28;
const MARGIN_TOP = 22;
const FETCH_EVERY_S = 120;
const TICK_EVERY_S = 30;
const MASCOT = 64;
const FRAME_MS = 170;

const DONE_FOR_MS = 4500;
const OOPS_FOR_MS = 3000;
const FRESH_FOR_MS = 90 * 1000;
const FIDGET_EVERY_S = 20;
const FIDGETS = [['look', 3000], ['hop', 1200], ['wave', 2000]];

const LABELS = {
    session: 'Session · 5 h',
    weekly_all: 'Weekly · all models',
    weekly_opus: 'Weekly · Opus',
    weekly_sonnet: 'Weekly · Sonnet',
};

const SCENE_TEXT = {
    happy: 'Plenty of room to think ✨',
    ok: 'Still going strong',
    worried: 'Running a bit low…',
    tired: 'Almost out — time for a break',
    sleepy: 'Zzz… open Claude Code to wake me',
    confused: 'Can’t reach Claude right now',
    loading: 'Waking up…',
    typing: 'Writing code… ⌨️',
    running: 'Running commands… 💻',
    web: 'Browsing the web… 🌐',
    reading: 'Reading through files… 📖',
    thinking: 'Thinking… 💭',
    helpers: 'Calling in helpers… 🤝',
    waiting: 'Waiting… need your OK? ✋',
    oops: 'Oops! Fixing it…',
    done: 'All done! 🎉',
    fresh: 'Fresh session! 💪',
    night: 'Shh… it’s late 🌙',
    morning: 'Good morning! ☕',
};

function humanize(kind) {
    if (LABELS[kind])
        return LABELS[kind];
    const s = kind.replace(/_/g, ' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function fmtDuration(secs) {
    if (secs <= 0)
        return 'any moment now';
    const d = Math.floor(secs / 86400);
    const h = Math.floor((secs % 86400) / 3600);
    const m = Math.floor((secs % 3600) / 60);
    if (d > 0)
        return `${d}d ${h}h`;
    if (h > 0)
        return `${h}h ${String(m).padStart(2, '0')}m`;
    return `${Math.max(m, 1)}m`;
}

function resetText(iso) {
    if (!iso)
        return '';
    const dt = GLib.DateTime.new_from_iso8601(iso, null);
    if (!dt)
        return '';
    const local = dt.to_local();
    const now = GLib.DateTime.new_now_local();
    const secs = Math.round(local.difference(now) / 1e6);
    const sameDay = local.format('%F') === now.format('%F');
    const when = sameDay ? local.format('%H:%M') : local.format('%a %H:%M');
    return `resets in ${fmtDuration(secs)} · ${when}`;
}

function fillColor(left) {
    if (left > 50)
        return '#d97757'; // Claude-ish terracotta
    if (left > 20)
        return '#e6a23c'; // amber
    return '#e5534b';     // red
}

function usageMood(worstLeft) {
    if (worstLeft > 50)
        return 'happy';
    if (worstLeft > 20)
        return 'ok';
    if (worstLeft > 5)
        return 'worried';
    return 'tired';
}

class Buddy {
    constructor() {
        this._blink = false;
        this._frame = 0;
        this._limits = null;
        this._worstLeft = 100;
        this._state = 'loading';
        this._lastOk = null;
        this._scene = 'loading';
        this._freshUntil = 0;
        this._fidget = null;          // {kind, until}
        this._lastExpiredRetry = 0;
        this._cancellable = new Gio.Cancellable();
        this._session = new Soup.Session({timeout: 15, user_agent: 'claude-usage-buddy'});

        this._build();
        this._place();
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._place());

        this._activity = new ActivityWatcher(PROJECTS_DIR, () => this._onActivity());
        this._activity.start();

        this._fetch();
        this._fetchId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, FETCH_EVERY_S, () => {
            this._fetch();
            return GLib.SOURCE_CONTINUE;
        });
        this._tickId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TICK_EVERY_S, () => {
            this._render();
            return GLib.SOURCE_CONTINUE;
        });
        this._blinkId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 4, () => {
            this._blink = true;
            this._face.queue_repaint();
            this._unblinkId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 160, () => {
                this._blink = false;
                this._unblinkId = 0;
                this._face.queue_repaint();
                return GLib.SOURCE_REMOVE;
            });
            return GLib.SOURCE_CONTINUE;
        });
        this._fidgetId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, FIDGET_EVERY_S, () => {
            if ((this._scene === 'happy' || this._scene === 'ok') && Math.random() < 0.5) {
                const [kind, ms] = FIDGETS[Math.floor(Math.random() * FIDGETS.length)];
                this._fidget = {kind, until: Date.now() + ms};
                this._refresh();
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _build() {
        this.actor = new St.BoxLayout({
            style_class: 'claude-buddy-card',
            orientation: Clutter.Orientation.VERTICAL,
            width: CARD_WIDTH,
        });

        const header = new St.BoxLayout({style_class: 'claude-buddy-header'});
        this._face = new St.DrawingArea({width: MASCOT, height: MASCOT});
        this._face.connect('repaint', area => {
            const cr = area.get_context();
            const [w, h] = area.get_surface_size();
            drawClawd(cr, w, h, this._drawScene(), this._frame, this._blink);
            cr.$dispose();
        });
        header.add_child(this._face);

        const titles = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        titles.add_child(new St.Label({text: 'Claude', style_class: 'claude-buddy-title'}));
        this._moodLabel = new St.Label({text: SCENE_TEXT.loading, style_class: 'claude-buddy-mood'});
        titles.add_child(this._moodLabel);
        header.add_child(titles);
        this.actor.add_child(header);

        this._rows = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
        this.actor.add_child(this._rows);

        this._footer = new St.Label({text: '', style_class: 'claude-buddy-footer'});
        this.actor.add_child(this._footer);

        // Sits on the wallpaper: above the background, below every window.
        Main.layoutManager._backgroundGroup.add_child(this.actor);
    }

    _place() {
        const mon = Main.layoutManager.primaryMonitor;
        if (!mon)
            return;
        const panelH = Main.panel?.height ?? 32;
        this.actor.set_position(
            mon.x + mon.width - CARD_WIDTH - MARGIN_RIGHT,
            mon.y + panelH + MARGIN_TOP);
    }

    // ---------- bring to front (Super+C) ----------

    // Screen locked: the card (and its usage numbers) must not show on the public lock screen.
    setLocked(locked) {
        if (locked) {
            if (this._front) {
                // instantly, no fade: in uiGroup the card could sit above the shield
                this._front = false;
                if (this._stageId)
                    global.stage.disconnect(this._stageId);
                this._stageId = 0;
                this.actor.remove_all_transitions();
                this.actor.remove_style_class_name('claude-buddy-front');
                this._reparent(Main.layoutManager._backgroundGroup);
                this.actor.opacity = 255;
            }
            this.actor.hide();
        } else {
            this.actor.show();
            this._refresh();
        }
    }

    get activity() {
        return this._activity;
    }

    get limits() {
        return this._limits;
    }

    toggleFront() {
        if (this._front)
            this._lower();
        else
            this._raise();
    }

    _reparent(parent) {
        const current = this.actor.get_parent();
        if (current === parent)
            return;
        current?.remove_child(this.actor);
        parent.add_child(this.actor);
    }

    _raise() {
        this._front = true;
        this.actor.remove_all_transitions();
        this._reparent(Main.layoutManager.uiGroup);
        this.actor.add_style_class_name('claude-buddy-front');
        this.actor.set_pivot_point(1, 0);
        this.actor.opacity = 0;
        this.actor.set_scale(0.92, 0.92);
        this.actor.ease({
            opacity: 255, scale_x: 1, scale_y: 1,
            duration: 180, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        // a click anywhere outside the card sends it back to the desktop
        this._stageId = global.stage.connect('captured-event', (_stage, event) => {
            const type = event.type();
            if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.TOUCH_BEGIN)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            const [ax, ay] = this.actor.get_transformed_position();
            const [aw, ah] = this.actor.get_transformed_size();
            if (x < ax || y < ay || x > ax + aw || y > ay + ah)
                this._lower();
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _lower() {
        if (!this._front)
            return;
        this._front = false;
        if (this._stageId)
            global.stage.disconnect(this._stageId);
        this._stageId = 0;
        this.actor.remove_all_transitions();
        this.actor.ease({
            opacity: 0, duration: 120, mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => {
                this.actor.remove_style_class_name('claude-buddy-front');
                this._reparent(Main.layoutManager._backgroundGroup);
                this.actor.opacity = 255;
            },
        });
    }

    // ---------- usage data ----------

    _readToken() {
        try {
            const [ok, bytes] = GLib.file_get_contents(CREDENTIALS);
            if (!ok)
                return null;
            const oauth = JSON.parse(new TextDecoder().decode(bytes)).claudeAiOauth;
            if (!oauth?.accessToken)
                return null;
            return {token: oauth.accessToken, expiresAt: oauth.expiresAt ?? 0};
        } catch (e) {
            return null;
        }
    }

    _fetch() {
        const cred = this._readToken();
        if (!cred || (cred.expiresAt && cred.expiresAt < Date.now())) {
            this._state = 'expired';
            this._render();
            return;
        }

        const msg = Soup.Message.new('GET', USAGE_URL);
        msg.request_headers.append('Authorization', `Bearer ${cred.token}`);
        msg.request_headers.append('anthropic-beta', 'oauth-2025-04-20');
        msg.request_headers.append('Accept', 'application/json');

        this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, this._cancellable, (sess, res) => {
            let bytes;
            try {
                bytes = sess.send_and_read_finish(res);
            } catch (e) {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;
                this._state = 'offline';
                this._render();
                return;
            }
            // status_code is a plain number; get_status() throws on codes Soup has no enum for (e.g. 429)
            const status = msg.status_code;
            if (status === 401 || status === 403)
                this._state = 'expired';
            else if (status !== 200)
                this._state = 'offline';
            else {
                try {
                    const limits = this._parse(JSON.parse(new TextDecoder().decode(bytes.get_data())));
                    this._noticeReset(this._limits, limits);
                    this._limits = limits;
                    this._state = 'ok';
                    this._lastOk = GLib.DateTime.new_now_local();
                } catch (e) {
                    this._state = 'offline';
                }
            }
            this._render();
        });
    }

    _parse(data) {
        if (Array.isArray(data.limits) && data.limits.length) {
            return data.limits
                .filter(l => typeof l.percent === 'number')
                .map(l => ({kind: l.kind, label: humanize(l.kind), used: l.percent, resetsAt: l.resets_at}));
        }
        const out = [];
        if (data.five_hour)
            out.push({kind: 'session', label: LABELS.session, used: data.five_hour.utilization, resetsAt: data.five_hour.resets_at});
        if (data.seven_day)
            out.push({kind: 'weekly_all', label: LABELS.weekly_all, used: data.seven_day.utilization, resetsAt: data.seven_day.resets_at});
        return out;
    }

    // The 5-hour window rolled over: Clawd stretches.
    _noticeReset(before, after) {
        const prev = before?.find(l => l.label === LABELS.session);
        const now = after.find(l => l.label === LABELS.session);
        if (prev && now && (now.used + 5 < prev.used || (now.resetsAt !== prev.resetsAt && now.used < prev.used)))
            this._freshUntil = Date.now() + FRESH_FOR_MS;
    }

    // ---------- activity ----------

    _onActivity() {
        // Claude Code refreshes its login while it runs: retry right away
        if (this._state === 'expired' && Date.now() - this._lastExpiredRetry > 30000) {
            this._lastExpiredRetry = Date.now();
            this._fetch();
        }
        this._refresh();
    }

    // ---------- view ----------

    _render() {
        this._rows.destroy_all_children();

        let worstLeft = 100;
        for (const l of this._limits ?? []) {
            const used = Math.max(0, Math.min(100, Math.round(l.used)));
            const left = 100 - used;
            worstLeft = Math.min(worstLeft, left);

            const row = new St.BoxLayout({style_class: 'claude-buddy-row', orientation: Clutter.Orientation.VERTICAL});
            const top = new St.BoxLayout();
            top.add_child(new St.Label({text: l.label, style_class: 'claude-buddy-label', x_expand: true}));
            top.add_child(new St.Label({text: `${used}% used`, style_class: 'claude-buddy-left'}));
            row.add_child(top);

            const track = new St.Widget({style_class: 'claude-buddy-track', width: INNER_WIDTH});
            track.add_child(new St.Widget({
                style_class: 'claude-buddy-fill',
                // the filled part is what you've used; it grows toward the limit
                width: Math.max(used > 0 ? 9 : 0, Math.round(INNER_WIDTH * used / 100)),
                style: `background-color: ${fillColor(left)};`,
            }));
            row.add_child(track);

            row.add_child(new St.Label({text: resetText(l.resetsAt), style_class: 'claude-buddy-reset'}));
            this._rows.add_child(row);
        }
        this._worstLeft = worstLeft;

        const last = this._lastOk ? this._lastOk.format('%H:%M') : null;
        if (this._state === 'ok')
            this._footer.text = `updated ${last}`;
        else if (this._state === 'expired')
            this._footer.text = 'login token expired — run claude to refresh';
        else if (this._state === 'offline')
            this._footer.text = last ? `offline · last update ${last}` : 'offline';
        else
            this._footer.text = '';

        this._refresh();
    }

    // Pick what Clawd is doing, most important first.
    _pickScene(now) {
        const ev = this._activity.lastEvent;
        if (ev?.kind === 'oops' && now - ev.at < OOPS_FOR_MS)
            return 'oops';
        if (ev?.kind === 'done' && now - ev.at < DONE_FOR_MS)
            return 'done';

        const snap = this._activity.snapshot(now);
        if (snap.working)
            return snap.activity;

        if (this._state === 'loading')
            return 'loading';
        if (this._state === 'expired')
            return 'sleepy';
        if (!this._limits)
            return 'confused';

        if (now < this._freshUntil)
            return 'fresh';

        const mood = usageMood(this._worstLeft);
        if (mood === 'worried' || mood === 'tired')
            return mood;

        if (this._fidget && now < this._fidget.until)
            return this._fidget.kind;

        const hour = new Date(now).getHours();
        if (hour >= 23 || hour < 6)
            return 'night';
        if (hour >= 7 && hour < 10)
            return 'morning';
        return mood;
    }

    // Scene name for the drawing (a few labels share a drawing).
    _drawScene() {
        switch (this._scene) {
        case 'loading': return 'happy';
        case 'helpers': return 'thinking';
        default: return this._scene;
        }
    }

    _refresh() {
        const now = Date.now();
        const scene = this._pickScene(now);
        if (scene !== this._scene)
            this._frame = 0;
        this._scene = scene;

        const fidgeting = scene === 'look' || scene === 'hop' || scene === 'wave';
        this._moodLabel.text = fidgeting ? SCENE_TEXT[usageMood(this._worstLeft)] : SCENE_TEXT[scene] ?? '';
        this._face.queue_repaint();

        if (ANIMATED.has(this._drawScene()) && !this._animId) {
            this._animId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, FRAME_MS, () => {
                this._frame++;
                this._refresh();
                if (ANIMATED.has(this._drawScene()))
                    return GLib.SOURCE_CONTINUE;
                this._animId = 0;
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    destroy() {
        for (const id of [this._fetchId, this._tickId, this._blinkId, this._unblinkId, this._fidgetId, this._animId]) {
            if (id)
                GLib.source_remove(id);
        }
        this._fetchId = this._tickId = this._blinkId = this._unblinkId = this._fidgetId = this._animId = 0;
        if (this._stageId)
            global.stage.disconnect(this._stageId);
        this._stageId = 0;
        this.actor.remove_all_transitions();
        this._activity.stop();
        if (this._monitorsId)
            Main.layoutManager.disconnect(this._monitorsId);
        this._cancellable.cancel();
        this._session.abort();
        this.actor.destroy();
    }
}

export default class ClaudeUsageBuddy extends Extension {
    // Also runs in the 'unlock-dialog' session mode (see metadata.json): enable()/disable()
    // are not called on lock, so follow the session mode to swap desktop card <-> lock-screen Clawd.
    enable() {
        this._buddy = new Buddy();
        // Keybinding names are global across all extensions: keep this one unique.
        Main.wm.addKeybinding('claude-buddy-toggle', this.getSettings(),
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => {
                if (!Main.sessionMode.isLocked)
                    this._buddy?.toggleFront();
            });
        Main.sessionMode.connectObject('updated', () => this._syncMode(), this);
        this._syncMode();
    }

    _syncMode() {
        const locked = Main.sessionMode.isLocked;
        if (locked && !this._lock) {
            this._buddy.setLocked(true);
            this._lock = new LockClawd(this._buddy.activity, () => this._buddy?.limits);
        } else if (!locked && this._lock) {
            this._lock.destroy();
            this._lock = null;
            this._buddy.setLocked(false);
        }
    }

    disable() {
        Main.sessionMode.disconnectObject(this);
        this._lock?.destroy();
        this._lock = null;
        Main.wm.removeKeybinding('claude-buddy-toggle');
        this._buddy?.destroy();
        this._buddy = null;
    }
}
