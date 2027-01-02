// Light or dark, before anything is drawn. A file of its own: the hosted page runs no inline scripts.
// What you chose in the owl's panel, or the phone's own setting (web/phone-app/skin.js changes it).
(function () {
  var chosen = '';
  try { chosen = localStorage.getItem('kauzl-phone-look') || ''; } catch (e) { /* the phone's own, then */ }
  var dark = chosen ? chosen === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.look = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#0e1016' : '#e4e7ea';
})();
