// A goal's day in words about people. Goals are named by whoever set them up ("Sign-ups", "Went live",
// "New installs"), so the name says what it counts, and only some of them mean somebody new.
import { moneyText } from '../shared/sitelens/money.js';
import { newPeople, num, people, times } from './phone-home-words.mjs';

// "Went live", "Asked for a custom overlay": already what people did.
const DID = /^(went|came|saw|read|made|sent|got|bought|began|paid|left|found|took|gave|wrote|built|(?!(?:feed|embed|need|seed|speed)\b)[a-z]{2,}ed)\b/i;
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);

// → { title, count: whether it counts people, fresh: whether they're new }
export function resultWords({ label, value, source, total, currency }, { name, own = false }) {
  if (currency) return { title: `${moneyText(value, currency)} from ${label}`, count: false, fresh: false };
  // How many there are in all, not how many came that day.
  if (total) return { title: `${label}: ${num(value)}`, count: false, fresh: false };
  const it = own ? 'it' : name;
  const who = (does, fresh = false) => ({ title: `${fresh ? newPeople(value) : people(value)} ${does}`, count: true, fresh });
  if (['github', 'downloads'].includes(source)) {
    // GitHub counts files, and machines fetch them too.
    return /download/i.test(label) ? { title: `${own ? 'Downloaded' : `${name} was downloaded`} ${times(value)}`, count: false, fresh: false } : { title: `${label}: ${num(value)}`, count: false, fresh: false };
  }
  if (DID.test(label)) return who(lower(label));
  // A browser extension beside an app is its own thing to install.
  if (/install/i.test(label)) return who(`installed ${/\bextension\b/i.test(label) && !/\bextension\b/i.test(name) ? (own ? 'the extension' : `the ${name} extension`) : it}`, true);
  if (/^(daily )?new (users?|people|members?)$/i.test(label)) return who(`started using ${it}`, true);
  if (/download/i.test(label)) return who(`downloaded ${it}`, source === 'app');
  if (/newsletter|subscri/i.test(label)) return who('subscribed');
  if (/accounts?\b/i.test(label)) return who('made an account', true);
  if (/sign[\s-]?ups?\b|registrations?\b/i.test(label)) return who('signed up', true);
  if (/purchase|\borders?\b|\bsales?\b/i.test(label)) return who('bought something');
  if (/\bleads?\b|contact/i.test(label)) return who('got in touch');
  // Goals on a website count people; anything else is only its number.
  return source === 'web' ? { title: `${label}: ${people(value)}`, count: true, fresh: false } : { title: `${label}: ${num(value)}`, count: false, fresh: false };
}
