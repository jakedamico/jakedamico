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
const PAD = 2;                  // past the ring. Keep it at 2: the snake waiting past the left
                                // edge ends exactly there
const BAR_H = CELL;             // the bar fills the ring's bottom row
const DETOUR = 40;              // extra cost of crossing a cell darker than the one being eaten:
                                // high, so the snake goes around (through the ring) instead

// The look matches the rest of the README (jakedami.co's ascii theme): the panels' font
// and greys, every day a character that gets denser the more was committed, the bar a
// run of '#' over dots like the panels' bars, and a snake in the panther's pink.
const FONT = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const FONT_PX = 14;
const GLYPHS = ['.', ':', '+', 'o', '#'];   // an empty day, then levels 1 to 4
const BAR_COL = 8;                          // bar character pitch: a solid run of '#'
const SNAKE = [                             // head first; its length is the snake's
  { ch: '@', px: 16 }, { ch: 'o', px: 15 }, { ch: 'o', px: 13 }, { ch: 'o', px: 11 },
];

const THEMES = {
  // bg: the page behind the image, painted under the snake so the characters it crosses hide
  light: { file: 'snake.svg', bg: '#ffffff', empty: '#d6d2c9', snake: '#ec7aa0',
    levels: ['#b8b3aa', '#948e83', '#6f6a60', '#1c1a17'] },
  dark: { file: 'snake-dark.svg', bg: '#0d1117', empty: '#363636', snake: '#ec7aa0',
    levels: ['#565656', '#787878', '#9a9a9a', '#e6e6e6'] },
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
const glyph = (cls, x, y, ch) => `<text${cls ? ` class="${cls}"` : ''} x="${n(x)}" y="${n(y)}">${ch}</text>`;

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
    `:root{--bg:${theme.bg};--e:${theme.empty};--s:${theme.snake};` +
      theme.levels.map((c, i) => `--l${i + 1}:${c}`).join(';') + '}',
    `text{font-family:${FONT};font-size:${FONT_PX}px;text-anchor:middle;dominant-baseline:central;fill:var(--e)}`,
    ...theme.levels.map((_, i) => `.l${i + 1}{fill:var(--l${i + 1})}`),
    `.a{animation:none ${dur}ms step-end infinite}.h{opacity:0}`,
    `.s{animation:none ${dur}ms linear infinite}.s rect{fill:var(--bg)}.s text{fill:var(--s);font-weight:700}`,
  ];
  const els = [];

  // one character until `step`, another after it: a pair in the same place, swapped by opacity
  const swap = (id, step, x, y, [ch0, cls0], [ch1, cls1]) => {
    const t = pct(step);
    css.push(`@keyframes o${id}{0%{opacity:1}${t},100%{opacity:0}}.o${id}{animation-name:o${id}}` +
      `@keyframes i${id}{0%{opacity:0}${t},100%{opacity:1}}.i${id}{animation-name:i${id}}`);
    els.push(glyph(`a ${cls0} o${id}`.trim(), x, y, ch0), glyph(`a h ${cls1} i${id}`.trim(), x, y, ch1));
  };
  const mid = (i) => i * PITCH + CELL / 2;

  // the days: a day with commits drops to an empty '.' the moment the head reaches it
  grid.cells.forEach((c, i) => {
    if (!c.level) return els.push(glyph('', mid(c.x), mid(c.y), GLYPHS[0]));
    swap(`c${i}`, eaten.get(`${c.x},${c.y}`), mid(c.x), mid(c.y),
      [GLYPHS[c.level], `l${c.level}`], [GLYPHS[0], '']);
  });

  // the bar: a row of dots that fills with '#' left to right as cells are eaten, each '#'
  // in the colour of the day eaten when it filled (lightest first, so it darkens along)
  const order = [...eaten].sort((a, b) => a[1] - b[1]);
  const cols = Math.floor(gridW / BAR_COL);
  for (let j = 0; j < cols; j++) {
    const [k, s] = order[Math.ceil(((j + 1) * order.length) / cols) - 1];
    swap(`b${j}`, s, j * BAR_COL + BAR_COL / 2, barY + BAR_H / 2, ['.', ''], ['#', `l${level.get(k)}`]);
  }

  // the snake: segment i is where the head was i steps ago; motion is linear between
  // keyframes, so only the steps where a segment turns need one. Each segment paints the
  // page colour under itself, hiding what it crosses; drawn tail first, head on top.
  const dir = (a, b) => `${b.x - a.x},${b.y - a.y}`;
  const seg = [];
  SNAKE.forEach(({ ch, px }, i) => {
    const pos = poses.map((s) => s[i]);
    const frames = pos
      .map((p, k) => [p, k])
      .filter(([p, k]) => k === 0 || k === steps || dir(pos[k - 1], p) !== dir(p, pos[k + 1]))
      .map(([p, k]) => `${pct(k)}{transform:translate(${p.x * PITCH}px,${p.y * PITCH}px)}`)
      .join('');
    css.push(`@keyframes s${i}{${frames}}.s${i}{animation-name:s${i}}`);
    const m = (PITCH - CELL) / 2;
    seg.unshift(`<g class="s s${i}"><rect x="${-m}" y="${-m}" width="${PITCH}" height="${PITCH}" rx="3"/>` +
      `<text x="${CELL / 2}" y="${CELL / 2}" style="font-size:${px}px">${ch}</text></g>`);
  });
  els.push(...seg);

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
