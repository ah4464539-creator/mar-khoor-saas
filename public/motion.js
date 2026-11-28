/*! Mar-Khoor homepage motion: the page reacts to the cursor.
 *  - custom cursor (dot + trailing ring that grows over links and buttons)
 *  - sparkle trail behind the cursor and a burst on every click / tap
 *  - a soft aura that follows the cursor over the white page
 *  - cards tilt in 3D with a light spot under the cursor; buttons and chips are magnetic
 *  - hero parallax and a scroll progress bar
 *  Colours follow the hero accent (--oc). Reduced motion: nothing runs. Touch: tap bursts only. */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const root = document.documentElement;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hero = document.getElementById('orbit-hero');
  const PALETTE = ['#E8590C', '#0B7285', '#C2255C', '#5F3DC4', '#F08A2E'];
  let accent = PALETTE[0];
  const readAccent = () => { const c = hero && getComputedStyle(hero).getPropertyValue('--oc').trim(); if (c && c.startsWith('#')) accent = c; root.style.setProperty('--mc', accent); };
  readAccent(); setInterval(readAccent, 400);

  const mk = (cls, parent = document.body) => { const n = document.createElement('div'); n.className = cls; n.setAttribute('aria-hidden', 'true'); parent.append(n); return n; };

  // Scroll progress (all devices).
  const bar = mk('mt-progress');
  const onScroll = () => { const max = root.scrollHeight - innerHeight; bar.style.transform = 'scaleX(' + (max > 0 ? scrollY / max : 0) + ')'; };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // Particles on a single canvas.
  const canvas = document.createElement('canvas'); canvas.className = 'mt-canvas'; canvas.setAttribute('aria-hidden', 'true'); document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  let dpr = 1;
  const size = () => { dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener('resize', size);
  const parts = [], rings = [];
  const hex = (c, a) => { const n = parseInt(c.slice(1), 16); return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; };
  const emit = (x, y, n, speed, life, sizeMax, spread = Math.PI * 2, dir = 0) => {
    for (let i = 0; i < n && parts.length < 400; i++) {
      const a = dir + (Math.random() - .5) * spread, v = speed * (.35 + Math.random() * .65);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, r: 1.5 + Math.random() * sizeMax,
        c: Math.random() < .6 ? accent : PALETTE[(Math.random() * PALETTE.length) | 0], star: Math.random() < .35, rot: Math.random() * 6 });
    }
  };
  const burst = (x, y) => { emit(x, y, 26, 7, 46, 4); rings.push({ x, y, t: 0 }); };
  addEventListener('pointerdown', e => burst(e.clientX, e.clientY), { passive: true });

  // Cursor state.
  const p = { x: innerWidth / 2, y: innerHeight / 3, px: 0, py: 0, seen: false };
  let dot, ring, aura;
  if (fine) {
    root.classList.add('mt-cursor');
    aura = mk('mt-aura'); dot = mk('mt-dot'); ring = mk('mt-ring');
    addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y, d = Math.hypot(dx, dy);
      p.x = e.clientX; p.y = e.clientY;
      if (!p.seen) { p.seen = true; p.px = p.x; p.py = p.y; root.classList.add('mt-live'); }
      if (d > 6) emit(p.x, p.y, Math.min(3, 1 + d / 30 | 0), 1.4, 34, 2.6, 1.4, Math.atan2(-dy, -dx));
    }, { passive: true });
    document.addEventListener('pointerleave', () => root.classList.remove('mt-live'));
    document.addEventListener('pointerenter', () => p.seen && root.classList.add('mt-live'));
    const hot = 'a, button, summary, select, label, [role="button"], .chc, .biz a, .hellos li';
    document.addEventListener('pointerover', e => root.classList.toggle('mt-hot', !!e.target.closest(hot)));
    addEventListener('pointerdown', () => root.classList.add('mt-press'));
    addEventListener('pointerup', () => root.classList.remove('mt-press'));
  }

  // Tilt + light spot on cards, magnetic buttons and chips (mouse only).
  if (fine) {
    const tiltSel = '.chc, .biz a, .steps li, .tools a, .demo-wrap, .faq details, .ptable-wrap';
    document.querySelectorAll(tiltSel).forEach(card => {
      const strength = card.matches('.demo-wrap, .ptable-wrap, .faq details') ? 2.5 : card.matches('.biz a') ? 4 : 9;
      card.classList.add('mt-card');
      card.addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse') return;
        const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        card.style.setProperty('--mx', (x * 100).toFixed(1) + '%'); card.style.setProperty('--my', (y * 100).toFixed(1) + '%');
        card.style.transition = 'transform .12s ease-out, opacity .6s';
        card.style.transform = 'perspective(900px) rotateX(' + ((.5 - y) * strength).toFixed(2) + 'deg) rotateY(' + ((x - .5) * strength).toFixed(2) + 'deg) translateY(-4px)';
      });
      card.addEventListener('pointerleave', () => { card.style.transition = 'transform .6s cubic-bezier(.2,1.2,.3,1), opacity .6s'; card.style.transform = ''; card.style.removeProperty('--mx'); card.style.removeProperty('--my'); });
    });
    const magSel = '.b, .ob-tabs button, .hellos li, .topbar nav a, .demo-tab';
    document.querySelectorAll(magSel).forEach(btn => {
      btn.classList.add('mt-mag');
      btn.addEventListener('pointermove', e => {
        const r = btn.getBoundingClientRect();
        btn.style.translate = ((e.clientX - r.left - r.width / 2) * .25).toFixed(1) + 'px ' + ((e.clientY - r.top - r.height / 2) * .35).toFixed(1) + 'px';
      });
      btn.addEventListener('pointerleave', () => { btn.style.translate = ''; });
    });
  }

  // Hero parallax layers.
  const layers = fine && hero ? [[hero.querySelector('.ob-blob'), -38], [hero.querySelector('.ob-sys'), 22], [hero.querySelector('.ob-card'), 34], [hero.querySelector('h1'), -8]].filter(l => l[0]) : [];
  const hp = { x: 0, y: 0 };

  // One animation loop.
  (function frame() {
    if (fine && p.seen) {
      p.px += (p.x - p.px) * .2; p.py += (p.y - p.py) * .2;
      dot.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
      ring.style.transform = 'translate(' + p.px + 'px,' + p.py + 'px)';
      aura.style.transform = 'translate(' + p.px + 'px,' + p.py + 'px)';
      if (layers.length) {
        const r = hero.getBoundingClientRect();
        const tx = r.bottom > 0 ? (p.x / innerWidth - .5) : 0, ty = r.bottom > 0 ? (p.y / innerHeight - .5) : 0;
        hp.x += (tx - hp.x) * .08; hp.y += (ty - hp.y) * .08;
        for (const [n, k] of layers) n.style.translate = (hp.x * k).toFixed(2) + 'px ' + (hp.y * k).toFixed(2) + 'px';
      }
    }
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = rings.length - 1; i >= 0; i--) {
      const g = rings[i]; g.t++;
      const k = g.t / 32; if (k >= 1) { rings.splice(i, 1); continue; }
      ctx.beginPath(); ctx.arc(g.x, g.y, 8 + k * 70, 0, Math.PI * 2); ctx.strokeStyle = hex(accent, (1 - k) * .55); ctx.lineWidth = 2.5 * (1 - k) + .5; ctx.stroke();
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i]; q.life--;
      if (q.life <= 0) { parts.splice(i, 1); continue; }
      q.x += q.vx; q.y += q.vy; q.vx *= .94; q.vy = q.vy * .94 + .06; q.rot += .08;
      const a = q.life / q.max, r = q.r * (.4 + a * .6);
      ctx.fillStyle = hex(q.c, a * .85);
      if (q.star) {
        ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot); ctx.beginPath();
        for (let s = 0; s < 4; s++) { ctx.rotate(Math.PI / 2); ctx.lineTo(0, -r * 2.2); ctx.lineTo(r * .5, -r * .5); }
        ctx.fill(); ctx.restore();
      } else { ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill(); }
    }
    requestAnimationFrame(frame);
  })();
})();
