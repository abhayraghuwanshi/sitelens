// Two cards with what people did listed under them: a post of yours that got something new, and GitHub.
import { githubStarDays } from './github.mjs';
import { crowd, dayName, eachText, firstWords, inWords, line, listed, localDay, num, openItem, openNumber, openPost, openThing, post, sentences, some } from './phone-home-words.mjs';

const UNDER = 3; // people named under one thing
const LIKES = { reddit: 'upvote', ph: 'upvote', hn: 'point', lobsters: 'point' };
const moreLine = (n, one, open = null) => (n > 0 ? [line({ id: 'more', title: `${inWords(n).replace(/^./, (x) => x.toUpperCase())} more ${n === 1 ? one : `${one}s`}`, open })] : []);

// p: one of posts.news(), and `of`: the product it's for. The post in its own words, and under it who said what.
export function postNews(p, { today }) {
  const n = p.comments;
  const like = some(p.likes, LIKES[p.platform] || 'like');
  const visit = some(p.came, 'visit');
  const open = openPost(p.id);
  const alone = p.said.length === 1 && n === 1;
  const title = alone ? `${p.said[0].by} wrote under your post` : n ? `${num(n)} new comment${n === 1 ? '' : 's'} on your post` : `Your post got ${p.likes ? like : visit}`;
  const rest = [n && p.likes && `${like}`, (n || p.likes) && p.came && visit].filter(Boolean);
  return post({
    id: `post:${p.id}`, product: p.of || {}, name: p.of?.label || p.place, logo: p.logo, when: dayName(localDay(p.at), today), title,
    quote: firstWords(p.text || p.title, 160), open,
    under: [
      ...p.said.slice(0, UNDER).map((c) => line({ id: c.id, title: c.by, sub: firstWords(c.text, 140), open })),
      ...moreLine(p.said.length - UNDER, 'comment', open),
      ...(rest.length ? [line({ id: 'rest', title: `And ${listed(rest)}`, open })] : []),
    ],
  });
}

// Who gave a star in `week` (its days), and how many each repo got. `repos`: githubRepoSeries over those days.
// Just connected, the days before aren't counted yet, but who gave a star says when.
export function weekStars(path, repos, week) {
  const starred = githubStarDays(path, null, week).people.filter((p) => p.at >= week[0]);
  return { starred, stars: repos.map((r) => ({ repo: r.name, n: Math.max(r.starsGained, starred.filter((p) => p.repo === r.name).length) })) };
}

// The last 7 days on GitHub. stars: [{ repo, name, n }], starred: [{ repo, login, at }], pulls: [{ repo, name, number, title,
// author, state, date }] by others, downloads: [{ repo, name, n, all }], releases: [{ repo, tag, n }]. → { id, downloads, pulls, card } or null.
export function gitCard({ stars = [], starred = [], pulls = [], downloads = [], releases = [] }, { own, site = 'all', today }) {
  const got = stars.filter((s) => s.n > 0).sort((a, b) => b.n - a.n);
  const loads = downloads.filter((d) => d.n > 0).sort((a, b) => b.n - a.n);
  if (!got.length && !pulls.length && !loads.length) return null;
  const n = got.reduce((a, s) => a + s.n, 0);
  const total = loads.reduce((a, d) => a + d.n, 0);
  const one = got.length === 1;
  const art = n ? crowd(n, { pose: 'star' }) : null;
  const each = !n ? '' : one ? eachText(art) : art.each > 1 ? `Each figure stands for about ${num(art.each)} stars.` : '';
  const who = [...new Set(pulls.map((p) => p.author))];
  const names = [...new Set((n ? got : pulls.length ? pulls : loads).map((x) => x.name))];
  const title = n ? (one ? `${n === 1 ? 'Somebody' : `${num(n)} people`} gave you a star` : `You got ${num(n)} new stars`)
    : pulls.length ? (who.length === 1 ? `${who[0]} raised ${pulls.length === 1 ? 'a pull request' : `${inWords(pulls.length)} pull requests`}` : `${num(who.length)} people raised pull requests`)
      : some(total, 'download');
  const graph = openNumber(site, 'stars');
  const people = n ? [...new Set(starred.map((p) => p.login))].slice(0, Math.min(n, UNDER)) : [];
  const all = loads.reduce((a, d) => a + d.all, 0);
  const files = releases.filter((r) => loads.some((d) => d.repo === r.repo)).slice(0, 12);
  return {
    id: n ? 'stars' : 'github', downloads: total,
    pulls: new Set(pulls.map((p) => `${p.repo}#${p.number}`)),
    card: post({
      id: n ? 'stars' : 'github', name: 'GitHub', logo: 'github', when: 'last 7 days', title,
      text: sentences(own ? 'On GitHub.' : `On GitHub, for ${listed(names)}.`, each), art, open: n ? graph : null,
      under: [
        ...(people.length ? [line({ id: 'who', title: listed(people), sub: n > people.length ? `And ${num(n - people.length)} more gave you a star` : n === 1 ? `Gave ${names[0]} a star, ${dayName(starred[0].at, today)}` : 'Gave you a star', open: graph })] : []),
        ...pulls.slice(0, UNDER).map((p) => line({ id: `pull:${p.repo}#${p.number}`, title: p.author, sub: `Raised “${firstWords(p.title, 80)}”, ${dayName(p.date, today)}${p.state === 'merged' ? '. Merged' : p.state === 'closed' ? '. Closed' : ''}`, open: openItem({ ...p, by: p.author }) })),
        ...moreLine(pulls.length - UNDER, 'pull request').map((r) => ({ ...r, id: 'more-pulls' })),
        ...(total ? [line({ id: 'downloads', title: some(total, 'download'), sub: `${num(all)} in all`, open: files.length ? openThing({ title: 'Downloads', sub: `${num(total)} in the last 7 days`, rows: files.map((r) => ({ title: `${loads.length > 1 ? `${r.repo.split('/').pop()} ` : ''}${r.tag}`, sub: `${some(r.n, 'download')} in all` })), url: `https://github.com/${loads[0].repo}/releases`, place: 'GitHub' }) : null })] : []),
      ],
    }),
  };
}
