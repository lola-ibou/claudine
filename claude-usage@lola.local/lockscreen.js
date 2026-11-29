// Clawd on the lock screen: shows what Claude Code is doing while you're away.
//
// The lock screen is public, so nothing here may name a project, session, file,
// prompt or usage number: only Clawd's pose and a short generic line.
//
// GNOME 50's UnlockDialog (js/ui/unlockDialog.js) is rebuilt on every lock and
// destroyed on unlock. Its clock (`_clock`, a vertical box: time, date, hint) and
// its prompt page (`_promptBox`) cross-fade inside one stack. One Clawd sits under
// the date; a second one sits above the password prompt and wakes up when it shows.
// Extras: a vague coffee-break hint near the session limit, and night / morning poses.

import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {drawClawd} from './clawd.js';

const FRAME_MS = 170;
const DONE_FOR_MS = 20 * 60 * 1000;   // "All done" stays up while you're away, then Clawd naps
const WAKE_MS = 900;                  // stretch…
const WAVE_MS = 3500;                 // …then wave, then just smile

const COFFEE_FROM_USED = 80;          // session % used from which a break is suggested
const COFFEE_WITHIN_S = 3 * 3600;     // …if the session resets within this time

const LINES = {
    working: 'Claude is still working…',
    waiting: 'Claude needs your OK ✋',
    done: 'All done 🎉',
    idle: 'Clawd is napping 💤',
    night: 'Shh… Clawd is asleep 🌙',
    morning: 'Good morning! ☕',
};

const DRAWING = {
    working: 'typing', waiting: 'waiting', done: 'done', idle: 'nap',
    night: 'moonlit', morning: 'morning', coffee: 'morning',
};

// Coarse Claude Code state only: working / waiting / done / idle.
export function lockState(activity, now = Date.now()) {
    const snap = activity.snapshot(now);
    if (snap.working)
        return snap.activity === 'waiting' ? 'waiting' : 'working';
    const ev = activity.lastEvent;
    if (ev?.kind === 'done' && now - ev.at < DONE_FOR_MS)
        return 'done';
    return 'idle';
}

// "~40 min" / "~2 h": deliberately vague, no usage numbers on the public screen.
function roughly(secs) {
    if (secs < 50 * 60)
        return `~${Math.max(10, Math.round(secs / 600) * 10)} min`;
    return `~${Math.round(secs / 3600)} h`;
}

// Near the session limit: a coffee-break hint, or null.
export function coffeeHint(limits, now = Date.now()) {
    const session = limits?.find(l => l.kind === 'session' || l.kind === 'five_hour');
    if (!session || session.used < COFFEE_FROM_USED || !session.resetsAt)
        return null;
    const reset = GLib.DateTime.new_from_iso8601(session.resetsAt, null);
    const secs = reset ? reset.to_unix() - now / 1000 : -1;
    if (secs <= 0 || secs > COFFEE_WITHIN_S)
        return null;
    return `Session resets in ${roughly(secs)}, perfect time for a break ☕`;
}

// What the clock Clawd shows: {pose, line, hint}.
export function lockView(activity, limits, now = Date.now()) {
    const state = lockState(activity, now);
    const coffee = coffeeHint(limits, now);
    if (state !== 'idle')
        return {pose: state, line: LINES[state], hint: coffee};
    const hour = new Date(now).getHours();
    if (hour >= 23 || hour < 6)
        return {pose: 'night', line: LINES.night, hint: coffee};
    if (coffee)
        return {pose: 'coffee', line: coffee, hint: null};
    if (hour < 10)
        return {pose: 'morning', line: LINES.morning, hint: null};
    return {pose: 'idle', line: LINES.idle, hint: null};
}

export class LockClawd {
    // limits: () => the usage limits ({kind, used, resetsAt}[]), only used for the vague coffee hint
    constructor(activity, limits) {
        this._activity = activity;
        this._limits = limits;
        this._dialog = null;
        this._frame = 0;
        this._wakeAt = 0;
        this._state = null;

        // One tick drives everything: finds the dialog once it exists, animates, updates the line.
        this._tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, FRAME_MS, () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
        this._tick();
    }

    _tick() {
        const dialog = Main.screenShield?._dialog ?? null;
        if (dialog && dialog !== this._dialog)
            this._attach(dialog);
        if (!this._dialog)
            return;

        this._frame++;
        const view = lockView(this._activity, this._limits());
        if (view.pose !== this._state) {
            this._state = view.pose;
            this._stateFrame = this._frame;
        }
        this._line.text = view.line;
        this._hint.text = view.hint ?? '';
        this._hint.visible = !!view.hint;
        if (this._clockArea.mapped)
            this._clockArea.queue_repaint();
        if (this._promptArea.mapped)
            this._promptArea.queue_repaint();
    }

    _attach(dialog) {
        this._detach();
        const clock = dialog._clock;
        const promptBox = dialog._promptBox;
        if (!clock || !promptBox) {
            if (!this._warned)
                console.warn('Claude Usage Buddy: unlock dialog layout not recognized, no lock-screen Clawd');
            this._warned = true;
            return;
        }
        this._dialog = dialog;
        this._state = null;

        const blink = () => this._frame % 26 === 0;

        // under the clock
        this._clockBox = new St.BoxLayout({
            style_class: 'claude-lock-clawd',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._clockArea = new St.DrawingArea({width: 128, height: 112, x_align: Clutter.ActorAlign.CENTER});
        this._clockArea.connect('repaint', area => {
            const cr = area.get_context();
            const [w, h] = area.get_surface_size();
            drawClawd(cr, w, h, DRAWING[this._state ?? 'idle'], this._frame - (this._stateFrame ?? 0), blink());
            cr.$dispose();
        });
        this._line = new St.Label({style_class: 'claude-lock-line', x_align: Clutter.ActorAlign.CENTER});
        this._hint = new St.Label({style_class: 'claude-lock-hint', x_align: Clutter.ActorAlign.CENTER, visible: false});
        this._clockBox.add_child(this._clockArea);
        this._clockBox.add_child(this._line);
        this._clockBox.add_child(this._hint);
        if (clock._date)
            clock.insert_child_above(this._clockBox, clock._date);
        else
            clock.add_child(this._clockBox);

        // above the password prompt
        this._promptArea = new St.DrawingArea({
            style_class: 'claude-lock-prompt-clawd',
            width: 96, height: 84,
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._promptArea.connect('repaint', area => {
            const cr = area.get_context();
            const [w, h] = area.get_surface_size();
            const since = Date.now() - this._wakeAt;
            const f = Math.floor(since / FRAME_MS);
            const scene = since < WAKE_MS ? 'wake' : since < WAKE_MS + WAVE_MS ? 'wave' : 'happy';
            drawClawd(cr, w, h, scene, f, scene === 'happy' && blink());
            cr.$dispose();
        });
        promptBox.insert_child_at_index(this._promptArea, 0);
        this._wakeAt = Date.now();
        promptBox.connectObject('notify::visible', () => {
            if (promptBox.visible)
                this._wakeAt = Date.now();   // you started typing: Clawd wakes up
        }, this);

        dialog.connectObject('destroy', () => this._forget(), this);
    }

    // The dialog is going away (unlock) and takes our actors with it.
    _forget() {
        this._dialog = null;
        this._clockBox = this._clockArea = this._line = this._hint = this._promptArea = null;
    }

    _detach() {
        if (!this._dialog)
            return;
        this._dialog.disconnectObject(this);
        this._dialog._promptBox?.disconnectObject(this);
        this._clockBox?.destroy();
        this._promptArea?.destroy();
        this._forget();
    }

    destroy() {
        if (this._tickId)
            GLib.source_remove(this._tickId);
        this._tickId = 0;
        this._detach();
    }
}
