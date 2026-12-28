// "Deploy sitelens-studio v72: Release" → v72, and what it says when that's more than "Release".
// "Deploy on plain-site: New prices" → New prices.
export function tidyDeploy(label) {
  const [, version = '', text = label] = /^(?:Failed deploy|Deploy)(?: on)?(?: \S+)?(?: (v\d+))?: (.*)$/.exec(label) || [];
  return { version, text: version && text === 'Release' ? '' : text };
}
