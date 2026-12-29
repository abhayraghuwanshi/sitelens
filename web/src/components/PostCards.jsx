import { useState } from 'preact/hooks';

// The cards inside a post in the feed, on the web and the phone alike: each app gives them its own
// colours (next.css, phone.css). What goes in them comes from shared/sitelens/news.js.

// A number: how much, of what, against a usual day, with the two weeks up to it. Several share a card.
export function NumberCard({ figures, tone = '' }) {
  return (
    <span class={`pc-num ${tone}${figures.length > 1 ? ' many' : ''}`}>
      {figures.map((f) => (
        <span key={f.label} class="pc-fig">
          <span class="pc-say"><b>{f.value}</b><span>{f.label}</span>{f.note && <small>{f.note}</small>}</span>
          {f.days?.some(Boolean) && <DayBars days={f.days} />}
        </span>
      ))}
    </span>
  );
}

// How much of a limit is used.
export const Meter = ({ share, full }) => (
  <span class={`pc-meter${full ? ' full' : ''}`} role="img" aria-label={`${Math.floor(share * 100)}% used`}><i style={{ width: `${Math.min(100, Math.round(share * 100))}%` }} /></span>
);

export function DayBars({ days }) {
  const top = Math.max(1, ...days);
  return (
    <span class="pc-bars" role="img" aria-label={`The last ${days.length} days: ${days.map((d) => Math.round(d * 10) / 10).join(', ')}`}>
      {days.map((v, i) => <i key={i} style={{ height: `${Math.max(5, Math.round((v / top) * 100))}%` }} />)}
    </span>
  );
}

// A deploy: what the site looked like after it. A picture that can't be read leaves nothing behind.
export function PictureCard({ src, host }) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <span class="pc-pic">
      <img src={src} alt={`${host} after this deploy`} loading="lazy" decoding="async" width="1350" height="940" onError={() => setGone(true)} />
      <small>{host} after this deploy</small>
    </span>
  );
}
