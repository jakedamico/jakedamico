// Draws the README's build site: a flat, side-on night scene in jakedami.co's look (the
// riverkeep palette, everything a monospace character) with "building stuff_" typed in
// its sky. A stickman builds towers from real data, read from ../loc-data.json, which
// scripts/loc-stats.js writes just before this runs:
//   - a tower for each of the three repos I committed to most recently, nearest first,
//     each named on the flag it gets when it is done (a private repo is named only if
//     the top-projects panel already shows it; this profile repo is never one);
//   - every block is one of that repo's newest commits, oldest at the bottom, in the
//     colour of the language most of its lines are in;
//   - the ground is this year's lines by language: the big languages are its layers
//     (rows by share), the small ones ores scattered through them.
// The stickman is the site's figure (portfolio/themes/folk.js): a skeleton whose bones
// are runs of '-' turned along each bone. Here every joint is a nested group that CSS
// keyframes rotate; the choreography is simulated below and written out as keyframes.
// One loop: pick a block from the pile and toss it onto a tower, tower by tower; the
// nearest one gets hammered before its flag goes up, the others' flags rise as their last
// block lands; then a cheer and a meteor, the towers fade, and it starts again.
// One image for both GitHub themes: a night window, like the site.
//
//   node scripts/loc-stats.js && node scripts/scene.js      -> dist/scene.svg
'use strict';
const fs = require('fs');
const path = require('path');

const PROFILE_REPO = 'jakedamico';     // never the tower: this repo is the README itself
const TOP_SHOWN = 8;                   // how many repos the top-projects panel names

// ── layout (px) ────────────────────────────────────────────────────────────
const W = 880, CW = 8, CH = 14, COLS = W / CW;
const SKY_ROWS = 9, STRATA_ROWS = 4, PAD_Y = 6;
const GY = PAD_Y + SKY_ROWS * CH;            // top of the grass row
const FEET = GY + 3;                         // where feet stand, a little into the grass
const H = GY + (1 + STRATA_ROWS) * CH + PAD_Y;
const FONT = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const TEXT = { x: W / 2, y: 31, px: 23, spacing: 1.4 };   // "building stuff_", as the old typing svg
const MOON = { x: 64, y: 34, r: 13 };
const FIRE_X = 176, TENT_X = 78, PINE_X = 262;
const XS = 328;                              // where he stands to pick and toss
const PILE = [[356, 0], [380, 0], [368, 1]]; // the supply pile: block centres x, row
const TOWERS = { xs: [422, 564, 706], cols: 3, rows: 4, bw: 24 };  // left edges; blocks across, up
const XH = TOWERS.xs[0] - 30;                // where he stands to hammer the nearest tower

// riverkeep's colour table (portfolio/themes/riverkeep.js COLORS)
const C = {
  bg: '#080f18', grass: [97, 146, 86], stone: [193, 209, 217], tree: [70, 132, 124],
  rock: [92, 120, 128], warm: [255, 177, 76], star: [193, 213, 215], moon: [227, 234, 207],
  fire: [255, 150, 53], pink: [214, 154, 173], cream: [233, 219, 152], lilac: [173, 163, 208],
  blue: [119, 179, 200], fly: [219, 231, 139], ember: [255, 206, 103], moss: [98, 129, 86],
  shrub: [89, 139, 78], bark: [176, 111, 60], canvas: [184, 161, 122], earth: [140, 112, 77],
};
// a layer language's ground colour, glyphs and block colour; then the ores' colours
const LAYERS = [
  { ground: C.earth, glyphs: ':.;%:,', block: [205, 168, 118] },
  { ground: C.rock, glyphs: '#%=#&', block: [142, 178, 190] },
  { ground: C.moss, glyphs: '&#@%', block: [146, 184, 128] },
];
const ORES = [C.ember, C.pink, C.lilac, C.blue, C.fly, C.cream];
const NEUTRAL = [150, 165, 172];             // a block whose commit has no counted language
const LAYER_MIN = 0.12;                      // a language needs this share to be a layer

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
};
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
  const total = Object.values(d.byLang).reduce((a, b) => a + b, 0);
  const langs = Object.entries(d.byLang).sort((a, b) => b[1] - a[1]).map(([name, lines]) => ({ name, share: lines / total }));
  // layers: the big languages, in order; ores: the rest worth showing
  const layers = langs.filter((l) => l.share >= LAYER_MIN).slice(0, LAYERS.length);
  if (!layers.length) layers.push(langs[0]);
  layers.forEach((l, i) => Object.assign(l, LAYERS[i], { layer: true }));
  const ores = langs.filter((l) => !l.layer && l.share >= 0.005).slice(0, ORES.length);
  ores.forEach((l, i) => Object.assign(l, { block: ORES[i] }));
  const colour = new Map([...layers, ...ores].map((l) => [l.name, l.block]));

  // the towers: the repos of my newest commits that may be named in public
  const shown = new Set(Object.entries(d.byRepo).sort((a, b) => b[1] - a[1]).slice(0, TOP_SHOWN).map(([k]) => k));
  const priv = new Set(d.private || []);
  const towers = Object.entries(d.recent || {})
    .filter(([name]) => name !== PROFILE_REPO && (!priv.has(name) || shown.has(name)))
    .sort((a, b) => b[1][0].at - a[1][0].at)
    .slice(0, TOWERS.xs.length)
    .map(([name, commits]) => ({
      repo: name.toLowerCase(),
      blocks: commits.slice(0, TOWERS.cols * TOWERS.rows).reverse()        // oldest first: the bottom
        .map((c) => ({ lang: c.lang, fill: rgb(colour.get(c.lang) || NEUTRAL) })),
    }));
  if (!towers.length) throw new Error('loc-data.json has no recent commits to build from');
  return { layers, ores, towers };
}

// ── choreography ───────────────────────────────────────────────────────────
// A list of timed segments, each setting the figure's state (x, facing, pose, hop,
// hammer in hand) for a moment u in 0..1 of its span, plus the times things happen.
function choreograph(counts) {
  const segs = [];
  let T = 0;
  const cur = { x: XS, face: 1, pose: POSES.rest, hammer: 0 };
  const ev = { picks: [], tosses: [], hits: [], flags: [] };
  const blend = (a, b, t) => Object.fromEntries(Object.keys(a).map((k) => [k, mix(a[k], b[k], t)]));
  // kind: 'ease' (one pose eased into another: two keyframes do it), 'walk' (sampled),
  // or 'hold'; from is the pose it starts in
  const seg = (dur, fn, kind = 'hold') => {
    const { x, face, hammer, pose } = cur;
    segs.push({ t0: T, t1: T + dur, kind, from: pose, fn: (u, st) => { Object.assign(st, { x, face, hammer, pose, hop: 0 }); fn(u, st); } });
    T += dur;
  };
  const to = (name, dur) => {
    const from = cur.pose, P = POSES[name];
    seg(dur, (u, st) => { st.pose = blend(from, P, ease(u)); }, 'ease');
    cur.pose = P;
  };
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
  hold(.6);
  to('rest', .3);
  ev.fade = T;
  hold(1.5);
  return { segs, ev, dur: T };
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
  return { hip, hands: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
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
function scene({ layers, ores, towers }) {
  const blocks = towers.flatMap((t, ti) => t.blocks.map((b, j) => ({ ...b, tower: ti, j })));
  const rand = random(blocks.length * 977 + towers[0].repo.length * 131 + 7);
  const { segs, ev, dur } = choreograph(towers.map((t) => t.blocks.length));
  const css = [];
  const pct = (t) => `${n(Math.max(0, Math.min(100, (100 * t) / dur)))}%`;
  // a keyframed animation over the whole loop: frames are [t, cssText] rows
  const anim = (name, frames, timing = 'linear') => {
    css.push(`@keyframes ${name}{${frames.map(([t, v]) => `${pct(t)}{${v}}`).join('')}}` +
      `.${name}{animation:${name} ${n(dur * 1000)}ms ${timing} infinite}`);
    return name;
  };

  // sky: stars keep clear of the title, the moon and where the towers and flags rise
  const sky = new Glyphs();
  const clear = [
    [TEXT.x - 122, 4, TEXT.x + 122, 46], [TOWERS.xs[0] - 14, 40, W, GY],
    [MOON.x - 30, MOON.y - 30, MOON.x + 30, MOON.y + 30], [TENT_X - 34, GY - 48, FIRE_X + 30, GY], [PINE_X - 18, GY - 62, PINE_X + 18, GY],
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

  // ground: a grass row, then the layers (rows by share), ores, and their names
  const ground = new Glyphs();
  const taken = new Set();                           // cells a label covers
  const cell = (c, r) => [c * CW + CW / 2, GY + r * CH + CH / 2];
  const rows = [];                                   // strata row -> layer
  const want = layers.map((l) => (l.share / layers.reduce((a, b) => a + b.share, 0)) * STRATA_ROWS);
  const got = want.map((w) => Math.max(1, Math.floor(w)));
  while (got.reduce((a, b) => a + b, 0) < STRATA_ROWS) got[want.map((w, i) => w - got[i]).reduce((b, v, i, arr) => (v > arr[b] ? i : b), 0)]++;
  while (got.reduce((a, b) => a + b, 0) > STRATA_ROWS) got[got.indexOf(Math.max(...got))]--;
  layers.forEach((l, i) => { for (let k = 0; k < got[i]; k++) rows.push(l); });
  const label = (text, row, right, fill) => {
    const c0 = right - text.length;
    for (let c = c0 - 1; c <= right; c++) taken.add(`${c},${row}`);
    ground.add(c0 * CW + CW / 2, GY + row * CH + CH / 2, text, fill, 'lb');
  };
  let last = null;
  rows.forEach((l, i) => {
    if (l !== last) label(`${l.name} ${Math.round(l.share * 100)}%`, i + 1, COLS - 2, rgb(l.block));
    last = l;
  });
  // the ores' names share one cleared strip at the left of the bottom row
  let lc = 2;
  for (const o of ores) {
    const text = `* ${o.name}`;
    if (lc + text.length > COLS - 26) break;
    ground.add(lc * CW + CW / 2, GY + STRATA_ROWS * CH + CH / 2, text, rgb(o.block, .85), 'lb');
    lc += text.length + 2;
  }
  if (lc > 2) for (let c = 0; c < lc; c++) taken.add(`${c},${STRATA_ROWS}`);
  const oreAt = new Map();
  const cells = COLS * STRATA_ROWS;
  for (const o of ores) {
    for (let k = Math.max(2, Math.round(o.share * cells * .6)); k > 0; k--) {
      const c = Math.floor(rand() * COLS), r = 1 + Math.floor(Math.sqrt(rand()) * STRATA_ROWS);
      if (!taken.has(`${c},${r}`)) oreAt.set(`${c},${r}`, o);
    }
  }
  const plots = TOWERS.xs.slice(0, towers.length).map((x) => [x, x + TOWERS.cols * TOWERS.bw]);
  for (let c = 0; c < COLS; c++) {
    const [x, y] = cell(c, 0);
    if (plots.some(([a, b]) => x > a && x < b)) ground.add(x, y - 3, '=', rgb(C.stone, .42));   // a tower's foundation
    else ground.add(x, y - 1, '"\'",\'"'[Math.floor(rand() * 6)], rgb(rand() < .2 ? C.shrub : C.grass, .5 + rand() * .3));
    for (let r = 1; r <= STRATA_ROWS; r++) {
      if (taken.has(`${c},${r}`)) continue;
      const [gx, gy] = cell(c, r), l = rows[r - 1], o = oreAt.get(`${c},${r}`);
      if (o) ground.add(gx, gy, '*', rgb(o.block, .62 + rand() * .2));
      else ground.add(gx, gy, l.glyphs[Math.floor(rand() * l.glyphs.length)], rgb(l.ground, [.34, .44, .54][Math.floor(rand() * 3)]));
    }
  }

  // camp: tent, fire (two flame frames swapping, a flickering glow), a pine, the pile
  const props = new Glyphs();
  const at = (x, row) => [x, GY - row * CH - CH / 2];    // a character cell standing on the ground
  [['/_/\\_\\', 0], [' /  \\ ', 1], ['  /\\  ', 2]].forEach(([s, r]) => props.add(TENT_X - 20, at(0, r)[1], s, rgb(C.canvas, .85)));
  [[' ^ ', 3], ['/^\\', 2], ['/|\\', 1], [' | ', 0]].forEach(([s, r]) => props.add(PINE_X - CW, at(0, r)[1], s, rgb(r ? C.tree : C.bark, .9)));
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
    const x = [212, 288, 520, 660, 800][i] + rand() * 24, y = GY - 10 - rand() * 26;
    const dx = 14 + rand() * 18, dy = 5 + rand() * 8, d = n(7 + rand() * 5);
    css.push(`@keyframes ff${i}{0%,100%{transform:translate(0,0);opacity:.15}25%{transform:translate(${n(dx)}px,${n(-dy)}px);opacity:1}` +
      `50%{transform:translate(${n(dx * 1.6)}px,${n(dy * .4)}px);opacity:.2}75%{transform:translate(${n(dx * .5)}px,${n(dy)}px);opacity:.9}}` +
      `.ff${i}{animation:ff${i} ${d}s ease-in-out ${n(-rand() * d)}s infinite}`);
    flies.push(`<text class="ff${i}" fill="${rgb(C.fly)}" x="${n(x)}" y="${n(y)}">.</text>`);
  }

  // ── simulate the figure ──────────────────────────────────────────────────
  const DT = 1 / 30, frames = [];
  let si = 0;
  for (let t = 0; t <= dur + 1e-9; t += DT) {
    while (si < segs.length - 1 && t >= segs[si].t1) si++;
    const s = segs[si], st = {};
    s.fn(Math.max(0, Math.min(1, (t - s.t0) / (s.t1 - s.t0))), st);
    frames.push({ t: Math.min(t, dur), ...st, ...reach(st.pose) });
  }
  frames[frames.length - 1].t = dur;
  const track = (name, tol, row, fmt) => anim(name, thin(frames.map((f) => [f.t, ...row(f)]), tol).map(([t, ...v]) => [t, `transform:${fmt(...v)}`]));
  // a joint: a keyframe where each segment starts, eased to the next by the animation's
  // own ease-in-out, and thinned samples, marked linear, through a walk
  const rot = (name, f) => {
    const rows = [];
    for (const s of segs) {
      if (s.kind === 'walk') {
        const st = {};
        const at_ = (u) => { s.fn(u, st); return f(st.pose); };
        const steps = Math.max(2, Math.ceil((s.t1 - s.t0) / DT));
        thin(Array.from({ length: steps + 1 }, (_, i) => [mix(s.t0, s.t1, i / steps), at_(i / steps)]), .7)
          .slice(0, -1).forEach(([t, v]) => rows.push([t, v, ';animation-timing-function:linear']));
      } else rows.push([s.t0, f(s.from), '']);
    }
    rows.push([dur, f(POSES.rest), '']);
    const same = (a, b) => Math.abs(a[1] - b[1]) < .05;
    const kept = rows.filter((r, i) => !(i && i < rows.length - 1 && same(rows[i - 1], r) && same(rows[i + 1], r)));
    return anim(name, kept.map(([t, v, tf]) => [t, `transform:rotate(${+v.toFixed(1)}deg)${tf}`]), 'ease-in-out');
  };
  const p = (k) => (pose) => deg(pose[k]);
  const K = {
    body: track('kb', .25, (f) => [f.x, FEET - f.hip - f.hop], (x, y) => `translate(${n(x)}px,${n(y)}px)`),
    torso: rot('kt', (q) => deg(q.lean) - 90),
    head: rot('kh', (q) => 90 - deg(q.lean)),
    armA: rot('kaa', (q) => 180 - deg(q.aU) - deg(q.lean)), foreA: rot('kfa', (q) => -deg(q.aL)),
    armB: rot('kab', (q) => 180 - deg(q.bU) - deg(q.lean)), foreB: rot('kfb', (q) => -deg(q.bL)),
    thighA: rot('kta', (q) => 90 - deg(q.aT)), shinA: rot('ksa', (q) => -deg(q.aS)),
    thighB: rot('ktb', (q) => 90 - deg(q.bT)), shinB: rot('ksb', (q) => -deg(q.bS)),
  };
  // facing and the hammer change in steps
  const steps = (key, fmt) => {
    const out = [[0, fmt(frames[0][key])]];
    frames.forEach((f, i) => { if (i && f[key] !== frames[i - 1][key]) out.push([f.t, fmt(f[key])]); });
    return [...out, [dur, out[out.length - 1][1]]];
  };
  anim('kf', steps('face', (v) => `transform:scaleX(${v})`), 'step-end');
  anim('kz', steps('hammer', (v) => `opacity:${v}`), 'step-end');

  // a bone: dashes along +x from the joint, overlapped so they join in any font (a
  // Consolas dash inks .31 em of its cell; most fonts ink more)
  const bone = (len) => {
    const ink = .31 * LIMB_PX, step = .26 * LIMB_PX;
    const k = Math.max(1, Math.ceil((len - ink) / step) + 1);
    const xs = Array.from({ length: k }, (_, i) => n(k === 1 ? len / 2 : ink / 2 + (i * (len - ink)) / (k - 1)));
    return `<text class="bn" x="${xs.join(' ')}" y="0">${'-'.repeat(k)}</text>`;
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

  // ── blocks: in his hands from the pick, tossed in an arc, then in their place ──
  const slot = (b) => [TOWERS.xs[b.tower] + (b.j % TOWERS.cols) * TOWERS.bw + TOWERS.bw / 2,
    GY - Math.floor(b.j / TOWERS.cols) * CH - CH / 2 + 1];
  const landings = towers.map(() => []);
  const blockEls = towers.map(() => []);
  blocks.forEach((b, i) => {
    const [tx, ty] = slot(b), t0 = ev.picks[i], t1 = ev.tosses[i];
    const held = frames.filter((f) => f.t >= t0 - 1e-6 && f.t <= t1 + 1e-6).map((f) => [f.t, f.x + f.face * (f.hands.x + 3), FEET + f.hands.y - 2]);
    const [, hx, hy] = held[held.length - 1];
    const dist = Math.hypot(tx - hx, ty - hy), fly = .42 + dist / 650, lift = 12 + dist * .06;
    const arc = Array.from({ length: 8 }, (_, k) => {
      const u = (k + 1) / 8;
      return [t1 + fly * u, mix(hx, tx, u), mix(hy, ty, u) - lift * 4 * u * (1 - u)];
    });
    landings[b.tower].push(t1 + fly);
    const pathRows = thin([[0, held[0][1], held[0][2]], ...held, ...arc, [dur, tx, ty]], .45);
    anim(`bp${i}`, pathRows.map(([t, x, y]) => [t, `transform:translate(${n(x)}px,${n(y)}px)`]));
    anim(`bo${i}`, [[0, 'opacity:0;animation-timing-function:step-end'], [t0, 'opacity:1'], [ev.fade, 'opacity:1'], [ev.fade + .8, 'opacity:0'], [dur, 'opacity:0']]);
    blockEls[b.tower].push(`<g class="bp${i}"><text class="bk bo${i}" fill="${b.fill}" x="${-CW} 0 ${CW}" y="0">[=]</text></g>`);
  });

  // each tower shudders a little when a block lands on it, the nearest at each hammer
  // blow too; its flag is a pole on its top left block with the repo's name flying from it
  const built = towers.map((t, ti) => {
    const jolt = [[0, 0, 0]];
    if (ti === 0) ev.hits.forEach((h) => jolt.push([h, 0, 0], [h + .03, 1.6, 0], [h + .09, -.8, 0], [h + .15, 0, 0]));
    landings[ti].forEach((l) => jolt.push([l - .01, 0, 0], [l + .03, 0, 1.2], [l + .1, 0, 0]));
    jolt.sort((a, b) => a[0] - b[0]);
    anim(`kj${ti}`, [...jolt, [dur, 0, 0]].map(([at_, x, y]) => [at_, `transform:translate(${x}px,${y}px)`]));
    const up = ev.flags[ti] ?? Math.max(...landings[ti]) + .15;
    const top = GY - Math.ceil(t.blocks.length / TOWERS.cols) * CH, poleX = TOWERS.xs[ti] + CW / 2;
    anim(`kg${ti}`, [[0, 'opacity:0;transform:translateY(12px)'], [up, 'opacity:0;transform:translateY(12px)'],
      [up + .35, 'opacity:1;transform:translateY(0)'], [ev.fade, 'opacity:1;transform:translateY(0)'],
      [ev.fade + .6, 'opacity:0;transform:translateY(0)'], [dur, 'opacity:0;transform:translateY(0)']]);
    return `<g class="kj${ti}">${blockEls[ti].join('')}</g>` +
      `<g class="kg${ti}"><text fill="${rgb(C.stone, .8)}" x="${n(poleX)} ${n(poleX)}" y="${n(top - CH / 2)} ${n(top - CH * 1.5)}">||</text>` +
      `<text fill="${rgb(C.pink)}" x="${n(poleX + CW)}" y="${n(top - CH * 1.5)}">&gt;</text>` +
      `<text class="fg" fill="${rgb(C.cream)}" x="${n(poleX + CW * 2.2)}" y="${n(top - CH * 1.5)}">${esc(t.repo)}</text></g>`;
  });

  // the meteor: a short streak down the sky as he cheers
  const M = { x: 300, y: 12, dx: -140, dy: 58 };
  anim('km', [[0, 'opacity:0;transform:translate(0,0)'], [ev.meteor, 'opacity:0;transform:translate(0,0)'],
    [ev.meteor + .08, 'opacity:1;transform:translate(0,0)'], [ev.meteor + .6, `opacity:.9;transform:translate(${M.dx}px,${M.dy}px)`],
    [ev.meteor + .75, `opacity:0;transform:translate(${n(M.dx * 1.2)}px,${n(M.dy * 1.2)}px)`], [dur, `opacity:0;transform:translate(0,0)`]]);
  const meteor = `<g class="km"><g transform="translate(${M.x},${M.y}) rotate(${n(deg(Math.atan2(M.dy, M.dx)) + 180)})">` +
    `<text fill="${rgb(C.star)}" x="0 7 13 19 25" y="0" class="mt">*----</text></g></g>`;

  // the title, typed once and then left with its cursor blinking (as the old typing svg)
  const title = [...'building stuff'].map((ch, i) =>
    `<tspan opacity="0">${ch === ' ' ? '&#160;' : ch}<animate attributeName="opacity" to="1" begin="${(0.4 + i * 0.09).toFixed(2)}s" dur="0.01s" fill="freeze"/></tspan>`).join('') +
    `<tspan opacity="0">_<animate attributeName="opacity" calcMode="discrete" values="1;0" keyTimes="0;0.5" begin="1.72s" dur="1.1s" repeatCount="indefinite"/></tspan>`;

  css.unshift(
    `text{font-family:${FONT};font-size:12px;text-anchor:middle;dominant-baseline:central}`,
    `.ty{font-size:${TEXT.px}px;letter-spacing:${TEXT.spacing}px;dominant-baseline:alphabetic;fill:#f2f2f2}`,
    `.mn{font-size:8px;font-weight:700}.lb,.fg{text-anchor:start}.lb{font-size:11px}.fg{font-size:12px}.bk{font-weight:700}`,
    `.bn{font-size:${LIMB_PX}px;font-weight:700}.hd{font-size:17px;font-weight:700}.hm{font-size:13px;font-weight:700;fill:${rgb(C.stone)}}`,
    `.near{fill:${rgb(C.star)}}.far{fill:${rgb(C.star, .58)}}.hd{fill:${rgb(C.star)}}.mt{font-size:13px}`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" ` +
    `aria-label="building stuff: a stickman builds ${esc(towers.map((t) => t.repo).join(', '))} from their latest commits">` +
    `<defs><radialGradient id="mh"><stop offset="0" stop-color="${rgb(C.moon)}" stop-opacity=".2"/><stop offset="1" stop-color="${rgb(C.moon)}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="fh"><stop offset="0" stop-color="${rgb(C.warm)}" stop-opacity=".3"/><stop offset="1" stop-color="${rgb(C.warm)}" stop-opacity="0"/></radialGradient></defs>` +
    `<style>${css.join('')}</style>` +
    `<rect width="${W}" height="${H}" rx="8" fill="${C.bg}"/>` +
    `<circle cx="${MOON.x}" cy="${MOON.y}" r="34" fill="url(#mh)"/>${sky.render()}${moon.render()}` +
    `<text class="ty" x="${TEXT.x}" y="${TEXT.y}">${title}</text>` +
    `<circle class="gl" cx="${FIRE_X}" cy="${GY - 12}" r="42" fill="url(#fh)"/>` +
    `${ground.render()}${props.render()}<g class="fa">${flames[0].render()}</g><g class="fb">${flames[1].render()}</g>${flies.join('')}` +
    `${built.join('')}${meteor}${figure}</svg>\n`;
}

const data = load();
const out = scene(data);
const dist = path.join(__dirname, '..', 'dist');
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, 'scene.svg'), out);
console.log(`scene.svg: ${(out.length / 1024).toFixed(1)} KB; towers ` +
  data.towers.map((t) => `${t.repo} (${t.blocks.length}: ${[...new Set(t.blocks.map((b) => b.lang || 'none'))].join(', ')})`).join(', ') +
  `; layers ${data.layers.map((l) => l.name).join(', ')}; ores ${data.ores.map((l) => l.name).join(', ')}`);
