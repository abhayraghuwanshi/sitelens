// Studio's own GitHub sync: a personal access token, the GitHub REST API, and
// a SQLite file under .data/. The schema matches ghstats' (github.com/vladkens/ghstats)
// so github.mjs reads either, and a ghstats database can be imported once to
// keep history older than GitHub's 14-day traffic window.

import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { SourceError } from './github.mjs';

const API = 'https://api.github.com';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS repos (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT NULL,
  archived BOOLEAN DEFAULT FALSE, stars_synced BOOLEAN DEFAULT FALSE,
  fork BOOLEAN DEFAULT FALSE, hidden BOOLEAN DEFAULT FALSE, private BOOLEAN DEFAULT NULL
);
CREATE TABLE IF NOT EXISTS repo_stats (
  repo_id INTEGER NOT NULL, date TEXT NOT NULL,
  stars INTEGER NOT NULL DEFAULT 0, forks INTEGER NOT NULL DEFAULT 0,
  watchers INTEGER NOT NULL DEFAULT 0, issues INTEGER NOT NULL DEFAULT 0,
  clones_count INTEGER NOT NULL DEFAULT 0, clones_uniques INTEGER NOT NULL DEFAULT 0,
  views_count INTEGER NOT NULL DEFAULT 0, views_uniques INTEGER NOT NULL DEFAULT 0,
  prs INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (repo_id, date)
);
CREATE TABLE IF NOT EXISTS repo_referrers (
  repo_id INTEGER NOT NULL, date TEXT NOT NULL, referrer TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0, uniques INTEGER NOT NULL DEFAULT 0,
  count_delta INTEGER NOT NULL DEFAULT 0, uniques_delta INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (repo_id, date, referrer)
);
CREATE TABLE IF NOT EXISTS repo_popular_paths (
  repo_id INTEGER NOT NULL, date TEXT NOT NULL, path TEXT NOT NULL, title TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0, uniques INTEGER NOT NULL DEFAULT 0,
  count_delta INTEGER NOT NULL DEFAULT 0, uniques_delta INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (repo_id, date, path)
);
CREATE TABLE IF NOT EXISTS releases (
  repo_id INTEGER NOT NULL, id INTEGER NOT NULL, tag_name TEXT NOT NULL, name TEXT DEFAULT NULL,
  published_at TEXT DEFAULT NULL, prerelease BOOLEAN NOT NULL DEFAULT FALSE, draft BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (repo_id, id)
);
CREATE TABLE IF NOT EXISTS release_assets (
  repo_id INTEGER NOT NULL, release_id INTEGER NOT NULL, id INTEGER NOT NULL,
  name TEXT NOT NULL, download_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (repo_id, id)
);
CREATE TABLE IF NOT EXISTS release_stats (
  repo_id INTEGER NOT NULL, date TEXT NOT NULL, downloads INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (repo_id, date)
);
CREATE TABLE IF NOT EXISTS pulls (
  repo_id INTEGER NOT NULL, number INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, closed_at TEXT, merged_at TEXT,
  PRIMARY KEY (repo_id, number)
);
CREATE TABLE IF NOT EXISTS issues (
  repo_id INTEGER NOT NULL, number INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', labels TEXT NOT NULL DEFAULT '[]', comments INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, closed_at TEXT,
  last_by TEXT DEFAULT NULL, last_at TEXT DEFAULT NULL, last_text TEXT DEFAULT NULL,
  PRIMARY KEY (repo_id, number)
);
CREATE TABLE IF NOT EXISTS stargazers (
  repo_id INTEGER NOT NULL, login TEXT NOT NULL, at TEXT NOT NULL,
  PRIMARY KEY (repo_id, login)
);
CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY, value TEXT);
`;

const TABLES = ['repos', 'repo_stats', 'repo_referrers', 'repo_popular_paths', 'releases', 'release_assets', 'release_stats'];

export function openWritable(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  // Databases from before Home listed open-source repos: unknown until the next sync.
  if (!db.prepare('PRAGMA table_info(repos)').all().some((c) => c.name === 'private')) db.exec('ALTER TABLE repos ADD COLUMN private BOOLEAN DEFAULT NULL');
  // And from before Home said who is waiting for an answer: who spoke last isn't known until it's read.
  const issueColumns = new Set(db.prepare('PRAGMA table_info(issues)').all().map((c) => c.name));
  for (const name of ['last_by', 'last_at', 'last_text']) if (!issueColumns.has(name)) db.exec(`ALTER TABLE issues ADD COLUMN ${name} TEXT DEFAULT NULL`);
  return db;
}

const labelNames = (labels) => (labels || []).map((l) => (typeof l === 'string' ? l : l.name)).filter(Boolean);

// GitHub text for the app's own Markdown view: no HTML comments, and images as links,
// so opening an issue a stranger wrote loads nothing from their server.
export function readable(body) {
  return String(body || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi, '[Image]($1)')
    .replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, alt, url) => `[${alt && !/^image$/i.test(alt) ? `Image: ${alt}` : 'Image'}](${url})`)
    .replace(/<\/?(?:details|summary|br|p|div|sub|sup|kbd)\b[^>]*>/gi, ' ')
    .trim();
}

// The start of a comment as plain words: what it quotes from others, code marks and addresses left out.
const SAID = 300;
export function saidText(body) {
  const words = readable(String(body || '').split('\n').filter((line) => !/^\s*(>|On .+ wrote:\s*$)/.test(line)).join('\n'))
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<?https?:\/\/[^\s>]+>?/g, 'link')
    .replace(/[`*#]+|(?<!\w)_+|_+(?!\w)/g, '')
    .replace(/\s+/g, ' ').trim();
  return words.length > SAID ? `${words.slice(0, SAID).replace(/\s+\S*$/, '')}…` : words;
}

const todayKey = (now = Date.now()) => `${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`;
const dayKey = (timestamp) => `${String(timestamp).slice(0, 10)}T00:00:00Z`;

// GitHub's popular referrers/paths are rolling 14-day totals; ghstats stores
// each day's snapshot and the per-day increase (never negative).
export function recomputeDeltas(db) {
  for (const [table, col] of [['repo_referrers', 'referrer'], ['repo_popular_paths', 'path']]) {
    db.exec(`
      WITH cte AS (
        SELECT repo_id, date, ${col}, uniques, count,
          LAG(uniques) OVER (PARTITION BY repo_id, ${col} ORDER BY date) AS prev_uniques,
          LAG(count) OVER (PARTITION BY repo_id, ${col} ORDER BY date) AS prev_count
        FROM ${table}
      )
      UPDATE ${table} AS t SET
        uniques_delta = MAX(0, cte.uniques - COALESCE(cte.prev_uniques, 0)),
        count_delta = MAX(0, cte.count - COALESCE(cte.prev_count, 0))
      FROM cte
      WHERE t.repo_id = cte.repo_id AND t.date = cte.date AND t.${col} = cte.${col};`);
  }
}

export function createGitHubSync({ dbPath, getToken, fetchImpl = fetch, log = console }) {
  let running = null;
  const state = { lastRun: 0, lastError: '', again: false, repos: 0, rateRemaining: null, login: '', scopes: '' };

  async function gh(path, token, { optional = false, accept = 'application/vnd.github+json' } = {}) {
    const res = await fetchImpl(`${API}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'kauzl',
      },
      signal: AbortSignal.timeout(30_000),
    });
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining !== null) state.rateRemaining = Number(remaining);
    if (res.headers.get('x-oauth-scopes') !== null) state.scopes = res.headers.get('x-oauth-scopes');
    // Traffic endpoints need push access; repos the token can read but not push are skipped.
    if (optional && (res.status === 403 || res.status === 404)) return null;
    if (res.status === 401) throw new SourceError('GitHub rejected the token (401). Create a new one and save it in Settings.', { kind: 'auth' });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new SourceError(`GitHub ${path}: ${body.message || `HTTP ${res.status}`}`, { kind: 'source' });
    }
    return { data: await res.json(), next: /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') || '')?.[1]?.replace(API, '') };
  }

  async function paginate(path, token) {
    const out = [];
    let next = `${path}${path.includes('?') ? '&' : '?'}per_page=100`;
    for (let page = 0; next && page < 30; page += 1) {
      const res = await gh(next, token);
      out.push(...res.data);
      next = res.next;
    }
    return out;
  }

  // Pull requests changed since the last sync, newest change first (all of them the first time).
  async function changedPulls(db, repo, token) {
    const since = db.prepare('SELECT MAX(updated_at) AS at FROM pulls WHERE repo_id = ?').get(repo.id).at || '';
    const out = [];
    let next = `/repos/${repo.full_name}/pulls?state=all&sort=updated&direction=desc&per_page=100`;
    for (let page = 0; next && page < 30; page += 1) {
      const res = await gh(next, token, { optional: true });
      if (!res) break;
      out.push(...res.data);
      next = res.data.at(-1)?.updated_at >= since ? res.next : null;
    }
    return out;
  }

  // Issues changed since the last sync, oldest change first. GitHub lists pull requests here
  // too; they have their own table. `sync_meta` keeps how far each repo got, or 'blocked'
  // when the token isn't allowed to read its issues.
  async function changedIssues(db, repo, token) {
    if (repo.has_issues === false) return { rows: [], at: '' };
    const seen = db.prepare('SELECT value FROM sync_meta WHERE key = ?').get(`issues:${repo.id}`)?.value || '';
    const since = /^\d/.test(seen) ? `&since=${encodeURIComponent(seen)}` : '';
    const rows = [];
    let next = `/repos/${repo.full_name}/issues?state=all&sort=updated&direction=asc&per_page=100${since}`;
    for (let page = 0; next && page < 30; page += 1) {
      const res = await gh(next, token, { optional: true });
      if (!res) return { rows: [], at: 'blocked' };
      rows.push(...res.data);
      next = res.next;
    }
    return { rows: rows.filter((r) => !r.pull_request), at: rows.at(-1)?.updated_at || (since ? seen : 'none') };
  }

  // Who spoke last on each open issue, in one request for the whole repo, and only when one of them
  // has changed since it was read (last_by is NULL until then). GitHub sends the newest 100 comments,
  // pull requests' too; an issue whose last one is older stays unknown ('') and isn't asked about again.
  async function readLastComments(db, repo, token) {
    const open = db.prepare("SELECT number FROM issues WHERE repo_id = ? AND state = 'open' AND comments > 0 AND last_by IS NULL").all(repo.id);
    if (!open.length) return;
    const res = await gh(`/repos/${repo.full_name}/issues/comments?sort=created&direction=desc&per_page=100`, token, { optional: true });
    if (!res) return;
    const last = new Map();
    for (const c of res.data) {
      const number = Number(/\/(\d+)$/.exec(c.issue_url || '')?.[1]);
      if (!last.has(number)) last.set(number, c);
    }
    const stmt = db.prepare('UPDATE issues SET last_by = ?, last_at = ?, last_text = ? WHERE repo_id = ? AND number = ?');
    for (const { number } of open) {
      const c = last.get(number);
      stmt.run(c?.user?.login || '', c?.created_at || '', saidText(c?.body), repo.id, number);
    }
  }

  // Who starred a repo and when, read again only when its number of stars has changed. `sync_meta`
  // keeps the number they were read at (stars:<id>) and, when there are too many to read them all,
  // since when nobody is missing (starsfrom:<id>; not there = everyone is known).
  async function readStars(db, repo, token) {
    const count = repo.stargazers_count;
    const meta = (key) => db.prepare('SELECT value FROM sync_meta WHERE key = ?').get(`${key}:${repo.id}`)?.value;
    if (!Number.isInteger(count) || meta('stars') === String(count)) return;
    // GitHub lists the oldest first, so the newest are on the last pages.
    const last = Math.ceil(count / 100);
    const first = Math.max(1, last - 2);
    const pages = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => gh(`/repos/${repo.full_name}/stargazers?per_page=100&page=${first + i}`, token, { optional: true, accept: 'application/vnd.github.star+json' })));
    if (pages.some((p) => !Array.isArray(p?.data))) return;
    const people = pages.flatMap((p) => p.data).filter((s) => s?.starred_at && s.user?.login);
    if (count && !people.length) return;
    const oldest = people.map((s) => s.starred_at).sort()[0];
    let from = '';
    if (first > 1) {
      // Read up to where the last read ended: what was complete still is. Otherwise some in between are missing.
      const newest = db.prepare('SELECT MAX(at) AS at FROM stargazers WHERE repo_id = ?').get(repo.id).at;
      const before = meta('starsfrom') || '';
      from = newest && oldest <= newest ? (before < oldest ? before : oldest) : oldest;
    }
    db.exec('BEGIN');
    try {
      // Someone who took their star back is no longer in the list.
      db.prepare('DELETE FROM stargazers WHERE repo_id = ? AND at > ?').run(repo.id, first > 1 ? oldest : '');
      const add = db.prepare('INSERT INTO stargazers (repo_id, login, at) VALUES (?, ?, ?) ON CONFLICT(repo_id, login) DO UPDATE SET at = excluded.at');
      for (const s of people) add.run(repo.id, s.user.login, s.starred_at);
      const keep = db.prepare('INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      keep.run(`stars:${repo.id}`, String(count));
      if (from) keep.run(`starsfrom:${repo.id}`, from);
      else db.prepare('DELETE FROM sync_meta WHERE key = ?').run(`starsfrom:${repo.id}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // One issue or pull request with its text and comments, read from GitHub when it's opened.
  async function item(repo, number) {
    const token = await getToken();
    if (!token) throw new SourceError('Connect GitHub in Account to read this.', { kind: 'needs-github' });
    const path = `/repos/${repo}/issues/${number}`;
    const [found, said] = await Promise.all([
      gh(path, token, { optional: true }),
      gh(`${path}/comments?per_page=100`, token, { optional: true }),
    ]);
    if (!found) throw new SourceError('GitHub won’t show this one. It may be deleted, or your GitHub token may not include issues for this repo.', { kind: 'notfound' });
    const it = found.data;
    const pull = it.pull_request ? (await gh(`/repos/${repo}/pulls/${number}`, token, { optional: true }))?.data || null : null;
    const comments = (said?.data || []).map((c) => ({ id: c.id, by: c.user?.login || '', at: c.created_at, text: readable(c.body) }));
    return {
      repo, number: it.number, type: it.pull_request ? 'pull' : 'issue', title: it.title || '', by: it.user?.login || '',
      state: it.pull_request?.merged_at ? 'merged' : it.state, reason: it.state_reason || '',
      labels: labelNames(it.labels), created: it.created_at, closed: it.pull_request?.merged_at || it.closed_at || '',
      text: readable(it.body), comments, moreComments: Math.max(0, (it.comments || 0) - comments.length),
      ...(pull ? { files: pull.changed_files, added: pull.additions, removed: pull.deletions, branch: pull.head?.ref || '' } : {}),
      url: `https://github.com/${repo}/${it.pull_request ? 'pull' : 'issues'}/${it.number}`,
    };
  }

  async function syncRepo(db, repo, token, date) {
    const name = repo.full_name;
    const [views, clones, refs, paths, releases, pulls, issues] = await Promise.all([
      gh(`/repos/${name}/traffic/views`, token, { optional: true }),
      gh(`/repos/${name}/traffic/clones`, token, { optional: true }),
      gh(`/repos/${name}/traffic/popular/referrers`, token, { optional: true }),
      gh(`/repos/${name}/traffic/popular/paths`, token, { optional: true }),
      paginate(`/repos/${name}/releases`, token).catch(() => []),
      changedPulls(db, repo, token).catch(() => []),
      changedIssues(db, repo, token).catch(() => ({ rows: [], at: '' })), // tried again next time
    ]);

    // Running totals for today; traffic rows are daily counts keyed by GitHub's own dates.
    db.prepare(`INSERT INTO repo_stats (repo_id, date, stars, forks, watchers, issues) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(repo_id, date) DO UPDATE SET stars = excluded.stars, forks = excluded.forks,
        watchers = excluded.watchers, issues = excluded.issues`)
      .run(repo.id, date, repo.stargazers_count, repo.forks_count, repo.subscribers_count ?? repo.watchers_count ?? 0, repo.open_issues_count);
    const traffic = (rows, countCol, uniqCol) => {
      const stmt = db.prepare(`INSERT INTO repo_stats (repo_id, date, ${countCol}, ${uniqCol}) VALUES (?, ?, ?, ?)
        ON CONFLICT(repo_id, date) DO UPDATE SET ${countCol} = MAX(${countCol}, excluded.${countCol}), ${uniqCol} = MAX(${uniqCol}, excluded.${uniqCol})`);
      for (const r of rows || []) stmt.run(repo.id, dayKey(r.timestamp), r.count, r.uniques);
    };
    traffic(views?.data.views, 'views_count', 'views_uniques');
    traffic(clones?.data.clones, 'clones_count', 'clones_uniques');

    const popular = (rows, table, col, title) => {
      const stmt = db.prepare(`INSERT INTO ${table} (repo_id, date, ${col}${title ? ', title' : ''}, count, uniques)
        VALUES (?, ?, ?${title ? ', ?' : ''}, ?, ?)
        ON CONFLICT DO UPDATE SET count = excluded.count, uniques = excluded.uniques`);
      for (const r of rows || []) {
        const args = [repo.id, date, r[col]];
        if (title) args.push(r.title || '');
        stmt.run(...args, r.count, r.uniques);
      }
    };
    popular(refs?.data, 'repo_referrers', 'referrer', false);
    popular(paths?.data, 'repo_popular_paths', 'path', true);

    const pullStmt = db.prepare(`INSERT INTO pulls (repo_id, number, title, author, state, created_at, updated_at, closed_at, merged_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(repo_id, number) DO UPDATE SET title = excluded.title, state = excluded.state,
        updated_at = excluded.updated_at, closed_at = excluded.closed_at, merged_at = excluded.merged_at`);
    // Oldest change first: cut short, the next sync still picks up from the right place.
    for (const p of pulls.reverse()) pullStmt.run(repo.id, p.number, p.title || '', p.user?.login || '', p.merged_at ? 'merged' : p.state, p.created_at, p.updated_at, p.closed_at || null, p.merged_at || null);

    const issueStmt = db.prepare(`INSERT INTO issues (repo_id, number, title, author, state, reason, labels, comments, created_at, updated_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(repo_id, number) DO UPDATE SET title = excluded.title, state = excluded.state, reason = excluded.reason, labels = excluded.labels,
        last_by = CASE WHEN updated_at = excluded.updated_at AND comments = excluded.comments THEN last_by END,
        comments = excluded.comments, updated_at = excluded.updated_at, closed_at = excluded.closed_at`);
    for (const x of issues.rows) issueStmt.run(repo.id, x.number, x.title || '', x.user?.login || '', x.state, x.state_reason || '', JSON.stringify(labelNames(x.labels)), x.comments || 0, x.created_at, x.updated_at, x.closed_at || null);
    if (issues.at) db.prepare('INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(`issues:${repo.id}`, issues.at);
    // Both are tried again next time.
    await Promise.all([readLastComments(db, repo, token).catch(() => {}), readStars(db, repo, token).catch(() => {})]);

    const relStmt = db.prepare(`INSERT INTO releases (repo_id, id, tag_name, name, published_at, prerelease, draft) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(repo_id, id) DO UPDATE SET tag_name = excluded.tag_name, name = excluded.name,
        published_at = excluded.published_at, prerelease = excluded.prerelease, draft = excluded.draft`);
    const assetStmt = db.prepare(`INSERT INTO release_assets (repo_id, release_id, id, name, download_count) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(repo_id, id) DO UPDATE SET name = excluded.name, download_count = MAX(download_count, excluded.download_count)`);
    let total = 0;
    for (const rel of releases) {
      relStmt.run(repo.id, rel.id, rel.tag_name, rel.name || null, rel.published_at || null, rel.prerelease ? 1 : 0, rel.draft ? 1 : 0);
      for (const a of rel.assets || []) {
        assetStmt.run(repo.id, rel.id, a.id, a.name, a.download_count);
        if (!rel.draft) total += a.download_count;
      }
    }
    if (releases.length) {
      db.prepare(`INSERT INTO release_stats (repo_id, date, downloads) VALUES (?, ?, ?)
        ON CONFLICT(repo_id, date) DO UPDATE SET downloads = MAX(downloads, excluded.downloads)`).run(repo.id, date, total);
    }
  }

  async function syncAll() {
    const token = await getToken();
    if (!token) throw new SourceError('Add a GitHub token in Settings to sync GitHub stats.', { kind: 'needs-github' });
    const db = openWritable(dbPath);
    try {
      const me = await gh('/user', token);
      state.login = me.data.login;
      const repos = (await paginate('/user/repos?affiliation=owner,collaborator,organization_member&visibility=all', token))
        .filter((r) => r.permissions?.push || r.permissions?.admin);
      const date = todayKey();
      const upsert = db.prepare(`INSERT INTO repos (id, name, description, archived, fork, private, hidden) VALUES (?, ?, ?, ?, ?, ?, 0)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description,
          archived = excluded.archived, fork = excluded.fork, private = excluded.private, hidden = 0`);
      for (const r of repos) upsert.run(r.id, r.full_name, r.description, r.archived ? 1 : 0, r.fork ? 1 : 0, r.private === undefined ? null : r.private ? 1 : 0);
      // Repos that disappeared (deleted, access lost) stay in history but leave the views, as in ghstats.
      const live = new Set(repos.map((r) => r.id));
      for (const row of db.prepare('SELECT id FROM repos WHERE hidden = 0').all()) {
        if (!live.has(row.id)) db.prepare('UPDATE repos SET hidden = 1 WHERE id = ?').run(row.id);
      }

      const queue = [...repos];
      const failures = [];
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          for (let repo = queue.shift(); repo; repo = queue.shift()) {
            try {
              await syncRepo(db, repo, token, date);
            } catch (err) {
              if (err.kind === 'auth') throw err;
              failures.push(`${repo.full_name}: ${err.message}`);
            }
          }
        }),
      );
      recomputeDeltas(db);
      state.repos = repos.length;
      state.lastRun = Date.now();
      state.again = false;
      state.lastError = failures.length ? `${failures.length} repos failed, e.g. ${failures[0]}` : '';
      const meta = db.prepare('INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      meta.run('last_sync', new Date().toISOString());
      meta.run('login', state.login);
      // Traffic coverage begins 13 days before the first sync (GitHub's 14-day window).
      db.prepare("INSERT OR IGNORE INTO sync_meta (key, value) VALUES ('first_sync', ?)").run(date.slice(0, 10));
      return { repos: repos.length, failures: failures.length, rateRemaining: state.rateRemaining };
    } finally {
      db.close();
    }
  }

  async function timelineMetric(repo, metric, day) {
    const token = await getToken();
    if (!token) throw new SourceError('Connect GitHub in Account to run this job.', { kind: 'needs-github' });
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some((part) => part === '.' || part === '..') || !['views', 'pulls', 'issues'].includes(metric)) {
      throw new SourceError('Choose a repository and metric.', { kind: 'validation' });
    }
    if (metric === 'views') {
      const name = repo.split('/').map(encodeURIComponent).join('/');
      const { data } = await gh(`/repos/${name}/traffic/views?per=day`, token);
      return Object.fromEntries((data.views || []).map(({ timestamp, count }) => [timestamp.slice(0, 10), count]));
    }
    const q = new URLSearchParams({ q: `repo:${repo} is:open is:${metric === 'pulls' ? 'pr' : 'issue'}`, per_page: '1' });
    const { data } = await gh(`/search/issues?${q}`, token);
    if (data.incomplete_results || !Number.isFinite(data.total_count)) throw new Error('GitHub did not return a complete count.');
    return { [day]: data.total_count };
  }

  return {
    dbPath, timelineMetric, item,
    status: () => ({ ...state, running: Boolean(running) }),
    // A new token: the last error was about the old one (or none at all).
    reset() {
      state.again = false;
      state.lastError = '';
    },
    hasDb: () => existsSync(dbPath),
    // One sync at a time; concurrent callers share it.
    sync() {
      running ||= syncAll()
        .catch((err) => {
          state.lastError = err.message;
          state.again = err.kind === 'auth' || err.kind === 'needs-github'; // only connecting again helps
          throw err;
        })
        .finally(() => {
          running = null;
        });
      return running;
    },
    async verify(token) {
      const me = await gh('/user', token);
      return { login: me.data.login, scopes: state.scopes, rateRemaining: state.rateRemaining };
    },
    // Copies another ghstats-schema database in once. Existing rows win per key,
    // except running totals and traffic, which keep the larger value.
    importFrom(sourcePath) {
      if (!existsSync(sourcePath)) throw new SourceError(`No database at ${sourcePath}.`, { kind: 'validation' });
      const db = openWritable(dbPath);
      try {
        db.exec(`ATTACH DATABASE '${sourcePath.replaceAll("'", "''")}' AS src`);
        const srcTables = new Set(db.prepare("SELECT name FROM src.sqlite_master WHERE type = 'table'").all().map((r) => r.name));
        if (!srcTables.has('repos') || !srcTables.has('repo_stats')) throw new SourceError('That file is not a ghstats database.', { kind: 'validation' });
        const counts = {};
        db.exec('BEGIN');
        for (const table of TABLES) {
          if (!srcTables.has(table)) continue;
          const cols = db.prepare(`PRAGMA src.table_info(${table})`).all().map((c) => c.name)
            .filter((c) => db.prepare(`PRAGMA main.table_info(${table})`).all().some((m) => m.name === c));
          const list = cols.join(', ');
          const before = db.prepare(`SELECT COUNT(*) AS n FROM main.${table}`).get().n;
          db.exec(`INSERT OR IGNORE INTO main.${table} (${list}) SELECT ${list} FROM src.${table}`);
          counts[table] = db.prepare(`SELECT COUNT(*) AS n FROM main.${table}`).get().n - before;
        }
        // Same day in both: keep the larger traffic/total values.
        db.exec(`UPDATE main.repo_stats AS m SET
            stars = MAX(m.stars, s.stars), forks = MAX(m.forks, s.forks),
            views_count = MAX(m.views_count, s.views_count), views_uniques = MAX(m.views_uniques, s.views_uniques),
            clones_count = MAX(m.clones_count, s.clones_count), clones_uniques = MAX(m.clones_uniques, s.clones_uniques)
          FROM src.repo_stats AS s WHERE m.repo_id = s.repo_id AND m.date = s.date`);
        const from = db.prepare('SELECT MIN(date) AS d FROM src.repo_stats').get().d;
        if (from) {
          db.prepare(`INSERT INTO sync_meta (key, value) VALUES ('history_from', ?)
            ON CONFLICT(key) DO UPDATE SET value = MIN(value, excluded.value)`).run(from.slice(0, 10));
        }
        db.exec('COMMIT');
        recomputeDeltas(db);
        db.exec('DETACH DATABASE src');
        return counts;
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          /* not in a transaction */
        }
        throw err;
      } finally {
        db.close();
      }
    },
    // Hourly, like ghstats.
    start() {
      const run = () => this.sync().catch((err) => log.warn?.(`  GitHub sync: ${err.message}`));
      const first = setTimeout(run, 2000);
      const timer = setInterval(run, 60 * 60_000);
      first.unref();
      timer.unref();
      return () => {
        clearTimeout(first);
        clearInterval(timer);
      };
    },
  };
}
