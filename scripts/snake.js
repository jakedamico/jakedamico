// Draws the README's activity card: this year's contribution calendar on the build
// scene's night card, its lit days glowing amber in four steps like the keep's windows
// and its empty days hollow outlines, a pink snake that eats every lit day (dimmest
// first, going around brighter days through a one-cell ring outside the grid) and grows
// as it eats, and a bar of '#' in the row under the grid that fills with what it ate.
// When the last day is eaten the snake stops, shakes harder and harder, glows white-hot
// and explodes: its segments flare, shards fly, a ring goes out, and the grid relights in
// a ripple from the blast while the bar drains, ready for the next loop's snake.
// The card is the grid plus that ring, with room under the bar to match the margin over
// the grid; the snake crawls over the bar when it uses the bottom row. One image for
// both GitHub themes, like the scene: dist/snake.svg, which the snake action publishes
// to the output branch.
//
//   node scripts/snake.js
//
// Our own code, so every knob is ours: the constants below set the look, route() sets
// how the snake moves, svg() draws it. It replaced the Platane/snk action (Nov 30 2026),
// which has no license, so its code could not be copied in.
//
// Auth: GH_TOKEN env if set (CI: the workflow's GITHUB_TOKEN), else `gh auth token`.
'use strict';
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const LOGIN = 'jakedamico';

const STEP_MS = 100;            // time for the snake to move one cell
const PITCH = 16;               // cell plus gutter
const CELL = 12;
const CELL_RADIUS = 2;
const PAD = 2;                  // past the ring: the head is 2.4px wider than a cell. Keep it
                                // under 2.8, or the snake waiting past the left edge shows
const BAR_H = CELL;             // the bar fills the ring's bottom row
const DETOUR = 40;              // extra cost of crossing a cell darker than the one being eaten:
                                // high, so the snake goes around (through the ring) instead

// The snake grows with the commits it eats: every day is worth its level (1 to 4) in
// points, and every GROW_POINTS points add a segment, up to MAX_LENGTH. A busy year makes
// a long snake, a quiet one a short snake (Jake, Nov 30 2026: never jump to the maximum
// on a thin calendar). If a route traps itself, a shorter maximum is tried.
const START_LENGTH = 4;
const MAX_LENGTH = 20;
const GROW_POINTS = 12;         // 2026's calendar (219 points) reaches 20 near its end
const HEAD = 14.4, BODY = 12.3, TAPER = 0.15, TAIL_MIN = 8.5;  // head size; the body tapers

// The ending, in ms: the snake stops on the last day, shakes for SHAKE_MS (harder as it
// goes, white-hot for its last HOT_MS), then the blast.
const SHAKE_MS = 800, SHAKE_EVERY = 40, SHAKE_PX = [0.5, 2.2], HOT_MS = 160;
const FLASH_MS = 200, FLASH_SCALE = 1.8;     // each segment flares and vanishes
const SHARDS = 4, SHARD = 3.5;               // pieces per segment, and their size
const SHARD_MS = 900, SHARD_FLY = [22, 70];  // their life, and how far they fly (px)
const RING_MS = 700, RING_R = 8, RING_SCALE = 9;
const RIPPLE_DELAY = 250, RIPPLE_SPEED = 1.1;  // the grid relights outward at px per ms
const BOOM_MS = 1800;                        // from the blast to the next loop

// The look matches the rest of the README (the scene's riverkeep palette): the days are
// squares (squares, not characters: an all-ascii grid of . : + o # was too hard to read,
// Nov 30 2026), the bar is a run of '#' over dots in the stats card's inks and font, and
// the snake is the page's one pink.
const FONT = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const FONT_PX = 14;
const BAR_COL = 8;                          // bar character pitch: a solid run of '#'

const BG = '#080f18';                       // the scene's night, every card's ground
const STONE = [193, 209, 217], WARM = [255, 177, 76];
const rgb = (c, k = 1) => '#' + c.map((v) => Math.round(v * k).toString(16).padStart(2, '0')).join('');
// outline: every day's square is outlined, and an empty day is only that, hollow (filled,
// a dark empty square and the dimmest lit one were too close to tell apart, Nov 30
// 2026); levels: a lit day's amber, the keep's lit windows, brighter with more commits;
// dots / fill: the bar's dots and '#', as the stats card's bars use them; spark: the
// blast's lighter pink
const THEME = { file: 'snake.svg', outline: rgb(STONE, .3), dots: rgb(STONE, .26), fill: rgb(STONE, .5),
  snake: '#ec7aa0', spark: '#ffd3e2', levels: [.34, .55, .78, 1].map((k) => rgb(WARM, k)) };

const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

function token() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  return execSync('gh auth token', { encoding: 'utf8' }).trim();
}

// The calendar as a grid: x is the week (oldest first), y the weekday (Sunday 0).
async function calendar(tok) {
  const query = `query($login: String!) { user(login: $login) { contributionsCollection {
    contributionCalendar { weeks { contributionDays { weekday contributionLevel } } } } } }`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}`, 'User-Agent': LOGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`calendar query failed: ${res.status} ${JSON.stringify(body.errors || body)}`);
  const weeks = body.data.user.contributionsCollection.contributionCalendar.weeks;
  const cells = [];
  weeks.forEach((w, x) => w.contributionDays.forEach((d) =>
    cells.push({ x, y: d.weekday, level: LEVEL[d.contributionLevel] })));
  return { width: weeks.length, height: 7, cells };
}

// ── route ──────────────────────────────────────────────────────────────────

// Where the snake may go: the grid plus a one-cell ring around it.
const inArea = (grid, x, y) => x >= -1 && y >= -1 && x <= grid.width && y <= grid.height;

// Cheapest path for the head to the nearest cell where isTarget(x, y). The body moves
// while the head travels: segment j still covers its cell after d moves only while
// j <= length - 1 - (d - grow), the tail staying put for each pending growth, so the
// path may enter a body cell once that segment has moved off it. Returns the cells to
// step through, the target last, or null.
function pathTo(grid, snake, grow, isTarget, cost) {
  const SW = grid.width + 2;
  const id = (x, y) => (y + 1) * SW + (x + 1);
  const at = (i) => ({ x: (i % SW) - 1, y: Math.floor(i / SW) - 1 });
  const len = snake.length;
  const occ = new Map();
  snake.forEach((p, j) => { if (inArea(grid, p.x, p.y)) occ.set(id(p.x, p.y), j); });
  const covered = (j, d) => j <= len - 1 - Math.max(0, d - grow);
  const start = id(snake[0].x, snake[0].y);
  const dist = new Map([[start, 0]]);
  const moves = new Map([[start, 0]]);
  const prev = new Map();
  const buckets = [[start]];  // costs are small integers, so a bucket queue is Dijkstra
  for (let d = 0; d < buckets.length; d++) {
    for (const i of buckets[d] || []) {
      if (dist.get(i) !== d) continue;
      const { x, y } = at(i);
      if (i !== start && isTarget(x, y)) {
        const out = [];
        for (let j = i; j !== start; j = prev.get(j)) out.push(at(j));
        return out.reverse();
      }
      const m = moves.get(i) + 1;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!inArea(grid, nx, ny)) continue;
        const ni = id(nx, ny);
        const j = occ.get(ni);
        if (j !== undefined && covered(j, m)) continue;
        const nd = d + cost(nx, ny);
        if (nd < (dist.get(ni) ?? Infinity)) {
          dist.set(ni, nd);
          moves.set(ni, m);
          prev.set(ni, i);
          (buckets[nd] ||= []).push(ni);
        }
      }
    }
  }
  return null;
}

// The snake waits past the ring's left edge, comes in along the ring's top row and eats
// each level from lightest to darkest (nearest cell first), growing as it goes; the run
// ends on the step it eats the last day (the blast). A planned path is walked only while
// each step is legal, then planned again; with no path at all, the snake steps to the
// free neighbour with the most room around it. Returns { poses: one snake (head first)
// per step, eaten: cell key -> step, level: cell key -> level }.
function route(grid, maxLength) {
  const key = (x, y) => `${x},${y}`;
  const level = new Map(grid.cells.filter((c) => c.level).map((c) => [key(c.x, c.y), c.level]));
  const eaten = new Map();
  let snake = Array.from({ length: START_LENGTH }, (_, i) => ({ x: -2 - i, y: -1 }));
  let grow = 0, points = 0;
  const poses = [snake];
  const body = () => (grow > 0 ? snake : snake.slice(0, -1));  // what the next step must miss
  const legal = (p) => inArea(grid, p.x, p.y) && !body().some((q) => q.x === p.x && q.y === p.y);
  const move = (p) => {
    snake = [p, ...body()];
    if (grow > 0) grow--;
    poses.push(snake);
    const k = key(p.x, p.y);
    if (level.has(k) && !eaten.has(k)) {
      eaten.set(k, poses.length - 1);
      points += level.get(k);
      const want = Math.min(maxLength, START_LENGTH + Math.floor(points / GROW_POINTS));
      grow = Math.max(grow, want - snake.length);
    }
  };
  const left = (x, y) => level.get(key(x, y)) && !eaten.has(key(x, y)) ? level.get(key(x, y)) : 0;

  const room = (p) => {
    const blocked = new Set([...body(), p].map((q) => key(q.x, q.y)));
    const seen = new Set([key(p.x, p.y)]);
    for (const queue = [p]; queue.length;) {
      const c = queue.pop();
      for (const [dx, dy] of DIRS) {
        const q = { x: c.x + dx, y: c.y + dy }, k = key(q.x, q.y);
        if (!inArea(grid, q.x, q.y) || seen.has(k) || blocked.has(k)) continue;
        seen.add(k);
        queue.push(q);
      }
    }
    return seen.size;
  };
  const survive = () => {
    const options = DIRS.map(([dx, dy]) => ({ x: snake[0].x + dx, y: snake[0].y + dy })).filter(legal);
    if (!options.length) throw new Error(`snake trapped at step ${poses.length - 1}`);
    move(options.map((p) => [p, room(p)]).reduce((a, b) => (b[1] > a[1] ? b : a))[0]);
  };

  move({ x: -1, y: -1 });
  let budget = 20 * (grid.width + 2) * (grid.height + 2);
  for (let lv = 1; lv <= 4; lv++) {
    const cost = (x, y) => 1 + (left(x, y) > lv ? DETOUR : 0);
    const isTarget = (x, y) => left(x, y) === lv;
    while (grid.cells.some((c) => c.level === lv && !eaten.has(key(c.x, c.y)))) {
      if (--budget < 0) throw new Error('route did not finish');
      const p = pathTo(grid, snake, grow, isTarget, cost);
      const before = poses.length;
      for (const c of p || []) {
        if (!legal(c)) break;
        move(c);
      }
      if (poses.length === before) survive();
    }
  }

  // every step moves the head one cell, the snake never overlaps itself, nothing is left
  poses.forEach((s, k) => {
    if (new Set(s.map((p) => key(p.x, p.y))).size !== s.length) throw new Error(`snake overlaps itself at step ${k}`);
    if (k && Math.abs(s[0].x - poses[k - 1][0].x) + Math.abs(s[0].y - poses[k - 1][0].y) !== 1)
      throw new Error(`head jumps at step ${k}`);
  });
  if (eaten.size !== level.size) throw new Error(`${level.size - eaten.size} cells never eaten`);
  return { poses, eaten, level };
}

// ── draw ───────────────────────────────────────────────────────────────────

const n = (v) => +v.toFixed(3);
const glyph = (cls, x, y, ch) => `<text class="${cls}" x="${n(x)}" y="${n(y)}">${ch}</text>`;

// small seeded generator: the same calendar draws the same blast
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function svg(grid, { poses, eaten, level }, theme) {
  const K = poses.length - 1;                     // the step the last day is eaten
  const stop = K * STEP_MS;                       // the snake stops and starts to shake
  const blast = stop + SHAKE_MS;
  const dur = blast + BOOM_MS;
  const pct = (ms) => `${n((100 * ms) / dur)}%`;
  const atStep = (k) => pct(k * STEP_MS);
  const gridW = grid.width * PITCH - (PITCH - CELL);
  const gridH = grid.height * PITCH - (PITCH - CELL);
  const barY = grid.height * PITCH;                        // the ring's bottom row
  const x0 = -PITCH - PAD, y0 = -PITCH - PAD;              // the ring's outer edge, plus PAD
  const w = gridW + 2 * (PITCH + PAD);
  const h = barY + BAR_H + (PITCH + PAD) - y0;             // as much room under the bar as over the grid
  const mid = (i) => i * PITCH + CELL / 2;
  const final = poses[K];
  const bx = mid(final[0].x), by = mid(final[0].y);
  // when the blast's ripple relights the point (x, y)
  const relit = (x, y) => pct(Math.min(dur - 50, blast + RIPPLE_DELAY + Math.hypot(x - bx, y - by) / RIPPLE_SPEED));

  const css = [
    `:root{--o:${theme.outline};--d:${theme.dots};--f:${theme.fill};--s:${theme.snake};--k:${theme.spark};` +
      theme.levels.map((c, i) => `--l${i + 1}:${c}`).join(';') + '}',
    `.c{fill:transparent;stroke:var(--o);stroke-width:1px}`,
    ...theme.levels.map((_, i) => `.l${i + 1}{fill:var(--l${i + 1});stroke:var(--l${i + 1})}`),
    `text{font-family:${FONT};font-size:${FONT_PX}px;text-anchor:middle;dominant-baseline:central;fill:var(--d)}`,
    `.f{fill:var(--f)}.a{animation:none ${dur}ms step-end infinite}.h{opacity:0}`,
    `.s{fill:var(--s);shape-rendering:geometricPrecision;animation-duration:${dur}ms;` +
      `animation-iteration-count:infinite;animation-timing-function:linear,step-end}`,
    `.x{opacity:0;transform-box:fill-box;transform-origin:center;animation:none ${dur}ms linear infinite}` +
      `.xs{fill:var(--s)}.xk{fill:var(--k)}.xr{fill:none;stroke:var(--s);stroke-width:2px}`,
  ];
  const els = [];

  // the days: a lit day goes hollow when the head reaches it, and lights again when the
  // blast's ripple passes (squares inset half a pixel so the outline stays inside CELL).
  // Lit, its outline is its own amber, so the grey outline marks only an empty day.
  grid.cells.forEach((c, i) => {
    const at = `x="${c.x * PITCH + 0.5}" y="${c.y * PITCH + 0.5}" width="${CELL - 1}" height="${CELL - 1}" rx="${CELL_RADIUS}"`;
    if (!c.level) return els.push(`<rect class="c" ${at}/>`);
    const lit = `fill:var(--l${c.level});stroke:var(--l${c.level})`;
    css.push(`@keyframes e${i}{0%{${lit}}${atStep(eaten.get(`${c.x},${c.y}`))}{fill:transparent;stroke:var(--o)}` +
      `${relit(mid(c.x), mid(c.y))},100%{${lit}}}.e${i}{animation-name:e${i}}`);
    els.push(`<rect class="c a l${c.level} e${i}" ${at}/>`);
  });

  // the bar: a row of dots that fills with '#' left to right as days are eaten, like the
  // panels' bars, and drains back to dots as the ripple passes. A dot and its '#' share a
  // place and swap by opacity.
  const order = [...eaten.values()].sort((a, b) => a - b);
  const cols = Math.floor(gridW / BAR_COL);
  for (let j = 0; j < cols; j++) {
    const x = j * BAR_COL + BAR_COL / 2, y = barY + BAR_H / 2;
    const t = atStep(order[Math.ceil(((j + 1) * order.length) / cols) - 1]), back = relit(x, y);
    css.push(`@keyframes o${j}{0%{opacity:1}${t}{opacity:0}${back},100%{opacity:1}}.o${j}{animation-name:o${j}}` +
      `@keyframes i${j}{0%{opacity:0}${t}{opacity:1}${back},100%{opacity:0}}.i${j}{animation-name:i${j}}`);
    els.push(glyph(`a o${j}`, x, y, '.'), glyph(`a h f i${j}`, x, y, '#'));
  }

  // the snake: its body is always the head's last positions, so one path animation (the
  // head's, with a keyframe only where it turns) drives every segment, segment i delayed
  // by i steps. A segment shows from the step the snake grows to include it until it
  // stops on the last day (a still copy of each segment takes over there, see below);
  // then the path jumps, hidden, back to the start.
  const heads = poses.map((s) => s[0]);
  const dir = (a, b) => `${b.x - a.x},${b.y - a.y}`;
  const tr = (p) => `transform:translate(${p.x * PITCH}px,${p.y * PITCH}px)`;
  const turns = heads
    .map((p, k) => [p, k])
    .filter(([p, k]) => k === 0 || k === K || dir(heads[k - 1], p) !== dir(p, heads[k + 1]))
    .map(([p, k]) => `${atStep(k)}{${tr(p)}}`)
    .join('');
  css.push(`@keyframes m{${turns}${pct(stop + 2)},100%{${tr(heads[0])}}}`);
  const size = (i) => (i === 0 ? HEAD : Math.max(TAIL_MIN, BODY - TAPER * (i - 1)));
  for (let i = final.length - 1; i >= 0; i--) {             // tail first, head on top
    const born = poses.findIndex((s) => s.length > i);
    const show = born === 0 ? '0%{opacity:1}' : `0%{opacity:0}${atStep(born)}{opacity:1}`;
    css.push(`@keyframes v${i}{${show}${pct(stop)},100%{opacity:0}}` +
      `.s${i}{animation-name:m,v${i};animation-delay:${i * STEP_MS - dur}ms,0ms}`);
    const off = n((CELL - size(i)) / 2);
    els.push(`<rect class="s s${i}" x="${off}" y="${off}" width="${n(size(i))}" height="${n(size(i))}" rx="${n(size(i) * 0.31)}"/>`);
  }

  // the ending: a still copy of every segment appears where it stopped and shakes, harder
  // as it goes, white-hot at the end (three jitter patterns, so the body trembles rather
  // than moving as one block); at the blast each copy flares and vanishes, every segment
  // throws shards, and a ring leaves the head
  const rand = random(K * 7919 + final.length);
  const T0 = pct(blast), T1 = pct(blast + 2);
  const burst = 'animation-timing-function:cubic-bezier(.15,.75,.3,1)';
  const JITTERS = 3;
  for (let v = 0; v < JITTERS; v++) {
    const frames = [`0%,${pct(stop - 1)}{opacity:0;fill:var(--s);transform:translate(0,0) scale(1)}`];
    for (let t = stop; t < blast; t += SHAKE_EVERY) {
      const a = SHAKE_PX[0] + ((t - stop) / SHAKE_MS) * (SHAKE_PX[1] - SHAKE_PX[0]);
      const dx = n((rand() * 2 - 1) * a), dy = n((rand() * 2 - 1) * a);
      frames.push(`${pct(t)}{opacity:1;fill:var(--${t >= blast - HOT_MS ? 'k' : 's'});` +
        `transform:translate(${dx}px,${dy}px) scale(1)}`);
    }
    frames.push(`${T0}{opacity:1;fill:var(--k);transform:translate(0,0) scale(1)}`,
      `${pct(blast + FLASH_MS)},100%{opacity:0;fill:var(--k);transform:translate(0,0) scale(${FLASH_SCALE})}`);
    css.push(`@keyframes xf${v}{${frames.join('')}}.xf${v}{animation-name:xf${v}}`);
  }
  final.forEach((p, i) => {
    const cx = mid(p.x), cy = mid(p.y), s = size(i);
    els.push(`<rect class="x xs xf${i % JITTERS}" x="${n(cx - s / 2)}" y="${n(cy - s / 2)}" ` +
      `width="${n(s)}" height="${n(s)}" rx="${n(s * 0.31)}"/>`);
    for (let j = 0; j < SHARDS; j++) {
      const a = rand() * 2 * Math.PI, d = SHARD_FLY[0] + rand() * (SHARD_FLY[1] - SHARD_FLY[0]);
      const dx = n(Math.cos(a) * d), dy = n(Math.sin(a) * d + 8), r = Math.round((rand() * 2 - 1) * 360);
      const id = `${i}_${j}`;
      css.push(`@keyframes xp${id}{0%,${T0}{opacity:0;transform:translate(0,0) rotate(0)}` +
        `${T1}{opacity:1;transform:translate(0,0) rotate(0);${burst}}` +
        `${pct(blast + SHARD_MS)},100%{opacity:0;transform:translate(${dx}px,${dy}px) rotate(${r}deg)}}` +
        `.xp${id}{animation-name:xp${id}}`);
      els.push(`<rect class="x ${j % 2 ? 'xk' : 'xs'} xp${id}" x="${n(cx - SHARD / 2)}" y="${n(cy - SHARD / 2)}" ` +
        `width="${SHARD}" height="${SHARD}" rx="0.8"/>`);
    }
  });
  css.push(`@keyframes xr{0%,${T0}{opacity:0;transform:scale(.2)}${T1}{opacity:.9;transform:scale(.2);${burst}}` +
    `${pct(blast + RING_MS)},100%{opacity:0;transform:scale(${RING_SCALE})}}.xr{animation-name:xr}`);
  els.push(`<circle class="x xr" cx="${bx}" cy="${by}" r="${RING_R}" vector-effect="non-scaling-stroke"/>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w}" height="${h}" role="img" ` +
    `aria-label="a snake eats this year's contribution calendar">` +
    `<style>${css.join('')}</style><rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="8" fill="${BG}"/>${els.join('')}</svg>\n`;
}

(async () => {
  const grid = await calendar(token());
  let r;
  for (let max = MAX_LENGTH; max >= START_LENGTH && !r; max -= 4) {
    try {
      r = route(grid, max);
    } catch (e) {
      console.warn(`a snake of up to ${max} did not make it (${e.message}); trying shorter`);
    }
  }
  if (!r) throw new Error('no route found');
  const dist = path.join(__dirname, '..', 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const out = svg(grid, r, THEME);
  fs.writeFileSync(path.join(dist, THEME.file), out);
  console.log(`${THEME.file}: ${(out.length / 1024).toFixed(1)} KB`);
  const steps = r.poses.length - 1;
  console.log(`${grid.width}x${grid.height} grid, ${r.eaten.size} cells eaten in ${steps} steps, ` +
    `snake ${START_LENGTH} -> ${r.poses[steps].length} long, ` +
    `${((steps * STEP_MS + SHAKE_MS + BOOM_MS) / 1000).toFixed(1)} s loop`);
})().catch((e) => { console.error(e); process.exit(1); });
