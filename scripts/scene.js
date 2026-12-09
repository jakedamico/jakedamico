// Draws the README's build site: a flat, side-on night scene in jakedami.co's look (the
// riverkeep palette, everything a monospace character) with "building stuff_" typed in
// its sky. A stickman builds my top three projects by lines committed this year, the same
// three, in the same order, as the top-projects panel under it (both read byRepo in
// ../loc-data.json, which scripts/loc-stats.js writes just before this runs), each as its
// own building with floors by its lines (see "the buildings" below), named on the flag it
// raises when it is done.
// The stickman is the site's figure (portfolio/themes/folk.js): a skeleton whose bones
// are runs of '-' turned along each bone. Here every joint is a nested group that CSS
// keyframes rotate; the choreography is simulated below and written out as keyframes.
// The build plays once, when the image loads: he tosses each building up from the pile a
// piece at a time (the base, each floor, the top), hammers the keep home, and every
// finished building raises its flag and lights its windows; a cheer and a meteor. The
// buildings stay, the lighthouse sweeping its beam and the windmill turning its sails.
// Then he walks to the campfire and roasts marshmallows for good, as on the site: a loop
// in which the first one catches fire and the second toasts golden.
// One image for both GitHub themes: a night window, like the site.
//
//   node scripts/loc-stats.js && node scripts/scene.js      -> dist/scene.svg
'use strict';
const fs = require('fs');
const path = require('path');

// ── layout (px) ────────────────────────────────────────────────────────────
const W = 880, CW = 8, CH = 14, COLS = W / CW;
const SKY_ROWS = 9, STRATA_ROWS = 2, PAD_Y = 6;
const GY = PAD_Y + SKY_ROWS * CH;            // top of the grass row
const FEET = GY + 3;                         // where feet stand, a little into the grass
const H = GY + (1 + STRATA_ROWS) * CH + PAD_Y;
const FONT = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const TEXT = { x: W / 2, y: 31, px: 23, spacing: 1.4 };   // "building stuff_", as the old typing svg
const MOON = { x: 64, y: 34, r: 13 };
const FIRE_X = 176, TENT_X = 78, PINES = [262, 418];
const XS = 480;                              // where he stands to pick and toss
const PILE = [[508, 0], [532, 0], [520, 1]]; // the supply pile: brick centres x, row
const SITES = [566, 676, 782];               // the buildings' left edges, in the panel's order
const XH = SITES[0] - 30;                    // where he stands to hammer the keep

// riverkeep's colour table (portfolio/themes/riverkeep.js COLORS)
const C = {
  bg: '#080f18', grass: [97, 146, 86], stone: [193, 209, 217], tree: [70, 132, 124],
  rock: [92, 120, 128], warm: [255, 177, 76], star: [193, 213, 215], moon: [227, 234, 207],
  fire: [255, 150, 53], pink: [214, 154, 173], cream: [233, 219, 152], lilac: [173, 163, 208],
  blue: [119, 179, 200], fly: [219, 231, 139], ember: [255, 206, 103], moss: [98, 129, 86],
  shrub: [89, 139, 78], bark: [176, 111, 60], canvas: [184, 161, 122], earth: [140, 112, 77],
};
// the ground's rows under the grass (colour and glyphs)
const GROUND = [{ colour: C.earth, glyphs: ':.;%:,' }, { colour: C.rock, glyphs: '#%=#&' }];
const NEUTRAL = [150, 165, 172];             // the supply pile's bricks

// ── the buildings ──────────────────────────────────────────────────────────
// Each project gets its own building, by its place in the panel: a castle keep (riverkeep's
// keep), a lighthouse, a windmill. Its floors follow its lines (the keep has MAX_FLOORS.keep
// at the top project's lines, the others their share), so the three still stand like the
// panel's bars. (Plain stacked blocks came first and were dropped, Dec 8 2026: boring.)
const KINDS = ['keep', 'lighthouse', 'windmill'];
const MAX_FLOORS = { keep: 5, lighthouse: 4, windmill: 4 };
// A building, bottom row first, as the pieces he tosses up (the base, each floor, the
// top): rows of [characters, a colour role per character]. Roles: s stone, w wood, p pink
// stripe, c canvas, r roof, o the windmill's hub, W a window pane, L the lighthouse lamp
// (both light up when the building is done).
function design(kind, floors) {
  const P = [];
  if (kind === 'keep') {
    P.push([['|  /^\\  |', 's  www  s']]);
    for (let k = 1; k < floors; k++) P.push([['|[W] [W]|', 'ssWs sWss']]);
    P.push([['n_n_n_n_n', 'sssssssss']]);
  } else if (kind === 'lighthouse') {
    P.push([[' /_n_\\ ', ' sswss ']]);
    for (let k = 1; k < floors; k++) P.push([k % 2 ? [' |===| ', ' sppps '] : [' | W | ', ' s W s ']]);
    P.push([['[=====]', 'swwwwws'], ['  |L|  ', '  sLs  '], ['  /^\\  ', '  rrr  ']]);
  } else {
    P.push([['/__n__\\', 'cccwccc']]);
    for (let k = 1; k < floors; k++) P.push([[' |[W]| ', ' ccWcc ']]);
    P.push([['  /^\\  ', '  rrr  '], ['   o   ', '   o   ']]);
  }
  return P;
}
const ROLE = { s: [C.stone, .78], w: [C.bark, .9], p: [C.pink, 1], c: [C.canvas, .9], r: [C.bark, 1], o: [C.stone, 1] };
const DARK_PANE = [62, 80, 92];               // a window before it is lit
const SAIL_R = 27;                            // the windmill's sails, hub to tip
const BEAM = { len: 190, half: 12, period: 6 };  // the lighthouse beam, and one turn of it (s)

// ── the figure (px; folk.js RIG at 11 px a unit) ───────────────────────────
const U = 11;
const RIG = { thigh: .95 * U, shin: .95 * U, torso: 1.55 * U, head: .62 * U, drop: .22 * U, upper: .8 * U, lower: .75 * U };
const LIMB_PX = 16;                          // font size of the bones' dashes
// Angles in radians from hanging straight down, positive toward where he faces; aL, bL,
// aS, bS are relative to their parent bone (folk.js's convention). a = near side, b = far.
const POSES = {
  rest:   { lean: 0, aU: .16, aL: .2, bU: -.18, bL: .2, aT: .2, aS: 0, bT: -.2, bS: 0 },
  pick:   { lean: .78, aU: .95, aL: .15, bU: .85, bL: .2, aT: .62, aS: -1.05, bT: .40, bS: -.95 },
  wind:   { lean: -.16, aU: .35, aL: 1.0, bU: .25, bL: 1.05, aT: .28, aS: -.5, bT: -.05, bS: -.35 },
  toss:   { lean: .14, aU: 2.25, aL: .12, bU: 2.1, bL: .18, aT: .12, aS: 0, bT: -.22, bS: 0 },
  raise:  { lean: -.08, aU: 2.9, aL: .95, bU: .45, bL: .9, aT: .16, aS: -.1, bT: -.16, bS: 0 },
  strike: { lean: .24, aU: 1.3, aL: .1, bU: .5, bL: .8, aT: .2, aS: -.15, bT: -.2, bS: 0 },
  cheer:  { lean: -.1, aU: 2.75, aL: .12, bU: 3.5, bL: -.12, aT: .12, aS: 0, bT: -.12, bS: 0 },
  // folk.js's roast: one hand holds the stick out over the fire
  roast:  { lean: .07, aU: .72, aL: .40, bU: .05, bL: .25, aT: .28, aS: -.05, bT: -.26, bS: -.12 },
};
// The roast pose for a stick raised r (0 out over the fire, 1 upright at his mouth), and
// leaning in to blow (b 0..1): the near hand comes up and in as the stick rises.
const roastPose = (r, b = 0) => ({ ...POSES.roast, lean: POSES.roast.lean + .16 * b,
  aU: POSES.roast.aU + .33 * r, aL: POSES.roast.aL + .8 * r });
// The stick: its length, the angle above level it is lifted to, and the point over the
// flames its tip reaches when lowered.
const STICK = { len: 34, up: 1.36 };
const STICK_TIP = () => ({ x: FIRE_X + 2, y: GY - 30 });
// The marshmallow: white, then golden, then toasted; charred after it has burned.
const MALLOW = { white: [246, 241, 228], golden: [236, 196, 112], toasted: [196, 140, 74], charred: [74, 60, 50] };
const toastColour = (d) => (d < .55 ? MALLOW.white.map((v, i) => mix(v, MALLOW.golden[i], d / .55))
  : MALLOW.golden.map((v, i) => mix(v, MALLOW.toasted[i], (d - .55) / .45)));
const WALK = { stride: .42, knee: .70, arm: .45, speed: 56 };   // folk.js WALK; px a second

// ── helpers ────────────────────────────────────────────────────────────────
const TAU = Math.PI * 2;
const n = (v) => +v.toFixed(2);
const deg = (r) => (r * 180) / Math.PI;
// CSS's ease-in-out, cubic-bezier(.42, 0, .58, 1): the browser eases every pose change
// with it between two keyframes, and the simulation uses the same curve so that what it
// works out (where his hands are, for the block he holds) is what the browser draws.
const ease = (x) => {
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const t = (lo + hi) / 2, bx = 3 * (1 - t) * (1 - t) * t * .42 + 3 * (1 - t) * t * t * .58 + t * t * t;
    if (bx < x) lo = t; else hi = t;
  }
  const t = (lo + hi) / 2;
  return 3 * (1 - t) * t * t + t * t * t;
};
const mix = (a, b, t) => a + (b - a) * t;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rgb = (c, k = 1) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0')).join('');
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Characters placed one by one (each centred on its x, y), gathered into one <text> per
// colour and class: the viewer's monospace font decides nothing about the layout.
class Glyphs {
  constructor() { this.runs = new Map(); }
  add(x, y, ch, fill, cls = '') {
    const k = `${fill}|${cls}`;
    if (!this.runs.has(k)) this.runs.set(k, { fill, cls, xs: [], ys: [], chars: '' });
    const r = this.runs.get(k);
    for (const c of ch) {
      if (c !== ' ') { r.xs.push(n(x)); r.ys.push(n(y)); r.chars += c; }
      x += CW;
    }
  }
  render() {
    return [...this.runs.values()].map((r) =>
      `<text${r.cls ? ` class="${r.cls}"` : ''} fill="${r.fill}" x="${r.xs.join(' ')}" y="${r.ys.join(' ')}">${esc(r.chars)}</text>`).join('');
  }
}

// ── data ───────────────────────────────────────────────────────────────────
function load() {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'loc-data.json'), 'utf8'));
  // the top-projects panel's order: byRepo by lines, biggest first, names lowercased
  const top = Object.entries(d.byRepo).sort((a, b) => b[1] - a[1]).slice(0, KINDS.length);
  if (!top.length) throw new Error('loc-data.json has no repos to build');
  const towers = top.map(([name, lines], i) => {
    const kind = KINDS[i];
    const floors = Math.max(1, Math.min(MAX_FLOORS[kind], Math.round((lines / top[0][1]) * MAX_FLOORS.keep)));
    return { repo: name.toLowerCase(), lines, kind, floors, pieces: design(kind, floors) };
  });
  return { towers };
}

// Where each building stands and what sits on it: its left edge, width, the top of its
// last row, and its flag (a pole on its roof; the windmill's stands beside it, clear of
// the sails).
function site(t, ti) {
  const left = SITES[ti], w = t.pieces[0][0][0].length;
  const rows = t.pieces.reduce((a, p) => a + p.length, 0), top = GY - rows * CH;
  const hub = t.kind === 'windmill' ? { x: left + 3 * CW + CW / 2, y: GY - (rows - 1) * CH - CH / 2 + 1 } : null;
  const flag = t.kind === 'keep' ? { x: left + CW / 2, base: top, rows: 2 }
    : t.kind === 'lighthouse' ? { x: left + 3 * CW + CW / 2, base: top, rows: 2 }
    : { x: left - 10, base: GY, rows: Math.ceil((GY - (hub.y - SAIL_R)) / CH) + 1 };
  return { left, w, rows, top, hub, flag, flagTop: flag.base - flag.rows * CH };
}

// ── choreography ───────────────────────────────────────────────────────────
// A list of timed segments, each setting the figure's state (x, facing, pose, hop,
// hammer in hand) for a moment u in 0..1 of its span, plus the times things happen.
function choreograph(counts) {
  const segs = [];
  let T = 0;
  const cur = { x: XS, face: 1, pose: POSES.rest, hammer: 0, stick: 0, raise: 0 };
  const ev = { picks: [], tosses: [], hits: [], flags: [] };
  const blend = (a, b, t) => Object.fromEntries(Object.keys(a).map((k) => [k, mix(a[k], b[k], t)]));
  // kind: 'ease' (one pose eased into another: two keyframes do it), 'walk' (sampled),
  // or 'hold'
  const seg = (dur, fn, kind = 'hold') => {
    const { x, face, hammer, pose, stick, raise } = cur;
    segs.push({ t0: T, t1: T + dur, kind, fn: (u, st) => { Object.assign(st, { x, face, hammer, pose, hop: 0, stick, raise }); fn(u, st); } });
    T += dur;
  };
  const toPose = (P, dur) => {
    const from = cur.pose;
    seg(dur, (u, st) => { st.pose = blend(from, P, ease(u)); }, 'ease');
    cur.pose = P;
  };
  const to = (name, dur) => toPose(POSES[name], dur);
  const hold = (dur) => seg(dur, () => {});
  // legs and arms swing with the distance covered, so the feet do not skate
  const cycle = 4 * (RIG.thigh + RIG.shin) * Math.sin(WALK.stride);
  const walk = (x1) => {
    const x0 = cur.x, dist = Math.abs(x1 - x0), dur = dist / WALK.speed;
    cur.face = Math.sign(x1 - x0) || cur.face;
    seg(dur, (u, st) => {
      st.x = mix(x0, x1, u);
      const ph = ((dist * u) / cycle) * TAU, s = Math.sin(ph), c = Math.cos(ph);
      const stride = {
        lean: .06, aU: -WALK.arm * s + .05, aL: .3, bU: WALK.arm * s + .05, bL: .3,
        aT: WALK.stride * s, aS: -WALK.knee * Math.max(0, c), bT: -WALK.stride * s, bS: -WALK.knee * Math.max(0, -c),
      };
      st.pose = blend(POSES.rest, stride, Math.min(1, (u * dur) / .15, ((1 - u) * dur) / .15));
    }, 'walk');
    cur.x = x1;
  };
  const hammer = (hits) => {
    walk(XH);
    cur.hammer = 1;
    for (let i = 0; i < hits; i++) { to('raise', .18); to('strike', .09); ev.hits.push(T); }
    to('rest', .2);
    cur.hammer = 0;
  };

  hold(.4);
  counts.forEach((count, tower) => {
    for (let i = 0; i < count; i++) {
      to('pick', .3); ev.picks.push(T);
      to('wind', .2);
      to('toss', .12); ev.tosses.push(T);
      to('rest', .18);
    }
    // the nearest tower is hammered home before its flag; the others' flags rise when
    // their last block lands (scene() knows when: null here)
    if (tower === 0) { hammer(3); ev.flags.push(T); walk(XS); cur.face = 1; hold(.15); } else ev.flags.push(null);
  });
  if (counts.length > 1) hold(1.1);                // the last, longest toss is still in the air
  to('cheer', .25);
  for (let i = 0; i < 2; i++) seg(.3, (u, st) => { st.hop = 6 * 4 * u * (1 - u); });
  ev.meteor = T - .5;
  hold(.5);
  to('rest', .3);
  // then to the fire: he picks up a stick there, stands with a fresh marshmallow held up
  // and lowers it over the flames, where roastLoop() takes over
  walk(fireSpot());
  to('pick', .3);
  ev.stick = T;
  cur.stick = 1; cur.raise = 1;
  toPose(roastPose(1), .45);
  seg(.7, (u, st) => { st.raise = mix(1, 0, ease(u)); st.pose = roastPose(st.raise); }, 'ease');
  cur.raise = 0; cur.pose = roastPose(0);
  return { segs, ev, dur: T };
}

// Where he stands to roast: right of the fire, facing it, so that the lowered stick's tip
// is over the flames.
function fireSpot() {
  const { handA } = reach(roastPose(0)), tip = STICK_TIP();
  const dy = tip.y - (FEET + handA.y);
  return tip.x + handA.x + Math.sqrt(Math.max(0, STICK.len * STICK.len - dy * dy));
}

// The roast, looped for good once the build is done: folk.js's roast() as a fixed script.
// The first marshmallow catches fire: he waves it about, leans in and blows it out, and
// stares at the charred lump before eating it anyway; the next one toasts golden. Returns
// the segments and the marshmallow's colour, flame and smoke over the loop.
function roastLoop() {
  const segs = [];
  let T = 0, r = 0, b = 0;                         // the stick's raise, the blow lean
  const x = fireSpot();
  const mallow = [[0, MALLOW.white, 1]], flame = [[0, 0]], smoke = [[0, 0]], ev = { eats: [] };
  const seg = (dur, fn, kind = 'hold') => {
    const r0 = r, b0 = b;
    segs.push({ t0: T, t1: T + dur, kind, fn: (u, st) => {
      Object.assign(st, { x, face: -1, hammer: 0, hop: 0, stick: 1, raise: r0, blow: b0 });
      fn(u, st);
      st.pose = roastPose(st.raise, st.blow);
    } });
    T += dur;
  };
  const move = (r1, b1, dur) => {
    const r0 = r, b0 = b;
    seg(dur, (u, st) => { st.raise = mix(r0, r1, ease(u)); st.blow = mix(b0, b1, ease(u)); }, 'ease');
    r = r1; b = b1;
  };
  const hold = (dur) => seg(dur, () => {});
  // held over the coals, bobbing a little, while it browns from d0 to d1
  const toast = (dur, d0, d1) => {
    mallow.push([T, toastColour(d0), 1], [T + dur, toastColour(d1), 1]);
    seg(dur, (u, st) => { st.raise = .03 * Math.sin(u * Math.PI * 3); }, 'sample');
  };
  // lifted up to his mouth and eaten, the stick rested while he chews, then a fresh one
  const eat = () => {
    move(1, 0, .8);
    ev.eats.push(T);
    const c = mallow[mallow.length - 1][1];
    mallow.push([T - .02, c, 1], [T, c, 0]);
    move(.4, 0, .5);
    hold(1.3);
    mallow.push([T - .02, MALLOW.white, 0], [T, MALLOW.white, 1]);
    move(0, 0, .7);
  };

  toast(3.5, 0, .5);
  flame.push([T, 0]);
  move(.2, 0, .6);                                 // it catches: a small lift as it goes up
  flame.push([T, 1]);
  mallow.push([T, C.fire, 1]);
  const wr = r, WAVE = 2;
  seg(WAVE, (u, st) => {                           // waved about, to put it out
    const age = u * WAVE;
    st.raise = mix(wr, .5 + .28 * Math.sin(age * 12), Math.min(1, age / .2));
  }, 'sample');
  r = .5 + .28 * Math.sin(WAVE * 12);
  move(.8, 1, .3);                                 // leans in to blow it out
  ev.blow = [T, T + 1.1];
  hold(1.1);
  flame.push([T - 1.1, 1], [T, 0]);
  mallow.push([T - .02, C.fire, 1], [T, MALLOW.charred, 1]);
  smoke.push([T - .02, 0], [T, 1]);
  move(.55, 0, .4);                                // a long look at the charred lump
  hold(1.4);
  eat();
  smoke.push([ev.eats[0] + .6, 0]);
  toast(5, 0, 1);                                  // the next one toasts golden
  ev.meteor = T - 2.5;
  eat();
  return { segs, dur: T, mallow, flame, smoke, ev };
}

// Where the pose puts things, relative to the feet, facing right, y up negative.
function reach(p) {
  const leg = (t, s) => Math.cos(t) * RIG.thigh + Math.cos(t + s) * RIG.shin;
  const hip = Math.max(leg(p.aT, p.aS), leg(p.bT, p.bS));
  const sx = Math.sin(p.lean) * (RIG.torso - RIG.drop), sy = -hip - Math.cos(p.lean) * (RIG.torso - RIG.drop);
  const hand = (u, l) => ({
    x: sx + Math.sin(u) * RIG.upper + Math.sin(u + l) * RIG.lower,
    y: sy + Math.cos(u) * RIG.upper + Math.cos(u + l) * RIG.lower,
  });
  const a = hand(p.aU, p.aL), b = hand(p.bU, p.bL);
  const reachHead = RIG.torso + RIG.head;
  return { hip, hands: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, handA: a,
    head: { x: Math.sin(p.lean) * reachHead, y: -hip - Math.cos(p.lean) * reachHead } };
}

// Keeps only the samples a straight line between its neighbours would miss by more than
// tol (Ramer-Douglas-Peucker over time): [t, ...values] rows.
function thin(rows, tol) {
  const keep = new Array(rows.length).fill(false);
  keep[0] = keep[rows.length - 1] = true;
  const stack = [[0, rows.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const u = (rows[i][0] - rows[a][0]) / (rows[b][0] - rows[a][0]);
      for (let k = 1; k < rows[i].length; k++) {
        const e = Math.abs(rows[i][k] - mix(rows[a][k], rows[b][k], u));
        if (e > worst) { worst = e; at = i; }
      }
    }
    if (worst > tol) { keep[at] = true; stack.push([a, at], [at, b]); }
  }
  return rows.filter((_, i) => keep[i]);
}

// ── draw ───────────────────────────────────────────────────────────────────
function scene({ towers }) {
  // every piece he tosses: its building, its place there, and the row it starts on
  const pieces = towers.flatMap((t, ti) => {
    let row = 0;
    return t.pieces.map((rows, pi) => { const pc = { tower: ti, pi, rows, row0: row }; row += rows.length; return pc; });
  });
  const sites = towers.map(site);
  const rand = random(pieces.length * 977 + towers[0].repo.length * 131 + 7);
  // A: the build, played once and held at its end; B: the roast, looped for good after it
  const A = choreograph(towers.map((t) => t.pieces.length)), B = roastLoop();
  const ev = A.ev;
  const css = [];
  const ms = (sec) => `${n(sec * 1000)}ms`;
  // keyframes over a phase: rows are [t (s into the phase), cssText]. Two rows that round
  // to one percentage merge into one keyframe, so a jump is a step-end row, never a pair
  // of rows a moment apart.
  const keys = (name, rows, P) => css.push(`@keyframes ${name}{${rows.map(([t, v]) =>
    `${+Math.max(0, Math.min(100, (100 * t) / P.dur)).toFixed(3)}%{${v}}`).join('')}}`);
  // a class running keyframes in A (once, holding the last frame) and/or B (from A's end,
  // forever; it overrides A's held frame): parts are [keyframes, 'A' or 'B', timing]
  const play = (cls, parts, extra = '') => {
    const list = (f) => parts.map(f).join(',');
    css.push(`.${cls}{${extra}animation-name:${list((q) => q[0])};animation-duration:${list((q) => ms((q[1] === 'A' ? A : B).dur))};` +
      `animation-delay:${list((q) => (q[1] === 'A' ? '0ms' : ms(A.dur)))};animation-iteration-count:${list((q) => (q[1] === 'A' ? '1' : 'infinite'))};` +
      `animation-fill-mode:${list((q) => (q[1] === 'A' ? 'forwards' : 'none'))};animation-timing-function:${list((q) => q[2] || 'linear')}}`);
    return cls;
  };
  const once = (name, rows, timing) => { keys(name + 'a', rows, A); return play(name, [[name + 'a', 'A', timing]]); };

  // sky: stars keep clear of the title, the moon and where the towers and flags rise
  const sky = new Glyphs();
  const clear = [
    [TEXT.x - 122, 4, TEXT.x + 122, 46],
    ...sites.map((g, i) => [g.left - 14, g.flagTop - 10, g.left + g.w * CW + 22 + towers[i].repo.length * 7.5, GY]),
    [MOON.x - 30, MOON.y - 30, MOON.x + 30, MOON.y + 30], [TENT_X - 34, GY - 48, FIRE_X + 30, GY], ...PINES.map((x) => [x - 18, GY - 62, x + 18, GY]),
  ];
  const free = (x, y) => !clear.some(([a, b, c, d]) => x > a && x < c && y > b && y < d);
  const star = (x, y, bright) => {
    const ch = bright > .8 ? (rand() < .5 ? '+' : '*') : rand() < .75 ? '.' : "'";
    sky.add(x, y, ch, rgb(C.star, .3 + .7 * bright), rand() < .4 ? `tw tw${Math.floor(rand() * 3)}` : '');
  };
  for (let i = 0; i < 95; i++) {
    const x = 8 + rand() * (W - 16), y = PAD_Y + 4 + rand() * (GY - 26 - PAD_Y), b = rand() ** 2;
    if (free(x, y)) star(x, y, y > GY - 46 ? b * .6 : b);
  }
  for (let i = 0; i < 10; i++) {                 // a loose ring of stars round the title
    const a = (i / 10) * TAU + rand() * .4;
    const x = TEXT.x + Math.cos(a) * (150 + rand() * 26), y = 25 + Math.sin(a) * (17 + rand() * 6);
    if (y > PAD_Y + 3 && free(x, y)) star(x, y, .55 + rand() * .45);
  }
  css.push('.tw{animation:tw 3.1s ease-in-out infinite}.tw1{animation-duration:4.3s;animation-delay:-1.7s}' +
    '.tw2{animation-duration:5.6s;animation-delay:-3.2s}@keyframes tw{0%,100%{opacity:1}50%{opacity:.25}}');

  // the moon: a small disc of characters lit from the upper right, in a soft halo
  const moon = new Glyphs();
  for (let y = -12; y <= 12; y += 6) {
    for (let x = -10; x <= 10; x += 5) {
      if (x * x + y * y > MOON.r * MOON.r) continue;
      const lit = (x * .72 - y * .6) / MOON.r;        // riverkeep's MOON_LIGHT, flattened
      moon.add(MOON.x + x, MOON.y + y, lit > .25 ? '@' : lit > -.35 ? 'o' : ':', rgb(C.moon, .55 + .45 * Math.max(0, Math.min(1, lit + .6))), 'mn');
    }
  }

  // ground: a grass row (a foundation under each tower), then plain earth and rock
  const ground = new Glyphs();
  const cell = (c, r) => [c * CW + CW / 2, GY + r * CH + CH / 2];
  const plots = sites.map((g) => [g.left, g.left + g.w * CW]);
  for (let c = 0; c < COLS; c++) {
    const [x, y] = cell(c, 0);
    if (plots.some(([a, b]) => x > a && x < b)) ground.add(x, y - 3, '=', rgb(C.stone, .42));
    else ground.add(x, y - 1, '"\'",\'"'[Math.floor(rand() * 6)], rgb(rand() < .2 ? C.shrub : C.grass, .5 + rand() * .3));
    for (let r = 1; r <= STRATA_ROWS; r++) {
      const [gx, gy] = cell(c, r), g = GROUND[(r - 1) % GROUND.length];
      ground.add(gx, gy, g.glyphs[Math.floor(rand() * g.glyphs.length)], rgb(g.colour, [.34, .44, .54][Math.floor(rand() * 3)]));
    }
  }

  // camp: tent, fire (two flame frames swapping, a flickering glow), a pine, the pile
  const props = new Glyphs();
  const at = (x, row) => [x, GY - row * CH - CH / 2];    // a character cell standing on the ground
  [['/_/\\_\\', 0], [' /  \\ ', 1], ['  /\\  ', 2]].forEach(([s, r]) => props.add(TENT_X - 20, at(0, r)[1], s, rgb(C.canvas, .85)));
  [[' ^ ', 3], ['/^\\', 2], ['/|\\', 1], [' | ', 0]].forEach(([s, r]) => PINES.forEach((px) => props.add(px - CW, at(0, r)[1], s, rgb(r ? C.tree : C.bark, .9))));
  props.add(FIRE_X - CW, at(0, 0)[1] + 2, '=#=', rgb(C.bark, .8));
  const flames = [new Glyphs(), new Glyphs()];
  flames[0].add(FIRE_X - CW, at(0, 1)[1] + 3, '(^)', rgb(C.fire));
  flames[0].add(FIRE_X, at(0, 2)[1] + 5, "'", rgb(C.ember));
  flames[1].add(FIRE_X - CW, at(0, 1)[1] + 3, ')^(', rgb(C.fire));
  flames[1].add(FIRE_X + 2, at(0, 2)[1] + 4, '.', rgb(C.ember));
  css.push('.fa{animation:fl .5s step-end infinite}.fb{animation:fl .5s step-end -.25s infinite}@keyframes fl{0%{opacity:1}50%{opacity:0}}' +
    '.gl{animation:gl 1.9s ease-in-out infinite}@keyframes gl{0%,100%{opacity:.85}30%{opacity:1}55%{opacity:.7}80%{opacity:.95}}');
  PILE.forEach(([x, r]) => props.add(x - CW, at(0, r)[1] + 1, '[=]', rgb(NEUTRAL, .55)));

  // fireflies: a few drifting, blinking dots near the grass
  const flies = [];
  for (let i = 0; i < 5; i++) {
    const x = [212, 300, 450, 640, 850][i] + rand() * 24, y = GY - 10 - rand() * 26;
    const dx = 14 + rand() * 18, dy = 5 + rand() * 8, d = n(7 + rand() * 5);
    css.push(`@keyframes ff${i}{0%,100%{transform:translate(0,0);opacity:.15}25%{transform:translate(${n(dx)}px,${n(-dy)}px);opacity:1}` +
      `50%{transform:translate(${n(dx * 1.6)}px,${n(dy * .4)}px);opacity:.2}75%{transform:translate(${n(dx * .5)}px,${n(dy)}px);opacity:.9}}` +
      `.ff${i}{animation:ff${i} ${d}s ease-in-out ${n(-rand() * d)}s infinite}`);
    flies.push(`<text class="ff${i}" fill="${rgb(C.fly)}" x="${n(x)}" y="${n(y)}">.</text>`);
  }

  // ── simulate the figure, each phase ─────────────────────────────────────
  const DT = 1 / 30;
  const simulate = (P) => {
    const frames = [];
    let si = 0;
    const at = (t) => {
      while (si < P.segs.length - 1 && t >= P.segs[si].t1) si++;
      const s = P.segs[si], st = {};
      s.fn(Math.max(0, Math.min(1, (t - s.t0) / (s.t1 - s.t0))), st);
      return { t, ...st, ...reach(st.pose) };
    };
    for (let t = 0; t < P.dur - 1e-6; t += DT) frames.push(at(t));
    frames.push(at(P.dur));
    return frames;
  };
  A.frames = simulate(A);
  B.frames = simulate(B);
  // a value thinned over a phase's frames, as keyframes of cssText
  const track = (P, tol, row, fmt) => thin(P.frames.map((f) => [f.t, ...row(f)]), tol).map(([t, ...v]) => [t, fmt(...v)]);
  const both = (cls, timing, rowsA, rowsB, extra) => {
    keys(cls + 'a', rowsA, A);
    keys(cls + 'b', rowsB, B);
    return play(cls, [[cls + 'a', 'A', timing], [cls + 'b', 'B', timing]], extra);
  };
  // a joint: a keyframe where each segment starts, eased to the next by the animation's
  // own ease-in-out, and thinned samples, marked linear, through a walk or a wave
  const jointRows = (P, f) => {
    const rows = [];
    for (const s of P.segs) {
      if (s.kind === 'walk' || s.kind === 'sample') {
        const st = {}, steps = Math.max(2, Math.ceil((s.t1 - s.t0) / DT));
        thin(Array.from({ length: steps + 1 }, (_, i) => { s.fn(i / steps, st); return [mix(s.t0, s.t1, i / steps), f(st.pose)]; }), .7)
          .slice(0, -1).forEach(([t, v]) => rows.push([t, v, ';animation-timing-function:linear']));
      } else {
        const st = {};
        s.fn(0, st);
        rows.push([s.t0, f(st.pose), '']);
      }
    }
    const st = {};
    P.segs[P.segs.length - 1].fn(1, st);
    rows.push([P.dur, f(st.pose), '']);
    const same = (a, b) => Math.abs(a[1] - b[1]) < .05;
    return rows.filter((r, i) => !(i && i < rows.length - 1 && same(rows[i - 1], r) && same(rows[i + 1], r)))
      .map(([t, v, tf]) => [t, `transform:rotate(${+v.toFixed(1)}deg)${tf}`]);
  };
  const rot = (name, f) => both(name, 'ease-in-out', jointRows(A, f), jointRows(B, f));
  const bodyRows = (P) => track(P, .25, (f) => [f.x, FEET - f.hip - f.hop], (x, y) => `transform:translate(${n(x)}px,${n(y)}px)`);
  const K = {
    body: both('kb', 'linear', bodyRows(A), bodyRows(B)),
    torso: rot('kt', (q) => deg(q.lean) - 90),
    head: rot('kh', (q) => 90 - deg(q.lean)),
    armA: rot('kaa', (q) => 180 - deg(q.aU) - deg(q.lean)), foreA: rot('kfa', (q) => -deg(q.aL)),
    armB: rot('kab', (q) => 180 - deg(q.bU) - deg(q.lean)), foreB: rot('kfb', (q) => -deg(q.bL)),
    thighA: rot('kta', (q) => 90 - deg(q.aT)), shinA: rot('ksa', (q) => -deg(q.aS)),
    thighB: rot('ktb', (q) => 90 - deg(q.bT)), shinB: rot('ksb', (q) => -deg(q.bS)),
  };
  // facing and the hammer change in steps
  const steps = (P, key, fmt) => {
    const out = [[0, fmt(P.frames[0][key])]];
    P.frames.forEach((f, i) => { if (i && f[key] !== P.frames[i - 1][key]) out.push([f.t, fmt(f[key])]); });
    return [...out, [P.dur, out[out.length - 1][1]]];
  };
  both('kf', 'step-end', steps(A, 'face', (v) => `transform:scaleX(${v})`), steps(B, 'face', (v) => `transform:scaleX(${v})`));
  once('kz', steps(A, 'hammer', (v) => `opacity:${v}`), 'step-end');

  // a bone: dashes along +x from the joint, overlapped so they join in any font (a
  // Consolas dash inks .31 em of its cell; most fonts ink more)
  const bone = (len, cls = 'bn', start = 0, ch = '-') => {
    const ink = .31 * LIMB_PX, step = .26 * LIMB_PX;
    const k = Math.max(1, Math.ceil((len - ink) / step) + 1);
    const xs = Array.from({ length: k }, (_, i) => n(start + (k === 1 ? len / 2 : ink / 2 + (i * (len - ink)) / (k - 1))));
    return `<text class="${cls}" x="${xs.join(' ')}" y="0">${ch.repeat(k)}</text>`;
  };
  const limb = (cls, a, b, la, lb, extra = '') =>
    `<g class="${a} ${cls}">${bone(la)}<g transform="translate(${n(la)},0)"><g class="${b}">${bone(lb)}${extra}</g></g></g>`;
  const shoulder = `translate(${n(RIG.torso - RIG.drop)},0)`;
  const hammerGlyph = `<text class="kz hm" transform="translate(${n(RIG.lower + 4)},0) rotate(90)" x="0" y="0">T</text>`;
  const figure = `<g class="kb"><g class="kf">` +
    limb('far', K.thighB, K.shinB, RIG.thigh, RIG.shin) +
    `<g class="${K.torso}"><g transform="${shoulder}">${limb('far', K.armB, K.foreB, RIG.upper, RIG.lower)}</g>` +
    `<g class="near">${bone(RIG.torso)}</g>` +
    `<g transform="translate(${n(RIG.torso + RIG.head)},0)"><g class="${K.head}"><text class="hd" x="0" y="0">o</text></g></g>` +
    `<g transform="${shoulder}">${limb('near', K.armA, K.foreA, RIG.upper, RIG.lower, hammerGlyph)}</g></g>` +
    limb('near', K.thighA, K.shinA, RIG.thigh, RIG.shin) +
    `</g></g>`;

  // ── the buildings: each toss lands a piece (a floor, the base or the top) ──
  // The brick flies from his hands in an arc and vanishes where it lands, the piece drops
  // into place there with a puff of dust, and the building shudders. Done, a building
  // raises its flag and lights its windows one by one; the lighthouse's lamp then sweeps
  // its beam across the sky and the windmill's sails turn, for good.
  const landings = towers.map(() => []);
  const bricks = [], dust = [];
  pieces.forEach((pc, i) => {
    const g = sites[pc.tower], ty = GY - pc.row0 * CH - CH / 2 + 1, tx = g.left + (g.w * CW) / 2;
    const t0 = ev.picks[i], t1 = ev.tosses[i];
    const held = A.frames.filter((f) => f.t >= t0 - 1e-6 && f.t <= t1 + 1e-6).map((f) => [f.t, f.x + f.face * (f.hands.x + 3), FEET + f.hands.y - 2]);
    const [, hx, hy] = held[held.length - 1];
    const dist = Math.hypot(tx - hx, ty - hy), fly = .42 + dist / 650, lift = 12 + dist * .06;
    const arc = Array.from({ length: 8 }, (_, k) => {
      const u = (k + 1) / 8;
      return [t1 + fly * u, mix(hx, tx, u), mix(hy, ty, u) - lift * 4 * u * (1 - u)];
    });
    const land = t1 + fly;
    pc.land = land;
    landings[pc.tower].push(land);
    const pathRows = thin([[0, held[0][1], held[0][2]], ...held, ...arc, [A.dur, tx, ty]], .45);
    once(`bp${i}`, pathRows.map(([t, x, y]) => [t, `transform:translate(${n(x)}px,${n(y)}px)`]));
    const step = ';animation-timing-function:step-end';
    once(`bo${i}`, [[0, `opacity:0${step}`], [t0, `opacity:1${step}`], [land, 'opacity:0'], [A.dur, 'opacity:0']]);
    bricks.push(`<g class="bp${i}"><text class="bk bo${i}" fill="${rgb(NEUTRAL)}" x="${-CW} 0 ${CW}" y="0">[=]</text></g>`);
    // a puff of dust off each end of the piece
    [-1, 1].forEach((side) => {
      const id = `ds${i}_${side > 0 ? 'r' : 'l'}`, x = side > 0 ? g.left + g.w * CW : g.left;
      once(id, [[0, 'opacity:0;transform:translate(0,0)'], [land, 'opacity:0;transform:translate(0,0)'],
        [land + .03, 'opacity:.9;transform:translate(0,0)'], [land + .45, `opacity:0;transform:translate(${side * 12}px,-6px)`],
        [A.dur, `opacity:0;transform:translate(${side * 12}px,-6px)`]]);
      dust.push(`<text class="${id}" fill="${rgb(C.earth, 1.2)}" x="${n(x)}" y="${n(ty + 3)}">${side > 0 ? '.,' : ',.'}</text>`);
    });
  });

  const lit = [];                                  // [time each building is done]
  const built = towers.map((t, ti) => {
    const g = sites[ti];
    const jolt = [[0, 0, 0]];
    if (ti === 0) ev.hits.forEach((h) => jolt.push([h, 0, 0], [h + .03, 1.6, 0], [h + .09, -.8, 0], [h + .15, 0, 0]));
    landings[ti].forEach((l) => jolt.push([l - .01, 0, 0], [l + .03, 0, 1.5], [l + .12, 0, 0]));
    jolt.sort((a, b) => a[0] - b[0]);
    once(`kj${ti}`, [...jolt, [A.dur, 0, 0]].map(([at_, x, y]) => [at_, `transform:translate(${x}px,${y}px)`]));
    const up = ev.flags[ti] ?? Math.max(...landings[ti]) + .15, done = up + .35;
    lit.push(done);

    // the pieces, each dropping in at its landing; its panes light once the building is done
    const panes = [];
    const html = t.pieces.map((piece, pi) => {
      const pc = pieces.find((q) => q.tower === ti && q.pi === pi), glyphs = new Glyphs();
      let own = '';
      piece.forEach(([text, roles], k) => {
        const y = GY - (pc.row0 + k) * CH - CH / 2 + 1;
        [...text].forEach((ch, c) => {
          if (ch === ' ') return;
          const x = g.left + c * CW + CW / 2, role = roles[c];
          if (role === 'W' || role === 'L') {
            panes.push({ lamp: role === 'L' });
            own += `<text class="pn${ti}_${panes.length - 1} pane" x="${n(x)}" y="${n(y)}">#</text>`;
          } else glyphs.add(x, y, ch, rgb(...ROLE[role]), role === 'o' ? 'hb' : '');
        });
      });
      const drop = 'transform:translateY(-7px)';
      once(`bv${ti}_${pi}`, [[0, `opacity:0;${drop};animation-timing-function:step-end`], [pc.land, `opacity:1;${drop}`],
        [pc.land + .1, 'opacity:1;transform:translateY(0)'], [A.dur, 'opacity:1;transform:translateY(0)']]);
      return `<g class="bv${ti}_${pi}">${glyphs.render()}${own}</g>`;
    }).join('');
    // the panes light in a shuffled order, a beat apart
    const order = panes.map((_, k) => k);
    for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
    panes.forEach((p, k) => {
      const on = done + .12 * order.indexOf(k), glow = p.lamp ? C.ember : C.warm;
      once(`pn${ti}_${k}`, [[0, `fill:${rgb(DARK_PANE)}`], [on, `fill:${rgb(DARK_PANE)}`], [on + .1, `fill:${rgb(glow)}`], [A.dur, `fill:${rgb(glow)}`]]);
    });
    const lampAt = (() => {                         // the lamp's place, for the beam
      for (const [pi, piece] of t.pieces.entries()) {
        const pc = pieces.find((q) => q.tower === ti && q.pi === pi);
        for (const [k, [, roles]] of piece.entries()) {
          const c = roles.indexOf('L');
          if (c >= 0) return { x: g.left + c * CW + CW / 2, y: GY - (pc.row0 + k) * CH - CH / 2 + 1 };
        }
      }
      return null;
    })();

    // what a finished building does for good: the lighthouse sweeps its beam, the
    // windmill turns its sails (each shown from the building's finish, running from load)
    let alive = '';
    if (t.kind === 'lighthouse') {
      const lamp = lampAt;
      once(`lb${ti}`, [[0, 'opacity:0'], [done + .4, 'opacity:0'], [done + 1, 'opacity:1'], [A.dur, 'opacity:1']]);
      alive = `<g class="lb${ti}"><circle class="lfl" cx="${n(lamp.x)}" cy="${n(lamp.y)}" r="16" fill="url(#lh)"/>` +
        `<g transform="translate(${n(lamp.x)},${n(lamp.y)})"><polygon class="lbs" points="0,-2 ${BEAM.len},-${BEAM.half} ${BEAM.len},${BEAM.half} 0,2" fill="url(#bm)"/></g></g>`;
    } else if (t.kind === 'windmill') {
      once(`sv${ti}`, [[0, 'opacity:0'], [done, 'opacity:0'], [done + .3, 'opacity:1'], [A.dur, 'opacity:1']]);
      const arms = [0, 1, 2, 3].map((k) => `<g transform="rotate(${k * 90})">${bone(SAIL_R, 'sl')}` +
        `<g transform="translate(0,5)">${bone(SAIL_R - 9, 'sc', 9, '=')}</g></g>`).join('');
      alive = `<g class="sv${ti}"><g transform="translate(${n(g.hub.x)},${n(g.hub.y)})"><g class="spin">${arms}</g></g></g>`;
    }

    // the flag: a pole, a pennant and the repo's name, raised when the building is done
    once(`kg${ti}`, [[0, 'opacity:0;transform:translateY(12px)'], [up, 'opacity:0;transform:translateY(12px)'],
      [up + .35, 'opacity:1;transform:translateY(0)'], [A.dur, 'opacity:1;transform:translateY(0)']]);
    const f = g.flag, poleYs = Array.from({ length: f.rows }, (_, k) => n(f.base - CH / 2 - k * CH)), flagY = n(f.base - CH * (f.rows - .5));
    const flag = `<g class="kg${ti}"><text fill="${rgb(C.stone, .8)}" x="${poleYs.map(() => n(f.x)).join(' ')}" y="${poleYs.join(' ')}">${'|'.repeat(f.rows)}</text>` +
      `<text fill="${rgb(C.pink)}" x="${n(f.x + CW)}" y="${flagY}">&gt;</text>` +
      `<text class="fg" fill="${rgb(C.cream)}" x="${n(f.x + CW * 2.2)}" y="${flagY}">${esc(t.repo)}</text></g>`;
    // the beam shines from behind its own tower; the sails turn in front of the mill
    const body = `<g class="kj${ti}">${html}</g>`;
    return t.kind === 'windmill' ? `${body}${alive}${flag}` : `${alive}${body}${flag}`;
  });
  css.push(`.spin{animation:spin 5s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}` +
    `.lbs{animation:sweep ${BEAM.period}s ease-in-out infinite}` +
    `@keyframes sweep{0%,100%{transform:scaleX(1);opacity:.55}25%{transform:scaleX(.04);opacity:1}50%{transform:scaleX(-1);opacity:.55}75%{transform:scaleX(.04);opacity:0}}` +
    `.lfl{animation:flare ${BEAM.period}s ease-in-out infinite}@keyframes flare{0%,50%,100%{opacity:.45}25%{opacity:1}75%{opacity:.15}}`);

  // the meteor: a short streak down the sky as he cheers, and once each roast loop
  const M = { x: 300, y: 12, dx: -140, dy: 58 };
  const streak = (t, P) => [[0, 'opacity:0;transform:translate(0,0)'], [t, 'opacity:0;transform:translate(0,0)'],
    [t + .08, 'opacity:1;transform:translate(0,0)'], [t + .6, `opacity:.9;transform:translate(${M.dx}px,${M.dy}px)`],
    [t + .75, `opacity:0;transform:translate(${n(M.dx * 1.2)}px,${n(M.dy * 1.2)}px)`], [P.dur, 'opacity:0;transform:translate(0,0)']];
  both('km', 'linear', streak(ev.meteor, A), streak(B.ev.meteor, B));
  const meteor = `<g class="km"><g transform="translate(${M.x},${M.y}) rotate(${n(deg(Math.atan2(M.dy, M.dx)) + 180)})">` +
    `<text fill="${rgb(C.star)}" x="0 7 13 19 25" y="0" class="mt">*----</text></g></g>`;

  // ── the roasting stick, in his near hand from the pick-up by the fire ──────
  // Its angle swings from the flames (raise 0) to upright (1); the marshmallow, its flames
  // and its smoke ride at the tip, upright.
  const tip0 = STICK_TIP();
  const stickAt = (f) => {
    const hx = f.x + f.face * f.handA.x, hy = FEET + f.handA.y - f.hop;
    const a = mix(Math.atan2(-(tip0.y - hy), f.face * (tip0.x - hx)), STICK.up, f.raise);
    return { hx, hy, rot: deg(Math.atan2(-Math.sin(a), f.face * Math.cos(a))),
      tx: hx + f.face * STICK.len * Math.cos(a), ty: hy - STICK.len * Math.sin(a) };
  };
  const stickRows = (P) => {
    const first = P.frames.find((f) => f.stick) || P.frames[0];
    let prev = null;
    return P.frames.map((f) => {
      const sa = stickAt(f.stick ? f : first);
      let r = sa.rot;
      if (prev !== null) { while (r - prev > 180) r -= 360; while (r - prev < -180) r += 360; }
      prev = r;
      return [f.t, f.stick ? 1 : 0, sa.hx, sa.hy, r, sa.tx, sa.ty];
    });
  };
  const SA = stickRows(A), SB = stickRows(B);
  const stickKeys = (rows) => thin(rows.map(([t, o, hx, hy, r]) => [t, o, hx, hy, r]), .3)
    .map(([t, o, hx, hy, r]) => [t, `opacity:${o};transform:translate(${n(hx)}px,${n(hy)}px) rotate(${n(r)}deg)`]);
  const tipKeys = (rows) => thin(rows.map(([t, o, , , , tx, ty]) => [t, o, tx, ty]), .3)
    .map(([t, o, tx, ty]) => [t, `opacity:${o};transform:translate(${n(tx)}px,${n(ty)}px)`]);
  both('kst', 'linear', stickKeys(SA), stickKeys(SB), 'opacity:0;');
  both('ktp', 'linear', tipKeys(SA), tipKeys(SB), 'opacity:0;');
  const fill = (c) => `fill:${rgb(c)}`;
  both('kmw', 'linear', [[0, `opacity:0;${fill(MALLOW.white)}`], [ev.stick - .02, `opacity:0;${fill(MALLOW.white)}`],
    [ev.stick, `opacity:1;${fill(MALLOW.white)}`], [A.dur, `opacity:1;${fill(MALLOW.white)}`]],
  B.mallow.map(([t, c, o]) => [t, `opacity:${o};${fill(c)}`]));
  const level = (rows) => rows.map(([t, v]) => [t, `opacity:${v}`]);
  keys('kmfb', level([...B.flame, [B.dur, 0]]), B);
  play('kmf', [['kmfb', 'B', 'linear']], 'opacity:0;');
  keys('kmsb', level([...B.smoke, [B.dur, 0]]), B);
  play('kms', [['kmsb', 'B', 'linear']], 'opacity:0;');
  // a curl of smoke: three marks rising off the charred lump, over and over
  css.push('.sm{animation:sm 2.2s linear infinite}.sm1{animation-delay:-.73s}.sm2{animation-delay:-1.47s}' +
    '@keyframes sm{0%{transform:translate(0,-6px);opacity:.75}100%{transform:translate(5px,-30px);opacity:0}}');
  const smokeMarks = ['~', ':', '.'].map((ch, i) => `<text class="sm sm${i}" fill="${rgb(C.stone, .7)}" x="0" y="0">${ch}</text>`).join('');
  const flameMarks = `<g class="fa"><text fill="${rgb(C.fire)}" x="0 1" y="-9 -16" class="mfl">^^</text><text fill="${rgb(C.ember)}" x="-1" y="-22">'</text></g>` +
    `<g class="fb"><text fill="${rgb(C.fire)}" x="1 -1" y="-9 -15" class="mfl">^^</text><text fill="${rgb(C.ember)}" x="1" y="-21">.</text></g>`;
  // the puffs he blows: two ~ crossing from his mouth to the flame, three times each
  const [b0, b1] = B.ev.blow;
  const fAt = (t) => B.frames.reduce((best, f) => (Math.abs(f.t - t) < Math.abs(best.t - t) ? f : best));
  const fb = fAt(b0 + .05), mouth = { x: fb.x + fb.face * (fb.head.x + 5), y: FEET + fb.head.y + 2 }, end = stickAt(fb);
  const puffs = [0, 1].map((i) => {
    const rows = [[0, 'opacity:0;transform:translate(0,0)']];
    for (let k = 0; k < 3; k++) {
      const s = b0 + .08 + k * .34 + i * .17;
      if (s + .3 > b1) break;
      rows.push([s, 'opacity:0;transform:translate(0,0)'], [s + .05, 'opacity:.85;transform:translate(0,0)'],
        [s + .3, `opacity:0;transform:translate(${n(end.tx - mouth.x)}px,${n(end.ty - mouth.y)}px)`]);
    }
    rows.push([B.dur, 'opacity:0;transform:translate(0,0)']);
    keys(`kpf${i}b`, rows, B);
    play(`kpf${i}`, [[`kpf${i}b`, 'B', 'linear']], 'opacity:0;');
    return `<text class="kpf${i}" fill="${rgb(C.stone, .85)}" x="${n(mouth.x)}" y="${n(mouth.y)}">~</text>`;
  }).join('');
  const roast = `<g class="kst"><g class="stk">${bone(STICK.len)}</g></g>` +
    `<g class="ktp"><g class="kmf">${flameMarks}</g><g class="kms">${smokeMarks}</g><text class="kmw mw" x="0" y="0">o</text></g>${puffs}`;

  // the title, typed once and then left with its cursor blinking (as the old typing svg)
  const title = [...'building stuff'].map((ch, i) =>
    `<tspan opacity="0">${ch === ' ' ? '&#160;' : ch}<animate attributeName="opacity" to="1" begin="${(0.4 + i * 0.09).toFixed(2)}s" dur="0.01s" fill="freeze"/></tspan>`).join('') +
    `<tspan opacity="0">_<animate attributeName="opacity" calcMode="discrete" values="1;0" keyTimes="0;0.5" begin="1.72s" dur="1.1s" repeatCount="indefinite"/></tspan>`;

  css.unshift(
    `text{font-family:${FONT};font-size:12px;text-anchor:middle;dominant-baseline:central}`,
    `.ty{font-size:${TEXT.px}px;letter-spacing:${TEXT.spacing}px;dominant-baseline:alphabetic;fill:#f2f2f2}`,
    `.mn{font-size:8px;font-weight:700}.fg{text-anchor:start;font-size:12px}.bk{font-weight:700}`,
    `.bn{font-size:${LIMB_PX}px;font-weight:700}.hd{font-size:17px;font-weight:700}.hm{font-size:13px;font-weight:700;fill:${rgb(C.stone)}}`,
    `.near{fill:${rgb(C.star)}}.far{fill:${rgb(C.star, .58)}}.hd{fill:${rgb(C.star)}}.mt{font-size:13px}`,
    `.stk{fill:${rgb([119, 102, 74])}}.mw{font-size:13px;font-weight:700}.mfl{font-size:11px;font-weight:700}`,
    `.pane,.hb{font-weight:700}.sl,.sc{font-size:${LIMB_PX}px;font-weight:700}.sl{fill:${rgb(C.stone, .85)}}.sc{fill:${rgb(C.canvas, .8)}}`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" ` +
    `aria-label="building stuff: a stickman builds my top projects, ${esc(towers.map((t) => t.repo).join(', '))}">` +
    `<defs><radialGradient id="mh"><stop offset="0" stop-color="${rgb(C.moon)}" stop-opacity=".2"/><stop offset="1" stop-color="${rgb(C.moon)}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="fh"><stop offset="0" stop-color="${rgb(C.warm)}" stop-opacity=".3"/><stop offset="1" stop-color="${rgb(C.warm)}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="lh"><stop offset="0" stop-color="${rgb(C.ember)}" stop-opacity=".7"/><stop offset="1" stop-color="${rgb(C.ember)}" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="bm"><stop offset="0" stop-color="${rgb(C.ember)}" stop-opacity=".5"/><stop offset="1" stop-color="${rgb(C.ember)}" stop-opacity="0"/></linearGradient></defs>` +
    `<style>${css.join('')}</style>` +
    `<rect width="${W}" height="${H}" rx="8" fill="${C.bg}"/>` +
    `<circle cx="${MOON.x}" cy="${MOON.y}" r="34" fill="url(#mh)"/>${sky.render()}${moon.render()}` +
    `<text class="ty" x="${TEXT.x}" y="${TEXT.y}">${title}</text>` +
    `<circle class="gl" cx="${FIRE_X}" cy="${GY - 12}" r="42" fill="url(#fh)"/>` +
    `${ground.render()}${props.render()}<g class="fa">${flames[0].render()}</g><g class="fb">${flames[1].render()}</g>${flies.join('')}` +
    `${built.join('')}${dust.join('')}${bricks.join('')}${meteor}${figure}${roast}</svg>\n`;
}

const data = load();
const out = scene(data);
const dist = path.join(__dirname, '..', 'dist');
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, 'scene.svg'), out);
console.log(`scene.svg: ${(out.length / 1024).toFixed(1)} KB; towers ` +
  data.towers.map((t) => `${t.repo} (${t.lines} lines: ${t.kind}, ${t.floors} floors)`).join(', '));
