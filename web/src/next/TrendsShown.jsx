import { useState } from 'preact/hooks';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { ErrorState, Loading } from '../components/ui.jsx';
import { phoneOnly } from './shown.js';
import { TimelineDialog } from './TimelineDialog.jsx';

// Trends → Choose numbers: every number this site has, each with a switch that saves by itself.
// Off is only out of Trends, here and on the phone. `changed(id, on)`: one was saved.
export function TrendsShown({ scope, label, changed, onClose }) {
  const menu = useAsync(() => api.get(`/phone${qs({ site: scope })}`), [scope]);
  const [mine, setMine] = useState({}); // what you changed here, by id
  const [busy, setBusy] = useState([]);
  const [error, setError] = useState(null);
  const list = (menu.data?.choices || []).map((n) => ({ ...n, on: mine[n.id] ?? n.on }));
  const left = list.filter((n) => n.on).length;

  async function turn(id, on) {
    setError(null);
    setBusy((b) => [...b, id]);
    setMine((m) => ({ ...m, [id]: on }));
    try {
      await api.post('/phone/shown', { site: scope, id, on });
      changed(id, on);
    } catch (err) {
      setMine((m) => ({ ...m, [id]: !on }));
      setError(err);
    }
    setBusy((b) => b.filter((x) => x !== id));
  }

  return (
    <TimelineDialog title="Shown in Trends" onClose={onClose}>
      <p class="muted small m-0">{label}. Turning a number off only takes it out of Trends, here and on your phone. Kauzl still counts it.</p>
      {menu.error ? <ErrorState error={menu.error} onRetry={menu.reload} />
        : !menu.data ? <Loading height={160} />
        : !list.length ? <p class="muted small m-0">No numbers here yet. What you connect shows up here.</p>
        : (
          <div class="cx-list">
            {list.map((n) => {
              const last = n.on && left === 1;
              const note = last ? 'One has to stay on' : phoneOnly(n.id) ? 'Only on the phone' : '';
              return (
                <label key={n.id} class="cx-list-row an-switch tl-shown">
                  <span class="cx-list-name"><b>{n.name}</b>{note && <small>{note}</small>}</span>
                  <input type="checkbox" role="switch" checked={n.on} disabled={last || busy.includes(n.id)} onChange={(e) => turn(n.id, e.currentTarget.checked)} />
                </label>
              );
            })}
          </div>
        )}
      {error && <ErrorState error={error} />}
    </TimelineDialog>
  );
}
