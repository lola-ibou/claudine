// Follows Claude transcripts (~/.claude/projects/<project>/<session>.jsonl) to
// tell what Claude is doing right now. Claude Code in the terminal, in VS Code
// and in the desktop app all append one JSON line per event while they work.
//
// Only Gio/GLib: no Shell imports, so it can be tested with plain gjs.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const MAX_CHUNK = 8 * 1024 * 1024;   // skip giant appends instead of parsing them
const MAX_LINE = 2 * 1024 * 1024;
const THINKING_STALE_MS = 3 * 60 * 1000;
const TOOL_STALE_MS = 10 * 60 * 1000;
const WAITING_AFTER_MS = 25 * 1000;
const STICKY_TOOL_MS = 20 * 1000;   // keep the tool scene between quick tool calls

const TOOL_ACTIVITY = [
    [/^(Read|Grep|Glob|LS|NotebookRead)$/, 'reading'],
    [/^(Edit|Write|MultiEdit|NotebookEdit)$/, 'typing'],
    [/^(Bash|BashOutput|KillShell|Monitor)$|^mcp__terminal__/, 'running'],
    [/^(WebSearch|WebFetch)$|Browser|browser/, 'web'],
    [/^(Agent|Task|Workflow)$/, 'helpers'],
];
// bookkeeping tools that ride along real work: don't let them change the scene
const META_TOOL = /^mcp__ccd_|^(ToolSearch|Skill|TodoWrite)$/;

function toolActivity(name) {
    for (const [re, act] of TOOL_ACTIVITY) {
        if (re.test(name))
            return act;
    }
    return 'typing';
}

export class ActivityWatcher {
    constructor(dir, onChange) {
        this._dir = dir;
        this._onChange = onChange;
        this._files = new Map();     // path -> {offset, rest: Uint8Array of an unfinished line}
        this._monitors = new Map();  // dir path -> FileMonitor
        this._sessions = new Map();  // sessionId -> {phase, activity, at, pendingSince}
        this.lastEvent = null;       // {kind: 'done' | 'oops', at}
    }

    start() {
        const root = Gio.File.new_for_path(this._dir);
        try {
            this._rootMonitor = root.monitor_directory(Gio.FileMonitorFlags.NONE, null);
            this._rootMonitor.connect('changed', (_m, file, _o, ev) => {
                if (ev === Gio.FileMonitorEvent.CREATED)
                    this._watchDir(file, true);
            });
            for (const child of this._children(root, Gio.FileType.DIRECTORY))
                this._watchDir(child, false);
        } catch (e) {
            // no ~/.claude/projects yet
        }
    }

    stop() {
        this._rootMonitor?.cancel();
        for (const m of this._monitors.values())
            m.cancel();
        this._monitors.clear();
    }

    *_children(dir, type) {
        const en = dir.enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = en.next_file(null))) {
            if (info.get_file_type() === type)
                yield dir.get_child(info.get_name());
        }
        en.close(null);
    }

    _watchDir(dir, isNew) {
        const path = dir.get_path();
        if (this._monitors.has(path))
            return;
        try {
            // existing transcripts: start at their current end, don't replay history
            if (!isNew) {
                for (const f of this._children(dir, Gio.FileType.REGULAR)) {
                    if (f.get_basename().endsWith('.jsonl'))
                        this._track(f.get_path(), this._size(f));
                }
            }
            const mon = dir.monitor_directory(Gio.FileMonitorFlags.NONE, null);
            mon.connect('changed', (_m, file, _o, ev) => {
                if (!file.get_basename().endsWith('.jsonl'))
                    return;
                if (ev === Gio.FileMonitorEvent.CREATED)
                    this._track(file.get_path(), 0);
                else if (ev === Gio.FileMonitorEvent.CHANGED)
                    this._readNew(file);
            });
            this._monitors.set(path, mon);
        } catch (e) {
            // unreadable: ignore
        }
    }

    _size(file) {
        try {
            return file.query_info('standard::size', Gio.FileQueryInfoFlags.NONE, null).get_size();
        } catch (e) {
            return -1;
        }
    }

    _track(path, offset) {
        if (!this._files.has(path))
            this._files.set(path, {offset, rest: new Uint8Array(0)});
    }

    _readNew(file) {
        const path = file.get_path();
        const size = this._size(file);
        if (size < 0)
            return;
        if (!this._files.has(path)) {
            this._track(path, size);
            return;
        }
        const st = this._files.get(path);
        if (size < st.offset) {
            st.offset = 0;
            st.rest = new Uint8Array(0);
        }
        if (size === st.offset)
            return;
        if (size - st.offset > MAX_CHUNK) {
            st.offset = size;
            st.rest = new Uint8Array(0);
            return;
        }

        let bytes;
        try {
            const stream = file.read(null);
            stream.seek(st.offset, GLib.SeekType.SET, null);
            bytes = stream.read_bytes(size - st.offset, null);
            stream.close(null);
        } catch (e) {
            return;
        }
        st.offset += bytes.get_size();
        // split at the last newline byte: a '\n' is never inside a UTF-8 sequence
        const chunk = bytes.toArray();
        const buf = new Uint8Array(st.rest.length + chunk.length);
        buf.set(st.rest);
        buf.set(chunk, st.rest.length);
        const cut = buf.lastIndexOf(10);
        st.rest = buf.slice(cut + 1);
        if (st.rest.length > MAX_LINE)
            st.rest = new Uint8Array(0);
        if (cut < 0)
            return;
        const lines = new TextDecoder().decode(buf.subarray(0, cut)).split('\n');

        let changed = false;
        for (const line of lines)
            changed = this.handleLine(line) || changed;
        if (changed)
            this._onChange?.();
    }

    // Returns true when the line changed what Claude is doing.
    handleLine(line, now = Date.now()) {
        if (line.length > MAX_LINE ||
            !(line.includes('"type":"assistant"') || line.includes('"type":"user"')))
            return false;
        let d;
        try {
            d = JSON.parse(line);
        } catch (e) {
            return false;
        }
        if ((d.type !== 'assistant' && d.type !== 'user') || !d.sessionId)
            return false;

        const s = this._sessions.get(d.sessionId) ??
            {phase: 'idle', activity: 'thinking', at: 0, pendingSince: 0, lastToolAt: 0};
        this._sessions.set(d.sessionId, s);
        const content = d.message?.content;
        const items = Array.isArray(content) ? content : [];

        if (d.type === 'assistant') {
            const tools = items.filter(i => i?.type === 'tool_use').map(i => i.name ?? '');
            const real = tools.filter(n => !META_TOOL.test(n));
            if (tools.length) {
                if (real.length) {
                    s.activity = toolActivity(real[real.length - 1]);
                    s.pendingSince = now;
                    s.lastToolAt = now;
                }
                s.phase = real.length || s.phase === 'tool' ? 'tool' : 'thinking';
            } else if (d.message?.stop_reason === 'end_turn' && !d.isSidechain) {
                if (s.phase !== 'idle')
                    this.lastEvent = {kind: 'done', at: now};
                s.phase = 'idle';
            } else {
                s.phase = 'thinking';
            }
        } else {
            const results = items.filter(i => i?.type === 'tool_result');
            const text = typeof content === 'string' ? content
                : items.filter(i => i?.type === 'text').map(i => i.text ?? '').join(' ');
            if (results.length) {
                if (results.some(r => r.is_error) && !d.isSidechain)
                    this.lastEvent = {kind: 'oops', at: now};
                s.phase = 'thinking';
            } else if (/^\s*\[Request interrupted/.test(text)) {
                s.phase = 'idle';
            } else if (text) {
                s.phase = 'thinking';
                s.activity = 'thinking';
                s.lastToolAt = 0;
            } else {
                return false;
            }
        }
        s.at = now;
        return true;
    }

    // What to show: {working, activity}; activity is one of reading, typing,
    // running, web, helpers, thinking, waiting.
    snapshot(now = Date.now()) {
        let best = null;
        for (const s of this._sessions.values()) {
            if (s.phase === 'idle')
                continue;
            const stale = s.phase === 'tool' ? TOOL_STALE_MS : THINKING_STALE_MS;
            if (now - s.at > stale) {
                s.phase = 'idle';
                continue;
            }
            if (!best || s.at > best.at)
                best = s;
        }
        if (!best)
            return {working: false, activity: null};
        if (best.phase === 'thinking') {
            const sticky = best.activity !== 'thinking' && now - best.lastToolAt < STICKY_TOOL_MS;
            return {working: true, activity: sticky ? best.activity : 'thinking'};
        }
        if (now - best.pendingSince > WAITING_AFTER_MS && best.activity !== 'helpers')
            return {working: true, activity: 'waiting'};
        return {working: true, activity: best.activity};
    }
}
