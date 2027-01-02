import { useEffect, useRef, useState } from 'preact/hooks';
import { formatRelative } from '@shared/format.js';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Loading, ErrorState } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { BrandIcon, hasBrand } from '../components/BrandIcon.jsx';
import { SiteIcon } from '../components/SiteIcon.jsx';
import { Logo } from '../components/Logo.jsx';
import { Chat } from './Chat.jsx';
import { Page, usePhoneWidth } from './Page.jsx';
import { Drawer, hrefWith } from './Drawer.jsx';
import { go, useKept } from './trail.js';
import { isApp } from '../../../shared/stores.js';

// Notifications: what moved, broke or was mentioned, for one site or every site, newest first in one
// list; read ones fold away under "Earlier". One opens in the drawer (?open=<id>) with what it saw
// and a chat about it. The address is still #/inbox.
export const goalValue = (g, v) => (v === null || v === undefined ? '—' : g.metric === 'position' ? `#${Math.round(v * 10) / 10}` : ['ctr', 'rate', 'engagement'].includes(g.metric) ? `${(v * 100).toFixed(1)}%` : Math.round(v).toLocaleString('en-US'));
const alertsChanged = () => dispatchEvent(new Event('alerts-changed'));
const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function Inbox({ site, sites, params }) {
  const phone = usePhoneWidth();
  const feed = useAsync(() => api.get(`/alerts${qs(site ? { site: site.id } : {})}`), [site?.id]);
  const [earlier, setEarlier] = useKept('earlier', false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    const reload = () => feed.reload();
    addEventListener('alerts-changed', reload);
    return () => removeEventListener('alerts-changed', reload);
  }, [feed.reload]);

  const open = params.get('open') || '';
  const close = () => go(hrefWith('open', ''));

  const run = async (kind, fn, say) => {
    setBusy(kind);
    setMsg(null);
    try {
      const r = await fn();
      const text = say?.(r);
      if (text) setMsg(text);
      alertsChanged();
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy('');
    }
  };

  const loading = !feed.data;
  const groups = feed.data ? grouped(feed.data.alerts) : [];
  const items = groups.map((g) => ({ id: g[0].id, at: g[0].at, done: g.every((a) => a.read), group: g })).sort((a, b) => b.at - a.at);
  const now = items.filter((x) => !x.done);
  const past = items.filter((x) => x.done);
  const opened = items.find((x) => x.id === open);
  const failed = feed.data?.lastRun?.errors?.length || 0;

  const markRead = (ids) => run('read', () => api.post('/alerts/read', { ids }));
  const row = (x) => {
    const r = <Row key={x.id} item={x} labels={feed.data?.labels || {}} site={!site && sites.find((s) => s.id === x.group[0].site)} on={open === x.id}
      onRead={!x.done && !phone ? () => markRead(x.group.map((a) => a.id)) : null} />;
    // On a phone, swipe an unread alert left to mark it read.
    return !x.done ? <Swipe key={x.id} label="Read" onAct={() => markRead(x.group.map((a) => a.id))}>{r}</Swipe> : r;
  };

  // Phone: the actions sit top right as icons, like a navigation bar, so only the filters are a row.
  const acts = (
        <>
          <button type="button" class="nx-icon-btn" title="Check for new alerts now" aria-label="Check for new alerts now" disabled={Boolean(busy)}
            onClick={() => run('check', () => api.post('/alerts/run', { digest: true }), (r) => `Checked: ${r.fired.length ? `${r.fired.length} new` : 'nothing new'}${r.errors.length ? `, ${r.errors.length} source${r.errors.length === 1 ? '' : 's'} failed` : ''}.`)}>
            <Icon name="refresh" size={15} />
          </button>
          {now.length > 1 && (
            <button type="button" class={phone ? 'nx-corner-txt' : 'btn'} disabled={Boolean(busy)} onClick={() => markRead(now.flatMap((x) => x.group.map((a) => a.id)))}>Read all</button>
          )}
          <a class="nx-icon-btn" href="#/alerts?view=settings" title="What to notify me about" aria-label="What to notify me about"><Icon name="settings" size={15} /></a>
        </>
  );
  return (
    <Page title="Notifications" sub={loading ? (site ? `What moved on ${site.label}` : 'What moved, on every site') : <Summary now={now} site={site} />}
      corner={phone ? <span class="nx-corner-acts">{acts}</span> : null}
      actions={phone ? null : acts}>
      {feed.data && !feed.data.settings.enabled && (
        <a class="nx-note-line warn" href="#/alerts?view=settings"><Icon name="bell" size={14} /><span><b>Notifications are paused.</b> Nothing is checked in the background.</span><span class="nx-go">Turn on →</span></a>
      )}
      {msg && <p class="muted small m-0" role="status">{msg}</p>}
      {feed.error ? <ErrorState error={feed.error} onRetry={feed.reload} />
        : loading ? <Loading height={240} />
        : (
          <>
            <div class="nx-inbox">
              {now.length ? byWhen(now).map(([l, list]) => <Group key={l} label={l} n={list.length}>{list.map(row)}</Group>) : <AllClear />}
            </div>
            {past.length > 0 && (
              <>
                <button type="button" class="todo-link nx-earlier" aria-expanded={earlier} onClick={() => setEarlier(!earlier)}>
                  {earlier ? 'Hide earlier' : `Earlier · ${past.length} read`}
                </button>
                {earlier && <div class="nx-inbox earlier"><Group label="Read" n={past.length}>{past.map(row)}</Group></div>}
              </>
            )}
            <p class="muted small m-0">
              {feed.data.lastRun ? `Last checked ${formatRelative(feed.data.lastRun.at)}` : 'Not checked yet'} · GitHub, Web Store, databases and Fly.io hourly, GA4 and Search Console daily
              {failed ? <> · <a href={hrefWith('open', 'checks')}>{failed} source{failed === 1 ? '' : 's'} couldn’t be read</a></> : null}
            </p>
          </>
        )}

      {opened && (
        <AlertPanel group={opened.group} label={feed.data.labels[opened.group[0].rule]} site={sites.find((s) => s.id === opened.group[0].site)} onClose={close}
          onRead={() => markRead(opened.group.map((a) => a.id))} />
      )}
      {open === 'checks' && feed.data && (
        <Drawer title="Sources that couldn’t be read" onClose={close}>
          <ul class="nx-plain-list">{feed.data.lastRun?.errors?.map((e) => <li key={e}>{e}</li>)}</ul>
          <p class="muted small">Most of these clear up once the sign-in behind them works again: <a href="#/account">Account</a>.</p>
        </Drawer>
      )}
    </Page>
  );
}

// A row that slides left under a finger to show one action; past 80px, letting
// go does it. A vertical drag scrolls as usual; a drag never counts as a tap.
function Swipe({ label, onAct, children }) {
  const [dx, setDx] = useState(0);
  const start = useRef(null);
  const moved = useRef(false);
  const last = useRef(0); // the latest offset, read on release (state may lag a frame)
  return (
    <div class="nx-swipe">
      <button type="button" class="nx-swipe-act" tabIndex={-1} aria-hidden="true" onClick={onAct}>{label}</button>
      <div class={`nx-swipe-row${start.current ? ' drag' : ''}`} style={dx ? `transform:translateX(${dx}px)` : ''}
        onTouchStart={(e) => { const t = e.touches[0]; start.current = { x: t.clientX, y: t.clientY, side: null }; moved.current = false; }}
        onTouchMove={(e) => {
          const s = start.current;
          if (!s) return;
          const t = e.touches[0];
          const x = t.clientX - s.x;
          const y = t.clientY - s.y;
          if (s.side === null) {
            if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
            s.side = Math.abs(x) > Math.abs(y);
          }
          if (!s.side) return;
          moved.current = true;
          last.current = Math.max(-130, Math.min(0, x));
          setDx(last.current);
        }}
        onTouchEnd={() => { const go = last.current < -80; start.current = null; last.current = 0; setDx(0); if (go) onAct(); }}
        onClickCapture={(e) => { if (moved.current) { e.preventDefault(); e.stopPropagation(); moved.current = false; } }}>
        {children}
      </div>
    </div>
  );
}

// The same rule on the same thing (and `part` of it: its disk, its memory) is one row: the newest alert, earlier ones inside.
export function grouped(alerts) {
  const groups = new Map();
  for (const a of alerts) {
    const key = `${a.rule}:${a.subject?.type}:${a.subject?.id}:${a.site}:${a.part || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  return [...groups.values()];
}

// Where an alert came from, drawn as that service's mark.
const SOURCE = { traffic: 'analytics', search: 'search', issues: 'github', stars: 'github', installs: 'extensions', extUsers: 'extensions', rating: 'extensions' };
function sourceOf(a) {
  if (a.rule === 'mentions') return /reddit/i.test(a.title) ? 'reddit' : /product hunt/i.test(a.title) ? 'producthunt' : 'hn';
  if (isApp(a.subject?.id)) return 'appstore';
  if (hasBrand(a.from)) return a.from;
  return SOURCE[a.rule] || null;
}
// A database or an app that is nearly full or in trouble didn't go up or down.
const needsLook = (a) => a.rule === 'databases' || a.rule === 'hosting';
// The change, pulled out of the title ("+571%", "-14%"), or a plain count; the title keeps the words.
const PCT = /\s*\(?([+\-−]\d[\d,.]*%)\)?/;
function deltaOf(a) {
  const m = a.title.match(PCT);
  if (m) return m[1].replace('-', '−');
  if (['issues', 'stars'].includes(a.rule) && a.change > 0) return `+${a.change}`;
  return null;
}
export function headline(a) {
  let t = a.title;
  const lead = `${a.subject?.label}: `;
  if (a.subject?.label && t.startsWith(lead)) t = t.slice(lead.length);
  t = t.replace(PCT, '').replace(/^Mentioned on [^:]+:\s*/, '');
  return needsLook(a) ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}
const shortName = (label = '') => label.split('/').pop();
const fmtN = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');

// Rows by when they last moved: Today, Yesterday, This week, then older.
function byWhen(list) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const t0 = start.getTime(), dayMs = 864e5;
  const label = (at) => at >= t0 ? 'Today' : at >= t0 - dayMs ? 'Yesterday' : at >= t0 - 6 * dayMs ? 'This week' : at >= t0 - 30 * dayMs ? 'This month' : 'Older';
  const out = [];
  for (const x of list) {
    const l = label(x.at);
    if (out.at(-1)?.[0] === l) out.at(-1)[1].push(x); else out.push([l, [x]]);
  }
  return out;
}

function Group({ label, n, children }) {
  return (
    <section class="nx-igroup" aria-label={label}>
      <h2 class="nx-igh"><span>{label}</span><i>{n}</i></h2>
      <div class="nx-ilist">{children}</div>
    </section>
  );
}

// The line under the page title: how many are new, and which way they lean.
function Summary({ now, site }) {
  const alerts = now.map((x) => x.group[0]);
  const look = alerts.filter(needsLook).length;
  const up = alerts.filter((a) => !needsLook(a) && a.direction === 'up').length;
  const down = alerts.length - look - up;
  if (!now.length) return <span>Nothing new{site ? ` on ${site.label}` : ''}. Kauzl keeps watching.</span>;
  const bits = [
    look > 0 && <span key="l" class="nx-sum warn">{look} need{look === 1 ? 's' : ''} a look</span>,
    up > 0 && <span key="u" class="nx-sum up">{up} went up</span>,
    down > 0 && <span key="d" class="nx-sum down">{down} went down</span>,
  ].filter(Boolean);
  return <span class="nx-sumline"><b>{now.length} new{site ? ` on ${site.label}` : ''}</b>{bits}</span>;
}

function AllClear() {
  return (
    <div class="nx-clear">
      <Logo size={52} title="" />
      <b>All caught up</b>
      <span>Nothing new. The owl checks again on the hour.</span>
    </div>
  );
}

function Row({ item, labels, site, on, onRead }) {
  const cls = `nx-irow${on ? ' on' : ''}${item.done ? ' read' : ''}`;
  const a = item.group[0];
  const up = a.direction === 'up';
  const src = sourceOf(a);
  const delta = deltaOf(a);
  const subj = a.subject?.label && a.subject.label !== site?.label && a.subject.type !== 'site' && a.subject.type !== 'mention' ? shortName(a.subject.label) : null;
  return (
    <div class={cls}>
      <a class="nx-imain" href={hrefWith('open', item.id)}>
        <span class="nx-ico">
          {src ? <BrandIcon name={src} /> : <span class="brand-tile"><Icon name="bell" size={15} /></span>}
          {a.rule !== 'mentions' && !needsLook(a) && <span class={`nx-dir ${up ? 'up' : 'down'}`} aria-label={up ? 'Went up' : 'Went down'}><Icon name="trend" size={10} /></span>}
        </span>
        <span class="nx-ibody">
          <span class="nx-ititle">{headline(a)}</span>
          <span class="nx-imeta">
            {site && <span class="nx-isite"><SiteIcon site={site} />{site.label}</span>}
            {subj && <span>{subj}</span>}
            <span class="nx-rule">{labels[a.rule] || 'Alert'}</span>
            {item.group.length > 1 && <span>{item.group.length - 1} earlier</span>}
          </span>
        </span>
        <span class="nx-iside">
          {delta && <span class={`nx-delta ${up ? 'up' : 'down'}`}>{delta}</span>}
          <small>{formatRelative(a.at)}</small>
        </span>
      </a>
      {onRead && <button type="button" class="nx-iquick" title="Mark read" aria-label="Mark read" onClick={onRead}><Icon name="check" size={14} /></button>}
    </div>
  );
}

function AlertPanel({ group, label, site, onClose, onRead }) {
  const [a, ...earlier] = group;
  const external = a.link?.startsWith('http');
  const iso = new Date(a.at).toISOString().slice(0, 10);
  const up = a.direction === 'up';
  const src = sourceOf(a);
  const delta = deltaOf(a);
  const cmp = ['traffic', 'search', 'extUsers', 'installs'].includes(a.rule) && Number.isFinite(a.value) && Number.isFinite(a.baseline);
  return (
    <Drawer title={a.title} onClose={onClose}>
      <div class="nx-ahero">
        {src ? <BrandIcon name={src} large /> : <span class="brand-tile lg"><Icon name="bell" size={18} /></span>}
        <div>
          {delta ? <span class={`nx-delta big ${up ? 'up' : 'down'}`}>{delta}</span> : <b>{needsLook(a) ? headline(a) : up ? 'Went up' : 'Went down'}</b>}
          <small>{[label || 'Alert', formatRelative(a.at), site?.label].filter(Boolean).join(' · ')}</small>
        </div>
      </div>
      {cmp && (
        <div class="nx-cmp" aria-label="Usual against this time">
          <div><small>Usual</small><b>{fmtN(a.baseline)}{a.rule === 'traffic' || a.rule === 'search' ? <small> / day</small> : null}</b></div>
          <span><Icon name="chevron" size={16} /></span>
          <div><small>This time</small><b class={up ? 'good' : 'bad'}>{fmtN(a.value)}</b></div>
        </div>
      )}
      {a.detail && <p class="nx-why">{a.detail}</p>}
      <div class="nx-btns">
        {a.link && <a class="btn primary" href={a.link} {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}>{needsLook(a) ? 'See the numbers' : 'Open what moved'}</a>}
        {site && <a class="btn" href={`#/site/${site.id}/timeline?month=${iso.slice(0, 7)}&day=${iso}`}>See the day</a>}
        {!group.every((x) => x.read) && <button type="button" class="btn" onClick={onRead}>{group.length > 1 ? 'Mark all read' : 'Mark read'}</button>}
      </div>
      {earlier.length > 0 && (
        <div class="nx-drawer-sec">
          <h3 class="nx-label-sm">Earlier · {earlier.length}</h3>
          <ol class="nx-hist">{earlier.map((x) => {
            const d = new Date(x.at).toISOString().slice(0, 10);
            return <li key={x.id}>{site ? <a class="muted" href={`#/site/${site.id}/timeline?month=${d.slice(0, 7)}&day=${d}`}>{day(x.at)}</a> : <span class="muted">{day(x.at)}</span>}<span>{x.title}</span></li>;
          })}</ol>
        </div>
      )}
      <Chat site={a.site} ideas={['Why did this happen?', 'Is this serious?', 'What should I do about it?']} about={`Notification, ${site?.label || ''} ${iso}: ${a.title}. ${a.detail || ''}`} />
    </Drawer>
  );
}
