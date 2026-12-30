// Reads GitHub stats from Studio's own SQLite file (.data/github.db), written by
// github-sync.mjs. The schema is ghstats' (github.com/vladkens/ghstats), so an
// imported ghstats history reads the same way. Opened read-only per request.
//
// Column semantics (same as ghstats):
//  - repo_stats.stars/forks/watchers/issues/prs: running totals snapshotted per
//    day; 0 means "not recorded that day" and carries the previous value forward.
//  - repo_stats.views_*/clones_*: daily counts, summed over a range.
//  - release_stats.downloads: running total of all non-draft asset downloads,
//    snapshotted per day (with gaps); daily downloads = snapshot differences.
//  - repo_referrers / repo_popular_paths: GitHub's rolling 14-day totals;
//    count_delta is the per-day increase, summed over a range.

import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';

export class SourceError extends Error {
  constructor(message, { kind = 'source', hint = '' } = {}) {
    super(message);
    this.kind = kind;
    this.hint = hint;
  }
}

export const HISTORY_RANGES = [
  { key: '7d', label: '7d', days: 7 },
  { key: '28d', label: '28d', days: 28 },
  { key: '90d', label: '90d', days: 90 },
  { key: '1y', label: '1y', days: 365 },
];

const DAY = 86_400_000;

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// UTC days, matching ghstats' 'YYYY-MM-DDT00:00:00Z' dates. Ends today.
// `yesterday` is the one whole day before today (Story's daily check); it isn't
// offered as a range anywhere else.
export function historyRange(rangeKey = '28d', now = Date.now()) {
  const option = rangeKey === 'yesterday' ? { key: 'yesterday', days: 1 } : HISTORY_RANGES.find((r) => r.key === rangeKey) || HISTORY_RANGES[1];
  if (option.key === 'yesterday') now -= DAY;
  const end = isoDay(now);
  const start = isoDay(now - (option.days - 1) * DAY);
  const days = Array.from({ length: option.days }, (_, i) => isoDay(Date.parse(`${start}T00:00:00Z`) + i * DAY));
  return { key: option.key, days: option.days, start, end, dates: days };
}

// Release assets carry no platform metadata; guess from the file name (ported
// from ghstats' platform_for_asset — macOS first because "darwin" contains "win").
export function platformForAsset(name) {
  const n = String(name).toLowerCase();
  const has = (needles) => needles.some((x) => n.includes(x));
  if (n.endsWith('.sig')) return 'other';
  if (has(['darwin', 'macos', 'osx', 'apple', '-mac', '_mac', 'mac-', 'mac_', '.dmg', '.pkg', 'app.tar.gz', '.app.zip'])) return 'macos';
  if (has(['windows', 'win32', 'win64', '-win', '_win', 'win-', 'win_', '.exe', '.msi'])) return 'windows';
  if (has(['linux', 'appimage', '.deb', '.rpm', '.snap', '.flatpak'])) return 'linux';
  return 'other';
}

function open(path) {
  if (!path || !existsSync(path)) {
    throw new SourceError('No GitHub data yet.', { kind: 'needs-github', hint: 'Add a GitHub token in Settings → GitHub.' });
  }
  // timeout: wait out the ghstats writer's short transactions instead of failing with SQLITE_BUSY.
  return new DatabaseSync(path, { readOnly: true, timeout: 3000 });
}

function withDb(path, fn) {
  const db = open(path);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

const day = (date) => String(date).slice(0, 10);

// Per repo: totals carried forward to each day of the range, plus the value before it.
function carry(rows, field, range) {
  let value = 0;
  let before = null;
  let firstInRange = null;
  const byDay = new Map();
  for (const row of rows) {
    if (row[field] > 0) value = row[field];
    const d = day(row.date);
    if (d < range.start) before = value;
    else {
      byDay.set(d, value);
      if (firstInRange === null && value > 0) firstInRange = value;
    }
  }
  // Without a snapshot before the range, gains count from the first one inside it,
  // so a brand-new history doesn't report every existing star as gained.
  // Days known only from GitHub's traffic history have 0 here, which isn't a count either.
  const baseline = before || (firstInRange ?? value);
  // Days before that first one carry its number, so counting it for the first time isn't a jump.
  let last = before || (firstInRange ?? 0);
  const series = range.dates.map((d) => {
    if (byDay.has(d)) last = Math.max(last, byDay.get(d));
    return last;
  });
  return { before: baseline, now: value, series };
}

// Downloads per day from cumulative snapshots. The first snapshot ever has no
// baseline, so its total is not attributed to any day.
function downloadDeltas(snapshots, range) {
  const perDay = new Map();
  let prev = null;
  for (const s of snapshots) {
    if (prev !== null && s.downloads >= prev) perDay.set(day(s.date), (perDay.get(day(s.date)) || 0) + (s.downloads - prev));
    prev = s.downloads;
  }
  return range.dates.map((d) => perDay.get(d) ?? null);
}

// Pull requests, newest first. A database from before they were synced has none.
function loadPulls(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'pulls'").get()) return [];
  return db.prepare(`SELECT p.repo_id, r.name AS repo, p.number, p.title, p.author, p.state, p.created_at, p.merged_at
    FROM pulls p JOIN repos r ON r.id = p.repo_id WHERE r.hidden = 0 ORDER BY p.created_at DESC`).all();
}
// The open ones first, so none that waits is left out.
const latestPulls = (pulls, names) => pulls.filter((p) => !names || names.has(p.repo)).sort((a, b) => (b.state === 'open') - (a.state === 'open')).slice(0, 30)
  .map((p) => ({ repo: p.repo, number: p.number, title: p.title, author: p.author, state: p.state, created: p.created_at }));

// Issues, open ones first, then newest. A database from before they were synced has none.
function loadIssues(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'issues'").get()) return [];
  return db.prepare(`SELECT i.*, r.name AS repo FROM issues i JOIN repos r ON r.id = i.repo_id
    WHERE r.hidden = 0 ORDER BY i.state = 'open' DESC, i.created_at DESC`).all();
}
const listIssues = (issues, names) => issues.filter((x) => !names || names.has(x.repo)).slice(0, 30)
  .map((x) => ({ repo: x.repo, number: x.number, title: x.title, author: x.author, state: x.state, reason: x.reason, labels: JSON.parse(x.labels), comments: x.comments, created: x.created_at }));

// Days Kauzl didn't know yet are unknown, not zero. `from`: the first day it did ('' = never).
export const knownFrom = (dates, values, from) => values.map((v, i) => (from && dates[i] >= from ? v : null));
const earliest = (days) => days.filter(Boolean).sort()[0] || '';

function loadAll(db, range, repoFilter = null, includeHistory = false, allPulls = loadPulls(db), allIssues = loadIssues(db)) {
  const meta = readMeta(db);
  const known = db.prepare('PRAGMA table_info(repos)').all().some((c) => c.name === 'private');
  const repos = db
    .prepare(`SELECT id, name, description, archived, fork, ${known ? 'private' : 'NULL AS private'} FROM repos WHERE hidden = 0 ORDER BY name`)
    .all()
    .filter((r) => !repoFilter || (typeof repoFilter === 'string' ? r.name === repoFilter : repoFilter.has(r.name)));
  const ids = new Set(repos.map((r) => r.id));
  const stats = new Map();
  for (const row of db.prepare('SELECT * FROM repo_stats ORDER BY date').all()) {
    if (!ids.has(row.repo_id)) continue;
    if (!stats.has(row.repo_id)) stats.set(row.repo_id, []);
    stats.get(row.repo_id).push(row);
  }
  const releases = new Map();
  for (const row of db.prepare('SELECT repo_id, date, downloads FROM release_stats ORDER BY date').all()) {
    if (!ids.has(row.repo_id)) continue;
    if (!releases.has(row.repo_id)) releases.set(row.repo_id, []);
    releases.get(row.repo_id).push(row);
  }
  const totalDownloads = new Map(
    db
      .prepare(`SELECT a.repo_id, SUM(a.download_count) AS n FROM release_assets a
        JOIN releases r ON r.repo_id = a.repo_id AND r.id = a.release_id
        WHERE r.draft = 0 AND a.name NOT LIKE '%.sig' GROUP BY a.repo_id`)
      .all()
      .map((r) => [r.repo_id, r.n]),
  );

  return repos.map((repo) => {
    const rows = stats.get(repo.id) || [];
    const inRange = rows.filter((r) => day(r.date) >= range.start && day(r.date) <= range.end);
    const daily = (field) => range.dates.map((d) => inRange.find((r) => day(r.date) === d)?.[field] || 0);
    const stars = carry(rows, 'stars', range);
    const forks = carry(rows, 'forks', range);
    const own = allPulls.filter((p) => p.repo_id === repo.id);
    const ownIssues = allIssues.filter((x) => x.repo_id === repo.id);
    const within = (at) => Boolean(at) && day(at) >= range.start && day(at) <= range.end;
    const downloadHistory = downloadDeltas(releases.get(repo.id) || [], range);
    const downloads = downloadHistory.map((value) => value ?? 0);
    const series = {
      views: daily('views_count'),
      uniques: daily('views_uniques'),
      clones: daily('clones_count'),
      cloners: daily('clones_uniques'),
      downloads,
      stars: stars.series,
      pulls: range.dates.map((d) => own.filter((p) => day(p.created_at) === d).length),
      issues: range.dates.map((d) => ownIssues.filter((x) => day(x.created_at) === d).length),
    };
    const sum = (list) => list.reduce((a, b) => a + b, 0);
    return {
      name: repo.name,
      description: repo.description || '',
      fork: Boolean(repo.fork),
      // Unknown ('') until the first sync that asks GitHub.
      visibility: repo.private === null ? '' : repo.private ? 'private' : 'public',
      archived: Boolean(repo.archived),
      stars: stars.now,
      starsGained: Math.max(0, stars.now - stars.before),
      forks: forks.now,
      views: sum(series.views),
      uniques: sum(series.uniques),
      clones: sum(series.clones),
      pulls: sum(series.pulls),
      pullsMerged: own.filter((p) => within(p.merged_at)).length,
      pullsOpen: own.filter((p) => p.state === 'open').length,
      issues: sum(series.issues),
      issuesClosed: ownIssues.filter((x) => within(x.closed_at)).length,
      issuesOpen: ownIssues.filter((x) => x.state === 'open').length,
      // '' until the first sync that asks for issues.
      issuesRead: { '': '', blocked: 'blocked' }[meta[`issues:${repo.id}`] || ''] ?? 'yes',
      downloads: sum(downloads),
      ...(includeHistory ? { downloadHistory, firstStarSnapshot: rows.find((row) => row.stars > 0)?.date.slice(0, 10) || null } : {}),
      downloadsTotal: totalDownloads.get(repo.id) || 0,
      lastSeen: rows.length ? day(rows.at(-1).date) : '',
      // The first day each number is known for: GitHub hands over two weeks of traffic, and for stars
      // and downloads only today's total, so a day's downloads need the day before.
      since: { traffic: rows.length ? day(rows[0].date) : '', stars: day(rows.find((row) => row.stars > 0)?.date || ''), downloads: day((releases.get(repo.id) || [])[1]?.date || '') },
      series,
    };
  });
}

// `names` (a Set) limits the overview to those repos, e.g. the ones a site links to.
export function githubOverview(path, rangeKey, names = null) {
  const range = historyRange(rangeKey);
  return withDb(path, (db) => {
    const pulls = loadPulls(db);
    const issues = loadIssues(db);
    const repos = loadAll(db, range, names, false, pulls, issues);
    const totals = { views: 0, uniques: 0, clones: 0, downloads: 0, downloadsTotal: 0, stars: 0, starsGained: 0, forks: 0, pulls: 0, pullsMerged: 0, pullsOpen: 0, issues: 0, issuesClosed: 0, issuesOpen: 0 };
    const series = { views: range.dates.map(() => 0), clones: range.dates.map(() => 0), downloads: range.dates.map(() => 0), stars: range.dates.map(() => 0), pulls: range.dates.map(() => 0), issues: range.dates.map(() => 0) };
    for (const r of repos) {
      for (const key of Object.keys(totals)) totals[key] += r[key];
      for (const key of Object.keys(series)) r.series[key].forEach((v, i) => (series[key][i] += v));
    }
    const since = Object.fromEntries(['traffic', 'stars', 'downloads'].map((key) => [key, earliest(repos.map((r) => r.since[key]))]));
    for (const [key, from] of Object.entries({ views: since.traffic, clones: since.traffic, downloads: since.downloads, stars: since.stars })) series[key] = knownFrom(range.dates, series[key], from);
    const lastSync = db.prepare('SELECT MAX(date) AS d FROM repo_stats').get().d;
    const meta = readMeta(db);
    const coverage = meta.history_from || (meta.first_sync ? new Date(Date.parse(`${meta.first_sync}T00:00:00Z`) - 13 * DAY).toISOString().slice(0, 10) : '');
    return {
      range,
      totals,
      series,
      pulls: latestPulls(pulls, names),
      issues: listIssues(issues, names),
      issuesBlocked: repos.filter((r) => r.issuesRead === 'blocked' && !r.archived).map((r) => r.name),
      lastSync: lastSync ? day(lastSync) : '',
      historyStart: coverage || range.start,
      since,
      repos: repos.map(({ series: s, ...rest }) => ({ ...rest, spark: s.views })),
    };
  });
}

export function githubRepo(path, name, rangeKey) {
  const range = historyRange(rangeKey);
  return withDb(path, (db) => {
    const pulls = loadPulls(db);
    const issues = loadIssues(db);
    const [repo] = loadAll(db, range, name, false, pulls, issues);
    if (!repo) throw new SourceError(`ghstats has no visible repo named ${name}.`, { kind: 'notfound' });
    const { traffic, stars, downloads } = repo.since;
    for (const [key, from] of Object.entries({ views: traffic, uniques: traffic, clones: traffic, cloners: traffic, downloads, stars })) repo.series[key] = knownFrom(range.dates, repo.series[key], from);
    const popular = (table, col, extra = '') =>
      db
        .prepare(`SELECT ${col} AS name${extra}, SUM(t.count_delta) AS count, SUM(t.uniques_delta) AS uniques
          FROM ${table} t JOIN repos r ON r.id = t.repo_id
          WHERE r.name = ? AND t.date >= ? GROUP BY ${col} HAVING count > 0 ORDER BY count DESC LIMIT 15`)
        .all(name, range.start);
    const assets = db
      .prepare(`SELECT rl.tag_name AS tag, rl.name AS release, rl.published_at AS published, rl.prerelease,
          a.name AS asset, a.download_count AS downloads
        FROM releases rl JOIN repos r ON r.id = rl.repo_id
        LEFT JOIN release_assets a ON a.repo_id = rl.repo_id AND a.release_id = rl.id
        WHERE r.name = ? AND rl.draft = 0
        ORDER BY COALESCE(rl.published_at, '') DESC, a.id`)
      .all(name);

    const releases = [];
    const platforms = { macos: 0, windows: 0, linux: 0, other: 0 };
    for (const a of assets) {
      let rel = releases.at(-1);
      if (!rel || rel.tag !== a.tag) releases.push((rel = { tag: a.tag, name: a.release || a.tag, published: a.published || '', prerelease: Boolean(a.prerelease), downloads: 0, assets: [] }));
      if (!a.asset || a.asset.endsWith('.sig')) continue;
      rel.assets.push({ name: a.asset, downloads: a.downloads, platform: platformForAsset(a.asset) });
      rel.downloads += a.downloads;
      platforms[platformForAsset(a.asset)] += a.downloads;
    }

    return {
      range,
      repo,
      pulls: latestPulls(pulls, new Set([name])),
      issues: listIssues(issues, new Set([name])),
      referrers: popular('repo_referrers', 't.referrer'),
      paths: popular('repo_popular_paths', 't.path', ', MAX(t.title) AS title'),
      releases,
      platforms,
    };
  });
}

function readMeta(db) {
  const has = db.prepare("SELECT name FROM sqlite_master WHERE name = 'sync_meta'").get();
  return has ? Object.fromEntries(db.prepare('SELECT key, value FROM sync_meta').all().map((r) => [r.key, r.value])) : {};
}

export function githubStatus(path) {
  try {
    return withDb(path, (db) => {
      const meta = readMeta(db);
      return { ok: true, repos: db.prepare('SELECT COUNT(*) AS n FROM repos WHERE hidden = 0').get().n, lastSync: meta.last_sync || '', login: meta.login || '' };
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Every synced repo with its stars, best known first. One query, so a list of them is quick.
export function githubRepoList(path) {
  return withDb(path, (db) => db.prepare(`SELECT r.name, r.description AS about, r.private,
      (SELECT s.stars FROM repo_stats s WHERE s.repo_id = r.id ORDER BY s.date DESC LIMIT 1) AS stars
    FROM repos r WHERE r.hidden = 0 ORDER BY r.archived, r.fork, stars DESC, r.name COLLATE NOCASE`).all()
    .map((r) => ({ name: r.name, about: r.about || '', private: Boolean(r.private), stars: r.stars || 0 })));
}

// Daily series for a set of repos over any { start, end, dates } range, e.g. a
// doubled range for previous-period deltas. Used by the product page.
export function githubRepoSeries(path, names, range, { includeHistory = false } = {}) {
  return withDb(path, (db) => loadAll(db, range, names && new Set(names), includeHistory));
}

// Pull requests raised between two days, newest first.
export function githubPulls(path, from, to) {
  return withDb(path, (db) => loadPulls(db)
    .filter((p) => day(p.created_at) >= from && day(p.created_at) <= to)
    .map((p) => ({ repo: p.repo, number: p.number, title: p.title, author: p.author || '', state: p.merged_at ? 'merged' : p.state, date: day(p.created_at) })));
}

// Issues raised between two days, with who raised them.
export function githubIssues(path, from, to) {
  return withDb(path, (db) => loadIssues(db)
    .filter((x) => day(x.created_at) >= from && day(x.created_at) <= to)
    .map((x) => ({ repo: x.repo, number: x.number, title: x.title, author: x.author, state: x.state, comments: x.comments, date: day(x.created_at) })));
}

// Open issues with who spoke last on each: { login, issues: [{ repo, number, title, author, comments, by, at, text }] }.
// `by` is '' when that isn't known: a comment nobody has read yet, or a database from before they were.
// What was downloaded of each release, all time: the newest releases first.
export function githubReleaseDownloads(path, names) {
  const wanted = new Set(names);
  return withDb(path, (db) => db.prepare(`SELECT r.name AS repo, l.tag_name AS tag, SUM(a.download_count) AS n FROM releases l
    JOIN repos r ON r.id = l.repo_id JOIN release_assets a ON a.repo_id = l.repo_id AND a.release_id = l.id
    WHERE l.draft = 0 GROUP BY l.repo_id, l.id HAVING n > 0 ORDER BY l.published_at DESC`).all().filter((x) => wanted.has(x.repo)));
}
export function githubLastWords(path) {
  return withDb(path, (db) => ({
    login: readMeta(db).login || '',
    issues: loadIssues(db).filter((x) => x.state === 'open').map((x) => ({
      repo: x.repo, number: x.number, title: x.title, author: x.author, comments: x.comments,
      ...(x.comments > 0 ? (x.last_by ? { by: x.last_by, at: x.last_at || '', text: x.last_text || '' } : { by: '', at: '', text: '' }) : { by: x.author, at: x.created_at, text: '' }),
    })),
  }));
}

// Stars on each of `dates`, and who gave the latest: { repos: [{ name, stars, days }], people: [{ repo, login, at }] }.
// A day is today's stars minus the people who starred after it; null when that isn't known. Where GitHub
// hasn't said who starred a repo, the days come from the count kept at each sync. `names` null: every repo.
export function githubStarDays(path, names, dates) {
  return withDb(path, (db) => {
    const wanted = names && new Set(names);
    const repos = db.prepare('SELECT id, name FROM repos WHERE hidden = 0 ORDER BY name').all().filter((r) => !wanted || wanted.has(r.name));
    const read = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'stargazers'").get());
    const starred = read ? db.prepare('SELECT login, at FROM stargazers WHERE repo_id = ? ORDER BY at DESC, login') : null;
    const counts = db.prepare('SELECT date, stars FROM repo_stats WHERE repo_id = ? ORDER BY date');
    const meta = readMeta(db);
    const people = [];
    const out = repos.map((r) => {
      const snapshots = counts.all(r.id);
      const stars = snapshots.at(-1)?.stars || 0;
      const who = starred ? starred.all(r.id) : [];
      people.push(...who.map((p) => ({ repo: r.name, login: p.login, at: p.at })));
      const readAt = meta[`stars:${r.id}`];
      if (who.length || readAt === '0') {
        // The people were read at `total` stars; a newer count whose people couldn't be read is only today's.
        const total = Number(readAt ?? stars);
        const latest = day(snapshots.at(-1)?.date || '');
        const from = day(meta[`starsfrom:${r.id}`] || '');
        return { name: r.name, stars, days: dates.map((d) => {
          if (d < from) return null;
          return latest && d >= latest ? stars : Math.max(0, total - who.filter((p) => day(p.at) > d).length);
        }) };
      }
      // Days known only from GitHub's traffic history have 0 here, which isn't a count.
      const known = snapshots.filter((s) => s.stars > 0);
      return { name: r.name, stars, days: dates.map((d) => known.findLast((s) => day(s.date) <= d)?.stars ?? null) };
    });
    people.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    return { repos: out, people: people.slice(0, 60).map((p) => ({ ...p, at: day(p.at) })) };
  });
}
