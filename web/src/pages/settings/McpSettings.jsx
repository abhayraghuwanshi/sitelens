import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Loading, ErrorState } from '../../components/ui.jsx';
import { Icon } from '../../components/icons.jsx';
import { BrandIcon } from '../../components/BrandIcon.jsx';
import { ConnectionHero, Section, Facts } from './ConnectionKit.jsx';

// Single-quote for zsh/bash, so paths with spaces ("Kauzl.app") survive.
const sh = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

function claudeCodeCommand({ command, args, env }) {
  const envFlags = Object.entries(env).map(([k, v]) => `-e ${k}=${sh(v)}`);
  return ['claude mcp add sitelens -s user', ...envFlags, '--', sh(command), ...args.map(sh)].join(' \\\n  ');
}

function claudeDesktopConfig(setup) {
  return JSON.stringify({ mcpServers: { sitelens: setup } }, null, 2);
}

function Snippet({ label, text }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard refused; the text is selectable */
    }
  }
  return (
    <div class="snippet">
      <div class="snippet-head">
        <span>{label}</span>
        <button class="btn ghost" type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <pre>{text}</pre>
    </div>
  );
}

export function McpSettings({ hosted = false }) {
  return <div class="cx-page">{hosted ? <HostedMcp /> : <LocalMcp />}<McpTools /></div>;
}

const AGENT_TAGLINE = 'Ask about your traffic, search and launches where you already chat. They read your Kauzl numbers, and can post in your feed and save a site’s goals file. Nothing else, and only your own data.';

// The tools, grouped the way people think about them; a tool not named here lands in Other.
const GROUPS = [
  ['Sites and traffic', ['list_sites', 'daily_metrics', 'custom_metrics', 'breakdown', 'day_story', 'events']],
  ['Search', ['search_rankings', 'search_demand', 'index_status', 'page_review', 'get_article']],
  ['Posts in your feed', ['add_comment', 'edit_comment', 'list_comments', 'delete_comment']],
  ['Config file (.sitelens.yml)', ['site_config', 'draft_site_config', 'check_site_config', 'save_site_config']],
  ['Raw data', ['schema', 'query']],
];
// A tool's first sentence is enough for the list; the rest is for Claude.
const firstSentence = (text) => String(text).split(/(?<=[.:])\s/)[0].replace(/:$/, '.');

// What Claude can do once connected: every tool by group, the ones that change something marked.
function McpTools() {
  const list = useAsync(() => api.get('/mcp/tools'), []);
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading height={240} />;
  const { tools, prompts } = list.data;
  const named = new Set(GROUPS.flatMap(([, names]) => names));
  const groups = [...GROUPS, ['Other', tools.filter((t) => !named.has(t.name)).map((t) => t.name)]]
    .map(([label, names]) => [label, names.map((n) => tools.find((t) => t.name === n)).filter(Boolean)])
    .filter(([, list]) => list.length);
  if (prompts.length) groups.push(['Prompts', prompts]);
  const writes = tools.filter((t) => t.writes).length;
  return (
    <Section title="What they can do" sub={`${tools.length} tools. ${writes} change something in Kauzl (marked Changes); the rest only read.`}>
      <div class="ag-tools">
        {groups.map(([label, items]) => (
          <div key={label} class="ag-group">
            <h4 class="ag-group-h">{label}<span class="muted">{items.length}</span></h4>
            <ul>
              {items.map((t) => (
                <li key={t.name}>
                  <span class="ag-tool-top"><b>{t.title || t.name}</b><code class="muted">{t.name}</code>{t.writes && <span class="chip accent">Changes</span>}</span>
                  <span class="small muted">{firstSentence(t.description)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p class="small muted m-0">A session started before Kauzl added a tool won’t list it: reconnect with <code>/mcp</code> in Claude Code, or restart Claude Desktop.</p>
    </Section>
  );
}

// One agent: logo, name, its state, and (until it's connected) how to set it up.
function AgentRow({ name, brand = 'claude', state, detail, children }) {
  const [open, setOpen] = useState(false);
  const tone = state === 'connected' ? 'on' : state === 'stale' ? 'warn' : 'off';
  const label = state === 'connected' ? 'Connected' : state === 'stale' ? 'Points elsewhere' : 'Not set up';
  return (
    <div class="ag-row">
      <div class="ag-row-head">
        <BrandIcon name={brand} title={name} />
        <span class="ag-row-name"><b>{name}</b><span class="small muted">{detail}</span></span>
        <span class={`cx-pill ${tone}`}><span class={`dot${tone === 'on' ? ' on' : ''}`} />{label}</span>
        {children && <button class="btn ghost" type="button" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide' : state === 'connected' ? 'Show setup' : 'Set up'}</button>}
      </div>
      {open && children && <div class="ag-row-body">{children}</div>}
    </div>
  );
}

function LocalMcp() {
  const setup = useAsync(() => api.get('/mcp/setup'), []);
  if (setup.error) return <ErrorState error={setup.error} onRetry={setup.reload} />;
  if (!setup.data) return <Loading height={320} />;
  const { clients = {}, ...s } = setup.data;
  const code = clients.claudeCode;
  const desktop = clients.claudeDesktop;
  const connected = [code, desktop].filter((c) => c?.state === 'connected').length;
  const stale = [code, desktop].some((c) => c?.state === 'stale');
  const detail = (c, fallback) => (c?.state === 'connected' ? `Server “${c.name}”. Restart open sessions if the tools don’t show.`
    : c?.state === 'stale' ? `“${c.name}” points at another copy of Kauzl. Run the setup again.` : fallback);

  return (
    <>
      <ConnectionHero brand="claude" name="Claude Code & Claude Desktop" tagline={AGENT_TAGLINE}
        status={{ on: connected > 0, warn: stale, text: connected ? `Connected in ${connected} of 2 apps` : 'No agent set up yet' }} />

      <Section title="Your agents" actions={<button class="btn ghost" type="button" onClick={setup.reload}><Icon name="refresh" size={13} /> Check again</button>}>
        <div class="ag-rows">
          <AgentRow name="Claude Code" state={code?.state} detail={detail(code, 'Run one command in a terminal.')}>
            <p class="small m-0">Run this once in a terminal, then check it with <code>claude mcp list</code>.</p>
            <Snippet label="Terminal" text={claudeCodeCommand(s)} />
          </AgentRow>
          <AgentRow name="Claude Desktop" state={desktop?.state} detail={detail(desktop, 'Optional. Add a few lines to its config file.')}>
            <p class="small m-0">Add this to <code>~/Library/Application Support/Claude/claude_desktop_config.json</code> (merge it into any existing <code>mcpServers</code>), then restart Claude Desktop.</p>
            <Snippet label="claude_desktop_config.json" text={claudeDesktopConfig(s)} />
          </AgentRow>
        </div>
      </Section>

      <Section title="Good to know">
        <Facts items={[
          { label: 'Runs', value: 'Your agent starts Kauzl’s server itself when it needs it. Nothing to keep running here.' },
          { label: 'Needs Kauzl open', value: <>For the analytics tools (<code>daily_metrics</code>, <code>breakdown</code>, <code>day_story</code>, <code>events</code>). <code>schema</code> and <code>query</code> read the local databases and work without it.</> },
          { label: 'Private', value: 'Tokens and settings in studio.json are never exposed to Claude.' },
          { label: 'Moved the app?', value: 'The setup points at this install. Copy the command again after moving it.' },
        ]} />
      </Section>
    </>
  );
}

// The assistants that sign in, and how each one starts.
const SIGN_IN_APPS = [
  {
    key: 'claude', name: 'Claude', brand: 'claude', detail: 'On the web, on your computer and on your phone.',
    steps: ({ url }) => (
      <>
        <ol class="ag-steps">
          <li>In Claude, open <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">Connectors ↗</a> and press Add custom connector.</li>
          <li>Paste this address, then press Connect and sign in to Kauzl.</li>
        </ol>
        <Snippet label="Address" text={url} />
      </>
    ),
  },
  {
    key: 'claude-code', name: 'Claude Code', brand: 'claude', detail: 'Run one command, then sign in.',
    steps: ({ url }) => (
      <>
        <Snippet label="Terminal" text={`claude mcp add --transport http kauzl ${url} -s user`} />
        <p class="small m-0">Then type <code>/mcp</code> in Claude Code, pick kauzl and sign in.</p>
      </>
    ),
  },
  {
    key: 'chatgpt', name: 'ChatGPT', brand: 'chatgpt', detail: 'On the web. Which plans can add one is up to OpenAI.',
    steps: ({ url }) => (
      <>
        <ol class="ag-steps">
          <li>In ChatGPT, open <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">Plugins ↗</a>, press Add, then Create MCP App.</li>
          <li>Paste this address, choose OAuth, and sign in to Kauzl.</li>
        </ol>
        <Snippet label="Address" text={url} />
      </>
    ),
  },
];
const appKey = ({ name }) => (/claude code/i.test(name) ? 'claude-code' : /chatgpt|openai/i.test(name) ? 'chatgpt' : /claude/i.test(name) ? 'claude' : '');
const day = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const lastUsed = (ms) => (ms ? `last used ${new Date(ms).toLocaleString()}` : 'not used yet');

// Hosted: assistants reach https://<host>/mcp by signing in, or with a pasted access token.
function HostedMcp() {
  const list = useAsync(() => api.get('/mcp/tokens'), []);
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading height={240} />;
  const { url, tokens, apps = [] } = list.data;
  const live = apps.length + tokens.filter((t) => !t.expired).length;

  return (
    <>
      <ConnectionHero brand="claude" name="Claude, ChatGPT and other assistants" tagline={AGENT_TAGLINE}
        status={{ on: live > 0, text: `${live} connected` }} />

      <Section title="Connect by signing in" sub="Nothing to copy but the address. You choose Allow in Kauzl.">
        <div class="ag-rows">
          {SIGN_IN_APPS.map(({ key, name, brand, detail, steps: Steps }) => (
            <AgentRow key={key} name={name} brand={brand} detail={detail} state={apps.some((a) => appKey(a) === key) ? 'connected' : 'missing'}>
              <Steps url={url} />
            </AgentRow>
          ))}
        </div>
      </Section>

      <Connected apps={apps} tokens={tokens} onChange={list.reload} />
      <WithToken {...list.data} onChange={list.reload} />

      <Section title="Good to know">
        <Facts items={[
          { label: 'Private', value: 'Each assistant reads only your Kauzl. It never sees your keys, and can’t change your accounts elsewhere.' },
          { label: 'Stored', value: 'Kauzl keeps only a fingerprint of each sign-in and token, never the thing itself.' },
          { label: 'Signing in lasts', value: '60 days from the last time it was used. After that the assistant asks you to sign in again.' },
          { label: 'Treat a token like a password', value: 'Anyone who has one can read your Kauzl data.' },
        ]} />
      </Section>
    </>
  );
}

// Everything that can read this Kauzl now: apps that signed in, and access tokens.
function Connected({ apps, tokens, onChange }) {
  if (!apps.length && !tokens.length) return null;
  return (
    <Section title="Connected now">
      <div class="cx-list">
        {apps.map((a) => (
          <ConnectedRow key={a.id} name={a.name} action="Disconnect" path={`/mcp/apps/${a.id}`} onChange={onChange}
            ask={`Disconnect ${a.name}? It has to sign in again to read your Kauzl.`}>
            {a.place ? `Signed in through ${a.place}` : 'Signed in on a computer'} · {day(a.createdAt)} · {lastUsed(a.lastUsed)}
          </ConnectedRow>
        ))}
        {tokens.map((t) => (
          <ConnectedRow key={t.id} name={t.label} action="Revoke" path={`/mcp/tokens/${t.id}`} onChange={onChange}
            ask={t.expired ? 'Remove this token? It has already expired.' : 'Revoke this token? Anything using it stops working, and it can’t be brought back.'}>
            Access token · {day(t.createdAt)} · {lastUsed(t.lastUsed)} · {t.expired
              ? <span class="text-bad">expired {day(t.expiresAt)}</span>
              : t.expiresAt ? `expires ${day(t.expiresAt)}` : 'never expires'}
          </ConnectedRow>
        ))}
      </div>
    </Section>
  );
}

// One of them. Its button asks first, in the row. "Keep it" comes up where the button
// was, so a double click changes nothing.
function ConnectedRow({ name, action, path, ask, onChange, children }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const keep = useRef(null);
  const start = useRef(null);
  const asked = useRef(false);
  // The keyboard follows: to the safe answer, then back to the button.
  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (asked.current) start.current?.focus();
    asked.current = asking;
  }, [asking]);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api.del(path);
      onChange();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <div class="cx-list-row" onKeyDown={(e) => { if (asking && e.key === 'Escape') setAsking(false); }}>
      <span class="cx-list-name">
        <b>{name}</b>
        <span class="small muted" role={asking ? 'alert' : undefined}>{asking ? ask : children}</span>
      </span>
      {asking ? (
        <span class="row cx-list-end">
          <button class="btn danger" type="button" disabled={busy} onClick={remove}>{busy ? 'Removing…' : action}</button>
          <button class="btn cx-list-keep" type="button" ref={keep} disabled={busy} onClick={() => setAsking(false)}>Keep it</button>
        </span>
      ) : <button class="btn ghost danger cx-list-end" type="button" ref={start} onClick={() => setAsking(true)}>{action}</button>}
      {error && <ErrorState error={error} />}
    </div>
  );
}

// For assistants that can't sign in: a token to paste into their settings.
function WithToken({ url, days: lengths = [30, 90, 365, 0], defaultDays = 90, tokens, onChange }) {
  const [label, setLabel] = useState('');
  const [days, setDays] = useState(defaultDays);
  const [created, setMade] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Revoked in the list above: its commands no longer work.
  const made = created && tokens.some((t) => t.id === created.id) ? created : null;

  async function create(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setMade(await api.post('/mcp/tokens', { label: label.trim() || 'Claude Code', days }));
      setLabel('');
      onChange();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const header = `Authorization: Bearer ${made?.token}`;
  const code = `claude mcp add --transport http sitelens ${url} \\\n  --header ${sh(header)} -s user`;
  const desktop = JSON.stringify({ mcpServers: { sitelens: { command: 'npx', args: ['-y', 'mcp-remote@0.15.2', url, '--header', header] } } }, null, 2);

  return (
    <Section title="Or use an access token" sub="For an assistant that can’t sign in, like Cursor or a script.">
      <form class="cx-key-form" onSubmit={create}>
        <div class="settings-grid">
          <label class="field m-0">Name
            <input placeholder="Cursor on my MacBook" value={label} onInput={(e) => setLabel(e.currentTarget.value)} maxLength={60} />
          </label>
          <label class="field m-0">Lasts
            <select value={days} onChange={(e) => setDays(Number(e.currentTarget.value))}>
              {lengths.map((d) => <option key={d} value={d}>{d ? (d === 365 ? '1 year' : `${d} days`) : 'Never expires'}</option>)}
            </select>
          </label>
        </div>
        <div class="row"><button class="btn" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create access token'}</button></div>
        {error && <ErrorState error={error} />}
      </form>
      {made && (
        <>
          <p class="small m-0">Shown once{made.expiresAt ? `, good until ${day(made.expiresAt)}` : ''}. Copy what you need now.</p>
          <Snippet label="Access token" text={made.token} />
          <Snippet label="Claude Code, in a terminal" text={code} />
          <Snippet label="Claude Desktop, in claude_desktop_config.json" text={desktop} />
        </>
      )}
    </Section>
  );
}
