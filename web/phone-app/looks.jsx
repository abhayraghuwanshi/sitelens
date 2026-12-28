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
  up: '#17864a', down: '#c2412f', pull: '#2f3a52', issue: '#a94e2a', alert: '#b45309', link: '#6b4bd8',
};

const PATH = {
  community: 'M5 5.500h14v10h-7l-4 3.500v-3.500H5z',
  social: 'M5 5.500h14v10h-7l-4 3.500v-3.500H5z',
  search: 'M10.500 5a5.500 5.500 0 1 0 0 11 5.500 5.500 0 1 0 0-11M14.500 14.500L19 19',
  ai: 'M12 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
  email: 'M4 6.500h16v11H4zM4.500 7l7.500 6 7.500-6',
  direct: 'M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16M4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16',
  other: 'M10 14l4-4M8.500 11.500l-2 2a3 3 0 0 0 4 4l2-2M15.500 12.500l2-2a3 3 0 0 0-4-4l-2 2',
  link: 'M10 14l4-4M8.500 11.500l-2 2a3 3 0 0 0 4 4l2-2M15.500 12.500l2-2a3 3 0 0 0-4-4l-2 2',
  rest: 'M7 12h.01M12 12h.01M17 12h.01',
  release: 'M12 4l7 4v8l-7 4-7-4V8zM5 8l7 4 7-4M12 12v8',
  deploy: 'M12 19V6M7 11l5-5 5 5',
  extension: 'M12 4l7 4v8l-7 4-7-4V8zM5 8l7 4 7-4M12 12v8',
  ad: 'M5 10v4h3l7 4V6l-7 4zM18 10.500v3',
  mention: 'M5 5.500h14v10h-7l-4 3.500v-3.500H5z',
  note: 'M6 4.500h12v15H6zM9 9h6M9 13h6',
  custom: 'M6 4.500h12v15H6zM9 9h6M9 13h6',
  win: 'M5 12.500l4.500 4.500L19 7.500',
  up: 'M5 16.500l5-5 3.500 3.500L19 9M14.500 8.500H19.500V13.500',
  down: 'M5 8l5 5 3.500-3.500 5.500 6M14.500 16H19.500V11',
  pull: 'M7.500 9v11M7.500 4.500a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 1 0 0-4.400M16.500 15.500V10a2.500 2.500 0 0 0-2.500-2.500h-2.500M16.500 15.500a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 1 0 0-4.400',
  issue: 'M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16M12 8v4.500M12 15.700v.1',
  alert: 'M7 16v-5a5 5 0 0 1 10 0v5l1.500 1.500h-13zM10.500 20h3',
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
  home: 'M4 11.500L12 4.500l8 7M6 10v9.500h4.500v-5h3v5H18V10', time: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500V8M15.500 3.500V8',
  goal: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 1 0 0-17M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8M12 11.900v.2',
  settings: 'M10.4 5.3L10.6 2.9L13.4 2.9L13.6 5.3L15.6 6.1L17.5 4.6L19.4 6.5L17.9 8.4L18.7 10.4L21.1 10.6L21.1 13.4L18.7 13.6L17.9 15.6L19.4 17.5L17.5 19.4L15.6 17.9L13.6 18.7L13.4 21.1L10.6 21.1L10.4 18.7L8.4 17.9L6.5 19.4L4.6 17.5L6.1 15.6L5.3 13.6L2.9 13.4L2.9 10.6L5.3 10.4L6.1 8.4L4.6 6.5L6.5 4.6L8.4 6.1ZM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 1 0 0-5.6',
  go: 'M9 5l7 7-7 7', back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', send: 'M12 19V6M6.500 11l5.500-5.500 5.500 5.500',
  ask: 'M10.500 5l1.800 4.700 4.700 1.800-4.700 1.800-1.800 4.700-1.800-4.700L4 11.500l4.700-1.800zM18.500 3v4M16.500 5h4',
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
