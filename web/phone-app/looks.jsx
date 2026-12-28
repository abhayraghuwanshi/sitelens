// Colours and icons. Each number has its own colour; each place has one too.

const SKY = {
  blue: ['#c6ddfb', '#ebf3fe', '#2467e3'], peach: ['#ffd3bc', '#fff0e8', '#a94e2a'], lilac: ['#d8d0fb', '#f2eefe', '#6b4bd8'],
  mint: ['#c0ebd5', '#eaf8f1', '#17864a'], aqua: ['#bfe8f1', '#e9f7fa', '#0a6f9c'], rose: ['#fbcedb', '#feeef3', '#be3b6c'],
};
// Money in is green, money out is rose, visits are blue, search is aqua, and a goal is lilac.
export function skyOf(id) {
  if (id === 'live') return SKY.peach;
  if (id === 'search') return SKY.aqua;
  if (id === 'earned') return SKY.mint;
  if (id === 'spent') return SKY.rose;
  if (id?.startsWith('goal:')) return SKY.lilac;
  return SKY.blue;
}

export const HUE = {
  community: '#e8592f', search: '#2075e5', ai: '#9a78e6', email: '#077a85', social: '#e0479c',
  direct: '#4b5563', other: '#4b5563', rest: '#a3a8b3', release: '#4b5563', deploy: '#8a91a0', ad: '#2075e5', note: '#4b5563', win: '#17864a',
};

const PATH = {
  community: 'M5 5.500h14v10h-7l-4 3.500v-3.500H5z',
  social: 'M5 5.500h14v10h-7l-4 3.500v-3.500H5z',
  search: 'M10.500 5a5.500 5.500 0 1 0 0 11 5.500 5.500 0 1 0 0-11M14.500 14.500L19 19',
  ai: 'M12 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
  email: 'M4 6.500h16v11H4zM4.500 7l7.500 6 7.500-6',
  direct: 'M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16M4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16',
  other: 'M10 14l4-4M8.500 11.500l-2 2a3 3 0 0 0 4 4l2-2M15.500 12.500l2-2a3 3 0 0 0-4-4l-2 2',
  rest: 'M7 12h.01M12 12h.01M17 12h.01',
  release: 'M12 4l7 4v8l-7 4-7-4V8zM5 8l7 4 7-4M12 12v8',
  deploy: 'M12 19V6M7 11l5-5 5 5',
  extension: 'M12 4l7 4v8l-7 4-7-4V8zM5 8l7 4 7-4M12 12v8',
  ad: 'M5 10v4h3l7 4V6l-7 4zM18 10.500v3',
  mention: 'M5 5.500h14v10h-7l-4 3.500v-3.500H5z',
  note: 'M6 4.500h12v15H6zM9 9h6M9 13h6',
  custom: 'M6 4.500h12v15H6zM9 9h6M9 13h6',
  win: 'M5 12.500l4.500 4.500L19 7.500',
  visit: 'M12 5a3.500 3.500 0 1 0 0 7 3.500 3.500 0 1 0 0-7M5.500 19.500a6.500 6.500 0 0 1 13 0',
};
// A post looks like the place it went up; everything else like what it is.
export const kindOf = (e) => (e.kind === 'post' || e.kind === 'mention' ? e.place : e.kind);

export const Glyph = ({ d, size = 20, width = 1.75 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={width} stroke-linecap="round" stroke-linejoin="round"><path d={d} /></svg>
);
export const Badge = ({ kind, small }) => (
  <span class={small ? 'badge badge-small' : 'badge'} style={{ background: HUE[kind] || HUE.other }}><Glyph d={PATH[kind] || PATH.other} size={small ? 16 : 20} width={kind === 'rest' ? 3 : 1.75} /></span>
);
export const ICON = {
  home: 'M5 20v-8M10 20V5M15 20V9M20 20v-6', time: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500V8M15.500 3.500V8',
  settings: 'M4 8h9M17 8h3M15 6a2 2 0 1 0 0 4 2 2 0 1 0 0-4M4 16h3M11 16h9M9 14a2 2 0 1 0 0 4 2 2 0 1 0 0-4',
  go: 'M9 5l7 7-7 7', back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18',
};
export const Owl = ({ size = 28 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="5 4 54 56">
    <path d="M11 26 L12 6 L25 15 Q32 13 39 15 L52 6 L53 26 Q56 34 56 38 Q56 58 32 58 Q8 58 8 38 Q8 34 11 26 Z" fill="#16181d" />
    <g class="eyes">
      <circle cx="22.500" cy="34" r="9.500" fill="#fff" /><circle cx="41.500" cy="34" r="9.500" fill="#fff" />
      <circle cx="22.500" cy="34" r="4.600" fill="#16181d" /><circle cx="41.500" cy="34" r="4.600" fill="#16181d" />
    </g>
  </svg>
);
