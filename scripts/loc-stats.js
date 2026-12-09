// Counts lines of code COMMITTED THIS YEAR across every repo I own (private
// included), plus lines from my merged PRs into repos I DON'T own, and draws
// the two README panels — lines committed by language, and top projects —
// as ascii-bar SVGs in the jakedami.co style (monospace, lowercase, mono
// palette, light/dark variants).
//
//   node scripts/loc-stats.js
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
// way. Writes dist/*.svg plus ../loc-data.json for inspection.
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
// Returns { commits, others, recent }: my non-merge commits counted, the
// commits skipped because someone else authored them, and my RECENT_KEPT
// newest commits as { at (unix s), lang (the language most of its counted
// lines are in, null when it has none), lines }, newest first: the build
// scene (scripts/scene.js) makes a block of each.
const RECENT_KEPT = 30;
function countLog(dir, since, into) {
  const raw = execFileSync('git', [
    '-C', dir, 'log', `--since=${since}`, '--no-merges', '-M',
    '--numstat', '--format=%x01%an <%ae>%x02%at',
  ], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  let skipCommit = false;
  let commits = 0;
  let others = 0;
  const recent = [];
  let cur = null;   // the commit being read, while it is one of the kept ones
  const close = () => {
    if (!cur) return;
    const top = Object.entries(cur.langs).sort((a, b) => b[1] - a[1])[0];
    recent.push({ at: cur.at, lang: top ? top[0] : null, lines: top ? Object.values(cur.langs).reduce((a, b) => a + b, 0) : 0 });
    cur = null;
  };
  for (const line of raw.split('\n')) {
    if (line.charCodeAt(0) === 1) {
      close();
      const [who, at] = line.slice(1).split('\x02');
      skipCommit = !MINE.test(who);
      if (skipCommit) others++; else commits++;
      if (!skipCommit && recent.length < RECENT_KEPT) cur = { at: Number(at), langs: {} };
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
    if (cur) cur.langs[lang] = (cur.langs[lang] || 0) + Number(added);
  }
  close();
  return { commits, others, recent };
}

// ── rendering ──────────────────────────────────────────────────────────────

const RAMP = ' .,:;+*o#';
const COLS = 52;
const COL_W = 7.8;
const PAD = 14;
const PAD_Y = 4;   // above the title and below the footer: the README spaces the blocks
const ROW_H = 21;
const FONT = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

const THEMES = {
  dark: { bright: '#e6e6e6', mid: '#9a9a9a', dim: '#565656' },
  light: { bright: '#1c1a17', mid: '#6f6a60', dim: '#b8b3aa' },
};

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

const put = (row, x, s) => { for (let i = 0; i < s.length && x + i < COLS; i++) row[x + i] = s[i]; };
const padL = (s, w) => s.length >= w ? s.slice(0, w) : ' '.repeat(w - s.length) + s;
const trunc = (s, w) => s.length <= w ? s : s.slice(0, w - 1) + '…';

// rows: [{bright, mid, dim}] as COLS-char strings; returns one themed svg.
function panel(rows, theme) {
  const width = Math.round(COLS * COL_W + PAD * 2);
  const height = PAD_Y * 2 + rows.length * ROW_H;
  const layers = { bright: [], mid: [], dim: [] };
  rows.forEach((r, i) => {
    const y = PAD_Y + 15 + i * ROW_H;
    for (const k of Object.keys(layers)) {
      if (r[k] && r[k].trim()) layers[k].push({ y, s: r[k] });
    }
  });
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="lines of code">`;
  for (const [k, color] of Object.entries(theme)) {
    if (!layers[k].length) continue;
    out += `<text xml:space="preserve" fill="${color}" font-family="${FONT}" font-size="13"`;
    for (const { y, s } of layers[k]) {
      const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      out += `><tspan x="${PAD}" y="${y}" textLength="${(COLS * COL_W).toFixed(1)}" lengthAdjust="spacing">${esc}</tspan`;
    }
    out += `></text>`;
  }
  return out + `</svg>\n`;
}

const blank = () => ({ bright: null, mid: null, dim: null });

function titleRow(main, sub) {
  const b = new Array(COLS).fill(' '), d = new Array(COLS).fill(' ');
  put(b, 0, main);
  put(d, main.length, sub);
  return { bright: b.join(''), mid: null, dim: d.join('') };
}

function itemRow(name, nameW, frac, value, pct) {
  const b = new Array(COLS).fill(' '), m = new Array(COLS).fill(' '), d = new Array(COLS).fill(' ');
  put(b, 0, trunc(name, nameW));
  const barX = nameW + 1, barW = 24;
  const fill = bar(frac, barW);
  put(m, barX, fill);
  put(d, barX + fill.length, '.'.repeat(barW - fill.length));
  put(m, barX + barW + 2, padL(value, 7));
  if (pct != null) put(d, barX + barW + 11, padL(pct, 4));
  return { bright: b.join(''), mid: m.join(''), dim: d.join('') };
}

function footRow(text) {
  const d = new Array(COLS).fill(' ');
  put(d, 0, text);
  return { bright: null, mid: null, dim: d.join('') };
}

// ── main ───────────────────────────────────────────────────────────────────

(async () => {
  const tok = token();
  const repos = await listRepos(tok);
  const year = new Date().getFullYear();
  const since = `${year}-01-01T00:00:00Z`;
  console.log(`counting ${repos.length} repos, commits since ${since}…`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'loc-'));
  const byRepo = {};   // repo -> {lang: lines added this year}
  const recent = {};   // repo -> my newest commits there (see countLog)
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
    const { commits, others, recent: mine } = countLog(dest, since, langs);
    if (mine.length) recent[r.name] = mine;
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

  const grand = Object.values(byLang).reduce((a, b) => a + b, 0);
  const langsSorted = Object.entries(byLang).sort((a, b) => b[1] - a[1]);
  const top = langsSorted.slice(0, 7);
  const restSum = langsSorted.slice(7).reduce((a, [, n]) => a + n, 0);
  if (restSum > 0) top.push(['other', restSum]);

  const projects = Object.entries(byRepo)
    .map(([name, langs]) => [name, Object.values(langs).reduce((a, b) => a + b, 0)])
    .sort((a, b) => b[1] - a[1]).slice(0, 8);

  // language panel
  const maxLang = top[0][1];
  const langRows = [
    titleRow('lines committed', ` · ${year}, by language`),
    blank(),
    ...top.map(([l, n]) => itemRow(l, 12, n / maxLang, fmt(n), Math.round(100 * n / grand) + '%')),
    blank(),
    footRow(`total ${fmt(grand)} lines · ${totalCommits} commits · ${Object.keys(byRepo).length} repos`),
  ];

  // projects panel
  const maxProj = projects[0][1];
  const privCount = repos.filter(r => r.private && byRepo[r.name]).length +
    Object.values(externalRepoPrivate).filter(Boolean).length;
  const projRows = [
    titleRow('top projects', ` · ${year}, by lines committed`),
    blank(),
    ...projects.map(([name, n]) => itemRow(name.toLowerCase(), 16, n / maxProj, fmt(n), null)),
    blank(),
    footRow(`${privCount} private · ${Object.keys(byRepo).length - privCount} public`),
  ];

  const dist = path.join(__dirname, '..', 'dist');
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, 'loc-languages-dark.svg'), panel(langRows, THEMES.dark));
  fs.writeFileSync(path.join(dist, 'loc-languages.svg'), panel(langRows, THEMES.light));
  fs.writeFileSync(path.join(dist, 'loc-projects-dark.svg'), panel(projRows, THEMES.dark));
  fs.writeFileSync(path.join(dist, 'loc-projects.svg'), panel(projRows, THEMES.light));
  // debug data stays OUT of dist — dist is published, and this lists every
  // repo by name, not just the top 8 the panels show
  fs.writeFileSync(path.join(__dirname, '..', 'loc-data.json'),
    JSON.stringify({ generated: new Date().toISOString(), totalCommits, byLang, byRepo: Object.fromEntries(
      Object.entries(byRepo).map(([k, v]) => [k, Object.values(v).reduce((a, b) => a + b, 0)])),
      // for the build scene: which repos are private, and each repo's newest commits
      private: repos.filter(r => r.private).map(r => r.name), recent }, null, 2));
  console.log(`done — ${fmt(grand)} lines across ${Object.keys(byRepo).length} repos`);
})().catch((e) => { console.error(e); process.exit(1); });
