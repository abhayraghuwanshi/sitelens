// What a screen says when it has no numbers to show, or only old ones.
import { Owl } from './looks.jsx';

// On kauzl.com there is no computer to keep running.
export const HOSTED = location.protocol === 'https:';
export const DESK = HOSTED ? 'kauzl.com' : 'Kauzl';
// `npm run phone` over Wi-Fi only lets a phone look and add to the timeline (server/phone-door.mjs).
export const CAN_SET = HOSTED || ['127.0.0.1', 'localhost'].includes(location.hostname);

// An installs goal that's set but can't be read: what's in the way, and what to do.
export function Blocked({ why }) {
  const [title, text] = {
    access: ['Sign in to see your installs', `Google only shares these with the account that publishes your extension. Open ${DESK} on your computer, go to Stores, and choose Sign in with Google. Installs show up here after that.`],
    off: ['Turn on install counts', 'In the Chrome Web Store Developer Dashboard, open your extension, then Store listing, and turn on Google Analytics. Installs are counted from that day.'],
    appkey: ['Add a key to see downloads', `Apple shares these only with a key from App Store Connect. ${CAN_SET ? 'Open Settings here, go to More connections,' : `Open ${DESK} on your computer, go to Connections,`} and choose App Store Connect.`],
    unlinked: ['No app or extension linked to this site', CAN_SET ? 'Open Settings here, pick this app, and add its store page.' : `Open ${DESK} on your computer, go to this site’s settings, and tick it under Distribution.`],
  }[why];
  return <section class="sheet blocked"><h2>{title}</h2><p>{text}</p></section>;
}

// Old numbers never pass for new ones.
export function Behind({ since, signIn }) {
  if (!since) return null;
  return <div class="behind"><b>No new numbers since {since}</b><p>{signIn ? `Google signed you out. Open ${DESK} on your computer, go to Settings and sign in to Google again.` : 'Google hasn’t answered since then. Kauzl keeps trying.'}</p></div>;
}

export function Empty({ add }) {
  if (add) return <div class="middle"><Owl size={44} /><h1>Nothing here yet</h1><p>Add the app or website you make, and its numbers show up here.</p><button type="button" class="main" onClick={add}>Add an app</button></div>;
  return <div class="middle"><Owl size={44} /><h1>Nothing connected yet</h1><p>Open {DESK} on your computer and connect Google. Your numbers show up here by themselves.</p></div>;
}

// A product is there, but nothing counts it yet.
export function Unmeasured({ name, connect }) {
  return (
    <div class="middle">
      <Owl size={44} />
      <h1>No numbers{name ? ` for ${name}` : ''} yet</h1>
      <p>{CAN_SET ? 'Connect what counts its visits, downloads or payments, and they show up here.' : `Open ${DESK} on your computer, go to Connections, and connect what counts its visits, downloads or payments.`}</p>
      {CAN_SET && <button type="button" class="main" onClick={connect}>More connections</button>}
    </div>
  );
}

export function Trouble({ error, retry }) {
  const signIn = error.kind === 'auth' || error.status === 401;
  return (
    <div class="middle">
      <Owl size={44} />
      <h1>{signIn ? 'Google needs you to sign in again' : 'Couldn’t get your numbers'}</h1>
      <p>{signIn ? `Open ${DESK} on your computer and connect Google again. This page picks it up from there.` : error.status ? error.message : HOSTED ? 'Check that this phone is online, then try again.' : 'Check that Kauzl is running, then try again.'}</p>
      <button type="button" class="main" onClick={retry}>Try again</button>
    </div>
  );
}
