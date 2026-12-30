import { useRef } from 'preact/hooks';
import { SOURCES, logosOf } from '@shared/news.js';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { ErrorState } from '../components/ui.jsx';
import { BrandIcon as BrandTile, brandName, hasBrand } from '../components/BrandIcon.jsx';
import { SiteIcon } from '../components/SiteIcon.jsx';
import { Composer } from './Composer.jsx';
import { Feed, NewsMark } from './Feed.jsx';
import { JourneyLine } from './Journeys.jsx';
import { viewsFor } from './nav.js';
import { ADD_SITE, Waiting, useStay } from './Sites.jsx';
import { Widgets } from './Widgets.jsx';

// Home with one product picked: All sites' Home (Sites.jsx) for just that product. Its feed, where
// its web analytics, app numbers, GitHub, hosting and social posts meet, is in the middle; its numbers are
// on the left, its journey and what's waiting on the right. `site` is null for a product without one.
const MARK = { web: 'up', app: 'download', github: 'github', hosting: 'hosting', social: 'post' };
const num = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');

export function ProductFeed({ site, of, auth, browser, goals }) {
  const feed = useAsync(() => api.recent(`/feed?of=${encodeURIComponent(of)}`), [of]);
  const right = useRef(null);
  useStay(right);
  const product = feed.data?.product;
  const name = site?.label || product?.label || 'Feed';
  const base = site ? `#/site/${site.id}` : '';
  const none = product ? SOURCES.filter(([key]) => quiet(product.sources[key])).map(([key, title]) => namesOf(product.sources[key]) || (key === 'social' ? 'social posts' : title)) : [];
  const edit = site && !site.demo ? `#/account?tab=sites&edit=${encodeURIComponent(site.id)}` : '';
  // Where to connect a source that's missing, and where a connected one's full numbers are.
  const connect = { web: site ? edit : ADD_SITE, app: edit ? `${edit}&part=distribution` : '#/extensions?add=chrome', github: edit ? `${edit}&part=code` : '#/account?i=github', hosting: edit ? `${edit}&part=hosting` : '', social: '#/account?i=reddit' };
  const full = site ? { web: `${base}/traffic`, app: site.sections?.extensions && `${base}/extensions`, github: site.sections?.github && `${base}/github`, hosting: site.sections?.hosting && `${base}/hosting`, social: '#/posts' }
    : product?.href ? { [product.href.startsWith('#/github') ? 'github' : 'app']: product.href } : {};
  return (
    <div class="nx-page nx-homepage">
      <div class="nx-home">
        <div class="nx-home-col main">
          {feed.error ? <ErrorState error={feed.error} onRetry={feed.reload} /> : (
            <Feed feed={feed} own>
              {site && <Composer site={site} onAdded={feed.reload} />}
            </Feed>
          )}
        </div>
        <div class="nx-home-side">
          <div class="nx-home-col left">
            <header class="nx-home-hi one">
              <SiteIcon site={site || { label: name }} />
              <span><h1>{name}</h1>{site?.demo ? <small>Sample data</small> : site?.host ? <a href={`https://${site.host}`} target="_blank" rel="noopener noreferrer">{site.host}</a> : <small>No website</small>}</span>
              <a class="nx-home-all" href="#/">All products</a>
            </header>
            {product && (
              <section class="nx-home-sec k-src" aria-label="Where its news comes from">
                <h2>Its sources <span class="nx-home-note">last 28 days</span></h2>
                <div class="nx-side-list">
                  {SOURCES.filter(([key]) => !quiet(product.sources[key]) && (product.sources[key] || !site?.demo)).map(([key, title]) => <Source key={key} mark={MARK[key]} title={title} s={product.sources[key]} href={product.sources[key] ? full[key] : connect[key]} />)}
                </div>
                {none.length > 0 && <p class="muted small m-0">Nothing yet from {none.join(' or ')}</p>}
              </section>
            )}
            {site && <Widgets goals={goals} site={site} skip={[product?.sources?.app?.label]} />}
          </div>
          <div class="nx-home-col right" ref={right}>
            {site && (
              <section class="nx-home-sec k-journeys" aria-label="Journey">
                <h2>Journey <span class="nx-home-note">last 28 days</span></h2>
                {site.modes?.warehouse ? <div class="nx-home-sites"><JourneyLine site={site} empty={<p class="muted small m-0">No journey set up yet. <a href={`${base}/journeys`}>Pick the steps to your goal</a></p>} /></div>
                  : <p class="muted small m-0">Shows how people get to your goal. It needs Google Analytics’ BigQuery export{edit && <>. <a href={`${edit}&part=bigquery`}>Set it up</a></>}</p>}
              </section>
            )}
            {site && <Waiting sites={[site]} only={site} auth={auth} browser={browser} goals={goals} />}
            {site && (
              <nav class="nx-home-foot" aria-label={`More about ${name}`}>
                {viewsFor(site).filter((v) => v.report && v.key !== 'diagnose').map((v) => <a key={v.key} href={`${base}/${v.key}`}>{v.label}</a>)}
                {edit && <a href={edit}>Settings</a>}
              </nav>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Connected, but nothing counted now or before: a line of zeros says nothing.
const quiet = (s) => s?.value === 0 && !s.previous && !s.gained;
// The services a source comes from by name, e.g. "Fly.io, Vercel".
const logosIn = (s) => logosOf(s?.via).filter(hasBrand);
const namesOf = (s) => logosIn(s).map(brandName).join(', ');

// One place its news comes from, with that service's own logo and name when there is one.
function Source({ mark, title, s, href }) {
  const Row = href ? 'a' : 'div';
  const [logo] = logosIn(s);
  const name = namesOf(s) || title;
  // "App Store downloads" under "App Store" is just downloads.
  const what = s && (s.label.startsWith(`${name} `) ? s.label.slice(name.length + 1) : s.label);
  const unit = s && (s.value === 1 ? what.replace(/^(star|visit)s$/, '$1') : what);
  const more = s && (s.gained > 0 ? `${num(s.gained)} new in 28 days` : s.previous !== null ? `${num(s.previous)} the 28 days before` : '');
  return (
    <Row class="nx-side-row" href={href || undefined} title={more || undefined}>
      {logo ? <BrandTile name={logo} /> : <NewsMark name={mark} size={15} />}
      <span class="nx-side-name"><b>{name}</b></span>
      {s ? <span class="nx-side-n"><b>{s.value === null ? '–' : num(s.value)}</b> <small>{unit}</small></span> : href && <span class="nx-home-go">Connect →</span>}
    </Row>
  );
}
