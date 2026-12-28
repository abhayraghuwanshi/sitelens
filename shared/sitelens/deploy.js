// "Deploy sitelens-studio v72: Release" → v72, and what it says when that's more than "Release".
export function tidyDeploy(label) {
  const [, version = '', text = label] = /^Deploy(?: \S+)?(?: (v\d+))?: (.*)$/.exec(label) || [];
  return { version, text: version && text === 'Release' ? '' : text };
}
