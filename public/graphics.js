/*! Mar-Khoor homepage motion graphics helper (styles in graphics.css).
 *  - plays the step scenes and the message-to-kitchen walkthrough only while they are on screen
 *  - adds drifting background shapes to the lower sections
 *  - floats the greetings up over the mountains band (text copied from the greeting chips)
 *  - counts numbers up (plan limits, prices, tool prices) when they scroll into view
 *  Text only (no innerHTML). Reduced motion: scenes stay still, numbers show at once. */
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; n.setAttribute('aria-hidden', 'true'); return n; };

  // Play scenes while visible.
  const scenes = document.querySelectorAll('.st-art, .fl');
  if (!still && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => entries.forEach(e => e.target.classList.toggle('play', e.isIntersecting)), { threshold: 0.25 });
    scenes.forEach(n => io.observe(n));
  }
  if (still) return;

  // Background shapes.
  // The first and last colours follow the page accent, which changes with the hero orbit.
  const COLORS = ['var(--ember)', '#0B7285', '#C2255C', '#5F3DC4', 'var(--ember)'];
  const SHAPES = {
    businesses: [['g-blob', 8, 70, 320, 0], ['g-ring', 82, 12, 180, 1], ['g-dot', 92, 70, 0, 2], ['g-dot', 4, 20, 0, 3]],
    flow: [['g-blob', 85, 10, 340, 3], ['g-blob', 5, 80, 260, 1], ['g-ring', 10, 15, 140, 0], ['g-dot', 70, 88, 0, 2]],
    'how-it-works': [['g-blob', 90, 80, 300, 2], ['g-ring', 4, 70, 200, 3], ['g-dot', 50, 10, 0, 0]],
    plans: [['g-blob', 6, 30, 320, 0], ['g-ring', 92, 60, 220, 1], ['g-dot', 80, 8, 0, 3]],
    faq: [['g-blob', 92, 30, 280, 1], ['g-dot', 8, 70, 0, 2], ['g-ring', 70, 90, 160, 0]],
    about: [['g-blob', 80, 50, 360, 0], ['g-blob', 10, 40, 240, 2], ['g-dot', 50, 20, 0, 1]],
  };
  for (const [id, list] of Object.entries(SHAPES)) {
    const sec = document.getElementById(id); if (!sec) continue;
    sec.classList.add('has-shapes');
    const box = el('div', 'g-shapes');
    list.forEach(([cls, x, y, size, c], i) => {
      const s = el('span', cls); const col = COLORS[c];
      s.style.left = x + '%'; s.style.top = y + '%'; s.style.color = col;
      if (size) { s.style.width = s.style.height = size + 'px'; s.style.marginLeft = s.style.marginTop = -size / 2 + 'px'; }
      if (cls === 'g-blob') s.style.background = col;
      s.style.animationDelay = -(i * 3.7) + 's';
      box.append(s);
    });
    sec.prepend(box);
  }

  // Floating greetings.
  const band = document.querySelector('.tongues');
  const words = [...document.querySelectorAll('.tongues .hellos li')].map(li => [li.textContent.trim(), li.getAttribute('lang')]);
  if (band && words.length) {
    const box = el('div', 'tg-float');
    words.forEach(([text, lang], i) => {
      const s = el('span'); s.textContent = text; if (lang) s.lang = lang;
      s.style.left = (52 + (i * 37) % 44) + '%';
      s.style.animationDelay = -(i * 1.75) + 's';
      s.style.animationDuration = (12 + (i % 3) * 2) + 's';
      box.append(s);
    });
    band.prepend(box);
  }

  // Count-up numbers.
  const NUM = /^(\D*?)(\d[\d,]*(?:\.\d+)?)(.*)$/s;
  const run = n => {
    const m = n.textContent.trim().match(NUM); if (!m) return;
    const target = parseFloat(m[2].replace(/,/g, '')); if (!isFinite(target) || target === 0) return;
    const dec = (m[2].split('.')[1] || '').length, commas = m[2].includes(',') || target >= 10000;
    const fmt = v => commas ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec);
    const t0 = performance.now(), D = 1100; n._counting = true; n.classList.add('g-counting');
    const step = now => {
      const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3);
      n.textContent = m[1] + fmt(target * e) + m[3];
      if (k < 1) requestAnimationFrame(step); else { n.textContent = m[1] + m[2] + m[3]; n._counting = false; n._done = n.textContent; n.classList.remove('g-counting'); }
    };
    requestAnimationFrame(step);
  };
  const nums = [...document.querySelectorAll('.ptable tbody td, .tools em')];
  const seen = new WeakSet();
  const cio = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { seen.add(e.target); run(e.target); cio.unobserve(e.target); } }), { threshold: 0.6 });
  nums.forEach(n => cio.observe(n));
  // Prices arrive later (and change with the country): count again when they change while visible.
  const mo = new MutationObserver(list => {
    for (const r of list) {
      const n = r.target.nodeType === 3 ? r.target.parentElement : r.target;
      if (!n || n._counting || !seen.has(n) || n.textContent === n._done) continue;
      run(n);
    }
  });
  nums.forEach(n => mo.observe(n, { childList: true, characterData: true, subtree: true }));
})();
