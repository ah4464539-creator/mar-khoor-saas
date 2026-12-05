// Coming-soon mode: Hostinger serves this page without asking the app, so the page asks the app
// itself and sends the visitor home while the site is not launched yet. Hidden until it knows.
(function () {
  var root = document.documentElement;
  root.style.visibility = 'hidden';
  var show = function () { root.style.visibility = ''; };
  fetch('/api/public/site-status', { cache: 'no-store', credentials: 'same-origin' })
    .then(function (r) { return r.ok ? r.json() : { comingSoon: false }; })
    .then(function (s) { if (s && s.comingSoon) location.replace('/#coming-soon'); else show(); })
    .catch(show);
})();
