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

  // Scroll story, wide screens with motion allowed. One orbit travels down the page:
  //  1. As soon as the page scrolls it takes over from the hero orbit (same core, ring and planets in
  //     the same places) and comes down to the business types section, planets gliding to the corners.
  //  2. That section stays pinned: a halo opens and each kind of business comes out beside its planet,
  //     then goes back in.
  //  3. While the page moves on to the tools section the orbit comes down with it: the business planets
  //     go back into the core and WhatsApp, calls and website come out and turn round it.
  //  4. The tools section stays pinned: the tools keep turning, then the orbit steps up and each tool
  //     flies out into its card, which explains it. Afterwards the orbit scrolls away with the page.
  // Elsewhere (phones, reduced motion) both sections simply show in order.
  const ox = document.getElementById('businesses'), cx = document.getElementById('channels');
  if (ox && cx) {
    const stage = ox.querySelector('.ox-stage'), orbit = ox.querySelector('.ox-orbit'), head = ox.querySelector('.ox-head');
    const halo = ox.querySelector('.ox-ring-2'), heroCore = sys.querySelector('.ob-core');
    const tools = [...ox.querySelectorAll('.ox-tool')];
    const cxHead = cx.querySelector('.intro'), chx = cx.querySelector('.chx'), chc = [...cx.querySelectorAll('.chc')];
    const wide = matchMedia('(min-width: 961px)'), still = matchMedia('(prefers-reduced-motion: reduce)');
    const DIRS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const GOAL = [315, 45, 225, 135]; // degrees clockwise from the top: top left, top right, bottom left, bottom right
    const R = 238; // planet distance from the centre, in planet widths (ring radius 50% / planet 21%)
    const clamp = v => v < 0 ? 0 : v > 1 ? 1 : v;
    const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const out = t => 1 - Math.pow(1 - t, 3);
    const span = (v, a, b) => clamp((v - a) / Math.max(1, b - a));
    const lerp = (a, b, k) => a + (b - a) * k;
    const at = (deg, r) => { const a = deg * Math.PI / 180; return (Math.sin(a) * r).toFixed(1) + '% ' + (-Math.cos(a) * r).toFixed(1) + '%'; };
    let on = false, queued = false, g = null, from = null;
    const moved = () => [sys, orbit, head, halo, ...oxPlanets, ...oxCards, ...tools, ...chc];
    const clear = () => {
      ox.classList.remove('ox-on'); cx.classList.remove('cx-on'); on = false; g = null; from = null; hero0 = null;
      for (const n of moved()) { n.style.transform = n.style.opacity = n.style.scale = n.style.translate = n.style.visibility = ''; }
    };
    // Layout numbers, read fresh on every frame: fonts, images and prices that load late change the
    // page height, and stale numbers would run the business part before its section is on screen.
    // Positions on screen are for a pinned section (its top at 0). Only the hero orbit's place is kept,
    // because its breathing animation would make a fresh reading wobble; it is read again on resize.
    let hero0 = null;
    const measure = () => {
      const sy = scrollY;
      if (!hero0) { const hc = heroCore.getBoundingClientRect(); hero0 = { hx: hc.left + hc.width / 2, hy: hc.top + hc.height / 2 + sy }; }
      const oxr = ox.getBoundingClientRect(), st = stage.getBoundingClientRect(), sk = ox.querySelector('.ox-stick').getBoundingClientRect();
      const cxr = cx.getBoundingClientRect(), ih = cxHead.getBoundingClientRect(), cr = chx.getBoundingClientRect(), ck = cx.querySelector('.cx-stick').getBoundingClientRect();
      const W = orbit.offsetWidth, below = ih.bottom - ck.top + 16, cards = cr.top - ck.top - 16;
      g = {
        W, s0: sys.offsetWidth / W, hx: hero0.hx, hy: hero0.hy,
        x: st.left + st.width / 2, y1: st.top - sk.top + st.height / 2,
        y2: (below + innerHeight) / 2, s2: Math.min(1, (innerHeight - below - 40) / W / 1.45),
        y3: (below + cards) / 2, s3: Math.max(.28, Math.min(.6, (cards - below) / W)),
        a: sy + oxr.top, b: sy + oxr.top + oxr.height - innerHeight,
        c: sy + cxr.top, d: sy + cxr.top + cxr.height - innerHeight,
        cards: chc.map(n => [cr.left + n.offsetLeft + n.offsetWidth / 2, cr.top - ck.top + n.offsetTop + n.offsetHeight / 2]),
      };
    };
    const update = () => {
      queued = false;
      if (!wide.matches || still.matches) { if (on) clear(); return; }
      if (!on) { ox.classList.add('ox-on'); cx.classList.add('cx-on'); on = true; hero0 = null; }
      measure();
      const sy = scrollY;
      // Hand over from the hero orbit: copy where its planets are right now, once per trip.
      if (sy <= 0) from = null;
      else if (!from) { const rot = parseFloat(sys.style.getPropertyValue('--rot')) || 0; from = GOAL.map((_, i) => i * 90 + rot); }
      sys.style.opacity = sy > 0 ? '0' : '1';
      orbit.style.opacity = sy > 0 ? '1' : '0';

      const t = ease(span(sy, 0, g.a));           // 1. hero -> businesses
      const p = span(sy, g.a, g.b);               // 2. businesses pinned
      const u = span(sy, g.b, g.c), ue = ease(u); // 3. businesses -> tools
      const q = span(sy, g.c, g.d);               // 4. tools pinned
      const seg = (v, a, b) => out(clamp((v - a) / (b - a)));
      const explain = seg(q, .32, .62);

      // Where the orbit is and how big.
      let x = g.x, y, sc;
      if (sy < g.a) { x = lerp(g.hx, g.x, t); y = lerp(g.hy - sy, g.y1, t); sc = lerp(g.s0, 1, t); }
      else if (sy < g.b) { y = g.y1; sc = 1; }
      else if (sy < g.c) { y = lerp(g.y1, g.y2, ue) + Math.sin(u * Math.PI) * 60; sc = lerp(1, g.s2, ue); }
      else if (sy < g.d) { y = lerp(g.y2, g.y3, explain); sc = lerp(g.s2, g.s3, explain); }
      else { y = g.y3 - (sy - g.d); sc = g.s3; }
      orbit.style.transform = 'translate(' + (x - g.W / 2).toFixed(1) + 'px,' + (y - g.W / 2).toFixed(1) + 'px) scale(' + sc.toFixed(3) + ')';
      orbit.style.visibility = y < -g.W ? 'hidden' : '';

      // Business planets: hero places -> corners, then back into the core on the way to the tools.
      const home = ease(u < 1 ? 1 - clamp(u / .45) : 0);
      oxPlanets.forEach((n, i) => {
        const a0 = from ? from[i] : GOAL[i], d = ((GOAL[i] - a0) % 360 + 540) % 360 - 180;
        n.style.translate = at(a0 + d * t, R * (sy < g.b ? 1 : home));
        n.style.scale = sy < g.b ? '' : (.3 + .7 * home).toFixed(3);
        n.style.opacity = sy < g.b ? '' : home.toFixed(3);
      });
      head.style.opacity = (.3 + .7 * clamp(t * 1.25 - .25)).toFixed(3);
      const open = seg(p, 0, .22) * (1 - seg(u, 0, .5));
      halo.style.opacity = open.toFixed(3); halo.style.scale = (.7 + .3 * open).toFixed(3);
      halo.style.transform = 'rotate(' + (p * -60).toFixed(2) + 'deg)';
      oxCards.forEach((n, i) => {
        const k = seg(p, .08 + i * .09, .26 + i * .09) * (1 - seg(p, .88, 1)), [dx, dy] = DIRS[i];
        n.style.opacity = k.toFixed(3);
        n.style.translate = (-dx * 140 * (1 - k)).toFixed(1) + 'px ' + (-dy * 90 * (1 - k)).toFixed(1) + 'px';
        n.style.scale = (.82 + .18 * k).toFixed(3);
      });

      // Tools: out of the core on the way down, turning round while pinned, then out into their cards.
      const show = ease(span(u, .45, 1)), spin = sy * .12;
      tools.forEach((n, i) => {
        const k = sy < g.c ? 0 : seg(q, .32 + i * .08, .56 + i * .08);
        const [cxp, cyp] = g.cards[i];
        // From the orbit position to the card centre, in planet widths of the scaled orbit.
        const ang = (spin + i * 120) * Math.PI / 180, rr = R * show;
        const ox0 = Math.sin(ang) * rr, oy0 = -Math.cos(ang) * rr;
        const unit = g.W * .21 * sc / 100;
        const ox1 = (cxp - x) / unit, oy1 = (cyp - (sy < g.d ? y : g.y3)) / unit;
        n.style.translate = lerp(ox0, ox1, k).toFixed(1) + '% ' + lerp(oy0, oy1, k).toFixed(1) + '%';
        n.style.opacity = (sy < g.b ? 0 : show * (1 - k)).toFixed(3);
        n.style.scale = (.4 + .6 * show + 1.2 * k).toFixed(3);
      });
      chc.forEach((n, i) => {
        const k = seg(q, .4 + i * .08, .62 + i * .08);
        n.style.opacity = k.toFixed(3);
        n.style.scale = (.6 + .4 * k).toFixed(3);
        n.style.translate = '0 ' + (40 * (1 - k)).toFixed(1) + 'px';
      });
    };
    const ask = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    addEventListener('scroll', ask, { passive: true });
    addEventListener('resize', () => { hero0 = null; ask(); });
    if (document.fonts) document.fonts.ready.then(() => { hero0 = null; ask(); });
    wide.addEventListener('change', ask); still.addEventListener('change', ask);
    addEventListener('load', () => { hero0 = null; ask(); });
    update();
  }
})();
