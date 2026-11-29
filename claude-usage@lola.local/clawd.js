// Clawd drawings for Claude Usage Buddy. Pure cairo: no Shell imports, so this
// module can also be rendered outside GNOME Shell for previews.
//
// Front view follows Claude Code's welcome-screen block art (each char is 2×2
// "pixels", terminal cells are tall so pixels are 1 : 1.7):
//    ▐▛███▜▌
//   ▝▜█████▛▘
//     ▘▘ ▝▝

const ORANGE = [0.843, 0.467, 0.341, 1];
const INK = [0.13, 0.10, 0.09, 1];
const CREAM = [0.96, 0.94, 0.90, 0.9];
const GOLD = [1, 0.85, 0.55, 0.95];

function frontGrid(w, h) {
    const p = Math.floor(w / 16);
    const ph = Math.round(p * 1.7);
    return {p, ph, ox: Math.round((w - 16 * p) / 2) - p, oy: Math.round((h - 5 * ph) / 2) + 6};
}

function rgba(cr, c, a) {
    cr.setSourceRGBA(c[0], c[1], c[2], a ?? c[3]);
}

// ---------- front view ----------

function front(cr, g, o = {}) {
    const {p, ph, ox, oy} = g;
    const px = (x, y, ww = 1, hh = 1) => cr.rectangle(ox + x * p, oy + y * ph, ww * p, hh * ph);

    cr.save();
    cr.translate(o.dx ?? 0, o.dy ?? 0);

    rgba(cr, ORANGE);
    px(3, 0, 12, 4);                                // body
    for (const x of [4, 6, 11, 13])                 // legs
        px(x, 4);
    // arms: out (classic sideways), up, down, high (raised), hold (hidden by a prop)
    const arm = (kind, left) => {
        const sx = left ? 1 : 15;
        switch (kind) {
        case 'up': px(sx, 1, 2, 1); break;
        case 'down': px(sx, 3, 2, 1); break;
        case 'high':
            if (left) { px(2, 1); px(1, 0); px(1, -1); } else { px(15, 1); px(16, 0); px(16, -1); }
            break;
        case 'hold': break;
        default: px(sx, 2, 2, 1);
        }
    };
    arm(o.armL ?? 'out', true);
    arm(o.armR ?? 'out', false);
    cr.fill();

    // eyes
    const look = o.look ?? 0;
    rgba(cr, INK);
    for (const ex of [5 + look, 12 + look]) {
        const x = ox + ex * p, y = oy + ph;
        switch (o.eyes ?? 'open') {
        case 'closed': cr.rectangle(x, y + ph - 2, p, 2); break;
        case 'happy': cr.rectangle(x, y, p, ph * 0.42); break;
        case 'down': cr.rectangle(x, y + ph * 0.45, p, ph * 0.55); break;
        case 'up': cr.rectangle(x, y, p, ph * 0.55); break;
        default: cr.rectangle(x, y, p, ph);
        }
    }
    cr.fill();
    cr.restore();
}

// ---------- little props ----------

function sparkle(cr, x, y, s, a = 0.95) {
    rgba(cr, GOLD, a);
    cr.moveTo(x, y - s); cr.lineTo(x + s * 0.3, y - s * 0.3);
    cr.lineTo(x + s, y); cr.lineTo(x + s * 0.3, y + s * 0.3);
    cr.lineTo(x, y + s); cr.lineTo(x - s * 0.3, y + s * 0.3);
    cr.lineTo(x - s, y); cr.lineTo(x - s * 0.3, y - s * 0.3);
    cr.closePath();
    cr.fill();
}

function pixelZ(cr, x, y, s) {
    cr.rectangle(x, y, 4 * s, s);
    cr.rectangle(x + 2 * s, y + s, s, s);
    cr.rectangle(x + s, y + 2 * s, s, s);
    cr.rectangle(x, y + 3 * s, 4 * s, s);
    cr.fill();
}

function glyph(cr, text, x, y, size, c) {
    rgba(cr, c);
    cr.selectFontFace('Sans', 0, 1);
    cr.setFontSize(size);
    cr.moveTo(x, y);
    cr.showText(text);
}

function sweat(cr, x, y, p) {
    cr.setSourceRGBA(0.55, 0.78, 1, 0.95);
    cr.moveTo(x, y - p * 1.6);
    cr.curveTo(x + p, y - p * 0.2, x + p, y + p, x, y + p);
    cr.curveTo(x - p, y + p, x - p, y - p * 0.2, x, y - p * 1.6);
    cr.fill();
}

// ---------- side view at the laptop ----------

const SCREENS = {
    typing: {glow: [0.70, 0.86, 1]},
    running: {glow: [0.55, 1, 0.6]},
    web: {glow: [0.75, 0.75, 1]},
};

function side(cr, w, h, f, blink, kind) {
    const P = Math.floor(w / 21);
    const ox = Math.round((w - 21 * P) / 2);
    const oy = Math.round((h - 14 * P) / 2) + 4;
    const px = (x, y, ww = 1, hh = 1) => cr.rectangle(ox + x * P, oy + y * P, ww * P, hh * P);
    const screen = SCREENS[kind] ?? SCREENS.typing;

    const bob = (f >> 2) % 2;
    rgba(cr, ORANGE);
    px(1, 4 + bob, 9, 8);
    px(2, 12, 1, 2); px(4, 12, 1, 2); px(6, 12, 1, 2); px(8, 12, 1, 2);
    px(0, 8 + bob);
    cr.fill();

    rgba(cr, INK);
    if (blink)
        cr.rectangle(ox + 7 * P, oy + (8 + bob) * P - 2, P, 2);
    else
        px(7, 6 + bob, 1, 2);
    cr.fill();

    // arm + tapping hand (Bash: one steady hand on Enter, less hopping)
    const down = f % 2 === 0;
    const hx = kind === 'running' ? 13 : (f >> 1) % 2 ? 12 : 13;
    rgba(cr, ORANGE);
    px(10, 9 + bob); px(11, 10);
    px(hx, down ? 12 : 11);
    if (hx === 13)
        px(12, 11);
    cr.fill();

    // laptop
    cr.setSourceRGBA(0.78, 0.76, 0.73, 1);
    px(11, 13, 7, 1);
    cr.fill();
    cr.setSourceRGBA(0.50, 0.48, 0.46, 1);
    for (let k = 12; k < 17; k += 2)
        cr.rectangle(ox + k * P + 1, oy + 13 * P, P - 2, 1);
    px(17, 12, 1, 2); px(18, 8, 1, 4); px(19, 4, 1, 4);
    cr.fill();
    const g = 0.55 + 0.35 * Math.abs(Math.sin(f / 3));
    cr.setSourceRGBA(...screen.glow, g);
    px(17, 8, 1, 4); px(18, 4, 1, 4);
    cr.fill();

    // what's on the screen, floating above it
    const top = oy + 1 * P;
    if (kind === 'running') {
        // ">_" prompt with a blinking cursor
        cr.setSourceRGBA(0.55, 1, 0.6, 0.95);
        const x = ox + 11 * P, y = top - 2;
        cr.rectangle(x, y, 2, 2); cr.rectangle(x + 2, y + 2, 2, 2); cr.rectangle(x, y + 4, 2, 2);
        if ((f >> 1) % 2)
            cr.rectangle(x + 6, y + 5, 5, 2);
        cr.fill();
    } else if (kind === 'web') {
        // tiny spinning globe
        const cx = ox + 13 * P, cy = top + 1, r = 5;
        cr.setSourceRGBA(0.6, 0.75, 1, 0.95);
        cr.setLineWidth(1.3);
        cr.arc(cx, cy, r, 0, 2 * Math.PI); cr.stroke();
        cr.save(); cr.translate(cx, cy); cr.scale(Math.abs(Math.cos(f / 4)) + 0.05, 1);
        cr.arc(0, 0, r, 0, 2 * Math.PI); cr.restore(); cr.stroke();
        cr.moveTo(cx - r, cy); cr.lineTo(cx + r, cy); cr.stroke();
    } else if (down) {
        rgba(cr, GOLD, 0.9);
        const sx = ox + hx * P + (f % 3) - 1, sy = oy + 10 * P - (f % 4) * 2;
        cr.rectangle(sx, sy, 2, 2);
        cr.rectangle(sx + 4, sy - 3, 2, 2);
        cr.fill();
    }
}

// ---------- scenes ----------

const SCENES = {
    // usage moods (idle)
    happy: (cr, g, f, b) => {
        front(cr, g, {eyes: b ? 'closed' : 'open'});
        sparkle(cr, g.ox + 16 * g.p, g.oy - 6, g.p * 0.9);
    },
    ok: (cr, g, f, b) => front(cr, g, {eyes: b ? 'closed' : 'open'}),
    worried: (cr, g, f, b) => {
        front(cr, g, {eyes: b ? 'closed' : 'down'});
        sweat(cr, g.ox + 16 * g.p, g.oy - 2, g.p);
    },
    tired: (cr, g, f) => {
        front(cr, g, {eyes: 'closed', armL: 'down', armR: 'down'});
        rgba(cr, CREAM, 0.85);
        pixelZ(cr, g.ox + 12.5 * g.p, g.oy - 12, 2);
    },
    sleepy: (cr, g, f) => {
        front(cr, g, {eyes: 'closed', armL: 'down', armR: 'down'});
        rgba(cr, CREAM, 0.85);
        pixelZ(cr, g.ox + 12.5 * g.p, g.oy - 11, 2);
        pixelZ(cr, g.ox + 15 * g.p, g.oy - 17, 1.5);
    },
    confused: (cr, g, f, b) => {
        front(cr, g, {eyes: b ? 'closed' : 'open', look: (f >> 3) % 2 ? 1 : -1});
        glyph(cr, '?', g.ox + 15 * g.p, g.oy - 2, g.p * 3.2, CREAM);
    },

    // working (side view at the laptop)
    typing: (cr, g, f, b, w, h) => side(cr, w, h, f, b, 'typing'),
    running: (cr, g, f, b, w, h) => side(cr, w, h, f, b, 'running'),
    web: (cr, g, f, b, w, h) => side(cr, w, h, f, b, 'web'),

    // nose in a book while reading files
    reading: (cr, g, f) => {
        front(cr, g, {eyes: 'down', armL: 'hold', armR: 'hold', look: (f >> 4) % 2 ? 0 : -1});
        const {p, ph, ox, oy} = g;
        const by = oy + 2.1 * ph, bh = 1.6 * ph;
        cr.setSourceRGBA(0.35, 0.22, 0.18, 1); // cover
        cr.rectangle(ox + 3.6 * p, by - 1, 10.8 * p, bh + 3);
        cr.fill();
        rgba(cr, CREAM, 1);                   // pages
        cr.rectangle(ox + 4 * p, by, 4.8 * p, bh);
        cr.rectangle(ox + 9.2 * p, by, 4.8 * p, bh);
        cr.fill();
        cr.setSourceRGBA(0.6, 0.56, 0.5, 1);  // text lines
        for (let i = 0; i < 3; i++) {
            const ly = by + 3 + i * (bh - 6) / 2;
            cr.rectangle(ox + 4.6 * p, ly, 3.6 * p, 1);
            cr.rectangle(ox + 9.8 * p, ly, 3.6 * p, 1);
        }
        cr.fill();
        // a page turning every ~2 s
        const t = f % 12;
        if (t < 4) {
            const pw = 4.8 * p * Math.cos((t / 4) * Math.PI);
            cr.setSourceRGBA(1, 0.98, 0.94, 1);
            cr.rectangle(ox + 9 * p, by - 1, pw, bh + 1);
            cr.fill();
        }
        // hands on the cover
        rgba(cr, ORANGE);
        cr.rectangle(ox + 2.6 * p, by + bh * 0.3, 1.4 * p, ph * 0.7);
        cr.rectangle(ox + 14 * p, by + bh * 0.3, 1.4 * p, ph * 0.7);
        cr.fill();
    },

    // thought bubble while the model is thinking
    thinking: (cr, g, f, b) => {
        front(cr, g, {eyes: b ? 'closed' : 'up', look: (f >> 4) % 2 ? 1 : 0});
        const {p, ox, oy} = g;
        cr.setSourceRGBA(0.96, 0.94, 0.90, 0.92);
        cr.arc(ox + 12 * p, oy - 2, 1.3, 0, 2 * Math.PI); cr.fill();
        cr.arc(ox + 13.2 * p, oy - 5.5, 2.2, 0, 2 * Math.PI); cr.fill();
        const cx = ox + 14.6 * p, cy = oy - 12;
        cr.save(); cr.translate(cx, cy); cr.scale(1.5, 1);
        cr.arc(0, 0, 5, 0, 2 * Math.PI); cr.restore(); cr.fill();
        rgba(cr, ORANGE);
        const n = (f >> 1) % 4;
        for (let i = 0; i < n; i++)
            cr.rectangle(cx - 5 + i * 4, cy - 1, 2, 2);
        cr.fill();
    },

    // a tool has been pending for a while: maybe a permission prompt
    waiting: (cr, g, f, b) => {
        front(cr, g, {eyes: b ? 'closed' : 'open', armR: (f >> 1) % 2 ? 'high' : 'up'});
        glyph(cr, '?', g.ox + 3 * g.p, g.oy - 3, g.p * 3, GOLD);
    },

    // a tool failed
    oops: (cr, g, f) => {
        front(cr, g, {eyes: 'open', dx: f % 2 ? 1.5 : -1.5, armL: 'high', armR: 'high'});
        cr.setSourceRGBA(0.95, 0.35, 0.3, 1);
        const x = g.ox + 15.5 * g.p, y = g.oy - 14;
        cr.rectangle(x, y, 3, 8); cr.rectangle(x, y + 10, 3, 3);
        cr.fill();
    },

    // turn finished
    done: (cr, g, f, b, w, h) => {
        const hop = Math.round(Math.abs(Math.sin(f * 0.55)) * 7);
        const colors = [[0.85, 0.47, 0.34], [1, 0.82, 0.4], [0.55, 0.78, 1], [1, 0.6, 0.75], [0.55, 0.9, 0.6]];
        for (let i = 0; i < 12; i++) {
            const c = colors[i % colors.length];
            cr.setSourceRGBA(...c, 0.95);
            const x = (i * 23 + (i % 3) * f) % w;
            const y = ((i * 17 + f * (2 + (i % 3))) % (h + 10)) - 10;
            cr.rectangle(x, y, i % 2 ? 3 : 2, i % 2 ? 2 : 3);
            cr.fill();
        }
        front(cr, g, {eyes: 'happy', armL: 'high', armR: 'high', dy: -hop});
    },

    // the 5-hour window just reset
    fresh: (cr, g, f) => {
        front(cr, g, {eyes: 'happy', armL: 'high', armR: 'high', dy: (f >> 2) % 2 ? -2 : 0});
        sparkle(cr, g.ox + 2 * g.p, g.oy - 10, g.p * ((f >> 1) % 2 ? 0.9 : 0.5));
        sparkle(cr, g.ox + 15.5 * g.p, g.oy - 6, g.p * ((f >> 1) % 2 ? 0.5 : 0.9));
    },

    // late at night: nightcap and snoring
    night: (cr, g, f) => {
        front(cr, g, {eyes: 'closed', armL: 'down', armR: 'down'});
        const {p, ph, ox, oy} = g;
        cr.setSourceRGBA(0.35, 0.45, 0.85, 1);
        cr.moveTo(ox + 4 * p, oy + 1);
        cr.lineTo(ox + 13 * p, oy + 1);
        cr.curveTo(ox + 12 * p, oy - ph * 1.2, ox + 15 * p, oy - ph * 1.6, ox + 16 * p, oy - ph * 0.2);
        cr.curveTo(ox + 11 * p, oy - ph * 1.6, ox + 6 * p, oy - ph * 1.2, ox + 4 * p, oy + 1);
        cr.fill();
        cr.setSourceRGBA(1, 1, 1, 0.95);
        cr.rectangle(ox + 3.5 * p, oy - 1, 10 * p, 3);
        cr.arc(ox + 16 * p, oy - ph * 0.2, 2.6, 0, 2 * Math.PI);
        cr.fill();
        rgba(cr, CREAM, 0.85);
        const rise = (f >> 1) % 8;
        pixelZ(cr, ox + 1 * p, oy - 6 - rise, 1.5);
    },

    // morning coffee
    morning: (cr, g, f, b) => {
        front(cr, g, {eyes: b ? 'closed' : 'happy', armR: 'up'});
        const {p, ph, ox, oy} = g;
        const mx = ox + 14.6 * p, my = oy + 0.5 * ph, mw = 2.2 * p, mh = 1.3 * ph;
        cr.setSourceRGBA(0.96, 0.94, 0.90, 1);
        cr.rectangle(mx, my, mw, mh);
        cr.fill();
        cr.setLineWidth(1.5);
        cr.arc(mx + mw, my + mh / 2, 2.5, -Math.PI / 2, Math.PI / 2);
        cr.stroke();
        cr.setSourceRGBA(0.45, 0.28, 0.18, 1);
        cr.rectangle(mx + 1, my + 1, mw - 2, 2);
        cr.fill();
        cr.setSourceRGBA(1, 1, 1, 0.6);
        for (let i = 0; i < 2; i++) {
            const t = (f + i * 3) % 6;
            cr.rectangle(mx + 2 + i * 4 + (t % 2), my - 3 - t * 2, 2, 2);
        }
        cr.fill();
    },

    // lock screen, nothing running: curled up flat, breathing slowly, z's drifting up
    nap: (cr, g, f) => {
        const {p, ph, ox, oy} = g;
        const breath = (f >> 3) % 2;                     // slow in / out
        const top = oy + 1.6 * ph - breath * ph * 0.25;
        const bottom = oy + 5 * ph;
        rgba(cr, CREAM, 0.18);                           // pillow
        cr.rectangle(ox + 1 * p, bottom - ph * 0.6, 16 * p, ph * 0.6);
        cr.fill();
        rgba(cr, ORANGE);
        cr.rectangle(ox + 3 * p, top, 12 * p, bottom - ph * 0.6 - top);   // squashed body
        cr.rectangle(ox + 1.5 * p, bottom - ph * 1.6, 1.5 * p, ph);       // arms tucked
        cr.rectangle(ox + 15 * p, bottom - ph * 1.6, 1.5 * p, ph);
        cr.fill();
        rgba(cr, INK);
        for (const ex of [5, 12])
            cr.rectangle(ox + ex * p, top + ph * 0.75, p, 2);
        cr.fill();
        for (let i = 0; i < 3; i++) {                    // z's float up and fade
            const t = ((f >> 1) + i * 5) % 15;
            rgba(cr, CREAM, 0.9 * (1 - t / 15));
            pixelZ(cr, ox + (13.5 + i * 1.4) * p + t * 0.6, top - 10 - t * 2.4, Math.max(1.5, p / 3.5) + i * 0.5);
        }
    },

    // lock screen at night: nightcap Clawd asleep under a pixel moon, stars twinkling
    moonlit: (cr, g, f, b, w, h) => {
        SCENES.night(cr, g, f, b, w, h);
        const s = Math.max(2, Math.round(g.p / 2.5));    // moon pixel size
        const mx = Math.round(g.ox + 1.5 * g.p), my = 2;
        cr.setSourceRGBA(1, 0.93, 0.62, 1);
        // 6×6 crescent, opening to the right
        const moon = ['..##..', '.##...', '##....', '##....', '.##...', '..##..'];
        moon.forEach((row, y) => [...row].forEach((c, x) => {
            if (c === '#')
                cr.rectangle(mx + x * s, my + y * s, s, s);
        }));
        cr.fill();
        for (const [i, sx, sy] of [[0, 0.62, 0.05], [1, 0.9, 0.22], [2, 0.36, 0.14]]) {
            if ((f >> 2) % 3 === i)                       // one star blinks off at a time
                continue;
            cr.setSourceRGBA(1, 1, 1, 0.85);
            cr.rectangle(Math.round(w * sx), Math.round(h * sy), s - 1, s - 1);
            cr.fill();
        }
    },

    // lock screen, unlock prompt just appeared: eyes pop open, big stretch
    wake: (cr, g, f) => {
        front(cr, g, {eyes: f < 2 ? 'down' : 'open', armL: 'high', armR: 'high', dy: f % 4 < 2 ? -2 : 0});
        sparkle(cr, g.ox + 16 * g.p, g.oy - 8, g.p * 0.8);
    },

    // idle fidgets
    look: (cr, g, f, b) => front(cr, g, {eyes: b ? 'closed' : 'open', look: [-1, -1, -1, 0, 1, 1, 1, 0][(f >> 1) % 8]}),
    hop: (cr, g, f) => front(cr, g, {eyes: 'happy', dy: -Math.round(Math.abs(Math.sin(f * 0.7)) * 6)}),
    wave: (cr, g, f, b) => front(cr, g, {eyes: b ? 'closed' : 'happy', armL: (f >> 1) % 2 ? 'high' : 'up'}),
};

export const ANIMATED = new Set(['typing', 'running', 'web', 'reading', 'thinking', 'waiting',
    'oops', 'done', 'fresh', 'night', 'morning', 'look', 'hop', 'wave', 'confused', 'nap', 'wake', 'moonlit']);

export function drawClawd(cr, w, h, scene, frame, blink) {
    const g = frontGrid(w, h);
    (SCENES[scene] ?? SCENES.ok)(cr, g, frame, blink, w, h);
}

export const SCENE_NAMES = Object.keys(SCENES);
