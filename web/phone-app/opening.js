// How the app opens. phone.html shows the owl exactly where iPhone's launch screen
// and the sign-in screen left it. Once there is something to see, the owl flies to
// its button and the page rises in behind it.
import { EASE, still } from './motion.jsx';

const LONGEST = 6000; // after this, show the page as it is, still loading
// Something to see. test/phone-opening.test.js checks Home's posts still have this name.
export const READY = '.now, .middle, .blocked, .settings, .home .quiet, .home .posts';

export function openUp(root) {
  const splash = document.getElementById('splash');
  if (!splash) return;
  let went = false;
  const go = () => {
    if (went) return;
    went = true;
    watch.disconnect();
    clearTimeout(timer);
    // One frame, so the page is laid out before the owl looks for its place.
    requestAnimationFrame(() => fly(splash));
  };
  const watch = new MutationObserver(() => root.querySelector(READY) && go());
  watch.observe(root, { childList: true, subtree: true });
  const timer = setTimeout(go, LONGEST);
  if (root.querySelector(READY)) go();
}

function fly(splash) {
  const gone = () => splash.remove();
  if (still()) return gone();
  const html = document.documentElement;
  const owl = splash.querySelector('svg');
  const home = document.querySelector('.bar .owl svg');
  const from = owl.getBoundingClientRect();
  const to = home?.getBoundingClientRect();
  splash.classList.add('leaving');
  html.classList.add('opening');
  setTimeout(() => html.classList.remove('opening'), 1100);
  const end = to
    ? `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height / 2 - from.top - from.height / 2}px) scale(${to.width / from.width})`
    : 'scale(.7)';
  if (home) home.style.visibility = 'hidden';
  const flight = owl.animate([{ transform: 'none' }, { transform: 'scale(1.08)', offset: 0.14, easing: EASE }, { transform: end, ...(to ? {} : { opacity: 0 }) }], { duration: 720, easing: 'ease-out', fill: 'forwards' });
  const done = () => { if (home) home.style.visibility = ''; gone(); };
  flight.finished.then(done, done);
  return undefined;
}
