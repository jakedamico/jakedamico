// Draws the README's snake: this year's contribution calendar as a grid, a snake that
// eats every green cell (lightest first, going around darker cells through a one-cell
// ring outside the grid), and a bar in the row under the grid that fills with what it
// ate. The image is the grid plus that ring and nothing more; the snake crawls over the
// bar when it uses the bottom row. Writes dist/snake.svg (light) and dist/snake-dark.svg
// (dark); the snake action publishes them to the output branch.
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
                                // under 2.8, or the snake waiting off the left edge shows
const BAR_H = CELL;             // the bar fills the ring's bottom row
const SNAKE = [14.4, 12.3, 10.8, 9.9];  // segment sizes, head first; its length is the snake's
const DETOUR = 40;              // extra cost of crossing a cell darker than the one being eaten:
                                // high, so the snake goes around (through the ring) instead

const THEMES = {
  light: { file: 'snake.svg', empty: '#ebedf0', border: '#1b1f230a', snake: 'purple',
    levels: ['#9be9a8', '#40c463', '#30a14e', '#216e39'] },
  dark: { file: 'snake-dark.svg', empty: '#161b22', border: '#1b1f230a', snake: 'purple',
    levels: ['#01311f', '#034525', '#0f6d31', '#00c647'] },
};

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

// Cheapest path for the head to the nearest cell where isTarget(x, y), staying on the
// grid or the one-cell ring around it, and off its own body (the tail's cell is free:
// it moves away as the head moves). Returns the cells to step through, the target last,
// or null.
function pathTo(grid, snake, isTarget, cost) {
  const SW = grid.width + 2, SH = grid.height + 2;          // the grid plus the ring
  const on = (x, y) => x >= -1 && y >= -1 && x < SW - 1 && y < SH - 1;
  const id = (x, y) => (y + 1) * SW + (x + 1);
  const at = (i) => ({ x: (i % SW) - 1, y: Math.floor(i / SW) - 1 });
  const blocked = new Set(snake.slice(0, -1).filter((p) => on(p.x, p.y)).map((p) => id(p.x, p.y)));
  const start = id(snake[0].x, snake[0].y);
  const dist = new Map([[start, 0]]);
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
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!on(nx, ny)) continue;
        const ni = id(nx, ny);
        if (blocked.has(ni)) continue;
        const nd = d + cost(nx, ny);
        if (nd < (dist.get(ni) ?? Infinity)) {
          dist.set(ni, nd);
          prev.set(ni, i);
          (buckets[nd] ||= []).push(ni);
        }
      }
    }
  }
  return null;
}

// The snake waits past the ring's left edge, comes in along the ring's top row, eats
// each level from lightest to darkest (nearest cell first), then leaves by the left
// edge. Both ends are off the visible area, so the loop's restart never shows.
// Returns { poses: one snake (head first) per step, eaten: cell key -> step }.
function route(grid) {
  const key = (x, y) => `${x},${y}`;
  const level = new Map(grid.cells.filter((c) => c.level).map((c) => [key(c.x, c.y), c.level]));
  const eaten = new Map();
  let snake = SNAKE.map((_, i) => ({ x: -2 - i, y: -1 }));
  const poses = [snake];
  const move = (p) => {
    snake = [p, ...snake.slice(0, -1)];
    poses.push(snake);
    const k = key(p.x, p.y);
    if (level.has(k) && !eaten.has(k)) eaten.set(k, poses.length - 1);
  };
  const left = (x, y) => level.get(key(x, y)) && !eaten.has(key(x, y)) ? level.get(key(x, y)) : 0;

  move({ x: -1, y: -1 });
  for (let lv = 1; lv <= 4; lv++) {
    const cost = (x, y) => 1 + (left(x, y) > lv ? DETOUR : 0);
    for (;;) {
      const p = pathTo(grid, snake, (x, y) => left(x, y) === lv, cost);
      if (!p) break;
      p.forEach(move);
    }
  }
  if (snake[0].x !== -1) pathTo(grid, snake, (x) => x === -1, () => 1).forEach(move);
  for (let i = 2; i <= SNAKE.length + 1; i++) move({ x: -i, y: snake[0].y });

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
const rect = (cls, a) => `<rect class="${cls}"${Object.entries(a).map(([k, v]) => ` ${k}="${n(v)}"`).join('')}/>`;

function svg(grid, { poses, eaten, level }, theme) {
  const steps = poses.length - 1;
  const dur = steps * STEP_MS;
  const pct = (step) => `${n((100 * step) / steps)}%`;
  const gridW = grid.width * PITCH - (PITCH - CELL);
  const gridH = grid.height * PITCH - (PITCH - CELL);
  const barY = grid.height * PITCH;                        // the ring's bottom row
  const x0 = -PITCH - PAD, y0 = -PITCH - PAD;              // the ring's outer edge, plus PAD
  const w = gridW + 2 * (PITCH + PAD);
  const h = Math.max(gridH + PITCH, barY + BAR_H) + PAD - y0;

  const css = [
    `:root{--e:${theme.empty};--b:${theme.border};--s:${theme.snake};` +
      theme.levels.map((c, i) => `--l${i + 1}:${c}`).join(';') + '}',
    `.c{fill:var(--e);stroke:var(--b);stroke-width:1px;shape-rendering:geometricPrecision;animation:none ${dur}ms step-end infinite}`,
    ...theme.levels.map((_, i) => `.l${i + 1}{fill:var(--l${i + 1})}`),
    `.b{transform-box:fill-box;transform-origin:0 50%;transform:scaleX(0);animation:none ${dur}ms step-end infinite}`,
    `.s{fill:var(--s);shape-rendering:geometricPrecision;animation:none ${dur}ms linear infinite}`,
  ];
  const els = [];

  // cells: a green cell turns empty the moment the head reaches it
  grid.cells.forEach((c, i) => {
    const at = { x: c.x * PITCH, y: c.y * PITCH, width: CELL, height: CELL, rx: CELL_RADIUS };
    if (!c.level) return els.push(rect('c', at));
    const t = pct(eaten.get(`${c.x},${c.y}`));
    css.push(`@keyframes e${i}{0%{fill:var(--l${c.level})}${t},100%{fill:var(--e)}}.e${i}{animation-name:e${i}}`);
    els.push(rect(`c l${c.level} e${i}`, at));
  });

  // the bar fills left to right in the order cells are eaten, each adding a sliver of its
  // colour; a run of one level is one block that grows cell by cell (a darker cell the
  // snake had to cross early shows up as its own sliver, never as a gap)
  const unit = gridW / eaten.size;
  const runs = [];
  for (const [k, s] of [...eaten].sort((a, b) => a[1] - b[1])) {
    const last = runs[runs.length - 1];
    if (last && last.lv === level.get(k)) last.at.push(s);
    else runs.push({ lv: level.get(k), at: [s] });
  }
  let x = 0;
  runs.forEach(({ lv, at }, j) => {
    const frames = at.map((s, i) => `${pct(s)}{transform:scaleX(${n((i + 1) / at.length)})}`).join('');
    css.push(`@keyframes b${j}{0%{transform:scaleX(0)}${frames}}.b${j}{fill:var(--l${lv});animation-name:b${j}}`);
    els.push(rect(`b b${j}`, { x, y: barY, width: at.length * unit, height: BAR_H }));
    x += at.length * unit;
  });

  // the snake: segment i is where the head was i steps ago; motion is linear between
  // keyframes, so only the steps where a segment turns need one
  const dir = (a, b) => `${b.x - a.x},${b.y - a.y}`;
  SNAKE.forEach((size, i) => {
    const pos = poses.map((s) => s[i]);
    const frames = pos
      .map((p, k) => [p, k])
      .filter(([p, k]) => k === 0 || k === steps || dir(pos[k - 1], p) !== dir(p, pos[k + 1]))
      .map(([p, k]) => `${pct(k)}{transform:translate(${p.x * PITCH}px,${p.y * PITCH}px)}`)
      .join('');
    css.push(`@keyframes s${i}{${frames}}.s${i}{animation-name:s${i}}`);
    const off = (CELL - size) / 2;
    els.push(rect(`s s${i}`, { x: off, y: off, width: size, height: size, rx: size * 0.31 }));
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w}" height="${h}">` +
    `<style>${css.join('')}</style>${els.join('')}</svg>\n`;
}

(async () => {
  const grid = await calendar(token());
  const r = route(grid);
  const dist = path.join(__dirname, '..', 'dist');
  fs.mkdirSync(dist, { recursive: true });
  for (const theme of Object.values(THEMES)) {
    const out = svg(grid, r, theme);
    fs.writeFileSync(path.join(dist, theme.file), out);
    console.log(`${theme.file}: ${(out.length / 1024).toFixed(1)} KB`);
  }
  console.log(`${grid.width}x${grid.height} grid, ${r.eaten.size} cells eaten in ${r.poses.length - 1} steps ` +
    `(${((r.poses.length - 1) * STEP_MS / 1000).toFixed(1)} s loop)`);
})().catch((e) => { console.error(e); process.exit(1); });
