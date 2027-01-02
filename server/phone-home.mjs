// The phone app's Home: one minute in the morning, about people. What needs you, what happened, each
// site's day, and the smaller things, said in whole sentences (phone-home-*.mjs, one file per part).
//
//   GET /api/phone/home?site=<id>  or  ?of=product:<id> | repo:<full name>   (neither: everything)
//
// It reads one feed, what is already stored, and the newcomers your own databases count (kept 15
// minutes); nothing is asked of GitHub or of the sites. Each
// source is caught by itself: one that fails is named in `errors` and leaves out only its own part.
import { addDays } from './calendar.mjs';
import { FEED_DAYS } from './feed.mjs';
import { githubLastWords, githubPulls, githubReleaseDownloads, githubRepoSeries } from './github.mjs';
import { showsOnHome } from './home-repos.mjs';
import { weekStars } from './phone-home-activity.mjs';
import { downNeeds, failedNeeds, isBot, limitNeeds, needCards, oldQuestions, questionNeeds, waitingPeople } from './phone-home-needs.mjs';
import { readNewcomers } from './phone-home-numbers.mjs';
import { backCards, bitsOf, earlierDays, happened, minuteRows, ofRepo, todayRows } from './phone-home-news.mjs';
import { domainCard, storeCards } from './phone-home-store.mjs';
import { LINE_BACK, diskHalf, lastCounted, moneyCard, searchRow, siteDays, sitesList, topOf, visitsToday } from './phone-home-sites.mjs';
import { dayName, daysBetween, fullDay, post } from './phone-home-words.mjs';
import { ValidationError } from './store.mjs';
import { localDay } from './day.mjs';

const OLD = 2; // old questions shown at once
const CARDS = 4; // news and what's known about an app, together
const WAIT = 2500; // the registries answer in a second, or not at all
const nobody = () => new ValidationError('That product was removed or never existed.');

// Every product, named as the feed names them, and the shown repos that aren't part of one.
export function productList({ sites, products, shown }) {
  const known = new Set(sites.map((s) => s.id));
  const real = sites.filter((s) => !s.demo);
  const loose = products.filter((p) => !known.has(p.siteId));
  const mine = new Set(products.flatMap((p) => p.repos || []));
  return [
    ...(real.length || loose.length ? real : sites).map((s) => ({ key: `site:${s.id}`, label: products.find((p) => p.siteId === s.id)?.label || s.label || s.host, site: s.id, host: s.host || '', demo: Boolean(s.demo) })),
    ...loose.map((p) => ({ key: `product:${p.id}`, label: p.label, site: '', host: '' })),
    ...shown.filter((name) => !mine.has(name)).map((name) => ({ key: `repo:${name}`, label: name.split('/').pop(), site: '', host: '' })),
  ];
}

// Pure: everything read → the answer.
export function buildHome({ of = '', today, all, feed, sites = [], uptime = new Map(), talk = {}, git = {}, posts = [], ownerOf = () => null, usage = null, apps = [], errors = [] }) {
  const own = Boolean(of);
  const ctx = { today, own, login: talk.login || '', site: of.startsWith('site:') ? of.slice(5) : of.startsWith('product:') ? of : 'all' };
  const waiting = waitingPeople(talk, { ownerOf, today });
  const failed = failedNeeds(feed.items, { today, own });
  const needs = [...downNeeds(sites, uptime), ...limitNeeds(feed.warnings || []), ...questionNeeds(waiting, today), ...failed];
  const old = oldQuestions(waiting, today).slice(0, OLD);

  const asked = new Set([...needs, ...old].filter((x) => x.repo).map((x) => `${x.repo}#${x.number}`));
  const gone = new Set(failed.map((x) => x.item));
  let bits = bitsOf(feed.items).filter((b) => !(b.kind === 'issue' && asked.has(`${b.entries[0].repo}#${b.entries[0].number}`)) && !gone.has(b.item));
  const without = (used) => { bits = bits.filter((b) => !used.has(b.id)); };

  // Today comes first, as far as it's counted; the cards below are about whole days.
  const now = todayRows(bits, ctx);
  without(now.used);
  const soFar = [...visitsToday(sites, ctx), ...now.rows];
  const news = happened({ bits, day: lastCounted(sites), git, posts, back: backCards(sites, uptime, ctx), ctx });
  without(news.used);
  const needed = needCards(needs);
  const cards = [...needed, ...news.cards];
  const known = storeCards(apps, { today, own, empty: !cards.length, starred: news.cards.some((c) => c.id === 'stars'), room: Math.max(0, CARDS - news.cards.length) });
  // What a card has told isn't told again below it.
  const told = new Set(known.flatMap((x) => x.tells));
  without(new Set(bits.filter((b) => b.kind === 'ship' && b.entries.every((e) => told.has(e.event))).map((b) => b.id)));
  const minute = minuteRows({ bits, first: [...old.map((x) => x.row), searchRow(sites, ctx)].filter(Boolean), goals: new Set([...news.goals, ...now.goals]), ctx });
  without(minute.used);
  const visits = sites.length ? topOf(sites, { today, uptime, own }) : null;
  // Nobody has ever been counted: what is known about the app leads, not a zero.
  const top = visits && known.length && ![...visits.days, ...visits.before].some(Boolean) ? null : visits;
  const list = own ? null : sitesList(sites, ctx);
  const disk = sites.length ? diskHalf({ today, own, usage, warned: (feed.warnings || []).some((w) => w.source === 'hosting') }) : null;
  // Money that moved is news; what things cost to run is one of the smaller things.
  const money = moneyCard(feed.money);
  const moved = Boolean(money) && !feed.money.weekly;
  return {
    site: of.startsWith('site:') ? of.slice(5) : 'all', of, today, date: fullDay(today),
    products: all.map((p) => ({ key: p.key, name: p.label, site: p.site, host: p.host })),
    top,
    cards: [
      ...needed,
      ...(soFar.length ? [{ type: 'list', id: 'today', title: 'Today so far', rows: soFar }] : []),
      ...news.cards,
      ...(moved ? [money] : []),
      ...(cards.length || now.rows.length || moved || (known.length && !errors.length && !visits?.late) ? [] : [quiet({ top: visits, empty: !visits && !bits.length && !minute.rows.length, errors, name: own ? all.find((p) => p.key === of)?.label : '', today })]),
      ...known.map((x) => x.card),
      ...[list, moved ? null : money, disk, minute.rows.length ? { type: 'list', id: 'minute', title: 'If you have a minute', rows: minute.rows } : null].filter(Boolean),
    ],
    end: { title: 'That’s everything', text: needs.length ? `Of all this, ${needs[0].who} comes first.` : errors.length ? 'Some of it couldn’t be read just now.' : 'Nothing here needs you.' },
    earlier: earlierDays(bits, ctx),
    errors: [...new Set(errors)],
  };
}

function quiet({ top, empty, errors, name, today }) {
  const say = errors.length ? ['Not everything is in yet', 'Some of it couldn’t be read just now.']
    : empty ? ['Nothing here yet', 'What people do with the things you make shows up here.']
      : top?.late ? ['Not everything is in yet', 'The newest visits are late, so this may not be all of it.'] : ['A quiet day', 'Nothing stands out right now.'];
  return post({ id: 'quiet', name: name || 'Your products', when: dayName(today, today), title: say[0], text: say[1] });
}

export function createPhoneHome({ feed, calendar, store, products = null, metrics = null, history = null, uptime = null, githubDbPath = () => null, registeredOn = null, posts = null, now = () => new Date() }) {
  async function home({ site = 'all', of = site === 'all' ? '' : `site:${site}` } = {}) {
    const errors = [];
    const attempt = async (name, fn, none) => {
      try { return await fn() ?? none; } catch (err) { errors.push(`${name}: ${err.message}`); return none; }
    };
    const [allSites, list, saved] = await Promise.all([store.sites(), attempt('Products', () => products?.list(), []), attempt('Settings', () => store.get?.(), {})]);
    const isRepo = of.startsWith('repo:');
    const sample = !of && !list.length && allSites.length > 0 && allSites.every((s) => s.demo) ? `site:${allSites[0].id}` : '';
    const got = await feed.get(of && !isRepo ? { of } : sample ? { of: sample } : {}).catch((err) => {
      if (err instanceof ValidationError) throw err;
      errors.push(`News: ${err.message}`);
      return { items: [], warnings: [], openSource: [], errors: [] };
    });
    // Once there's something of your own, the sample site's made-up days aren't news.
    if (!of && !sample) got.items = got.items.filter((x) => !x.product?.demo);
    const today = got.today || localDay(now());

    // GitHub, as it was last synced: who spoke last on each question, and the last 7 days' stars.
    const path = githubDbPath();
    const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    const talk = await attempt('GitHub', () => path && githubLastWords(path), {});
    const repos = await attempt('GitHub', () => path && githubRepoSeries(path, null, { start: week[0], end: today, dates: week }), null);
    const shown = repos ? repos.filter((r) => showsOnHome(r, saved.homeRepos, talk.login)).map((r) => r.name) : (got.openSource || []).map((r) => r.name);
    const all = productList({ sites: allSites, products: list, shown });
    if (isRepo && !shown.includes(of.slice(5))) throw nobody();

    const ownerOf = (repo) => {
      const p = list.find((x) => x.repos?.includes(repo) && (!of || isRepo || of === `product:${x.id}` || of === `site:${x.siteId}`));
      const key = isRepo ? (of.slice(5) === repo ? of : '') : p ? (allSites.some((s) => s.id === p.siteId) ? `site:${p.siteId}` : `product:${p.id}`) : !of && shown.includes(repo) ? `repo:${repo}` : '';
      return key ? all.find((x) => x.key === key) || { key, label: repo.split('/').pop(), site: '', host: '' } : null;
    };
    // The week on GitHub, on what is yours: who gave a star, who raised a pull request, and the downloads.
    const mineOf = (rows) => rows.map((x) => ({ ...x, name: ownerOf(x.repo)?.label })).filter((x) => x.name);
    const { stars, starred } = await attempt('GitHub', () => path && weekStars(path, repos || [], week), { stars: [], starred: [] });
    const git = await attempt('GitHub', () => path && {
      stars: mineOf(stars),
      starred: mineOf(starred),
      pulls: mineOf(githubPulls(path, week[0], today)).filter((p) => p.author && !isBot(p.author) && p.author.toLowerCase() !== (talk.login || '').toLowerCase()),
      downloads: mineOf((repos || []).map((r) => ({ repo: r.name, n: r.downloads, all: r.downloadsTotal }))),
      releases: githubReleaseDownloads(path, (repos || []).filter((r) => r.downloads > 0).map((r) => r.name)),
    }, {});

    const heard = new Map((await attempt('Visits', () => history?.status().sites, [])).map((r) => [r.site, r]));
    const mine = all.filter((p) => p.site && (!of || p.key === of));
    const last = addDays(today, -1);
    const newcomers = attempt('Your databases', () => readNewcomers({ metrics, products: mine, today, told: got.items }), { items: [], errors: [] });
    const sites = await Promise.all(mine.map(async (p) => {
      // Kept days only. A few more than the line goes back: Google may be days late.
      const read = await attempt(p.label, () => calendar.metrics({ site: p.site, from: addDays(last, -(LINE_BACK + 5)), to: today }), { days: [] });
      errors.push(...(read.errors || []).map((e) => `${e.site}: ${e.message}`));
      const saw = allSites.find((s) => s.id === p.site);
      return { ...p, measured: Boolean(saw.demo || saw.propertyId || read.days.some((d) => Number.isFinite(d.sessions))), from: heard.get(p.site)?.from || 'Google', ...siteDays({ got: read, heard: heard.get(p.site), today }) };
    }));
    const up = await attempt('Uptime', () => uptime?.(allSites.filter((s) => mine.some((p) => p.site === s.id))), new Map());

    // Posts something happened to since yesterday, each for the product it's about.
    const productOf = (p) => all.find((x) => (p.site && x.key === `site:${p.site}`) || (p.product && x.key === `product:${p.product}`)) || null;
    const talked = (await attempt('Posts', () => posts?.news(new Date(`${last}T00:00:00`).getTime()), [])).map((p) => ({ ...p, of: productOf(p) })).filter((p) => !of || p.of?.key === of);

    const counted = await newcomers;
    errors.push(...counted.errors);
    const part = isRepo ? { ...got, items: ofRepo(got.items, of), warnings: (got.warnings || []).filter((w) => w.product.key === of) } : { ...got, items: [...counted.items, ...got.items].sort((a, b) => b.date.localeCompare(a.date)) };
    // What anybody can see about each product: its listings as they were last checked, and its stars.
    const tracked = new Map((saved.extensions || []).map((x) => [x.id, x]));
    const apps = all.filter((p) => !of || p.key === of).map((p) => {
      const parts = list.filter((x) => p.key === `product:${x.id}` || (p.site && x.siteId === p.site));
      const names = p.key.startsWith('repo:') ? [p.key.slice(5)] : parts.flatMap((x) => x.repos || []);
      return { product: p, listings: [...new Set(parts.flatMap((x) => x.extensionIds || []))].map((id) => tracked.get(id)).filter(Boolean), repos: (repos || []).filter((r) => names.includes(r.name)) };
    });
    const answer = buildHome({ of, today, all, feed: part, sites, uptime: up, talk, git, posts: talked, ownerOf, usage: saved.fly?.usage, apps, errors: [...(got.errors || []), ...errors] });
    const at = answer.cards.findIndex((c) => c.id === 'quiet');
    // Nothing at all to say about a website: at least since when it has its name.
    if (at >= 0 && registeredOn && !answer.errors.length) {
      const soon = (p) => Promise.race([registeredOn(p.host), new Promise((done) => { setTimeout(done, WAIT, '').unref?.(); })]).catch(() => '');
      const found = (await Promise.all(mine.filter((p) => p.host && !p.demo).slice(0, 2).map(async (product) => ({ product, date: await soon(product) })))).filter((x) => x.date && daysBetween(x.date, today) >= 0);
      answer.cards.splice(at + 1, 0, ...found.map(({ product, date }) => domainCard(date, { product, today })));
    }
    return answer;
  }
  return { home };
}

export const phoneHomeRoutes = ({ phoneHome }) => [
  ['GET', /^\/api\/phone\/home$/, async ({ query }) => phoneHome.home({ site: query.get('site') || 'all', of: query.get('of') || undefined })],
];
