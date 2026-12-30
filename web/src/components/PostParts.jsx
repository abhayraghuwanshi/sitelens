import { claudeFigures, inUnit, inline, labelsOf, leadOf, textBlocks, toneOfLabels, wasText } from '@shared/claude-post.js';
import { Crowd } from './crowd/Crowd.jsx';
import { NumberCard } from './PostCards.jsx';

// What Claude can put in a post (server/claude-post.mjs), drawn on the web and the phone: each app gives the
// parts its own colours and sizes (next.css, phone.css).

const AS = { b: 'b', em: 'em', code: 'code' };
const Line = ({ text }) => inline(text).map((p, i) => {
  if (p.is === 'a') return <a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{p.text}</a>;
  const As = AS[p.is];
  return As ? <As key={i}>{p.text}</As> : p.text;
});

function Block({ b }) {
  if (b.items) {
    const List = b.type;
    return <List>{b.items.map((x, i) => <li key={i}><Line text={x} /></li>)}</List>;
  }
  if (b.type === 'table') {
    return (
      <div class="cp-table"><table>
        <thead><tr>{b.head.map((c, i) => <th key={i}><Line text={c} /></th>)}</tr></thead>
        <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}><Line text={c} /></td>)}</tr>)}</tbody>
      </table></div>
    );
  }
  return b.type === 'h' ? <h4><Line text={b.text} /></h4> : <p><Line text={b.text} /></p>;
}

export const PostText = ({ text, blocks = textBlocks(text) }) => (blocks.length ? <div class="cp-text">{blocks.map((b, i) => <Block key={i} b={b} />)}</div> : null);

export const Labels = ({ post }) => <span class="cp-labels">{labelsOf(post).map((l) => <span key={l.text} class={`nx-pill ${l.tone}`}>{l.text}</span>)}</span>;

const ROWS = 5;
// Names with a value each, and what each was before.
function Named({ list, short }) {
  const rows = short ? list.rows.slice(0, ROWS) : list.rows;
  return (
    <div class="cp-list">
      {list.title && <h4>{list.title}</h4>}
      <ul>{rows.map((r) => {
        const was = wasText({ ...r, unit: list.unit });
        return <li key={r.name}><span>{r.name}{was && <small>{was}</small>}</span><b>{inUnit(r.value, list.unit)}</b></li>;
      })}</ul>
    </div>
  );
}

// Everything under the title: the people, the numbers, the list, then the words. `short`: as much as fits in the
// feed, and `more` is drawn when there is more to read. `day` and `date`: the day it is about.
export function PostParts({ post, art, say, day, date, short = false, more = null }) {
  const lead = short ? leadOf(post.body) : { blocks: textBlocks(post.body), more: false };
  const figures = claudeFigures(post.figures);
  const left = lead.more || (short && post.list?.rows.length > ROWS);
  return (
    <>
      {art && <div class="cp-people"><Crowd art={art} />{say && <small>{say}</small>}</div>}
      {figures.length > 0 && <NumberCard figures={figures} tone={toneOfLabels(post)} day={day} date={date} />}
      {post.list && <Named list={post.list} short={short} />}
      <PostText blocks={lead.blocks} />
      {left && more}
    </>
  );
}
