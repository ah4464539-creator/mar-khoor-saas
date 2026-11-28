/*! Mar-Khoor motion layer for every Mar-Khoor page: the page reacts to the cursor.
 *  - custom cursor (dot + trailing ring that grows over links, buttons and cards)
 *  - sparkle trail behind the cursor and a burst + ripple on every click / tap
 *  - a soft aura that follows the cursor over the white page
 *  - cards tilt in 3D with a light spot under the cursor (cards holding form fields or tables
 *    only get the light, so typing never moves them); buttons and chips are magnetic
 *  - homepage hero parallax and a scroll progress bar
 *  Works by event delegation, so cards rendered later (orders, bookings, tenants) react too.
 *  Colours follow the homepage hero accent (--oc), else the page accent. Reduced motion: nothing
 *  runs. Touch: tap bursts and the progress bar only. */
(() => {
  if (window.__mkMotion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  window.__mkMotion = true;
  const root = document.documentElement;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hero = document.getElementById('orbit-hero');
  const PALETTE = ['#E8590C', '#0B7285', '#C2255C', '#5F3DC4', '#F08A2E'];
  const toHex = c => {
    if (!c) return null; c = c.trim();
    if (/^#[0-9a-f]{6}$/i.test(c)) return c;
    if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + [...c.slice(1)].map(x => x + x).join('');
    const m = c.match(/^rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/); return m ? '#' + m.slice(1, 4).map(v => (+v).toString(16).padStart(2, '0')).join('') : null;
  };
  let accent = PALETTE[0];
  const readAccent = () => {
    const s = getComputedStyle(hero || document.body);
    accent = toHex(s.getPropertyValue(hero ? '--oc' : document.body.classList.contains('platform') ? '--teal' : '--ember')) || toHex(s.getPropertyValue('--accent')) || accent;
    root.style.setProperty('--mc', accent);
  };
  readAccent(); if (hero) setInterval(readAccent, 400);

  const mk = cls => { const n = document.createElement('div'); n.className = cls; n.setAttribute('aria-hidden', 'true'); document.body.append(n); return n; };

  // Scroll progress (all devices).
  const bar = mk('mt-progress');
  const onScroll = () => { const max = root.scrollHeight - innerHeight; bar.style.transform = 'scaleX(' + (max > 8 ? scrollY / max : 0) + ')'; };
  addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll); onScroll();

  // Particles on one canvas.
  const canvas = document.createElement('canvas'); canvas.className = 'mt-canvas'; canvas.setAttribute('aria-hidden', 'true'); document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  const size = () => { const dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener('resize', size);
  const parts = [], rings = [];
  const rgba = (c, a) => { const n = parseInt(c.slice(1), 16); return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; };
  const emit = (x, y, n, speed, life, sizeMax, spread = Math.PI * 2, dir = 0) => {
    for (let i = 0; i < n && parts.length < 400; i++) {
      const a = dir + (Math.random() - .5) * spread, v = speed * (.35 + Math.random() * .65);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, r: 1.5 + Math.random() * sizeMax,
        c: Math.random() < .6 ? accent : PALETTE[(Math.random() * PALETTE.length) | 0], star: Math.random() < .35, rot: Math.random() * 6 });
    }
  };
  addEventListener('pointerdown', e => { emit(e.clientX, e.clientY, 26, 7, 46, 4); rings.push({ x: e.clientX, y: e.clientY, t: 0 }); }, { passive: true });

  // Cursor, cards and magnets (mouse only).
  const CARDS = '.chc, .biz a, .steps li, .tools a, .demo-wrap, .faq details, .ptable-wrap, .card, .overview-tile, .biz-type, .ct-card, .ab-panel, .ab-steps > *, .ab-principles > *, .billing-plan, .site-template-option, .cust-card, .cust-item, .book-card, .book-slot, .book-cat, .pay-option, .plans > *, .chat-row, .fl-s';
  const MAGS = '.b, .btn, .ct-button, .ob-tabs button, .hellos li, .topbar nav a, .demo-tab';
  const HOT = 'a, button, summary, select, label, [role="button"], ' + CARDS;
  const FIELDS = 'input, textarea, select, table, iframe, canvas, [contenteditable="true"]';
  const p = { x: innerWidth / 2, y: innerHeight / 3, px: 0, py: 0, seen: false };
  let dot, ring, aura, spot, card = null, cardTilt = false, cardK = 0, mag = null;
  const resetCard = c => { c.style.transition = 'transform .6s cubic-bezier(.2,1.2,.3,1), opacity .6s, box-shadow .3s'; c.style.transform = ''; c.classList.remove('mt-lift'); };
  if (fine) {
    root.classList.add('mt-cursor');
    aura = mk('mt-aura'); spot = mk('mt-spot'); dot = mk('mt-dot'); ring = mk('mt-ring');
    addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y, d = Math.hypot(dx, dy);
      p.x = e.clientX; p.y = e.clientY;
      if (!p.seen) { p.seen = true; p.px = p.x; p.py = p.y; }
      root.classList.add('mt-live');
      if (d > 6) emit(p.x, p.y, Math.min(3, 1 + d / 30 | 0), 1.4, 34, 2.6, 1.4, Math.atan2(-dy, -dx));
      const t = e.target instanceof Element ? e.target : null;
      root.classList.toggle('mt-hot', !!(t && t.closest(HOT)));
      root.classList.toggle('mt-text', !!(t && t.closest('input, textarea, select, [contenteditable="true"]')));
      // Cards
      const c = t && t.closest(CARDS);
      if (c !== card) {
        if (card) resetCard(card);
        card = c;
        if (card) {
          const r = card.getBoundingClientRect();
          cardTilt = !card.querySelector(FIELDS) && r.width < innerWidth * .8 && r.height < innerHeight * .9;
          cardK = r.width > 700 ? 2 : r.width > 420 ? 4.5 : 9;
          card.classList.add('mt-lift');
        }
      }
      if (card && cardTilt) {
        const r = card.getBoundingClientRect(), x = (p.x - r.left) / r.width, y = (p.y - r.top) / r.height;
        card.style.transition = 'transform .12s ease-out, opacity .6s, box-shadow .3s';
        card.style.transform = 'perspective(900px) rotateX(' + ((.5 - y) * cardK).toFixed(2) + 'deg) rotateY(' + ((x - .5) * cardK).toFixed(2) + 'deg) translateY(-3px)';
      }
      // Magnets
      const m = t && !t.closest('input, textarea, select') ? t.closest(MAGS) : null;
      if (m !== mag) { if (mag) mag.style.translate = ''; mag = m; if (mag) mag.classList.add('mt-mag'); }
      if (mag) { const r = mag.getBoundingClientRect(); mag.style.translate = ((p.x - r.left - r.width / 2) * .22).toFixed(1) + 'px ' + ((p.y - r.top - r.height / 2) * .32).toFixed(1) + 'px'; }
    }, { passive: true });
    document.addEventListener('pointerleave', () => { root.classList.remove('mt-live'); if (card) { resetCard(card); card = null; } if (mag) { mag.style.translate = ''; mag = null; } });
    addEventListener('blur', () => root.classList.remove('mt-live'));
    addEventListener('pointerdown', () => root.classList.add('mt-press'));
    addEventListener('pointerup', () => root.classList.remove('mt-press'));
  }

  // Homepage hero parallax layers.
  const layers = fine && hero ? [[hero.querySelector('.ob-blob'), -38], [hero.querySelector('.ob-sys'), 22], [hero.querySelector('.ob-card'), 34], [hero.querySelector('h1'), -8]].filter(l => l[0]) : [];
  const hp = { x: 0, y: 0 };

  // One animation loop.
  (function frame() {
    if (fine && p.seen) {
      p.px += (p.x - p.px) * .2; p.py += (p.y - p.py) * .2;
      dot.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
      ring.style.transform = 'translate(' + p.px + 'px,' + p.py + 'px)';
      aura.style.transform = 'translate(' + p.px + 'px,' + p.py + 'px)';
      if (card && card.isConnected) {
        const r = card.getBoundingClientRect(), s = spot.style;
        s.left = r.left + 'px'; s.top = r.top + 'px'; s.width = r.width + 'px'; s.height = r.height + 'px';
        s.borderRadius = getComputedStyle(card).borderRadius; s.transform = card.style.transform;
        s.setProperty('--sx', (p.x - r.left) + 'px'); s.setProperty('--sy', (p.y - r.top) + 'px');
        spot.classList.add('on');
      } else { if (card) card = null; spot.classList.remove('on'); }
      if (layers.length) {
        const below = hero.getBoundingClientRect().bottom <= 0;
        hp.x += ((below ? 0 : p.x / innerWidth - .5) - hp.x) * .08; hp.y += ((below ? 0 : p.y / innerHeight - .5) - hp.y) * .08;
        for (const [n, k] of layers) n.style.translate = (hp.x * k).toFixed(2) + 'px ' + (hp.y * k).toFixed(2) + 'px';
      }
    }
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = rings.length - 1; i >= 0; i--) {
      const g = rings[i]; g.t++;
      const k = g.t / 32; if (k >= 1) { rings.splice(i, 1); continue; }
      ctx.beginPath(); ctx.arc(g.x, g.y, 8 + k * 70, 0, Math.PI * 2); ctx.strokeStyle = rgba(accent, (1 - k) * .55); ctx.lineWidth = 2.5 * (1 - k) + .5; ctx.stroke();
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i]; q.life--;
      if (q.life <= 0) { parts.splice(i, 1); continue; }
      q.x += q.vx; q.y += q.vy; q.vx *= .94; q.vy = q.vy * .94 + .06; q.rot += .08;
      const a = q.life / q.max, r = q.r * (.4 + a * .6);
      ctx.fillStyle = rgba(q.c, a * .85);
      if (q.star) {
        ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot); ctx.beginPath();
        for (let s = 0; s < 4; s++) { ctx.rotate(Math.PI / 2); ctx.lineTo(0, -r * 2.2); ctx.lineTo(r * .5, -r * .5); }
        ctx.fill(); ctx.restore();
      } else { ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill(); }
    }
    requestAnimationFrame(frame);
  })();
})();
