// Draws the README's name card and the three link buttons under it, in the build scene's
// night look (scripts/scene.js: its background, the riverkeep palette, every character
// placed at its own x so the viewer's monospace font decides nothing about the layout).
// One image for both GitHub themes, like the scene. The panther over the name card is
// hero.gif itself, as it has always been.
// A link can't be clicked inside an image, so each button is its own SVG, which the
// README wraps in <a>.
//
//   node scripts/header.js     -> assets/name.svg and assets/link-*.svg
//
// They change only when this script does, so they are committed on main rather than
// redrawn by a workflow.
'use strict';
const fs = require('fs');
const path = require('path');

// lowercase, like everything else on the page (jakedami.co writes "Jake D'Amico")
const NAME = "jake d'amico";
const LINKS = [
  { file: 'link-site.svg', label: 'jakedami.co' },
  { file: 'link-linkedin.svg', label: 'linkedin' },
  { file: 'link-instagram.svg', label: 'instagram' },
];

const W = 880;                                 // every card on the page is the scene's width
const BG = '#080f18';
const FONT = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const C = { star: [193, 213, 215], cream: [233, 219, 152], pink: [214, 154, 173] };
const CARD = { h: 84, px: 32, pitch: 21.5 };   // the name card's height, the name's size and pitch
const BUTTON = { w: 136, h: 32, px: 13, pitch: 8 };

const n = (v) => +v.toFixed(2);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;');
const rgb = (c, k = 1) => '#' + c.map((v) => Math.round(v * k).toString(16).padStart(2, '0')).join('');
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// a run of characters, each centred on its own x, `pitch` apart from x0's cell
const run = (s, x0, y, pitch, fill, cls = '') => {
  const xs = [], chars = [];
  [...s].forEach((ch, i) => { if (ch !== ' ') { xs.push(n(x0 + i * pitch + pitch / 2)); chars.push(ch); } });
  return `<text${cls ? ` class="${cls}"` : ''} fill="${fill}" x="${xs.join(' ')}" y="${n(y)}">${esc(chars.join(''))}</text>`;
};
const svg = (w, h, label, css, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">` +
  `<style>text{font-family:${FONT};text-anchor:middle;dominant-baseline:central}${css}</style>` +
  `<rect width="${w}" height="${h}" rx="8" fill="${BG}"/>${body}</svg>\n`;

// The name in a strip of night sky: cream, as the scene's flags name its buildings, with
// still stars about it (the scene's own twinkle and meteor are the page's sky motion).
function nameCard() {
  const rand = random(NAME.length * 7919);
  const width = NAME.length * CARD.pitch, x0 = (W - width) / 2, mid = CARD.h / 2;
  const clear = [x0 - 44, x0 + width + 44];
  const stars = [];
  for (let i = 0; i < 46; i++) {
    const x = 10 + rand() * (W - 20), y = 9 + rand() * (CARD.h - 18), b = rand() ** 2;
    if (x > clear[0] && x < clear[1]) continue;
    const ch = b > .8 ? (rand() < .5 ? '+' : '*') : rand() < .75 ? '.' : "'";
    stars.push(`<text fill="${rgb(C.star, .25 + .6 * b)}" x="${n(x)}" y="${n(y)}">${esc(ch)}</text>`);
  }
  return svg(W, CARD.h, NAME, `.nm{font-size:${CARD.px}px}text{font-size:12px}`,
    stars.join('') + run(NAME, x0, mid, CARD.pitch, rgb(C.cream), 'nm'));
}

// A button: "> label", the > in the page's pink like the scene's pennants, the label cream.
function button(label) {
  const width = (label.length + 2) * BUTTON.pitch, x0 = (BUTTON.w - width) / 2, y = BUTTON.h / 2;
  return svg(BUTTON.w, BUTTON.h, label, `text{font-size:${BUTTON.px}px}`,
    run('>', x0, y, BUTTON.pitch, rgb(C.pink)) + run(label, x0 + 2 * BUTTON.pitch, y, BUTTON.pitch, rgb(C.cream)));
}

const out = path.join(__dirname, '..', 'assets');
fs.mkdirSync(out, { recursive: true });
const files = [['name.svg', nameCard()], ...LINKS.map((l) => [l.file, button(l.label)])];
for (const [file, s] of files) {
  fs.writeFileSync(path.join(out, file), s);
  console.log(`assets/${file}: ${(s.length / 1024).toFixed(1)} KB`);
}
