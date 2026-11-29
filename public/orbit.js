/*! Mar-Khoor homepage hero "Orbit": restaurant, clinic, salon and hotel circle the AI desk.
 *  Every few seconds the next one comes to the front, the accent colour changes and its booking
 *  card flips in. Also reveals the animated channels cards. Text only (no innerHTML). */
(() => {
  const hero = document.getElementById('orbit-hero');
  if (!hero) return;
  const DESKS = [
    { key: 'restaurant', word: 'restaurant', colour: '#E8590C', icon: 'ob-pot', biz: 'Lahore Grill', title: 'Order #1044 confirmed', detail: 'Family deal · delivery · Rs 3,499' },
    { key: 'clinic', word: 'clinic', colour: '#0B7285', icon: 'ob-plus', biz: 'City Care Clinic', title: 'Appointment booked', detail: 'Mon 9:30 · Dr. Ayesha Khan' },
    { key: 'salon', word: 'salon', colour: '#C2255C', icon: 'ob-scissors', biz: 'Glow Studio', title: 'Booking confirmed', detail: 'Sat 3:00 pm · Haircut · Sana' },
    { key: 'hotel', word: 'hotel', colour: '#5F3DC4', icon: 'ob-key', biz: 'Hunza View Hotel', title: 'Reservation held', detail: 'Fri–Sun · Room 101 · 2 nights' },
  ];
  const svgNS = 'http://www.w3.org/2000/svg';
  const sys = document.getElementById('ob-sys'), ring = document.getElementById('ob-ring');
  const card = document.getElementById('ob-card'), word = document.getElementById('ob-word');
  const tabs = [...hero.querySelectorAll('.ob-tabs button')];
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  const planets = DESKS.map((d, i) => {
    const p = el('div', 'ob-planet'); p.style.transform = 'rotate(' + i * 90 + 'deg)'; p.style.setProperty('--a', i * 90 + 'deg');
    const pl = el('div', 'ob-pl'); pl.style.color = d.colour;
    const svg = document.createElementNS(svgNS, 'svg'); svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(svgNS, 'use'); use.setAttribute('href', '#' + d.icon);
    svg.append(use); pl.append(svg); p.append(pl); ring.append(p); return p;
  });

  const oxPlanets = [...document.querySelectorAll('#businesses .ox-pl')];
  const oxCards = [...document.querySelectorAll('#businesses .ox-card')];

  // Full accent family per desk; text on a filled button is white except on the light orange.
  const THEMES = {
    restaurant: { '--ember': '#E8590C', '--ember-ink': '#12131A', '--ember-text': '#A7470A', '--ember-soft': '#FFF0E6', '--ember-line': '#F5C9A6', '--ground': '#FEF7F3', '--sunk': '#FCEDE4', '--line': '#FBE1D3', '--mk-accent': '#F08A2E', '--mk-accent-ink': '#140C05' },
    clinic: { '--ember': '#0B7285', '--ember-ink': '#FFFFFF', '--ember-text': '#08596A', '--ember-soft': '#E6F4F6', '--ember-line': '#A9D6DE', '--ground': '#F3F8F9', '--sunk': '#E4EFF2', '--line': '#D3E6E9', '--mk-accent': '#0B7285', '--mk-accent-ink': '#FFFFFF' },
    salon: { '--ember': '#C2255C', '--ember-ink': '#FFFFFF', '--ember-text': '#9C1C49', '--ember-soft': '#FCE8EF', '--ember-line': '#EFB3C8', '--ground': '#FCF4F7', '--sunk': '#F8E7ED', '--line': '#F4D8E2', '--mk-accent': '#C2255C', '--mk-accent-ink': '#FFFFFF' },
    hotel: { '--ember': '#5F3DC4', '--ember-ink': '#FFFFFF', '--ember-text': '#4A2EA0', '--ember-soft': '#EFEBFB', '--ember-line': '#C6B8EF', '--ground': '#F7F5FC', '--sunk': '#EDEAF9', '--line': '#E2DCF4', '--mk-accent': '#5F3DC4', '--mk-accent-ink': '#FFFFFF' },
  };
  let now = 0, turns = 0, timer;
  function show(i) {
    turns += ((i - now) % 4 + 4) % 4; now = i;
    const d = DESKS[i];
    sys.style.setProperty('--rot', -turns * 90 + 'deg');
    hero.style.setProperty('--oc', d.colour);
    // The whole page takes the colour of the desk in the orbit: backgrounds, buttons, links, numbers and graphics.
    for (const [k, v] of Object.entries(THEMES[d.key])) document.body.style.setProperty(k, v);
    planets.forEach((p, j) => p.classList.toggle('now', j === i));
    tabs.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
    oxPlanets.forEach((n, j) => n.classList.toggle('now', j === i));
    oxCards.forEach((n, j) => n.classList.toggle('now', j === i));
    word.classList.add('out');
    setTimeout(() => { word.textContent = d.word; word.classList.remove('out'); }, 300);
    card.classList.remove('flip'); void card.offsetWidth; card.classList.add('flip');
    setTimeout(() => { card.replaceChildren(el('small', null, d.biz), el('b', null, '✓ ' + d.title), el('span', null, d.detail)); }, 300);
  }
  const start = () => { clearInterval(timer); timer = setInterval(() => show((now + 1) % 4), 3200); };
  tabs.forEach((b, i) => b.addEventListener('click', () => { show(i); start(); }));
  show(0); start();

  // Channels: reveal the heading words and cards when they scroll into view; run the call timer.
  const io = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { threshold: 0.2 });
  document.querySelectorAll('#channels h2, #channels .chc').forEach(n => io.observe(n));
  // Every later section: headings, intros and cards rise in (one after another) as they scroll into view.
  // Classes are added here, so without JavaScript or with reduced motion everything simply shows.
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const groups = [
      ['.tongues h2, .tongues .intro'], ['.tongues .hellos li', 'rv-pop'],
      ['#demo .demo-wrap'],
      ['#flow h2, #flow .intro'], ['#flow .fl-s'],
      ['#how-it-works h2'], ['#how-it-works .steps li'],
      ['#plans h2, #plans .intro'], ['#plans .ptable-wrap'], ['#plans .tools-title'], ['#plans .tools a'],
      ['#faq h2'], ['#faq .faq details'],
      ['#about h2'], ['#about .wrap > div'],
    ];
    const rv = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in'); rv.unobserve(e.target); }
    }), { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
    for (const [selector, variant] of groups) document.querySelectorAll(selector).forEach((n, i) => {
      n.classList.add('rv'); if (variant) n.classList.add(variant);
      n.style.setProperty('--ri', Math.min(i, 8)); rv.observe(n);
    });
  }
  const clock = document.getElementById('ch-clock');
  if (clock) { let s = 0; setInterval(() => { s = (s + 1) % 60; clock.textContent = '00:' + String(s).padStart(2, '0'); }, 1000); }

  // Scroll scene: the hero orbit sinks and grows as the hero scrolls away, then the business types
  // section stays pinned while its orbit comes down, opens up and each kind of business comes out
  // beside its planet. Wide screens with motion allowed only; elsewhere the section shows in order.
  const ox = document.getElementById('businesses');
  if (ox) {
    const orbit = ox.querySelector('.ox-orbit'), head = ox.querySelector('.ox-head'), ring = ox.querySelector('.ox-ring');
    const wide = matchMedia('(min-width: 961px)'), still = matchMedia('(prefers-reduced-motion: reduce)');
    const DIRS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const clamp = v => v < 0 ? 0 : v > 1 ? 1 : v;
    const ease = t => 1 - Math.pow(1 - t, 3);
    let on = false, queued = false;
    const clear = () => {
      ox.classList.remove('ox-on'); on = false;
      for (const n of [sys, orbit, head, ring, ...oxPlanets, ...oxCards]) { n.style.transform = n.style.opacity = n.style.scale = ''; }
      for (const n of [...oxPlanets, ...oxCards]) n.style.translate = '';
    };
    const update = () => {
      queued = false;
      if (!wide.matches || still.matches) { if (on) clear(); return; }
      if (!on) { ox.classList.add('ox-on'); on = true; }
      // Hero orbit sinks toward the next section and grows while the hero leaves.
      const q = clamp(scrollY / Math.max(1, hero.offsetHeight));
      sys.style.transform = 'translateY(' + (q * 34).toFixed(2) + 'vh) scale(' + (1 + q * .3).toFixed(3) + ')';
      sys.style.opacity = (1 - clamp((q - .55) / .45)).toFixed(3);
      // Pinned scene progress.
      const r = ox.getBoundingClientRect();
      const p = clamp(-r.top / Math.max(1, r.height - innerHeight));
      const seg = (a, b) => ease(clamp((p - a) / (b - a)));
      const come = ease(clamp((innerHeight - r.top) / innerHeight)); // the orbit is already arriving as the section enters
      const grow = seg(0, .32);
      orbit.style.transform = 'translate(-50%,-50%) translateY(' + ((1 - come) * -30).toFixed(2) + 'vh) scale(' + (.42 + .58 * grow).toFixed(3) + ')';
      ring.style.transform = 'rotate(' + (p * 90).toFixed(2) + 'deg)';
      head.style.opacity = (.25 + .75 * seg(0, .18)).toFixed(3);
      const open = seg(.12, .45);
      oxPlanets.forEach((n, i) => {
        const [x, y] = DIRS[i];
        n.style.translate = (x * 196 * open).toFixed(1) + '% ' + (y * 196 * open).toFixed(1) + '%';
        n.style.scale = (.5 + .5 * open).toFixed(3);
        n.style.opacity = (.2 + .8 * open).toFixed(3);
      });
      oxCards.forEach((n, i) => {
        const k = seg(.34 + i * .1, .56 + i * .1), [x, y] = DIRS[i];
        n.style.opacity = k.toFixed(3);
        n.style.translate = (-x * 140 * (1 - k)).toFixed(1) + 'px ' + (-y * 90 * (1 - k)).toFixed(1) + 'px';
        n.style.scale = (.82 + .18 * k).toFixed(3);
      });
    };
    const ask = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    addEventListener('scroll', ask, { passive: true });
    addEventListener('resize', ask);
    wide.addEventListener('change', ask); still.addEventListener('change', ask);
    update();
  }
})();
