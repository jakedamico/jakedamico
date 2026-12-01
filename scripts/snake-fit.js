// Pulls snk's progress bar up under the contribution grid and trims the svg to fit.
//
//   node scripts/snake-fit.js dist/snake.svg dist/snake-dark.svg
//
// snk draws the bar two cell rows below the grid (y 144 under a grid that ends at 110),
// leaving a 34px band empty on the profile. The snake only dips one row under the grid
// for a few steps a loop, and it is drawn after the bar, so it simply crawls over the
// bar there. Idempotent: a file already fitted is left as it is.
'use strict';
const fs = require('fs');

const GAP = 10;   // px between the grid's last row and the bar
const PAD = 4;    // px under the lowest thing drawn (snk's own bottom padding)

const ys = (svg, re) => [...svg.matchAll(re)].map((m) => Number(m[1]));

function fit(svg) {
  const vb = svg.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/);
  if (!vb) throw new Error('no viewBox');
  const [minX, minY, w] = vb.slice(1, 4).map(Number);
  const cell = Number((svg.match(/\.c\{[^}]*height:([\d.]+)px/) || [, 12])[1]);
  const gridBottom = Math.max(...ys(svg, /<rect class="c[^"]*"[^>]*\by="(-?[\d.]+)"/g)) + cell;
  const barYs = ys(svg, /<rect class="u[^"]*"[^>]*\by="(-?[\d.]+)"/g);
  if (!barYs.length) return svg;                       // nothing eaten: no bar
  const barH = Number((svg.match(/<rect class="u[^"]*" height="([\d.]+)"/) || [, cell])[1]);
  // lowest snake cell: its translate y plus one cell pitch (cell + 4px gutter)
  const snakeBottom = Math.max(...ys(svg, /translate\(-?[\d.]+px,(-?[\d.]+)px\)/g)) + cell + 4;
  const barY = gridBottom + GAP;
  const bottom = Math.max(barY + barH, snakeBottom) + PAD;
  const h = bottom - minY;
  return svg
    .replace(/(<rect class="u[^"]*"[^>]*\by=")(-?[\d.]+)(")/g, `$1${barY}$3`)
    .replace(vb[0], `viewBox="${minX} ${minY} ${w} ${h}"`)
    .replace(/(<svg[^>]*\bheight=")[\d.]+(")/, `$1${h}$2`);
}

for (const file of process.argv.slice(2)) {
  const before = fs.readFileSync(file, 'utf8');
  const after = fit(before);
  fs.writeFileSync(file, after);
  const vh = (s) => s.match(/viewBox="[^"]*"/)[0];
  console.log(`${file}: ${vh(before)} -> ${vh(after)}`);
}
