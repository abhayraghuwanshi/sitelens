import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGitHubSync, openWritable, readable, saidText } from '../server/github-sync.mjs';
import { githubIssues, githubLastWords, githubOverview, githubRepo, githubRepoSeries, githubStarDays } from '../server/github.mjs';

const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

// Fake GitHub REST API: two repos (one without push access), traffic, referrers, releases.
function fakeGitHub({ referrerCount = 10 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const path = String(url).replace('https://api.github.com', '');
    calls.push({ path, auth: init.headers.Authorization });
    const json = (body, headers = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'x-ratelimit-remaining': '4990', 'x-oauth-scopes': 'repo', ...headers } });
    if (path === '/user') return json({ login: 'me' });
    if (path.startsWith('/user/repos')) {
      return json([
        { id: 1, full_name: 'me/app', description: 'App', archived: false, fork: false, stargazers_count: 12, forks_count: 2, watchers_count: 12, open_issues_count: 1, permissions: { push: true } },
        { id: 2, full_name: 'other/readonly', permissions: { push: false } },
      ]);
    }
    if (path === '/repos/me/app/traffic/views') return json({ views: [{ timestamp: `${daysAgo(1)}T00:00:00Z`, count: 7, uniques: 3 }, { timestamp: `${today}T00:00:00Z`, count: 2, uniques: 1 }] });
    if (path === '/repos/me/app/traffic/clones') return json({ clones: [{ timestamp: `${daysAgo(1)}T00:00:00Z`, count: 4, uniques: 2 }] });
    if (path === '/repos/me/app/traffic/popular/referrers') return json([{ referrer: 'reddit.com', count: referrerCount, uniques: 5 }]);
    if (path === '/repos/me/app/traffic/popular/paths') return json([{ path: '/me/app', title: 'Overview', count: 9, uniques: 4 }]);
    if (path.startsWith('/repos/me/app/pulls')) {
      return json([
        { number: 3, title: 'Dark mode', user: { login: 'ana' }, state: 'open', created_at: `${daysAgo(1)}T10:00:00Z`, updated_at: `${daysAgo(1)}T10:00:00Z` },
        { number: 2, title: 'Fix typo', user: null, state: 'closed', created_at: `${daysAgo(2)}T10:00:00Z`, updated_at: `${daysAgo(2)}T12:00:00Z`, closed_at: `${daysAgo(2)}T12:00:00Z`, merged_at: `${daysAgo(2)}T12:00:00Z` },
        { number: 1, title: 'Old', user: { login: 'bo' }, state: 'closed', created_at: `${daysAgo(60)}T10:00:00Z`, updated_at: `${daysAgo(59)}T10:00:00Z`, closed_at: `${daysAgo(59)}T10:00:00Z`, merged_at: null },
      ]);
    }
    if (path.startsWith('/repos/me/app/releases')) {
      return json([
        { id: 70, tag_name: 'v1', name: 'v1', published_at: '2026-10-01T00:00:00Z', prerelease: false, draft: false,
          assets: [{ id: 1, name: 'App.dmg', download_count: 30 }, { id: 2, name: 'App.msi', download_count: 70 }] },
        { id: 71, tag_name: 'v2-draft', draft: true, assets: [{ id: 3, name: 'x.exe', download_count: 500 }] },
      ]);
    }
    return new Response('{"message":"Not Found"}', { status: 404 });
  };
  return { fetchImpl, calls };
}

test('sync writes a ghstats-compatible database the GitHub views can read', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const { fetchImpl, calls } = fakeGitHub();
    const sync = createGitHubSync({ dbPath: join(dir, 'github.db'), getToken: async () => 'tok', fetchImpl, log: {} });
    const result = await sync.sync();
    assert.equal(result.repos, 1, 'repos without push access are skipped (traffic needs it)');
    assert.ok(calls.every((c) => c.auth === 'Bearer tok'));
    assert.ok(!calls.some((c) => c.path.includes('other/readonly')));
    assert.equal(sync.status().login, 'me');

    const o = githubOverview(sync.dbPath, '7d');
    const app = o.repos.find((r) => r.name === 'me/app');
    assert.equal(app.stars, 12);
    assert.equal(app.starsGained, 0, 'first-ever snapshot is the baseline, not +12');
    // Days from before the first count are unknown, so the graph doesn't jump from 0 to 12.
    assert.deepEqual(o.series.stars, [null, null, null, null, null, null, 12]);
    assert.deepEqual([o.since.stars, o.since.downloads], [daysAgo(0), '']);
    assert.equal(o.historyStart, daysAgo(13), 'coverage = the 14-day window before the first sync');
    assert.equal(app.views, 9);
    assert.equal(app.clones, 4);
    assert.equal(app.downloadsTotal, 100, 'draft release excluded');
    assert.deepEqual([app.pulls, app.pullsMerged, app.pullsOpen], [2, 1, 1], 'raised and merged this period, open now');
    assert.equal(o.totals.pulls, 2);
    assert.deepEqual(o.pulls.map((p) => [p.number, p.author, p.state]), [[3, 'ana', 'open'], [2, '', 'merged'], [1, 'bo', 'closed']]);
    assert.deepEqual(githubOverview(sync.dbPath, '7d', new Set(['me/other'])).pulls, [], 'another site’s repos stay out');
    const d = githubRepo(sync.dbPath, 'me/app', '7d');
    assert.deepEqual(d.referrers.map((r) => [r.name, r.count]), [['reddit.com', 10]]);
    assert.deepEqual(d.platforms, { macos: 30, windows: 70, linux: 0, other: 0 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('referrer deltas follow ghstats: per-day increase of the rolling 14-day total, never negative', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const dbPath = join(dir, 'github.db');
    const db = openWritable(dbPath);
    db.prepare('INSERT INTO repos (id, name) VALUES (1, ?)').run('me/app');
    db.prepare('INSERT INTO repo_referrers (repo_id, date, referrer, count, uniques) VALUES (1, ?, ?, 6, 3)').run(`${daysAgo(1)}T00:00:00Z`, 'reddit.com');
    db.close();
    const sync = createGitHubSync({ dbPath, getToken: async () => 'tok', fetchImpl: fakeGitHub({ referrerCount: 10 }).fetchImpl, log: {} });
    await sync.sync();
    const check = new DatabaseSync(dbPath, { readOnly: true });
    const rows = check.prepare("SELECT substr(date,1,10) d, count, count_delta FROM repo_referrers WHERE referrer = 'reddit.com' ORDER BY date").all();
    check.close();
    assert.deepEqual(rows.map((r) => [r.d, r.count, r.count_delta]), [[daysAgo(1), 6, 6], [today, 10, 4]]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('no token: sync explains how to connect', async () => {
  const sync = createGitHubSync({ dbPath: join(tmpdir(), 'never.db'), getToken: async () => '', fetchImpl: async () => { throw new Error('no network'); }, log: {} });
  await assert.rejects(sync.sync(), /Add a GitHub token/);
});

test('one-time import copies older ghstats history and keeps no link to it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const src = join(dir, 'ghstats.db');
    const old = new DatabaseSync(src);
    old.exec(`CREATE TABLE repos (id INTEGER PRIMARY KEY, name TEXT, description TEXT, archived BOOLEAN, stars_synced BOOLEAN, fork BOOLEAN, hidden BOOLEAN);
      CREATE TABLE repo_stats (repo_id INTEGER, date TEXT, stars INTEGER DEFAULT 0, forks INTEGER DEFAULT 0, watchers INTEGER DEFAULT 0, issues INTEGER DEFAULT 0,
        clones_count INTEGER DEFAULT 0, clones_uniques INTEGER DEFAULT 0, views_count INTEGER DEFAULT 0, views_uniques INTEGER DEFAULT 0, prs INTEGER DEFAULT 0, PRIMARY KEY (repo_id, date));
      INSERT INTO repos VALUES (1, 'me/app', 'App', 0, 1, 0, 0);
      INSERT INTO repo_stats (repo_id, date, stars, views_count) VALUES (1, '2021-03-24T00:00:00Z', 3, 40), (1, '${today}T00:00:00Z', 11, 50);`);
    old.close();

    const sync = createGitHubSync({ dbPath: join(dir, 'studio', 'github.db'), getToken: async () => 'tok', fetchImpl: fakeGitHub().fetchImpl, log: {} });
    await sync.sync();
    const counts = sync.importFrom(src);
    assert.equal(counts.repo_stats, 1, 'only the missing 2021 day is new');
    const db = new DatabaseSync(sync.dbPath, { readOnly: true });
    const rows = db.prepare('SELECT substr(date,1,10) d, stars, views_count v FROM repo_stats ORDER BY date').all();
    const attached = db.prepare('PRAGMA database_list').all().map((r) => r.name);
    db.close();
    assert.equal(rows[0].d, '2021-03-24');
    const todayRow = rows.find((r) => r.d === today);
    assert.deepEqual([todayRow.stars, todayRow.v], [12, 50], 'same day: larger values win');
    assert.deepEqual(attached, ['main']);
    assert.equal(githubOverview(sync.dbPath, '1y').historyStart, '2021-03-24', 'imported history extends coverage');
    assert.throws(() => sync.importFrom(join(dir, 'nope.db')), /No database/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Timeline GitHub metrics read traffic and separate open issues from pull requests', async () => {
  const sync = createGitHubSync({
    getToken: async () => 'github-token',
    fetchImpl: async (url, { headers }) => {
      const request = new URL(url);
      assert.equal(headers.Authorization, 'Bearer github-token');
      assert.equal(request.hostname, 'api.github.com');
      if (request.pathname === '/repos/me/app/traffic/views') {
        return Response.json({ views: [{ timestamp: '2026-11-10T00:00:00Z', count: 5 }] });
      }
      assert.equal(request.pathname, '/search/issues');
      const query = request.searchParams.get('q');
      assert.ok(['repo:me/app is:open is:pr', 'repo:me/app is:open is:issue'].includes(query));
      return Response.json({ total_count: query.endsWith('is:pr') ? 2 : 7 });
    },
  });
  assert.deepEqual(await sync.timelineMetric('me/app', 'views', '2026-11-11'), { '2026-11-10': 5 });
  assert.deepEqual(await sync.timelineMetric('me/app', 'pulls', '2026-11-11'), { '2026-11-11': 2 });
  assert.deepEqual(await sync.timelineMetric('me/app', 'issues', '2026-11-11'), { '2026-11-11': 7 });
});

test('stars a repo already had when it was first read are not new stars', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const sync = createGitHubSync({ dbPath: join(dir, 'github.db'), getToken: async () => 'tok', fetchImpl: fakeGitHub().fetchImpl, log: {} });
    await sync.sync();
    // A traffic-only day from before the range, as GitHub's 14-day history leaves behind.
    const db = openWritable(join(dir, 'github.db'));
    db.prepare("INSERT INTO repo_stats (repo_id, date, views_count) VALUES (1, ?, 3)").run(`${daysAgo(40)}T00:00:00Z`);
    db.close();
    const [repo] = githubRepoSeries(join(dir, 'github.db'), null, { start: daysAgo(27), end: today, dates: Array.from({ length: 28 }, (_, i) => daysAgo(27 - i)) }, { includeHistory: true });
    assert.deepEqual([repo.stars, repo.starsGained, repo.firstStarSnapshot], [12, 0, today]);
    assert.equal(repo.visibility, '', 'GitHub didn’t say whether it’s public');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('issues are synced without pull requests, and only what changed after that', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const base = fakeGitHub().fetchImpl;
    const at = (n) => `${daysAgo(n)}T10:00:00Z`;
    let rows = [
      { number: 4, title: 'Crash on start', user: { login: 'ana' }, state: 'closed', state_reason: 'completed', labels: [{ name: 'bug' }], comments: 2, created_at: at(40), updated_at: at(3), closed_at: at(3) },
      { number: 5, title: 'A pull request', state: 'open', pull_request: {}, created_at: at(2), updated_at: at(2) },
      { number: 6, title: 'Dark mode?', user: null, state: 'open', labels: [], comments: 0, created_at: at(1), updated_at: at(1) },
    ];
    let status = 200;
    const asked = [];
    const fetchImpl = async (url, init) => {
      const u = new URL(url);
      if (u.pathname !== '/repos/me/app/issues') return base(url, init);
      asked.push(u.searchParams.get('since'));
      return new Response(JSON.stringify(status === 200 ? rows : { message: 'no' }), { status });
    };
    const sync = createGitHubSync({ dbPath: join(dir, 'github.db'), getToken: async () => 'tok', fetchImpl, log: {} });
    await sync.sync();
    const o = githubOverview(sync.dbPath, '7d');
    assert.deepEqual(o.issues.map((x) => [x.number, x.state, x.author, x.labels, x.comments]), [[6, 'open', '', [], 0], [4, 'closed', 'ana', ['bug'], 2]], 'open ones first');
    assert.deepEqual([o.totals.issues, o.totals.issuesClosed, o.totals.issuesOpen], [1, 1, 1]);
    assert.deepEqual(githubIssues(sync.dbPath, daysAgo(7), today).map((x) => x.number), [6]);
    assert.equal(o.repos[0].issuesRead, 'yes');
    assert.deepEqual(githubOverview(sync.dbPath, '7d', new Set(['me/other'])).issues, []);

    rows = [{ ...rows[2], state: 'closed', state_reason: 'not_planned', updated_at: at(0), closed_at: at(0) }];
    await sync.sync();
    assert.deepEqual(asked, [null, at(1)]);
    assert.deepEqual(githubOverview(sync.dbPath, '7d').issues.map((x) => [x.number, x.reason]), [[6, 'not_planned'], [4, 'completed']]);

    status = 403;
    await sync.sync();
    assert.deepEqual(githubOverview(sync.dbPath, '7d').issuesBlocked, ['me/app']);
    status = 500;
    await sync.sync();
    assert.equal(sync.status().lastError, '', 'a failed read of issues doesn’t stop the rest');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an opened issue comes with its text and comments, and loads no images', async () => {
  const replies = {
    '/repos/me/app/issues/4': { number: 4, title: 'Crash', user: { login: 'ana' }, state: 'open', labels: ['bug'], comments: 120, created_at: today, body: '<!-- template -->It ![shot](https://x.test/a.png) crashes' },
    '/repos/me/app/issues/4/comments': [{ id: 1, user: { login: 'bo' }, created_at: today, body: 'Same here' }],
    '/repos/me/app/issues/5': { number: 5, title: 'Fix', state: 'closed', pull_request: { merged_at: today }, created_at: today, body: null },
    '/repos/me/app/issues/5/comments': [],
    '/repos/me/app/pulls/5': { changed_files: 2, additions: 10, deletions: 1, head: { ref: 'fix' } },
  };
  const sync = createGitHubSync({ getToken: async () => 'tok', fetchImpl: async (url) => {
    const body = replies[new URL(url).pathname];
    return new Response(JSON.stringify(body || {}), { status: body ? 200 : 404 });
  } });
  const issue = await sync.item('me/app', 4);
  assert.deepEqual([issue.type, issue.text, issue.comments[0].by, issue.moreComments, issue.labels], ['issue', 'It [Image: shot](https://x.test/a.png) crashes', 'bo', 119, ['bug']]);
  const pull = await sync.item('me/app', 5);
  assert.deepEqual([pull.type, pull.state, pull.files, pull.text, pull.url], ['pull', 'merged', 2, '', 'https://github.com/me/app/pull/5']);
  await assert.rejects(sync.item('me/app', 9), /won’t show/);
  assert.equal(readable('<img width="9" src="https://x.test/b.png">'), '[Image](https://x.test/b.png)');
});

test('who spoke last on an open issue is read once per repo, and only when one of them changed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const base = fakeGitHub().fetchImpl;
    const at = (n) => `${daysAgo(n)}T10:00:00Z`;
    const issue = (number, comments, updated, extra = {}) => ({ number, title: `Issue ${number}`, user: { login: 'ana' }, state: 'open', labels: [], comments, created_at: at(50), updated_at: updated, ...extra });
    const said = (number, login, when, body = 'Hi') => ({ issue_url: `https://api.github.com/repos/me/app/issues/${number}`, user: login && { login }, created_at: when, body });
    let rows = [issue(2, 3, at(5)), issue(3, 0, at(50)), issue(4, 1, at(40)), issue(5, 2, at(9), { state: 'closed' })];
    // Newest first, as GitHub sends them; 9 is a pull request.
    let comments = [said(9, 'zoe', at(1)), said(2, 'cosi', at(5), '> did you retry?\nI tried, see ![shot](https://x.test/a.png)'), said(2, 'me', at(20))];
    let status = 200;
    let asked = 0;
    const fetchImpl = async (url, init) => {
      const u = new URL(url);
      if (u.pathname === '/repos/me/app/issues') return new Response(JSON.stringify(rows), { status: 200 });
      if (u.pathname !== '/repos/me/app/issues/comments') return base(url, init);
      asked += 1;
      assert.equal(u.search, '?sort=created&direction=desc&per_page=100');
      return new Response(JSON.stringify(status === 200 ? comments : { message: 'no' }), { status });
    };
    const sync = createGitHubSync({ dbPath: join(dir, 'github.db'), getToken: async () => 'tok', fetchImpl, log: {} });
    const last = () => Object.fromEntries(githubLastWords(sync.dbPath).issues.map((x) => [x.number, [x.by, x.text]]));

    status = 500;
    await sync.sync();
    assert.deepEqual([asked, sync.status().lastError, last()[2]], [1, '', ['', '']], 'a failed read is quiet, and nobody is said to have spoken');
    status = 200;
    await sync.sync();
    // 4's comment is older than the ones GitHub sent, so it stays unknown; 3 has only its author.
    assert.deepEqual([asked, last()], [2, { 2: ['cosi', 'I tried, see Image: shot'], 3: ['ana', ''], 4: ['', ''] }]);
    assert.equal(githubLastWords(sync.dbPath).login, 'me');

    await sync.sync();
    assert.equal(asked, 2, 'nothing changed, so nothing is asked');
    rows = [issue(2, 4, at(0))];
    status = 403;
    await sync.sync();
    assert.deepEqual([asked, last()[2]], [3, ['', '']], 'it changed: what was known no longer counts');
    status = 200;
    comments = [said(2, 'me', at(0)), ...comments];
    await sync.sync();
    assert.deepEqual([asked, last()[2]], [4, ['me', 'Hi']]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a database from before last comments were read says it doesn’t know, and gains the columns', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const path = join(dir, 'github.db');
    openWritable(path).close();
    const db = new DatabaseSync(path);
    for (const name of ['last_by', 'last_at', 'last_text']) db.exec(`ALTER TABLE issues DROP COLUMN ${name}`);
    db.exec("INSERT INTO repos (id, name) VALUES (1, 'me/app')");
    for (const [number, comments] of [[1, 2], [2, 0]]) db.prepare("INSERT INTO issues (repo_id, number, title, author, state, comments, created_at, updated_at) VALUES (1, ?, 'Old', 'ana', 'open', ?, '2026-12-01', '2026-12-01')").run(number, comments);
    db.close();
    const by = () => githubLastWords(path).issues.map((x) => [x.number, x.by]).sort();
    assert.deepEqual(by(), [[1, ''], [2, 'ana']]);
    openWritable(path).close();
    openWritable(path).close();
    assert.deepEqual(by(), [[1, ''], [2, 'ana']]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a comment is kept as short plain words', () => {
  assert.equal(saidText('On Monday ana wrote:\n> old\n\n**It** `works` on [my page](https://x.test/a) and https://x.test/b\nsnake_case'), 'It works on my page and link snake_case');
  const long = saidText('word '.repeat(200));
  assert.ok(long.length <= 301 && long.endsWith('word…'));
  assert.equal(saidText(null), '');
});

// The fake GitHub with a list of people who starred me/app, oldest first: [login, days ago].
function withStars(state) {
  const base = fakeGitHub().fetchImpl;
  const asked = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === '/user/repos') {
      const [repo] = await (await base(url, init)).json();
      return new Response(JSON.stringify([{ ...repo, stargazers_count: state.count ?? state.people.length }]), { status: 200 });
    }
    if (u.pathname !== '/repos/me/app/stargazers') return base(url, init);
    assert.equal(init.headers.Accept, 'application/vnd.github.star+json');
    const page = Number(u.searchParams.get('page'));
    asked.push(page);
    if (state.status) return new Response('{"message":"no"}', { status: state.status });
    const rows = state.people.slice((page - 1) * 100, page * 100).map(([login, ago]) => ({ starred_at: `${daysAgo(ago)}T10:00:00Z`, user: { login } }));
    return new Response(JSON.stringify(state.answer ?? rows), { status: 200 });
  };
  return { fetchImpl, asked };
}
const lastDays = (n) => Array.from({ length: n }, (_, i) => daysAgo(n - 1 - i));

test('who starred a repo gives its stars on every day, and is read only when the number changes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const state = { people: [['ana', 4], ['bo', 2], ['cosi', 2]] };
    const { fetchImpl, asked } = withStars(state);
    const sync = createGitHubSync({ dbPath: join(dir, 'github.db'), getToken: async () => 'tok', fetchImpl, log: {} });
    const stars = (names = null) => githubStarDays(sync.dbPath, names, lastDays(6));
    await sync.sync();
    assert.deepEqual(stars(), {
      repos: [{ name: 'me/app', stars: 3, days: [0, 1, 1, 3, 3, 3] }],
      people: [{ repo: 'me/app', login: 'bo', at: daysAgo(2) }, { repo: 'me/app', login: 'cosi', at: daysAgo(2) }, { repo: 'me/app', login: 'ana', at: daysAgo(4) }],
    });
    assert.deepEqual(stars(['me/other']), { repos: [], people: [] });
    await sync.sync();
    assert.deepEqual(asked, [1], 'nothing changed, so nothing is asked');

    state.people = [['ana', 4], ['cosi', 2]];
    await sync.sync();
    assert.deepEqual([stars().repos[0].days, stars().people.map((p) => p.login)], [[0, 1, 1, 2, 2, 2], ['cosi', 'ana']], 'bo took the star back');

    // Refused or broken: the new count is only today's, and it's asked again next time.
    state.people = [...state.people, ['dee', 1]];
    for (const broken of [{ status: 403 }, { status: 500 }, { answer: { message: 'odd' } }, { answer: [{ login: 'dee' }] }]) {
      Object.assign(state, { status: 0, answer: undefined }, broken);
      await sync.sync();
      assert.equal(sync.status().lastError, '');
      assert.deepEqual([stars().repos[0].days, stars().people.length], [[0, 1, 1, 2, 2, 3], 2]);
    }
    Object.assign(state, { status: 0, answer: undefined });
    await sync.sync();
    assert.equal(asked.length, 7);
    assert.deepEqual([stars().repos[0].days, stars().people[0].login], [[0, 1, 1, 2, 3, 3], 'dee']);

    state.people = [];
    await sync.sync();
    assert.deepEqual([asked.length, stars()], [7, { repos: [{ name: 'me/app', stars: 0, days: [0, 0, 0, 0, 0, 0] }], people: [] }], 'no stars: nobody to ask about');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a repo with many stars has its newest ones read, and says nothing about the days before', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const some = (prefix, n, ago) => Array.from({ length: n }, (_, i) => [`${prefix}${i}`, ago]);
    // Pages 3 to 5 begin among the ones from 9 days ago.
    const state = { people: [...some('old', 150, 30), ...some('mid', 200, 9), ...some('new', 100, 3)] };
    const { fetchImpl, asked } = withStars(state);
    const sync = createGitHubSync({ dbPath: join(dir, 'github.db'), getToken: async () => 'tok', fetchImpl, log: {} });
    const days = () => githubStarDays(sync.dbPath, null, [daysAgo(31), daysAgo(10), daysAgo(9), daysAgo(4), daysAgo(3), today]).repos[0].days;
    await sync.sync();
    assert.deepEqual([asked.splice(0).sort(), days()], [[3, 4, 5], [null, null, 350, 350, 450, 450]]);
    const { people } = githubStarDays(sync.dbPath, null, [today]);
    assert.deepEqual([people.length, people[0].at], [60, daysAgo(3)]);

    // Pages 4 to 6 meet what was read before, so it still goes back as far; one of the new ones left.
    state.people = [...state.people.filter(([login]) => login !== 'new7'), ...some('late', 60, 1)];
    await sync.sync();
    assert.deepEqual([asked.splice(0).sort(), days()], [[4, 5, 6], [null, null, 350, 350, 449, 509]]);

    // Too many at once to meet it: complete only from the oldest one read.
    state.people = [...state.people, ...some('rush', 400, 0)];
    await sync.sync();
    assert.deepEqual([asked.splice(0).sort((a, b) => a - b), days()], [[8, 9, 10], [null, null, null, null, null, 909]]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('stars come from the counts kept at each sync where nobody was read, also in an older database', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghsync-'));
  try {
    const path = join(dir, 'github.db');
    const db = openWritable(path);
    db.exec("DROP TABLE stargazers; INSERT INTO repos (id, name, hidden) VALUES (1, 'me/app', 0), (2, 'me/gone', 1)");
    // The first day is known only from GitHub's traffic history: its 0 isn't a count.
    for (const [ago, stars] of [[5, 0], [3, 7], [1, 9]]) db.prepare('INSERT INTO repo_stats (repo_id, date, stars) VALUES (1, ?, ?)').run(`${daysAgo(ago)}T00:00:00Z`, stars);
    db.close();
    assert.deepEqual(githubStarDays(path, null, lastDays(6)), { repos: [{ name: 'me/app', stars: 9, days: [null, null, 7, 7, 9, 9] }], people: [] });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
