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

  // Scroll story, on every screen size with motion allowed. One orbit travels down the page:
  //  1. As soon as the page scrolls it takes over from the hero orbit (same core, ring and planets in
  //     the same places) and comes down to the business types section, planets gliding to the corners.
  //  2. That section stays pinned: a halo opens and each kind of business comes out beside its planet,
  //     then goes back in.
  //  3. Then, section by section (tools, the order flow, setup, plans, single tools), the orbit comes
  //     down with the page, that section's things come out of its core and turn round it while the
  //     section stays pinned, then the orbit steps aside and each one flies out into its place on the
  //     page. After the last section the orbit scrolls away with the page.
  // With reduced motion every section simply shows in order.
  const ox = document.getElementById('businesses'), cx = document.getElementById('channels');
  if (ox && cx) {
    const svgNS2 = 'http://www.w3.org/2000/svg';
    const stage = ox.querySelector('.ox-stage'), orbit = ox.querySelector('.ox-orbit'), head = ox.querySelector('.ox-head');
    const halo = ox.querySelector('.ox-ring-2'), heroCore = sys.querySelector('.ob-core');
    const wide = matchMedia('(min-width: 1px)'), still = matchMedia('(prefers-reduced-motion: reduce)'); // every screen size; phones get their own layout in orbit.css
    const DIRS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const GOAL = [315, 45, 225, 135]; // degrees clockwise from the top: top left, top right, bottom left, bottom right
    const R = 238; // planet distance from the centre, in planet widths (ring radius 50% / planet 21%)
    const clamp = v => v < 0 ? 0 : v > 1 ? 1 : v;
    const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const out = t => 1 - Math.pow(1 - t, 3);
    const span = (v, a, b) => clamp((v - a) / Math.max(1, b - a));
    const seg = (v, a, b) => out(clamp((v - a) / (b - a)));
    const lerp = (a, b, k) => a + (b - a) * k;
    const at = (deg, r) => { const a = deg * Math.PI / 180; return (Math.sin(a) * r).toFixed(1) + '% ' + (-Math.cos(a) * r).toFixed(1) + '%'; };
    // A planet carries a small copy of the thing it stands for, picked from the section itself:
    // the step's picture and name, the plan's name, the tool's icon and name.
    const icon = name => { const v = document.createElementNS(svgNS2, 'svg'), u = document.createElementNS(svgNS2, 'use'); u.setAttribute('href', '#' + name); v.append(u); return v; };
    const planet = (art, title, cls) => {
      const n = el('span', 'ox-tool ox-gen'), card = el('span', 'ox-mini' + (cls ? ' ' + cls : ''));
      if (art) { const a = art.cloneNode(true); a.removeAttribute('id'); a.querySelectorAll('[id]').forEach(x => x.removeAttribute('id')); const box = el('span', 'ox-art'); box.append(a); card.append(box); }
      if (title) card.append(el('b', null, title));
      n.append(card); orbit.append(n); return n;
    };
    const txt = (n, sel) => (n.querySelector(sel)?.textContent || '').trim();
    // Each later section is a stop: its things (items), where each one's planet lands (targets),
    // the heading the orbit stays below, the box the items sit in, and the planets.
    const wrapStick = sec => { const w = sec.querySelector(':scope > .wrap'), k = el('div', 'os-stick'); sec.insertBefore(k, w); k.append(w); return k; };
    const stops = [];
    const cxItems = [...cx.querySelectorAll('.chc')];
    stops.push({ sec: cx, stick: cx.querySelector('.cx-stick'), fixed: true, head: cx.querySelector('.intro'), box: cx.querySelector('.chx'),
      items: cxItems.map(n => [n]), targets: cxItems, planets: [...ox.querySelectorAll('.ox-tool')] });
    const flow = document.getElementById('flow');
    if (flow) { const it = [...flow.querySelectorAll('.fl-s')]; stops.push({ sec: flow, stick: wrapStick(flow), head: flow.querySelector('.intro'), box: flow.querySelector('.fl'),
      items: it.map(n => [n]), targets: it.map(n => n.querySelector('.fl-art') || n), planets: it.map(n => planet(n.querySelector('.fl-art'), txt(n, 'b'), 'ox-mini-flow')), also: flow.querySelector('.fl-rail') }); }
    const how = document.getElementById('how-it-works');
    if (how) { const it = [...how.querySelectorAll('.steps > li')]; stops.push({ sec: how, stick: wrapStick(how), head: how.querySelector('h2'), box: how.querySelector('.steps'),
      items: it.map(n => [n]), targets: it.map(n => n.querySelector('.st-art') || n), planets: it.map(n => planet(n.querySelector('.st-art'), txt(n, 'h3'), 'ox-mini-step')) }); }
    const plans = document.getElementById('plans');
    if (plans) { const rows = [...plans.querySelectorAll('.ptable tr')], cols = [1, 2, 3].map(c => rows.map(r => r.children[c]).filter(Boolean));
      stops.push({ sec: plans, stick: wrapStick(plans), head: plans.querySelector('.pnote'), box: plans.querySelector('.ptable-wrap'), cells: true,
        items: cols, targets: cols.map(c => c[0]), planets: cols.map(c => planet(null, txt(c[0], '.pname'), c[0].classList.contains('pick') ? 'ox-mini-pick' : '')) }); }
    const one = document.getElementById('one-tool');
    if (one) { const it = [...one.querySelectorAll('.tools > a')]; stops.push({ sec: one, stick: wrapStick(one), head: one.querySelector('.tools-title'), box: one.querySelector('.tools'),
      items: it.map(n => [n]), targets: it, planets: it.map((n, i) => planet(icon(['ob-web', 'ob-wa', 'ob-call'][i]), txt(n, 'b'), 'ox-mini-tool')) }); }
    for (const st of stops) if (!st.fixed) st.sec.classList.add('os');

    let on = false, queued = false, g = null, from = null, hero0 = null;
    const PIN = 1.7; // scroll length of each stop's pin, in screen heights
    const touched = () => [sys, orbit, head, halo, ...oxPlanets, ...oxCards, ...stops.flatMap(st => [...st.planets, ...st.items.flat(), st.also, st.stick].filter(Boolean))];
    const clear = () => {
      ox.classList.remove('ox-on'); cx.classList.remove('cx-on'); on = false; g = null; from = null; hero0 = null;
      for (const st of stops) { st.sec.classList.remove('os-on'); if (!st.fixed) st.sec.style.height = ''; }
      for (const n of touched()) { n.style.transform = n.style.opacity = n.style.scale = n.style.translate = n.style.visibility = n.style.top = ''; }
    };
    // Layout numbers, read fresh on every frame (late fonts, images and prices move things). Positions on
    // screen are for a pinned section. Only the hero orbit's place is kept; it is read again on resize.
    const measure = () => {
      const sy = scrollY, ih = innerHeight;
      if (!hero0) { const hc = heroCore.getBoundingClientRect(); hero0 = { hx: hc.left + hc.width / 2, hy: hc.top + hc.height / 2 + sy }; }
      const oxr = ox.getBoundingClientRect(), str = stage.getBoundingClientRect(), sk = ox.querySelector('.ox-stick').getBoundingClientRect();
      const W = orbit.offsetWidth;
      g = { W, s0: sys.offsetWidth / W, hx: hero0.hx, hy: hero0.hy, x: str.left + str.width / 2, y1: str.top - sk.top + str.height / 2,
        a: sy + oxr.top, b: sy + oxr.top + oxr.height - ih, stops: [] };
      for (const st of stops) {
        const h = st.stick.offsetHeight, top = st.fixed ? 0 : Math.min(0, ih - h);
        if (!st.fixed) { st.stick.style.top = top + 'px'; st.sec.style.height = (h + PIN * ih) + 'px'; }
        const r = st.sec.getBoundingClientRect(), k = st.stick.getBoundingClientRect(), wr = st.stick.querySelector('.wrap').getBoundingClientRect();
        const hr = st.head.getBoundingClientRect();
        const headBottom = hr.bottom - k.top + top + 16, boxTop = st.box.getBoundingClientRect().top - k.top + top - 16;
        const cxm = wr.left + wr.width / 2, gap = boxTop - headBottom;
        const spinS = Math.max(.32, Math.min(1, (ih - headBottom - 40) / W / 1.45));
        const dock = gap > .3 * W
          ? { x: cxm, y: (headBottom + boxTop) / 2, s: Math.max(.28, Math.min(.6, gap / W)) }
          : (() => { const tr = (st.sec.querySelector('h2, h3') || st.head).getBoundingClientRect(), ds = Math.min(.34, 150 / W);
              return { x: wr.right - W * ds / 2 - 8, y: Math.max(80 + W * ds / 2, tr.top - k.top + top + tr.height / 2), s: ds }; })();
        g.stops.push({
          a: sy + r.top - top, b: sy + r.top + r.height - h - top,
          spin: { x: cxm, y: Math.max(headBottom + W * spinS * .72, (headBottom + ih) / 2), s: spinS }, dock,
          t: st.targets.map(n => { const q = n.getBoundingClientRect(); return [q.left + q.width / 2, q.top - k.top + top + q.height / 2]; }),
        });
      }
    };
    const update = () => {
      queued = false;
      if (!wide.matches || still.matches) { if (on) clear(); return; }
      if (!on) { ox.classList.add('ox-on'); cx.classList.add('cx-on'); for (const st of stops) st.sec.classList.add('os-on'); on = true; hero0 = null; }
      measure();
      const sy = scrollY;
      // Hand over from the hero orbit: copy where its planets are right now, once per trip.
      if (sy <= 0) from = null;
      else if (!from) { const rot = parseFloat(sys.style.getPropertyValue('--rot')) || 0; from = GOAL.map((_, i) => i * 90 + rot); }
      sys.style.opacity = sy > 0 ? '0' : '1';
      orbit.style.opacity = sy > 0 ? '1' : '0';

      const t = ease(span(sy, 0, g.a));  // hero -> businesses
      const p = span(sy, g.a, g.b);      // businesses pinned
      const S = g.stops;
      // Where the orbit is and how big.
      let x, y, sc;
      if (sy < g.a) { x = lerp(g.hx, g.x, t); y = lerp(g.hy - sy, g.y1, t); sc = lerp(g.s0, 1, t); }
      else if (sy < g.b) { x = g.x; y = g.y1; sc = 1; }
      else {
        let prev = { x: g.x, y: g.y1, s: 1, b: g.b };
        for (let j = 0; j < S.length; j++) {
          const m = S[j];
          if (sy < m.a) { // coming down from the previous stop
            const u = ease(span(sy, prev.b, m.a)), py = prev.y - (sy - prev.b) * .35;
            x = lerp(prev.x, m.spin.x, u); y = lerp(py, m.spin.y, u) + Math.sin(u * Math.PI) * 50; sc = lerp(prev.s, m.spin.s, u); break;
          }
          const q = span(sy, m.a, m.b), e = seg(q, .3, .62);
          x = lerp(m.spin.x, m.dock.x, e); y = lerp(m.spin.y, m.dock.y, e); sc = lerp(m.spin.s, m.dock.s, e);
          if (sy <= m.b) break;
          prev = { x: m.dock.x, y: m.dock.y, s: m.dock.s, b: m.b };
          if (j === S.length - 1) { y = m.dock.y - (sy - m.b); } // the end: scroll away with the page
        }
      }
      orbit.style.transform = 'translate(' + (x - g.W / 2).toFixed(1) + 'px,' + (y - g.W / 2).toFixed(1) + 'px) scale(' + sc.toFixed(3) + ')';
      orbit.style.visibility = y < -g.W ? 'hidden' : '';
      const unit = g.W * .21 * sc / 100;

      // Business part (unchanged look): planets from the hero places to the corners, cards out and back.
      const u0 = S.length ? span(sy, g.b, S[0].a) : 0;
      const home = ease(u0 < 1 ? 1 - clamp(u0 / .45) : 0);
      oxPlanets.forEach((n, i) => {
        const a0 = from ? from[i] : GOAL[i], d = ((GOAL[i] - a0) % 360 + 540) % 360 - 180;
        n.style.translate = at(a0 + d * t, R * (sy < g.b ? 1 : home));
        n.style.scale = sy < g.b ? '' : (.3 + .7 * home).toFixed(3);
        n.style.opacity = sy < g.b ? '' : home.toFixed(3);
      });
      head.style.opacity = (.3 + .7 * clamp(t * 1.25 - .25)).toFixed(3);
      const open = seg(p, 0, .22) * (1 - seg(u0, 0, .5));
      halo.style.opacity = open.toFixed(3); halo.style.scale = (.7 + .3 * open).toFixed(3);
      halo.style.transform = 'rotate(' + (p * -60).toFixed(2) + 'deg)';
      oxCards.forEach((n, i) => {
        const k = seg(p, .08 + i * .09, .26 + i * .09) * (1 - seg(p, .88, 1)), [dx, dy] = DIRS[i];
        n.style.opacity = k.toFixed(3);
        n.style.translate = (-dx * 140 * (1 - k)).toFixed(1) + 'px ' + (-dy * 90 * (1 - k)).toFixed(1) + 'px';
        n.style.scale = (.82 + .18 * k).toFixed(3);
      });

      // Every stop: planets come out of the core on the way down, turn round while pinned, then fly
      // into their places as those come in.
      stops.forEach((st, j) => {
        const m = S[j], prevB = j ? S[j - 1].b : g.b;
        const show = ease(span(sy, prevB + (m.a - prevB) * .45, m.a)), q = span(sy, m.a, m.b);
        const n = st.planets.length, step = .22 / n;
        st.planets.forEach((pl, i) => {
          const k = sy < m.a ? 0 : seg(q, .3 + i * step, .52 + i * step);
          const ang = (sy * .12 + i * 360 / n) * Math.PI / 180, rr = R * show;
          const [tx, ty] = m.t[i] || [x, y];
          const fx = (tx - x) / unit, fy = (ty - y) / unit;
          pl.style.translate = lerp(Math.sin(ang) * rr, fx, k).toFixed(1) + '% ' + lerp(-Math.cos(ang) * rr, fy, k).toFixed(1) + '%';
          pl.style.opacity = (sy < prevB ? 0 : show * (1 - k)).toFixed(3);
          pl.style.scale = (.4 + .6 * show + (pl.classList.contains('ox-gen') ? .5 : 1.1) * k).toFixed(3);
        });
        st.items.forEach((cells, i) => {
          const k = seg(q, .38 + i * step, .6 + i * step);
          for (const c of cells) {
            c.style.opacity = k.toFixed(3);
            if (!st.cells) { c.style.scale = (.6 + .4 * k).toFixed(3); c.style.translate = '0 ' + (40 * (1 - k)).toFixed(1) + 'px'; }
          }
        });
        if (st.also) st.also.style.opacity = seg(q, .38, .6 + .22).toFixed(3);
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
