// Colours and icons. Each number has its own colour; each place has one too. News (a download, a
// deploy, an issue…) has the web's icons and colours, from shared/sitelens/news.js.
import { newsLook } from '@shared/news.js';
import { PATHS } from '../src/components/icons.jsx';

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

const NEWS = { win: 'goal', custom: 'note', goal: 'goal', download: 'download', star: 'star', up: 'up', down: 'down', deploy: 'deploy', release: 'release', extension: 'extension', issue: 'issue', pull: 'pull', github: 'github', post: 'post', mention: 'mention', ad: 'ad', alert: 'alert', note: 'note', link: 'link' };
export const HUE = {
  community: '#e8592f', search: '#2075e5', ai: '#9a78e6', email: '#077a85', social: '#e0479c',
  direct: '#4b5563', other: '#4b5563', rest: '#a3a8b3', visit: '#4b5563',
  // On a graph a pale mark would be lost, so news is a dark dot there.
  deploy: '#2467e3', release: '#2467e3', extension: '#2467e3', ad: '#b45309', note: '#4b5563', custom: '#4b5563', win: '#6b4bd8',
};
// Where people come from.
const PATH = {
  community: PATHS.chat, social: PATHS.chat, search: PATHS.search, ai: PATHS.sparkles, direct: PATHS.globe, other: PATHS.link, rest: PATHS.more,
  email: 'M4 6.500h16v11H4zM4.500 7l7.500 6 7.500-6',
  visit: 'M12 5a3.500 3.500 0 1 0 0 7 3.500 3.500 0 1 0 0-7M5.500 19.500a6.500 6.500 0 0 1 13 0',
};
// A post looks like the place it went up; everything else like what it is.
export const kindOf = (e) => (e.kind === 'post' || e.kind === 'mention' ? e.place : e.kind);

export const Glyph = ({ d, size = 20, width = 1.75 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={width} stroke-linecap="round" stroke-linejoin="round"><path d={d} /></svg>
);
export function Badge({ kind, small }) {
  const news = NEWS[kind] && newsLook(NEWS[kind]);
  return (
    <span class={`badge${small ? ' badge-small' : ''}${news?.flip ? ' badge-flip' : ''}`} style={news ? { background: news.bg, color: news.ink } : { background: HUE[kind] || HUE.other }}>
      <Glyph d={news ? PATHS[news.icon] : PATH[kind] || PATH.other} size={small ? 16 : 20} />
    </span>
  );
}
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
