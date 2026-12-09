// Counts lines of code COMMITTED THIS YEAR across every repo I own (private
// included), plus lines from my merged PRs into repos I DON'T own, and draws
// the README's stats card: one night card (the build scene's background and
// palette, one image for both GitHub themes) holding two columns of ascii
// bars, lines committed by language and top projects. The top three
// projects' bars take the colours of the buildings the scene raises for them
// (scripts/scene.js: a stone keep, a pink-striped lighthouse, a canvas
// windmill), so the card and the scene visibly match.
//
//   node scripts/loc-stats.js            count, then draw dist/stats.svg
//   node scripts/loc-stats.js --draw     draw again from ../loc-data.json
//
// Auth: GH_TOKEN env if set (CI: the METRICS_TOKEN PAT), else `gh auth token`.
// Clones each owned repo (full history — shallow clones fake whole trees as
// additions at the boundary), sums `git log --numstat` additions since
// Jan 1 on the default branch: non-merge commits I authored (a repo holding
// someone else's history counts only my commits in it), code extensions
// only, vendored/generated paths skipped.
// Separately, searches for PRs I authored that were merged this year into
// repos I don't own (unmerged branches never count — there's nothing to
// find until GitHub records a merge) and sums each PR's file diff the same
// way. Writes dist/stats.svg plus ../loc-data.json, which the build scene
// and --draw read.
'use strict';
const { execSync, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OWNER = 'jakedamico';
// Repos that aren't really written code (generated dumps, asset piles).
const EXCLUDE_REPOS = new Set(['forkful-screenshots']);

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', 'vendor', 'venv', '.venv',
  'env', '__pycache__', 'target', '.next', '.nuxt', 'coverage', 'Pods',
  'DerivedData', 'bower_components', '.idea', '.vscode', 'site-packages',
]);
const SKIP_FILES = /(\.min\.(js|css)$|\.map$|-lock\.json$|^yarn\.lock$|^pnpm-lock\.yaml$|^Cargo\.lock$|^poetry\.lock$|^Gemfile\.lock$|^composer\.lock$)/;

const EXT_LANG = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript',
  py: 'python', swift: 'swift', html: 'html', htm: 'html',
  css: 'css', scss: 'css', sass: 'css', less: 'css',
  c: 'c', h: 'c', cpp: 'c++', cc: 'c++', cxx: 'c++', hpp: 'c++',
  cs: 'c#', java: 'java', go: 'go', rs: 'rust', rb: 'ruby', php: 'php',
  kt: 'kotlin', kts: 'kotlin', sh: 'shell', bash: 'shell', zsh: 'shell',
  ps1: 'powershell', sql: 'sql', vue: 'vue', svelte: 'svelte',
  dart: 'dart', lua: 'lua', r: 'r',
};

function token() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  return execSync('gh auth token', { encoding: 'utf8' }).trim();
}

// One GitHub API GET, tried again when the connection drops or GitHub answers
// 5xx: fetch reuses the keep-alive connection of the last call, and after the
// half minute of clones between the repo list and the PR search GitHub has
// closed it, so the first try there fails with "other side closed".
async function ghJSON(url, tok, tries = 4) {
  for (let i = 1; ; i++) {
    let res;
    try {
      res = await fetch(url, { headers: { Authorization: `Bearer ${tok}`, 'User-Agent': OWNER } });
    } catch (e) {
      if (i >= tries) throw e;
      console.log(`  retrying ${url} (${e.cause?.code || e.message})`);
      await new Promise((r) => setTimeout(r, 1000 * i));
      continue;
    }
    if (res.status >= 500 && i < tries) {
      console.log(`  retrying ${url} (${res.status})`);
      await new Promise((r) => setTimeout(r, 1000 * i));
      continue;
    }
    if (!res.ok) throw new Error(`${url} failed: ${res.status} ${await res.text()}`);
    return res.json();
  }
}

async function listRepos(tok) {
  const repos = [];
  for (let page = 1; ; page++) {
    const batch = await ghJSON(
      `https://api.github.com/user/repos?affiliation=owner&per_page=100&page=${page}`, tok);
    repos.push(...batch);
    if (batch.length < 100) break;
  }
  return repos.filter(r => !r.fork && !r.archived && !EXCLUDE_REPOS.has(r.name));
}

function repoFromUrl(url) {
  const [, owner, repo] = url.match(/repos\/([^/]+)\/([^/]+)$/);
  return { owner, repo };
}

// PRs I authored, merged since `since`, in repos I don't own — my own repos
// are already fully covered by the git log scan above.
async function listExternalMergedPRs(tok, since) {
  const q = `is:pr is:merged author:${OWNER} merged:>=${since.slice(0, 10)}`;
  const items = [];
  for (let page = 1; ; page++) {
    const data = await ghJSON(
      `https://api.github.com/search/issues?q=${encodeURIComponent(q)}&per_page=100&page=${page}`, tok);
    items.push(...data.items);
    if (data.items.length < 100) break;
  }
  return items
    .map((pr) => ({ pr, ...repoFromUrl(pr.repository_url) }))
    .filter(({ owner }) => owner.toLowerCase() !== OWNER.toLowerCase());
}

// Sum additions per language from one PR's file list (works regardless of
// merge/squash/rebase strategy since it's a base...head diff).
async function countPRFiles(owner, repo, number, tok, into) {
  for (let page = 1; ; page++) {
    const files = await ghJSON(
      `https://api.github.com/repos/${owner}/${repo}/pulls/${number}/files?per_page=100&page=${page}`, tok);
    for (const f of files) {
      if (skippedPath(f.filename)) continue;
      const lang = EXT_LANG[path.posix.extname(f.filename).slice(1).toLowerCase()];
      if (!lang) continue;
      into[lang] = (into[lang] || 0) + (f.additions || 0);
    }
    if (files.length < 100) break;
  }
}

// Only commits I authored count. A repo made by pushing someone else's code
// as a new repo is not a GitHub fork, so the fork filter misses it: family-tv
// (Nov 2026) carries iptvnator's full upstream history, and every one of
// its other authors' commits since Jan 1 counted as mine (1.3m lines). Tested
// against "name <email>", so commits from either of my emails, the GitHub
// noreply address and the web UI all match, and bots never do.
const MINE = /jakedamico/i;

// numstat paths under rename detection: "src/{old => new}/f.js" or "a => b".
function renamedPath(p) {
  if (p.includes('{')) return p.replace(/\{[^}]* => ([^}]*)\}/g, '$1').replace(/\/\//g, '/');
  const m = p.match(/^.* => (.*)$/);
  return m ? m[1] : p;
}

function skippedPath(p) {
  return p.split('/').some(seg => SKIP_DIRS.has(seg)) ||
    SKIP_FILES.test(path.posix.basename(p));
}

// Sum additions per language from the default branch's log since `since`.
// Returns { commits, others }: my non-merge commits counted, and the commits
// skipped because someone else authored them.
function countLog(dir, since, into) {
  const raw = execFileSync('git', [
    '-C', dir, 'log', `--since=${since}`, '--no-merges', '-M',
    '--numstat', '--format=%x01%an <%ae>',
  ], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  let skipCommit = false;
  let commits = 0;
  let others = 0;
  for (const line of raw.split('\n')) {
    if (line.charCodeAt(0) === 1) {
      skipCommit = !MINE.test(line.slice(1));
      if (skipCommit) others++; else commits++;
      continue;
    }
    if (skipCommit || !line) continue;
    const [added, , file] = line.split('\t');
    if (!file || added === '-') continue; // binary
    const p = renamedPath(file);
    if (skippedPath(p)) continue;
    const lang = EXT_LANG[path.posix.extname(p).slice(1).toLowerCase()];
    if (!lang) continue;
    into[lang] = (into[lang] || 0) + Number(added);
  }
  return { commits, others };
}

// ── the card ───────────────────────────────────────────────────────────────
// Two columns of COLS characters, every glyph placed at its own x (the viewer's
// monospace font decides nothing about the layout), on the scene's night card.

const RAMP = ' .,:;+*o#';
const W = 880;                // every card on the page is the scene's width
const CW = 8;                 // character pitch
const COLS = 50;              // characters a column
const PAD_X = 18;             // the activity card's grid starts and ends here too (snake.js)
const GUTTER = W - 2 * PAD_X - 2 * COLS * CW;
const PAD_Y = 14;
const ROW_H = 20;
const FONT = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const BAR_W = 24;

// riverkeep's colours, as scripts/scene.js's C table has them. Stone is text,
// cream names and highlights, pink the one accent.
const BG = '#080f18';
const STONE = [193, 209, 217], CREAM = [233, 219, 152], PINK = [214, 154, 173], CANVAS = [184, 161, 122];
const rgb = (c, k = 1) => '#' + c.map((v) => Math.round(v * k).toString(16).padStart(2, '0')).join('');
const INK = {
  title: rgb(CREAM), name: rgb(STONE, .92), value: rgb(STONE, .72), dim: rgb(STONE, .42),
  dots: rgb(STONE, .26), bar: rgb(STONE, .5),
};
// The top three projects' bars in their buildings' colours, as the scene draws them:
// the keep's stone, the lighthouse's pink stripes, the windmill's canvas. Their names
// are cream, as on the flags the scene raises over them.
const BUILDINGS = [rgb(STONE, .78), rgb(PINK), rgb(CANVAS, .9)];

const fmt = (n) =>
  n >= 1e6 ? (n / 1e6).toFixed(1) + 'm' :
  n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);

function bar(frac, width) {
  const cells = frac * width;
  const full = Math.floor(cells);
  let s = '#'.repeat(full);
  if (full < width) {
    const part = RAMP[Math.round((cells - full) * (RAMP.length - 1))];
    s += part === ' ' ? '' : part;
  }
  return s;
}

const padL = (s, w) => s.length >= w ? s.slice(0, w) : ' '.repeat(w - s.length) + s;
const trunc = (s, w) => s.length <= w ? s : s.slice(0, w - 1) + '…';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Characters placed one by one, gathered into one <text> per colour.
function glyphs() {
  const runs = new Map();
  return {
    put(col, row, s, fill) {
      if (!runs.has(fill)) runs.set(fill, { xs: [], ys: [], s: '' });
      const r = runs.get(fill);
      [...s].forEach((ch, i) => {
        if (ch === ' ') return;
        r.xs.push(+(col.x + (col.c + i) * CW + CW / 2).toFixed(1));
        r.ys.push(PAD_Y + row * ROW_H + ROW_H / 2);
        r.s += ch;
      });
    },
    render: () => [...runs].map(([fill, r]) =>
      `<text fill="${fill}" x="${r.xs.join(' ')}" y="${r.ys.join(' ')}">${esc(r.s)}</text>`).join(''),
  };
}

// columns: [{ title, sub, items: [{ name, frac, value, pct?, ink? }], nameW, foot }]
function card(columns) {
  const g = glyphs();
  const rows = Math.max(...columns.map((c) => c.items.length)) + 4;
  columns.forEach((col, ci) => {
    const at = (c) => ({ x: PAD_X + ci * (COLS * CW + GUTTER), c });
    g.put(at(0), 0, col.title, INK.title);
    g.put(at(col.title.length), 0, col.sub, INK.dim);
    col.items.forEach((it, i) => {
      const row = i + 2, barX = col.nameW + 1, fill = bar(it.frac, BAR_W);
      g.put(at(0), row, trunc(it.name, col.nameW), it.ink ? INK.title : INK.name);
      g.put(at(barX), row, fill, it.ink || INK.bar);
      g.put(at(barX + fill.length), row, '.'.repeat(BAR_W - fill.length), INK.dots);
      g.put(at(barX + BAR_W + 2), row, padL(it.value, 7), INK.value);
      if (it.pct != null) g.put(at(barX + BAR_W + 11), row, padL(it.pct, 4), INK.dim);
    });
    g.put(at(0), rows - 1, col.foot, INK.dim);
  });
  const H = PAD_Y * 2 + rows * ROW_H;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="lines committed this year by language, and top projects by lines committed">` +
    `<style>text{font-family:${FONT};font-size:13px;text-anchor:middle;dominant-baseline:central}</style>` +
    `<rect width="${W}" height="${H}" rx="8" fill="${BG}"/>${g.render()}</svg>\n`;
}

// d: what loc-data.json holds (byLang, byRepo as line totals, totalCommits, private, year)
function draw(d) {
  const grand = Object.values(d.byLang).reduce((a, b) => a + b, 0);
  const langsSorted = Object.entries(d.byLang).sort((a, b) => b[1] - a[1]);
  const top = langsSorted.slice(0, 7);
  const restSum = langsSorted.slice(7).reduce((a, [, n]) => a + n, 0);
  if (restSum > 0) top.push(['other', restSum]);
  // the scene builds the first three of these, in this order (scene.js load())
  const projects = Object.entries(d.byRepo).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const repos = Object.keys(d.byRepo).length;
  const svg = card([
    {
      title: 'lines committed', sub: ` · ${d.year}`, nameW: 10,
      items: top.map(([l, n]) => ({ name: l, frac: n / top[0][1], value: fmt(n), pct: Math.round(100 * n / grand) + '%' })),
      foot: `total ${fmt(grand)} lines · ${d.totalCommits} commits · ${repos} repos`,
    },
    {
      title: 'top projects', sub: ` · ${d.year}`, nameW: 16,
      items: projects.map(([name, n], i) => ({ name: name.toLowerCase(), frac: n / projects[0][1], value: fmt(n), ink: BUILDINGS[i] })),
      foot: `${d.private} private · ${repos - d.private} public`,
    },
  ]);
  const dist = path.join(__dirname, '..', 'dist');
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, 'stats.svg'), svg);
  console.log(`stats.svg: ${(svg.length / 1024).toFixed(1)} KB`);
}

const DATA = path.join(__dirname, '..', 'loc-data.json');

// ── main ───────────────────────────────────────────────────────────────────

if (process.argv.includes('--draw')) {
  draw(JSON.parse(fs.readFileSync(DATA, 'utf8')));
} else (async () => {
  const tok = token();
  const repos = await listRepos(tok);
  const year = new Date().getFullYear();
  const since = `${year}-01-01T00:00:00Z`;
  console.log(`counting ${repos.length} repos, commits since ${since}…`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'loc-'));
  const byRepo = {};   // repo -> {lang: lines added this year}
  let totalCommits = 0;
  for (const r of repos) {
    // cheap pre-check: skip repos with no commits this year before cloning
    if (r.pushed_at && r.pushed_at < since) { console.log(`  ${r.name}: 0 (untouched)`); continue; }
    const dest = path.join(work, r.name);
    try {
      execFileSync('git', [
        // credential.helper= (empty): creds come from the URL, and the OS
        // credential manager must NOT store this token identity — it would
        // register x-access-token as a second github.com account and make
        // every local git operation pop an account-picker dialog.
        'clone', '--quiet', '-c', 'core.longpaths=true',
        '-c', 'credential.helper=', '--single-branch',
        `https://x-access-token:${tok}@github.com/${OWNER}/${r.name}.git`, dest,
      ], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    } catch (e) {
      console.error(`  clone failed: ${r.name} — skipped`);
      continue;
    }
    const langs = {};
    const { commits, others } = countLog(dest, since, langs);
    totalCommits += commits;
    const total = Object.values(langs).reduce((a, b) => a + b, 0);
    if (total > 0) byRepo[r.name] = langs;
    console.log(`  ${r.name}: ${fmt(total)} (${commits} commits${others ? `, ${others} by others skipped` : ''})`);
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.rmSync(work, { recursive: true, force: true });

  // merged PRs into repos I don't own
  const externalRepoPrivate = {};
  const externalPRs = await listExternalMergedPRs(tok, since);
  console.log(`found ${externalPRs.length} merged PR(s) in repos I don't own`);
  for (const { pr, owner, repo } of externalPRs) {
    const langs = byRepo[repo] || {};
    try {
      await countPRFiles(owner, repo, pr.number, tok, langs);
      if (!(repo in externalRepoPrivate)) {
        const meta = await ghJSON(`https://api.github.com/repos/${owner}/${repo}`, tok);
        externalRepoPrivate[repo] = meta.private;
      }
    } catch (e) {
      console.error(`  ${owner}/${repo}#${pr.number} failed: ${e.message}`);
      continue;
    }
    byRepo[repo] = langs;
    const total = Object.values(langs).reduce((a, b) => a + b, 0);
    console.log(`  ${owner}/${repo}#${pr.number}: ${fmt(total)} running total`);
  }

  const byLang = {};
  for (const langs of Object.values(byRepo))
    for (const [l, n] of Object.entries(langs)) byLang[l] = (byLang[l] || 0) + n;

  const privCount = repos.filter(r => r.private && byRepo[r.name]).length +
    Object.values(externalRepoPrivate).filter(Boolean).length;
  // this stays OUT of dist — dist is published, and it lists every repo by
  // name, not just the top 8 the card shows. The build scene
  // (scripts/scene.js) reads its byRepo for the top three.
  const data = { generated: new Date().toISOString(), year, totalCommits, private: privCount, byLang,
    byRepo: Object.fromEntries(Object.entries(byRepo).map(([k, v]) => [k, Object.values(v).reduce((a, b) => a + b, 0)])) };
  fs.writeFileSync(DATA, JSON.stringify(data, null, 2));
  draw(data);
  console.log(`done — ${fmt(Object.values(byLang).reduce((a, b) => a + b, 0))} lines across ${Object.keys(byRepo).length} repos`);
})().catch((e) => { console.error(e); process.exit(1); });
