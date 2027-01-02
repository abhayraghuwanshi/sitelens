import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { guardedAgent } from './net-guard.mjs';
import { ValidationError } from './store.mjs';
import { BRAND_NAMES } from '../shared/brand-marks.js';
import { CURRENCIES } from '../shared/sitelens/money.js';

const DAY = 86_400_000;
const MAX_JOBS = 30;
const MAX_BYTES = 512 * 1024;
const MAX_FIELDS = 12;
const KINDS = ['github', 'api', 'sql'];
const GITHUB_METRICS = ['releases', 'views', 'pulls', 'issues'];
// What a database runs on says nothing in a feed; a service you signed up for does.
const ENGINES = ['postgres', 'mysql', 'sqlite'];
const isReleaseSync = (job) => job.type === 'github' && (!job.githubMetric || job.githubMetric === 'releases');
const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10);
// The last day it was read after it ended: a count of today is still going up.
const wholeOf = (job) => dateOf((job.lastSuccess || 0) - DAY);

function apiUrl(value) {
  let url;
  try { url = new URL(String(value || '')); } catch { throw new ValidationError('Enter a public HTTPS API URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !url.hostname.includes('.') || isIP(url.hostname) || (url.port && url.port !== '443')) {
    throw new ValidationError('Use a public HTTPS URL without credentials, a fragment, or a custom port.');
  }
  return url.href;
}

const asNumber = (value) => (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : value);

// The numbers in a JSON reply, as the field paths a job can read: [{ path, value }].
export function numbersIn(value, path = '', depth = 0, found = []) {
  if (found.length >= MAX_FIELDS || depth > 5 || value == null) return found;
  const number = asNumber(value);
  if (typeof number === 'number') {
    if (path && Number.isFinite(number)) found.push({ path, value: number });
  } else if (typeof value === 'object') {
    // A list's items look alike, so its first one stands for the rest.
    const entries = Array.isArray(value) ? Object.entries(value.slice(0, 1)) : Object.entries(value);
    for (const [key, item] of entries) if (/^[\w-]+$/.test(key)) numbersIn(item, path ? `${path}.${key}` : key, depth + 1, found);
  }
  return found;
}

async function readValue(response, path) {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`API returned HTTP ${response.status}.`);
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body || []) {
    length += chunk.length;
    if (length > MAX_BYTES) throw new Error('API response exceeded 512 KB.');
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  let value = body;
  for (const part of path ? path.split('.') : []) value = value != null && Object.hasOwn(value, part) ? value[part] : undefined;
  value = asNumber(value);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw Object.assign(new Error(path ? `The field “${path}” must contain a number.` : 'The reply must contain a number. Pick the field to read.'), { fields: numbersIn(body) });
  }
  return value;
}

export function createTimelineJobs({ store, github, metrics, automaticJobs = async () => [], repos = async () => [], fetchImpl = fetch, now = Date.now }) {
  const running = new Map();
  let dispatcher;
  let timer;
  const jobs = async () => (await store.get()).timelineJobs || [];
  const view = ({ points, token, ...job }) => ({ ...job, authenticated: Boolean(token), running: running.has(job.id) });

  // What a job's number is: whether it counts what happened that day or is a total, and whose logo it has.
  async function about() {
    const [{ dataSources = [] }, saved] = await Promise.all([store.get(), metrics.list()]);
    const serviceOf = new Map(dataSources.map((d) => [d.id, d.platform || d.kind]));
    return (job) => {
      if (job.type !== 'sql') return { counts: job.type === 'github' && job.githubMetric === 'views', brand: job.type };
      const metric = job.metricId ? saved.find((m) => m.id === job.metricId) : null;
      const service = serviceOf.get(job.dataSource || metric?.source?.dataSource);
      return { counts: ((metric || job).summary || 'sum') === 'sum', brand: BRAND_NAMES[service] && !ENGINES.includes(service) ? service : 'sql' };
    };
  }

  // Nothing runs in the background for a browser that isn't signed in: its daily
  // jobs catch up when it opens Sources, Home or Trends.
  const catchUp = () => { if (!timer) tick().catch((err) => console.warn('[timeline jobs]', err.message)); };

  async function list(siteId) {
    catchUp();
    const configured = (await metrics.list()).filter((metric) => metric.siteId === siteId);
    const aboutJob = await about();
    return {
      automatic: await automaticJobs(siteId),
      jobs: (await jobs()).filter((job) => job.siteId === siteId).map((job) => {
        const { counts, brand } = aboutJob(job);
        const date = Object.keys(job.points || {}).filter((d) => !counts || d <= wholeOf(job)).sort().at(-1);
        return { ...view(job), counts, brand, ...(date ? { latest: { date, value: job.points[date] } } : {}) };
      }),
      metrics: configured.map(({ id, label }) => ({ id, label })),
      repos: await repos(siteId), // the site's own first
    };
  }

  // The checks for a new or edited job. On an edit, a blank token keeps the saved one
  // (it's never sent back to the browser); clearToken removes it.
  async function shape(siteId, input, previous = null) {
    const type = input?.type;
    const label = String(input?.label || '').trim();
    if (!KINDS.includes(type) || !label || label.length > 80) throw new ValidationError('Choose where the number comes from, and a name of up to 80 characters.');
    const job = { type, label, schedule: input.schedule === 'daily' ? 'daily' : 'manual', ...(input.feed === false ? { feed: false } : {}) };
    // Money, and in what. GitHub has none.
    const currency = type === 'github' ? '' : String(input.currency || '');
    if (currency && !CURRENCIES.some(([code]) => code === currency)) throw new ValidationError('Choose a currency from the list.');
    if (currency) job.currency = currency;
    if (type === 'github') {
      job.githubMetric = input.githubMetric || 'releases';
      if (!GITHUB_METRICS.includes(job.githubMetric)) throw new ValidationError('Choose a GitHub metric.');
      if (!isReleaseSync(job)) {
        job.repo = String(input.repo || '').trim();
        if (job.repo.length > 150 || !/^[\w.-]+\/[\w.-]+$/.test(job.repo) || job.repo.split('/').some((part) => part === '.' || part === '..')) throw new ValidationError('Enter a GitHub repository as owner/repo.');
      }
    }
    if (type === 'api') {
      job.url = apiUrl(input.url);
      job.path = String(input.path || '').trim();
      const typed = String(input.token || '').trim();
      const token = typed || (!input.clearToken && previous?.type === 'api' ? previous.token || '' : '');
      if (token && (token.length > 4096 || !/^[!-~]+$/.test(token))) throw new ValidationError('Enter a bearer token without spaces or line breaks.');
      if (token) job.token = token;
      if (job.path && (job.path.length > 200 || !/^[\w-]+(?:\.[\w-]+)*$/.test(job.path))) {
        throw new ValidationError('Enter a dot-separated JSON field path, such as totals.visits.');
      }
    }
    if (type === 'sql') {
      if (input.metricId) {
        const metric = (await metrics.list()).find((m) => m.id === input.metricId && m.siteId === siteId);
        if (!metric) throw new ValidationError('Choose a saved query for this site.');
        job.metricId = metric.id;
      } else {
        // The job's own query, checked the way a metric's is.
        const { source, sql, summary } = await metrics.define({ siteId, label, source: { dataSource: String(input.dataSource || '') }, sql: input.sql, summary: input.summary });
        Object.assign(job, { dataSource: source.dataSource, sql, summary });
      }
    }
    return job;
  }

  // What a job measures: when this changes, its old values no longer belong to it.
  const measures = (job) => JSON.stringify([job.type, job.githubMetric || '', job.repo || '', job.url || '', job.path || '', job.metricId || '', ...(job.sql ? [job.dataSource, job.sql, job.summary] : [])]);

  async function create(siteId, input) {
    const job = { id: randomUUID(), siteId, ...(await shape(siteId, input)), createdAt: now(), points: {} };
    await store.update((state) => {
      const saved = state.timelineJobs || [];
      if (saved.filter((item) => item.siteId === siteId).length >= MAX_JOBS) throw new ValidationError(`Keep at most ${MAX_JOBS} numbers of your own per site.`);
      state.timelineJobs = [...saved, job];
    });
    // Its first numbers come right away; the page shows it running.
    if (input.run) begin(job).catch((err) => console.warn('[timeline jobs]', err.message));
    return view(job);
  }

  async function update(siteId, id, input) {
    const previous = (await jobs()).find((job) => job.id === id && job.siteId === siteId);
    if (!previous) throw new ValidationError('That number was removed.');
    if (running.has(id)) throw new ValidationError('Wait for this run to finish, then save.');
    const next = await shape(siteId, input, previous);
    const fresh = measures(next) !== measures(previous);
    let saved;
    await store.update((state) => {
      const index = (state.timelineJobs || []).findIndex((job) => job.id === id && job.siteId === siteId);
      if (index < 0) throw new ValidationError('That number was removed.');
      const { id: keepId, siteId: keepSite, createdAt, points, lastRun, lastSuccess, error } = state.timelineJobs[index];
      saved = { id: keepId, siteId: keepSite, createdAt, ...next, updatedAt: now(), points: fresh ? {} : points,
        ...(fresh ? {} : { lastRun, lastSuccess, error }) };
      state.timelineJobs[index] = saved;
    });
    return view(saved);
  }

  // Reads the job's source: { points: { day: value }, rows } (rows: how many a query returned).
  async function collect(job, at) {
    if (job.type === 'github') {
      if (!isReleaseSync(job)) return { points: await github.timelineMetric(job.repo, job.githubMetric, dateOf(at)) };
      const sync = await github.sync();
      if (sync.failures) throw new Error(`GitHub synced with errors in ${sync.failures} repositories.`);
      return { points: {} };
    }
    if (job.type === 'sql') {
      const metric = job.sql ? { id: `job-${job.id || 'try'}`, siteId: job.siteId, label: job.label, source: { dataSource: job.dataSource }, sql: job.sql, summary: job.summary }
        : (await metrics.list()).find((m) => m.id === job.metricId && m.siteId === job.siteId);
      if (!metric) throw new Error('The saved query this job reads was removed.');
      const data = await metrics.run(metric, '28d', { fresh: true });
      return { rows: data.rows, points: Object.fromEntries(data.dates.map((date, i) => [date, data.values[i]]).filter(([, value]) => Number.isFinite(value))) };
    }
    dispatcher ||= guardedAgent();
    const response = await fetchImpl(job.url, {
      method: 'GET', redirect: 'error', dispatcher,
      headers: { Accept: 'application/json', ...(job.token ? { Authorization: `Bearer ${job.token}` } : {}) }, signal: AbortSignal.timeout(15_000),
    });
    return { points: { [dateOf(at)]: await readValue(response, job.path) } };
  }

  function reason(err, job) {
    // fetch says only "fetch failed"; say which address couldn't be reached.
    const unreachable = err instanceof TypeError && /fetch failed/i.test(err.message) && job.url;
    const message = err instanceof SyntaxError ? 'The API response was not valid JSON.'
      : unreachable ? `Couldn’t reach ${new URL(job.url).host}. Check the address, and that it answers from the internet.`
        : err.message || 'It couldn’t be read.';
    return (job.token ? message.replaceAll(job.token, '[hidden]') : message).slice(0, 300);
  }

  // What a job would collect, before it's saved. When the reply has no number at
  // the field given, `fields` lists the ones it does have.
  async function trial(siteId, input) {
    const previous = input?.id ? (await jobs()).find((job) => job.id === input.id && job.siteId === siteId) : null;
    const job = { siteId, ...(await shape(siteId, { ...input, label: input?.label || 'Try' }, previous)) };
    try {
      return await collect(job, now());
    } catch (err) {
      if (err.fields?.length) return { points: {}, fields: err.fields, problem: reason(err, job) };
      throw job.type === 'api' ? new ValidationError(reason(err, job)) : err;
    }
  }

  async function run(job) {
    const at = now();
    let error = '';
    let result = {};
    try {
      result = (await collect(job, at)).points;
    } catch (err) {
      error = reason(err, job);
    }
    let saved;
    await store.update((state) => {
      const current = state.timelineJobs?.find((item) => item.id === job.id);
      if (!current) return;
      current.lastRun = at;
      current.error = error;
      if (!error) {
        current.lastSuccess = now();
        const cutoff = dateOf(at - 400 * DAY);
        current.points = Object.fromEntries(Object.entries({ ...current.points, ...result }).filter(([date, value]) => date >= cutoff && Number.isFinite(value)));
      }
      saved = current;
    });
    return saved;
  }

  // One run of a job at a time; a second ask shares it.
  function begin(job) {
    if (!running.has(job.id)) running.set(job.id, run(job).finally(() => running.delete(job.id)));
    return running.get(job.id);
  }

  async function runNow(siteId, id) {
    const job = (await jobs()).find((item) => item.id === id && item.siteId === siteId);
    if (!job) throw new ValidationError('That number was removed.');
    const saved = await begin(job);
    return saved ? view(saved) : null;
  }

  async function remove(siteId, id) {
    await store.update((state) => {
      state.timelineJobs = (state.timelineJobs || []).filter((job) => job.id !== id || job.siteId !== siteId);
    });
    return { ok: true };
  }

  async function tick() {
    const sites = new Set((await store.sites()).map((site) => site.id));
    const due = (await jobs()).filter((job) => sites.has(job.siteId) && job.schedule === 'daily' && now() - (job.lastRun || 0) >= DAY);
    for (const job of due) {
      if (running.has(job.id)) continue;
      try {
        await runNow(job.siteId, job.id);
      } catch (err) {
        if (!(err instanceof ValidationError)) throw err;
      }
    }
  }

  async function series(siteId) {
    catchUp();
    const mine = (await jobs()).filter((job) => job.siteId === siteId && !isReleaseSync(job));
    const aboutJob = mine.some((job) => job.currency) ? await about() : null;
    // Money that came in adds up over a period; other numbers show their latest.
    return mine.map((job) => ({ id: job.id, label: job.label, points: job.points, ...(job.currency ? { currency: job.currency, summary: aboutJob(job).counts ? 'sum' : 'latest' } : {}) }));
  }

  // The numbers of these sites that you want in the feed, for feed-numbers.mjs.
  async function forFeed(siteIds) {
    catchUp();
    const mine = (await jobs()).filter((job) => siteIds.includes(job.siteId) && job.feed !== false && !isReleaseSync(job) && job.lastSuccess);
    if (!mine.length) return [];
    const aboutJob = await about();
    return mine.map((job) => {
      const { counts, brand } = aboutJob(job);
      return { id: job.id, siteId: job.siteId, label: job.label, points: job.points, counts, ...(job.currency ? { currency: job.currency } : {}), whole: wholeOf(job), source: job.type === 'github' ? 'github' : 'app', via: [brand] };
    });
  }

  // The numbers read from each database, for its page: id → [number].
  async function byDatabase() {
    catchUp();
    const read = (await jobs()).filter((job) => job.type === 'sql' && job.lastSuccess);
    if (!read.length) return new Map();
    const [aboutJob, saved] = [await about(), await metrics.list()];
    return Map.groupBy(read.map((job) => ({
      id: job.id, siteId: job.siteId, label: job.label, points: job.points, counts: aboutJob(job).counts, whole: wholeOf(job), ...(job.currency ? { currency: job.currency } : {}),
      database: job.dataSource || saved.find((m) => m.id === job.metricId)?.source?.dataSource || '',
    })), (n) => n.database);
  }

  return {
    list, create, update, trial, runNow, remove, series, forFeed, byDatabase, tick,
    start() {
      if (timer) return;
      const sync = () => tick().catch((err) => console.warn('[timeline jobs]', err.message));
      sync();
      timer = setInterval(sync, 60_000);
      timer.unref?.();
    },
  };
}

export function timelineJobRoutes({ jobs, siteOr404 }) {
  return [
    ['GET', /^\/api\/sites\/([\w-]+)\/timeline-jobs$/, async ({ match }) => jobs.list((await siteOr404(match[1])).id)],
    ['POST', /^\/api\/sites\/([\w-]+)\/timeline-jobs$/, async ({ match, body }) => jobs.create((await siteOr404(match[1])).id, body)],
    ['POST', /^\/api\/sites\/([\w-]+)\/timeline-jobs\/try$/, async ({ match, body }) => jobs.trial((await siteOr404(match[1])).id, body)],
    ['POST', /^\/api\/sites\/([\w-]+)\/timeline-jobs\/([\w-]+)$/, async ({ match, body }) => jobs.update((await siteOr404(match[1])).id, match[2], body)],
    ['POST', /^\/api\/sites\/([\w-]+)\/timeline-jobs\/([\w-]+)\/run$/, async ({ match }) => jobs.runNow((await siteOr404(match[1])).id, match[2])],
    ['DELETE', /^\/api\/sites\/([\w-]+)\/timeline-jobs\/([\w-]+)$/, async ({ match }) => jobs.remove((await siteOr404(match[1])).id, match[2])],
  ];
}
