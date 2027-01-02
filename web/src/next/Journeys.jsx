import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { SiteIcon } from '../components/SiteIcon.jsx';
import { api, qs } from '../api.js';
import { parseHash, useAsync, navigate } from '../hooks.js';
import { useBackCloses } from './trail.js';
import { Loading, ErrorState, Segmented } from '../components/ui.jsx';
import { Page } from './Page.jsx';
import { Marked } from '../components/Marks.jsx';
import { Editor, labeller } from '../pages/Funnels.jsx';
import { Retention, weekly } from '../pages/Retention.jsx';

// Journeys: one goal at a time. The steps down it, who gets there, and the
// routes that bring people in or lose them — all from BigQuery, so a site's
// leave-out rule applies. Steps are the site's own funnels, or a suggestion
// while it has none; Paths and the raw events sit under Raw data.
const fmt = (v) => Math.round(v || 0).toLocaleString('en-US');
const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '–');
const share = (x) => (x == null || Number.isNaN(x) ? '–' : `${Math.round(x * 100)}%`);
const RANGES = [{ key: '7d', label: '7 days' }, { key: '28d', label: '28 days' }, { key: '90d', label: '90 days' }];

// A referrer host or utm_source, as a person would name it.
const FAMILIES = [
  [/^\(direct\)$/, 'No referrer'],
  [/google\./, 'Google'], [/^google$/, 'Google'],
  [/bing\./, 'Bing'], [/^bing$/, 'Bing'],
  [/duckduckgo/, 'DuckDuckGo'], [/baidu/, 'Baidu'], [/yandex/, 'Yandex'], [/ecosia/, 'Ecosia'],
  [/reddit/, 'Reddit'], [/producthunt/, 'Product Hunt'], [/ycombinator/, 'Hacker News'],
  [/chatgpt|openai/, 'ChatGPT'], [/perplexity/, 'Perplexity'], [/gemini\.google|bard\.google/, 'Gemini'], [/claude\.ai/, 'Claude'], [/copilot/, 'Copilot'],
  [/chromewebstore/, 'Chrome Web Store'], [/github/, 'GitHub'], [/^t\.co$|twitter|x\.com/, 'X'], [/linkedin/, 'LinkedIn'], [/youtube/, 'YouTube'],
];
export function family(source, host) {
  const s = String(source || '').toLowerCase();
  if (host && (s === host || s.endsWith(`.${host}`)) || s === 'localhost') return 'Your own site';
  for (const [re, name] of FAMILIES) if (re.test(s)) return name;
  return s.replace(/^www\./, '') || 'No referrer';
}

export const pageName = (path) => (path === '/' ? 'The home page' : !path || path === '(not set)' ? 'No page recorded' : path);

const shortPage = (path) => (path === '/' ? 'Home' : !path || path === '(not set)' ? 'No page' : path);
const lower = (s) => String(s || '').toLowerCase();

// A step's name: the site's goal label for an event, the page for a page.
function stepLabel(step, goals) {
  if (step.kind === 'page') return shortPage(step.value);
  return goals.find((g) => g.source === 'event' && g.match === step.value)?.label || step.value.replace(/_/g, ' ');
}
const stepKind = (step) => `${step.kind === 'event' ? 'event' : 'page'} ${step.value}`;

const WHO = [{ key: 'source', label: 'Source' }, { key: 'system', label: 'Device' }, { key: 'browser', label: 'Browser' }, { key: 'country', label: 'Country' }];

// Answers are kept by what was asked, so one journey's numbers never show under another's
// name, and going back to a journey shows it at once while it's read again.
const seen = new Map();
const asking = new Map(); // the same question asked twice at once is sent once
function useKept(key, load) {
  const got = useAsync(async () => {
    if (!key) return null;
    if (!asking.has(key)) asking.set(key, load().finally(() => asking.delete(key)));
    const data = await asking.get(key);
    seen.delete(key);
    seen.set(key, data);
    if (seen.size > 60) seen.delete(seen.keys().next().value);
    return { key, data };
  }, [key]);
  const data = (got.data?.key === key ? got.data.data : key && seen.get(key)) || null;
  return { data, error: data ? null : got.error, reload: got.reload };
}

// Holds a card at the height it last had while its next answer loads, so the page doesn't jump.
function Held({ ready, children }) {
  const box = useRef(null);
  const height = useRef(160);
  useLayoutEffect(() => { if (ready && box.current) height.current = box.current.offsetHeight; });
  return ready ? <div ref={box}>{children}</div> : <Loading height={height.current} />;
}

const keyOf = (steps) => steps.map((x) => `${x.kind}:${x.value}`).join(',');
const useSteps = (site, range, steps, on) => useKept(on ? `steps|${site.id}|${range}|${keyOf(steps)}` : '',
  () => api.post(`/sites/${site.id}/warehouse/funnel`, { range, steps }));

export function JourneysPage({ site, params }) {
  const wanted = params.get('range') || '28d';
  const range = RANGES.some((r) => r.key === wanted) ? wanted : '28d';
  const config = useAsync(() => api.get(`/sites/${site.id}/config`).catch(() => null), [site.id]);
  const goals = config.data?.config?.goals || [];
  const main = goals.find((g) => g.source === 'event' && g.role === 'outcome');
  const declared = config.data?.config?.funnels || [];
  const suggestions = useAsync(() => (site.modes?.warehouse ? api.get(`/sites/${site.id}/warehouse/funnel-suggestions${qs({ range })}`).catch(() => null) : null), [site.id, range, site.modes?.warehouse]);
  // The site's own funnel for this outcome first; a suggestion while it has none.
  const wantedFunnel = (list) => list.find((f) => f.steps?.at(-1)?.kind === 'event' && f.steps.at(-1).value === main?.match);
  const chosen = wantedFunnel(declared) || wantedFunnel(suggestions.data?.funnels || []) || declared[0] || suggestions.data?.funnels?.[0];
  const picks = [
    ...(declared || []).map((f) => ({ key: `yours:${f.name}`, name: f.name, steps: f.steps, from: 'yours' })),
    ...((suggestions.data?.funnels) || []).map((f) => ({ key: `suggested:${f.name}:${f.goal}`, name: f.name, steps: f.steps, from: 'suggested', why: f.why })),
  ];
  const [pickKey, setPickKey] = useState(null);
  const viewing = pickKey ? picks.find((p) => p.key === pickKey) || null : null;
  const steps = viewing?.steps || chosen?.steps || [];
  const activeKey = viewing?.key || picks.find((p) => JSON.stringify(p.steps) === JSON.stringify(steps))?.key;
  const [draft, setDraft] = useState(null);
  const [editing, setEditing] = useState(false);
  useBackCloses(() => setEditing(false), editing);
  const edit = params?.get('edit') === '1';
  const editingMode = editing || edit;
  const effSteps = draft || steps;
  const stepsKey = keyOf(effSteps);

  // The whole page is about the journey picked: what counts as getting there is its last step.
  const end = effSteps.at(-1);
  const outcome = main && end?.kind === 'event' ? { match: end.value, label: stepLabel(end, goals) } : main;
  const ready = main && effSteps.length > 0;
  const base = `${site.id}|${range}|${outcome?.match}`;

  const funnel = useSteps(site, range, effSteps, ready);
  const [who, setWho] = useState('source');
  const segments = useKept(ready ? `who|${base}|${who}|${stepsKey}` : '',
    () => api.get(`/sites/${site.id}/warehouse/segments${qs({ range, by: who, outcome: outcome.match, steps: stepsKey })}`));
  const routes = useKept(ready ? `routes|${base}` : '',
    () => api.get(`/sites/${site.id}/warehouse/routes${qs({ range, outcome: outcome.match, limit: 60 })}`));

  const events = useAsync(() => (site.modes?.warehouse ? api.get(`/sites/${site.id}/warehouse/events${qs({ range })}`).catch(() => null) : null), [site.id, range, site.modes?.warehouse]);

  let body;
  if (!site.modes?.warehouse) body = <p class="muted">Journeys read each visit from the site’s GA4 BigQuery export. Connect it in the site’s settings to see them.</p>;
  else if (config.error) body = <ErrorState error={config.error} onRetry={config.reload} />;
  else if (!config.data) body = <Loading height={300} />;
  else if (!main) body = <NoOutcome site={site} />;
  else if (!steps.length && !suggestions.data && !suggestions.error) body = <Loading height={240} />;
  else if (!steps.length) body = <NoSteps site={site} range={range} />;
  else {
    // Until the numbers are in, the journey's own steps show, without any.
    const shown = funnel.data?.steps || effSteps;
    const first = shown[0]?.sessions || 0;
    // Sources and routes count a visit that reached the goal by any way, so their average
    // does too; the steps above count only visits that went through them in order.
    const all = segments.data?.segments || [];
    const total = segments.data?.total || {
      sessions: all.reduce((a, x) => a + (x.sessions || 0), 0),
      converted: all.reduce((a, x) => a + (x.converted || 0), 0),
    };
    const average = total.sessions ? total.converted / total.sessions : null;
    body = (
      <div class="nx-jpage">
        {picks.length > 1 && (
          <nav class="nx-jcards" aria-label="Journeys">
            {picks.map((p) => (
              <JourneyCard key={p.key} site={site} range={range} pick={p} goals={goals} active={p.key === activeKey}
                onPick={() => { setDraft(null); setPickKey(p.key); }} />
            ))}
          </nav>
        )}
        {funnel.error ? <ErrorState error={funnel.error} onRetry={funnel.reload} />
          : !funnel.data ? <p class="nx-lede muted" role="status">Reading this journey…</p>
          : first > 0 ? <p class="nx-lede"><Answer steps={shown} goals={goals} outcome={outcome} /></p>
          : <p class="muted">No visits reached the first step in this period. Try a longer range, or edit the steps.</p>}
        {!funnel.error && (first > 0 || !funnel.data) && <Stairs steps={shown} waiting={!funnel.data} goals={goals} site={site} range={range} outcome={outcome} onEdit={() => setEditing(true)} />}
        <div class="nx-jpair">
          <WhoGetsThere site={site} who={who} setWho={setWho} data={segments} steps={effSteps} goals={goals} outcome={outcome} average={average} />
          <RoutesCard site={site} data={routes} outcome={outcome} average={average} range={range} />
        </div>
        <ComesBack site={site} range={range} open={params.get('tab') === 'retention' || parseHash().parts[2] === 'retention'} />
        <RawCard site={site} range={range} events={events} steps={effSteps} />
      </div>
    );
  }

  return (
    <Page title="Journeys" sub="How people get to your goal, where they stop, and who comes back"
      time={<Segmented label="Period" value={range} options={RANGES} onChange={(key) => navigate(`/site/${site.id}/journeys?range=${key}`)} />}
      actions={
        <span class="nx-head-ctl">
          {outcome && <span class="chip" title="What this journey ends with">{outcome.label}</span>}
          <button class="btn" type="button" onClick={() => setEditing(true)}>Edit steps</button>
        </span>
      }>
      {editingMode ? (
        <Editor
          site={site}
          steps={effSteps}
          setSteps={setDraft}
          apply={() => { setEditing(false); }}
          declared={declared}
          eventNames={(events.data?.events || []).map((e) => e.name)}
          run={effSteps}
          label={labeller(goals)}
        />
      ) : body}
    </Page>
  );
}

// One journey as a card: how many make it, out of how many, and its shape. A suggested one
// is read only once it's opened, so the page asks BigQuery for no more than your own journeys.
function JourneyCard({ site, range, pick, goals, active, onPick }) {
  const got = useSteps(site, range, pick.steps, active || pick.from === 'yours');
  const steps = got.data?.steps;
  const first = steps?.[0]?.sessions || 0;
  const last = steps?.at(-1)?.sessions || 0;
  return (
    <button type="button" class={`nx-jcard${active ? ' active' : ''}`} aria-pressed={active} title={pick.why} onClick={onPick}>
      <span class="nx-jcard-name">{pick.name}</span>
      <span class="nx-jcard-mid">
        <b>{steps ? pct(last, first) : pick.from === 'yours' || active ? (got.error ? '–' : '…') : '–'}</b>
        {steps && first > 0 && <span class="nx-jcard-bars" aria-hidden="true">{steps.map((x, i) => <i key={i} style={{ height: `${Math.max(6, (x.sessions / first) * 100)}%` }} />)}</span>}
      </span>
      <small>{steps ? `${fmt(last)} of ${fmt(first)} · ${lower(stepLabel(pick.steps.at(-1), goals))}` : got.error ? 'Couldn’t read this one' : pick.from === 'suggested' && !active ? 'Suggested · open to read' : 'Reading…'}</small>
    </button>
  );
}

// The answer first: how many get there, and the one place most are lost.
function Answer({ steps, goals, outcome }) {
  const first = steps[0]?.sessions || 0;
  const last = steps.at(-1)?.sessions || 0;
  const gaps = steps.slice(1).map((s, i) => ({ i, lost: (steps[i].sessions || 0) - (s.sessions || 0) }));
  const worst = gaps.reduce((a, b) => (b.lost > a.lost ? b : a), gaps[0] || { i: 0, lost: 0 });
  const before = steps[worst.i + 1];
  if (!last) return <>None of the <b>{fmt(first)}</b> visits that started reached “{lower(outcome.label)}”.{worst.lost > 0 && before && <> Most stopped before “{stepLabel(before, goals)}”.</>}</>;
  const oneIn = Math.round(first / last);
  const rate = pct(last, first);
  return (
    <>
      <b>{oneIn > 1 ? `1 in ${oneIn}` : rate}</b> visitors reach “{lower(outcome.label)}” ({rate}).
      {before && worst.lost > 0 && <> You lose the most before “{stepLabel(before, goals)}”: <b>{pct(worst.lost, steps[worst.i].sessions)}</b> never get there.</>}
    </>
  );
}

// Home's line for one site: its own funnel over 28 days, in a sentence. Sites with no
// funnel (or no warehouse) have no line.
export function JourneyLine({ site, empty = null }) {
  const config = useAsync(() => api.get(`/sites/${site.id}/config`).catch(() => null), [site.id]);
  const goals = config.data?.config?.goals || [];
  const funnels = config.data?.config?.funnels || [];
  const main = goals.find((g) => g.source === 'event' && g.role === 'outcome');
  const funnel = funnels.find((f) => f.steps.at(-1).value === main?.match) || funnels[0];
  const run = useAsync(() => (funnel ? api.post(`/sites/${site.id}/warehouse/funnel`, { range: '28d', steps: funnel.steps }) : null), [site.id, JSON.stringify(funnel?.steps)]);
  if (!config.data || !funnel) return config.loading ? null : empty;
  const steps = run.data?.steps || [];
  return (
    <a class="nx-home-site journey" href={`#/site/${site.id}/journeys`}>
      <span class="nx-home-sname"><SiteIcon site={site} /><span><b>{site.label}</b><small class="muted">{funnel.name}</small></span></span>
      <span class="nx-home-sline">
        {run.error ? 'Couldn’t read this one just now.' : !run.data ? 'Reading…'
          : !steps[0]?.sessions ? 'No visits reached the first step.'
          : <Answer steps={steps} goals={goals} outcome={{ label: stepLabel(steps.at(-1), goals) }} />}
      </span>
      <span class="nx-home-go">See the journey →</span>
    </a>
  );
}

// Steps to the goal in one row of numbers: how many got to each, and how many left after it.
export function Stairs({ steps, goals, site, range, outcome, bare, onEdit, waiting = false }) {
  const first = steps[0]?.sessions || 0;
  const content = (
    <>
      <ol class="nx-steps">
        {steps.map((s, i) => {
          const next = steps[i + 1];
          const lost = next ? s.sessions - next.sessions : 0;
          return (
            <li key={i}>
              <span class="nx-step-name" title={stepKind(s)}>{stepLabel(s, goals)}</span>
              <b>{waiting ? '…' : fmt(s.sessions)}</b>
              <small>{waiting ? '\u00a0' : i ? `${pct(s.sessions, first)} of all` : 'everyone'}</small>
              {next && !waiting && lost > 0
                ? <a class="nx-left" href={stopHref(site, range, s)} title="See where they went">{fmt(lost)} left ({pct(lost, s.sessions)}) →</a>
                : <span class="nx-left">{'\u00a0'}</span>}
            </li>
          );
        })}
      </ol>
      <p class="note">Steps for “{outcome.label}” come from the site’s file or a suggestion. {onEdit ? (
        <a href={`#/site/${site.id}/journeys?tab=funnels&range=${range}&edit=1`} onClick={(e) => { e.preventDefault(); onEdit(); }}>Edit steps</a>
      ) : (
        <a href={`#/site/${site.id}/journeys?tab=funnels&range=${range}&edit=1`}>Edit steps</a>
      )}</p>
    </>
  );
  if (bare) return <>{content}</>;
  return (
    <section class="card card-plain" aria-label="Steps to the goal">
      {content}
    </section>
  );
}

// Where a leak go: page steps open the Sessions flow from that page; event
// steps open the sessions that fired it.
function stopHref(site, range, step) {
  const filter = step.kind === 'page' ? `path=${encodeURIComponent(step.value)}` : `converted=${encodeURIComponent(step.value)}`;
  return `#/site/${site.id}/raw?tab=paths&range=${range}&${filter}`;
}

// One row per source / device / browser / country: the same steps, counted for
// that segment, beside the average.
function WhoGetsThere({ site, who, setWho, data, steps, goals, outcome, average }) {
  const rows = mergeSegments(data.data?.segments || [], who, site, steps.length);
  return (
    <section class="card card-plain" aria-label="Who gets there">
      <div class="nx-jsum-bar">
        <h2 class="nx-h2">Who gets there <span class="nx-h2-sub">{average == null ? '' : `${share(average)} of all visits, by any route`}</span></h2>
        <Segmented label="Compare by" value={who} options={WHO} onChange={setWho} />
      </div>
      {data.error ? <ErrorState error={data.error} onRetry={data.reload} />
        : <Held ready={Boolean(data.data)}>{!rows.length ? <p class="muted">No visits in this period.</p>
        : (
          <div class="nx-who" role="table" aria-label={`Visits and ${outcome.label} by ${who}`}>
            <div class="nx-who-row nx-who-head" role="row">
              <span role="columnheader" /><span role="columnheader">Each step</span>
              <span class="nx-num" role="columnheader">Visits</span>
              <span class="nx-num" role="columnheader">Get there</span>
              <span role="columnheader" />
            </div>
            {rows.map((x) => {
              const rate = x.sessions ? x.converted / x.sessions : 0;
              const better = rate >= average * 1.1;
              const worse = rate <= average * 0.9;
              const tip = steps.map((s, i) => `${stepLabel(s, goals)} ${fmt(x.steps[i])}`).join(' · ');
              return (
                <div class="nx-who-row" role="row" key={x.name}>
                  <span role="cell"><Marked kind={who === 'source' ? 'source' : who === 'country' ? 'country' : 'browser'} name={x.name}>{x.name}</Marked></span>
                  <span class="nx-who-bars" role="cell" title={tip} aria-label={tip}>
                    {x.steps.map((n, i) => <i key={i} style={{ height: `${Math.max(3, (n / Math.max(1, x.sessions)) * 22)}px` }} />)}
                  </span>
                  <span class="nx-num" role="cell">{fmt(x.sessions)}</span>
                  <b class="nx-num" role="cell">{pct(x.converted, x.sessions)}</b>
                  <span class={`nx-num ${better ? 'good' : worse ? 'bad' : 'muted'}`} role="cell">{better ? 'better' : worse ? 'worse' : 'average'}</span>
                </div>
              );
            })}
          </div>
        )}</Held>}
    </section>
  );
}

// Sources arrive as exact hosts; roll them up by the family people recognise.
function mergeSegments(list, who, site, stepCount) {
  const map = new Map();
  for (const x of list) {
    const name = who === 'source' ? family(x.name, site.host) : x.name;
    const row = map.get(name) || { name, sessions: 0, converted: 0, steps: Array.from({ length: stepCount }, () => 0) };
    row.sessions += x.sessions || 0;
    row.converted += x.converted || 0;
    (x.steps || []).forEach((n, i) => { row.steps[i] = (row.steps[i] || 0) + n; });
    map.set(name, row);
  }
  return [...map.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 8);
}

// Where they came from › where they landed › where they went, and how often
// that route turned into the goal.
function RoutesCard({ site, data, outcome, average: overall }) {
  const [sort, setSort] = useState('best');
  const all = (data.data?.routes || []).map((r) => ({ ...r, rate: r.sessions ? r.converted / r.sessions : 0 })).filter((r) => r.sessions >= 3);
  // Until the site's average is in (or if it can't be read), compare routes with each other.
  const average = overall ?? all.reduce((a, r) => a + r.converted, 0) / Math.max(1, all.reduce((a, r) => a + r.sessions, 0));
  const rows = all
    .sort(sort === 'best'
      ? (a, b) => b.converted - a.converted || b.rate - a.rate || b.sessions - a.sessions
      : (a, b) => a.rate - b.rate || b.sessions - a.sessions)
    .slice(0, 5);
  return (
    <section class="card card-plain" aria-label="Routes">
      <div class="nx-jsum-bar">
        <h2 class="nx-h2">Routes <span class="nx-h2-sub">came from › landed › went</span></h2>
        <Segmented label="Routes" value={sort} options={[{ key: 'best', label: 'Bring the most' }, { key: 'leaky', label: 'Lose the most' }]} onChange={setSort} />
      </div>
      {data.error ? <ErrorState error={data.error} onRetry={data.reload} />
        : <Held ready={Boolean(data.data)}>{!rows.length ? <p class="muted">No routes with enough visits in this period.</p>
        : (
          <div class="nx-routes" role="table" aria-label="Routes">
            <div class="nx-route nx-route-head" role="row">
              <span role="columnheader" /><span class="nx-num" role="columnheader">Visits</span>
              <span class="nx-num" role="columnheader">{outcome.label}</span><span class="nx-num" role="columnheader">Rate</span>
            </div>
            {rows.map((r, i) => (
              <div class="nx-route" role="row" key={i}>
                <span class="nx-rpath" role="cell">
                  {[family(r.source, site.host), ...r.path].map((p, j) => [j > 0 && <span class="nx-sep" key={`p${j}`}>›</span>, <span class="nx-rc" key={`c${j}`}>{j === 0 ? p : shortPage(p)}</span>]).flat()}
                  <span class="nx-sep">›</span>
                  <span class={`nx-rc ${r.rate >= average ? 'ok' : 'no'}`}>{r.rate >= average ? outcome.label : 'mostly left'}</span>
                </span>
                <span class="nx-num" role="cell">{fmt(r.sessions)}</span>
                <span class="nx-num" role="cell">{fmt(r.converted)}</span>
                <b class={`nx-num ${r.rate >= average ? 'good' : 'bad'}`} role="cell">{(r.rate * 100).toFixed(1)}%</b>
              </div>
            ))}
          </div>
        )}</Held>}
    </section>
  );
}

// Do they come back: of the people who first came in a given week, how many were seen
// again each week after. Read once it's scrolled to; the week-by-week table opens below.
function ComesBack({ site, range: picked, open }) {
  const box = useRef(null);
  const [near, setNear] = useState(open);
  const [all, setAll] = useState(open);
  // A week isn't long enough to see anyone return.
  const range = picked === '7d' ? '28d' : picked;
  useEffect(() => {
    if (near || !box.current) return undefined;
    const eye = new IntersectionObserver((seenIt) => seenIt.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '200px' });
    eye.observe(box.current);
    return () => eye.disconnect();
  }, [near]);
  const data = useKept(near ? `back|${site.id}|${range}` : '', () => api.get(`/sites/${site.id}/warehouse/cohorts${qs({ range })}`));
  useEffect(() => { if (open && data.data) box.current?.scrollIntoView({ block: 'start' }); }, [open, Boolean(data.data)]);
  const weeks = (data.data?.cohorts.length ? weekly(data.data).avg : []).filter(Boolean).slice(0, 6);
  const next = weeks[1];
  const last = weeks.length > 2 ? weeks.at(-1) : null;
  return (
    <>
      <section class="card card-plain" aria-label="Who comes back" ref={box}>
        <div class="nx-jsum-bar">
          <h2 class="nx-h2">Who comes back <span class="nx-h2-sub">new visitors, last {RANGES.find((r) => r.key === range).label}</span></h2>
          {next && <button type="button" class="btn" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Hide the weeks' : 'See every week'}</button>}
        </div>
        {data.error ? <ErrorState error={data.error} onRetry={data.reload} />
          : <Held ready={Boolean(data.data)}>{!weeks.length ? <p class="muted">No new visitors in this period.</p>
          : !next ? <p class="muted">Needs two weeks of data before anyone can come back.</p>
          : (
            <>
              <p class="nx-back-say"><b>{share(next.rate)}</b> come back the week after their first visit.{last && <> After {weeks.length - 1} weeks, <b>{share(last.rate)}</b> still do.</>}</p>
              <ol class="nx-steps">
                {weeks.slice(1).map((w, i) => (
                  <li key={i}>
                    <span class="nx-step-name">{i ? `${i + 1} weeks later` : 'The week after'}</span>
                    <b>{share(w.rate)}</b>
                    <small>{fmt(w.users)} of {fmt(w.size)}</small>
                  </li>
                ))}
              </ol>
            </>
          )}</Held>}
      </section>
      {all && next && <Retention site={site} range={range} embedded />}
    </>
  );
}

// The raw data under it all: the events the site sent, this journey's first, and where to read more.
function RawCard({ site, range, events, steps }) {
  const inJourney = (e) => steps.some((x) => x.kind === 'event' && x.value === e.name);
  const list = [...(events.data?.events || [])].sort((a, b) => inJourney(b) - inJourney(a) || b.events - a.events).slice(0, 6);
  const raw = (tab, more = '') => `#/site/${site.id}/raw?tab=${tab}&range=${range}${more}`;
  return (
    <section class="card card-plain" aria-label="Raw data">
      <div class="nx-jsum-bar"><h2 class="nx-h2">Raw data <span class="nx-h2-sub">every event behind these numbers</span></h2></div>
      <div class="nx-raw">
        <div class="nx-raw-list">
          {events.loading && !events.data ? <Loading height={160} />
            : !list.length ? <p class="muted">Couldn’t read the events for this period.</p>
            : list.map((e) => (
              <a key={e.name} class="nx-raw-row" href={raw('events', `&event=${encodeURIComponent(e.name)}`)}>
                <code>{e.name}</code>{inJourney(e) && <span class="nx-fn-tag">in this journey</span>}<b>{fmt(e.events)}</b>
              </a>
            ))}
        </div>
        <div class="nx-raw-list">
          {[['events', 'All events', 'Each event by day, and what was sent with it'],
            ['paths', 'Sessions', 'One visit at a time, page by page'],
            ['sql', 'SQL', 'Ask BigQuery your own question']].map(([tab, name, what]) => (
            <a key={tab} class="nx-raw-row" href={raw(tab)}><span><b>{name}</b><small class="muted">{what}</small></span><span class="nx-raw-go">Open →</span></a>
          ))}
        </div>
      </div>
    </section>
  );
}

function NoOutcome({ site }) {
  return (
    <p class="muted">
      Journeys need an outcome to count.{' '}
      <a href={`#/account?tab=sites&edit=${encodeURIComponent(site.id)}`}>Add a goal event</a> in the site’s settings, like a download or a sign-up.
    </p>
  );
}

function NoSteps({ site, range }) {
  return (
    <p class="muted">
      This site has no funnel steps for its outcome yet.{' '}
      <a href={`#/site/${site.id}/journeys?tab=funnels&range=${range}&edit=1`}>Set the steps</a> — paste the pages people pass through, or name the events.
    </p>
  );
}


