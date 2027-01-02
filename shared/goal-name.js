// In "All sites", a goal's key starts with its site's name. This is the goal without it, so the same goal
// on several sites is one (the phone's Trends, and which numbers the web's shows).
export function goalName(key, sites) {
  const site = sites.length > 1 && sites.find((s) => key.startsWith(`${s.label} `));
  return site ? key.slice(site.label.length + 1) : key;
}
