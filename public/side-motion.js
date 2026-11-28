/*! Mar-Khoor dashboard side panel motion (business dashboard and super admin; styles in side-motion.css).
 *  A pill springs to the link under the cursor or keyboard focus, links slide in one after another,
 *  and an aura drifts behind the panel. Text only (no innerHTML). */
(() => {
  const side = document.querySelector('.shell > .side');
  const nav = side && side.querySelector('.nav');
  if (!nav) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  side.classList.add('sp');
  const deco = cls => { const n = document.createElement('div'); n.className = cls; n.setAttribute('aria-hidden', 'true'); return n; };
  if (!still) side.prepend(deco('sp-aura'));

  // Stagger index for the entrance (links inside hidden groups animate when the group shows).
  let i = 0;
  for (const el of nav.querySelectorAll('a, .nav-label')) el.style.setProperty('--si', Math.min(i++, 24));
  nav.classList.add('sp-enter');

  // Sliding hover pill.
  const pill = deco('sp-pill');
  nav.prepend(pill);
  let shown = false;
  const moveTo = a => {
    if (!a || !a.offsetParent || a.getClientRects().length === 0) return;
    pill.style.width = a.offsetWidth + 'px'; pill.style.height = a.offsetHeight + 'px';
    pill.style.transform = 'translate(' + a.offsetLeft + 'px,' + a.offsetTop + 'px)';
    pill.classList.toggle('on-current', a.hasAttribute('aria-current') || a.classList.contains('on'));
    if (!shown) { pill.classList.add('snap'); void pill.offsetWidth; pill.classList.remove('snap'); }
    pill.classList.add('show'); shown = true;
  };
  const hide = () => { pill.classList.remove('show'); shown = false; };
  nav.addEventListener('pointerover', e => { const a = e.target.closest('a'); if (a && nav.contains(a)) moveTo(a); });
  nav.addEventListener('pointerleave', hide);
  nav.addEventListener('focusin', e => { const a = e.target.closest('a'); if (a && a.matches(':focus-visible')) moveTo(a); });
  nav.addEventListener('focusout', e => { if (!nav.contains(e.relatedTarget)) hide(); });
  nav.addEventListener('scroll', hide, { passive: true });
  addEventListener('resize', hide);
})();
