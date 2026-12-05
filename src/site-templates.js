// Ready-made website templates for clinics, salons and hotels (restaurants use the hand-made presets in
// site-builder.js). Each template is a small set of colour and shape tokens plus a hero layout; the CSS
// is generated from these fixed values, so nothing an owner or the AI types can reach a stylesheet.
//
// Tokens: bg page, surface cards, ink text, muted secondary text, accent buttons and highlights,
// accentInk text on accent, line borders, header/headerInk top bar, hero (glow | solid | gradient |
// stripes), font (sans | serif | rounded | display), radius card corners, btn button corners,
// layout (split | center | cover), art2 second colour for the sample pictures.

const FONTS = {
  sans: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif",
  serif: "Georgia,'Times New Roman',serif",
  rounded: "'Trebuchet MS','Segoe UI',system-ui,sans-serif",
  display: "'Palatino Linotype','Book Antiqua',Palatino,Georgia,serif",
};

const T = (category, label, blurb, best, tokens) => ({ category, label, blurb, best, ...tokens });

export const NEW_TEMPLATES = Object.freeze({
  // Clinics and doctors (with the existing "care" template: 10)
  'clinic-pulse': T('clinic', 'Pulse Blue', 'Crisp white and medical blue', 'General clinics, GPs', { bg: '#f5f9ff', surface: '#ffffff', ink: '#0f2440', muted: '#4b6180', accent: '#1d5fd1', accentInk: '#ffffff', line: '#d9e5f7', header: '#ffffff', headerInk: '#0f2440', hero: 'glow', font: 'sans', radius: 16, btn: 10, layout: 'split', art2: '#7fb2ff' }),
  'clinic-dental': T('clinic', 'Bright Smile', 'Fresh mint, airy and friendly', 'Dentists, orthodontists', { bg: '#f2fbf8', surface: '#ffffff', ink: '#10332b', muted: '#4e6f66', accent: '#14a38b', accentInk: '#ffffff', line: '#cfeee5', header: '#ffffff', headerInk: '#10332b', hero: 'glow', font: 'rounded', radius: 24, btn: 999, layout: 'center', art2: '#8fd9c8' }),
  'clinic-family': T('clinic', 'Family Health', 'Warm cream with calm green', 'Family doctors, polyclinics', { bg: '#fbf8f1', surface: '#ffffff', ink: '#22301f', muted: '#5d6b58', accent: '#3d7a46', accentInk: '#ffffff', line: '#e6e0cf', header: '#fffdf7', headerInk: '#22301f', hero: 'glow', font: 'sans', radius: 20, btn: 12, layout: 'split', art2: '#e2a64b' }),
  'clinic-specialist': T('clinic', 'Specialist Navy', 'Deep navy with a full-width photo', 'Specialists, surgeons, hospitals', { bg: '#f3f5f9', surface: '#ffffff', ink: '#111c33', muted: '#55607a', accent: '#c8a24a', accentInk: '#111c33', line: '#dde2ec', header: '#111c33', headerInk: '#f3f5f9', hero: 'solid', heroBg: '#111c33', font: 'serif', radius: 8, btn: 4, layout: 'cover', art2: '#3b5a9a' }),
  'clinic-kids': T('clinic', 'Little Ones', 'Soft sky and sunshine, playful', "Children's doctors, paediatrics", { bg: '#f4faff', surface: '#ffffff', ink: '#1d3557', muted: '#5a6f8c', accent: '#f4a259', accentInk: '#1d3557', line: '#d8ebfb', header: '#ffffff', headerInk: '#1d3557', hero: 'stripes', font: 'rounded', radius: 28, btn: 999, layout: 'center', art2: '#5fb4f0' }),
  'clinic-derma': T('clinic', 'Derma Glow', 'Peach and rose, elegant serif', 'Skin, laser and aesthetic clinics', { bg: '#fff7f3', surface: '#ffffff', ink: '#3b2420', muted: '#7a5d57', accent: '#c46a56', accentInk: '#ffffff', line: '#f2ddd5', header: '#ffffff', headerInk: '#3b2420', hero: 'glow', font: 'display', radius: 22, btn: 999, layout: 'split', art2: '#f0b9a6' }),
  'clinic-physio': T('clinic', 'Active Physio', 'Energetic lime on charcoal', 'Physiotherapy, sports medicine', { bg: '#16191c', surface: '#20252a', ink: '#f2f5f0', muted: '#aeb6ad', accent: '#b5e64c', accentInk: '#16191c', line: '#ffffff1f', header: '#16191c', headerInk: '#f2f5f0', hero: 'gradient', heroBg: '#20252a', font: 'sans', radius: 14, btn: 8, layout: 'split', art2: '#4cc2a8' }),
  'clinic-lab': T('clinic', 'Lab & Diagnostics', 'Precise slate and cyan, minimal', 'Labs, imaging, diagnostic centres', { bg: '#ffffff', surface: '#f6f8fa', ink: '#1b2733', muted: '#5c6b7a', accent: '#0891b2', accentInk: '#ffffff', line: '#e2e8ee', header: '#ffffff', headerInk: '#1b2733', hero: 'solid', heroBg: '#f0f6f9', font: 'sans', radius: 6, btn: 6, layout: 'split', art2: '#94a3b8' }),
  'clinic-herbal': T('clinic', 'Herbal Heritage', 'Leaf green and gold, traditional', 'Hakeem, homeopathy, wellness', { bg: '#f6f4ea', surface: '#fffdf6', ink: '#203122', muted: '#5f6b55', accent: '#2f5d34', accentInk: '#f6e7b4', line: '#e1dcc4', header: '#203122', headerInk: '#f1e4b8', hero: 'stripes', font: 'serif', radius: 12, btn: 6, layout: 'center', art2: '#c9a74a' }),

  // Salons, spas and beauty (with the existing "blush" template: 10)
  'salon-barber': T('salon', 'Barber Noir', 'Black and brass, full-width photo', 'Barbers, gents salons', { bg: '#121212', surface: '#1c1c1c', ink: '#f3efe7', muted: '#b9b1a3', accent: '#c59b5f', accentInk: '#121212', line: '#ffffff1f', header: '#0c0c0c', headerInk: '#f3efe7', hero: 'solid', heroBg: '#0c0c0c', font: 'serif', radius: 4, btn: 2, layout: 'cover', art2: '#7b5b34' }),
  'salon-zen': T('salon', 'Zen Spa', 'Sage and sand, calm and centred', 'Spas, massage, wellness', { bg: '#f4f3ee', surface: '#ffffff', ink: '#2c3a30', muted: '#66705f', accent: '#6f8f72', accentInk: '#ffffff', line: '#e2e0d6', header: '#f4f3ee', headerInk: '#2c3a30', hero: 'glow', font: 'display', radius: 26, btn: 999, layout: 'center', art2: '#d8c3a0' }),
  'salon-bridal': T('salon', 'Bridal Gold', 'Ivory and gold, luxurious serif', 'Bridal makeup, beauty parlours', { bg: '#fffbf3', surface: '#ffffff', ink: '#3a2a14', muted: '#7d6a4b', accent: '#b8892c', accentInk: '#ffffff', line: '#efe3c8', header: '#ffffff', headerInk: '#3a2a14', hero: 'glow', font: 'display', radius: 10, btn: 4, layout: 'split', art2: '#e7c7c0' }),
  'salon-neon': T('salon', 'Neon Nails', 'Dark with hot pink, bold', 'Nail bars, lash studios', { bg: '#140f1a', surface: '#1f1828', ink: '#fbeffd', muted: '#c6b3cf', accent: '#ff4fa3', accentInk: '#140f1a', line: '#ffffff1f', header: '#140f1a', headerInk: '#fbeffd', hero: 'gradient', heroBg: '#2a1838', font: 'rounded', radius: 20, btn: 999, layout: 'split', art2: '#7c5cff' }),
  'salon-studio': T('salon', 'Modern Studio', 'Black on white, editorial', 'Hair studios, stylists', { bg: '#ffffff', surface: '#ffffff', ink: '#111111', muted: '#5b5b5b', accent: '#111111', accentInk: '#ffffff', line: '#e6e6e6', header: '#ffffff', headerInk: '#111111', hero: 'solid', heroBg: '#f4f4f4', font: 'sans', radius: 0, btn: 0, layout: 'center', art2: '#c9c9c9' }),
  'salon-peach': T('salon', 'Peach Glow', 'Peach and coral, rounded and warm', 'Beauty salons, facials', { bg: '#fff6f0', surface: '#ffffff', ink: '#45261c', muted: '#86645a', accent: '#e9765b', accentInk: '#ffffff', line: '#f6dccf', header: '#fffaf6', headerInk: '#45261c', hero: 'glow', font: 'rounded', radius: 30, btn: 999, layout: 'split', art2: '#f9b99a' }),
  'salon-lavender': T('salon', 'Lavender Lounge', 'Lavender and plum, soft', 'Ladies salons, spa lounges', { bg: '#f7f4fc', surface: '#ffffff', ink: '#2f2240', muted: '#6c5f80', accent: '#7b5ea7', accentInk: '#ffffff', line: '#e6def3', header: '#ffffff', headerInk: '#2f2240', hero: 'glow', font: 'sans', radius: 22, btn: 14, layout: 'split', art2: '#c3b1e1' }),
  'salon-mehndi': T('salon', 'Mehndi Rose', 'Maroon and rose with pattern', 'Mehndi artists, bridal salons', { bg: '#fdf4f2', surface: '#ffffff', ink: '#4a1621', muted: '#7d4f57', accent: '#9e2a3f', accentInk: '#fde7c8', line: '#f0d6d3', header: '#4a1621', headerInk: '#fde7c8', hero: 'stripes', font: 'display', radius: 14, btn: 6, layout: 'center', art2: '#d98f6b' }),
  'salon-classic': T('salon', 'Classic Barber', 'Cream, red and navy, vintage', 'Traditional barbers, grooming', { bg: '#f8f3e8', surface: '#ffffff', ink: '#1d2a44', muted: '#5a6275', accent: '#b3261e', accentInk: '#ffffff', line: '#e6dcc6', header: '#1d2a44', headerInk: '#f8f3e8', hero: 'stripes', font: 'serif', radius: 6, btn: 4, layout: 'split', art2: '#2f4a7a' }),

  // Hotels and guest houses (with the existing "resort" template: 10)
  'hotel-boutique': T('hotel', 'Boutique Charcoal', 'Charcoal and copper, full-width photo', 'Boutique hotels', { bg: '#f6f4f1', surface: '#ffffff', ink: '#1f1d1b', muted: '#625d57', accent: '#b0653c', accentInk: '#ffffff', line: '#e5e0d9', header: '#1f1d1b', headerInk: '#f6f4f1', hero: 'solid', heroBg: '#1f1d1b', font: 'display', radius: 6, btn: 2, layout: 'cover', art2: '#5d6b6f' }),
  'hotel-beach': T('hotel', 'Beach Breeze', 'Turquoise and sand, sunny', 'Beach resorts, coastal stays', { bg: '#f3fbfb', surface: '#ffffff', ink: '#0f3940', muted: '#4b7177', accent: '#0aa2a8', accentInk: '#ffffff', line: '#cdeceb', header: '#ffffff', headerInk: '#0f3940', hero: 'glow', font: 'rounded', radius: 22, btn: 999, layout: 'split', art2: '#f5c26b' }),
  'hotel-mountain': T('hotel', 'Mountain Lodge', 'Pine green and timber, cosy', 'Northern areas lodges, hill stations', { bg: '#f4f1ea', surface: '#fffdf8', ink: '#1f2a1f', muted: '#5c6656', accent: '#2f5233', accentInk: '#ffffff', line: '#e0d9c8', header: '#1f2a1f', headerInk: '#f1e9d6', hero: 'gradient', heroBg: '#dfe7d6', font: 'serif', radius: 12, btn: 8, layout: 'cover', art2: '#a0703f' }),
  'hotel-city': T('hotel', 'City Business', 'Steel grey and blue, efficient', 'Business hotels, city stays', { bg: '#ffffff', surface: '#f5f7fa', ink: '#18212d', muted: '#5a6676', accent: '#2251a3', accentInk: '#ffffff', line: '#e1e6ee', header: '#ffffff', headerInk: '#18212d', hero: 'solid', heroBg: '#eef2f8', font: 'sans', radius: 8, btn: 6, layout: 'split', art2: '#8aa2c8' }),
  'hotel-haveli': T('hotel', 'Heritage Haveli', 'Terracotta and gold, patterned', 'Heritage hotels, havelis', { bg: '#fbf3ea', surface: '#fffaf3', ink: '#3d1f12', muted: '#7a5a48', accent: '#a8471f', accentInk: '#fff3dc', line: '#ecd8c2', header: '#3d1f12', headerInk: '#f3d79a', hero: 'stripes', font: 'display', radius: 10, btn: 4, layout: 'center', art2: '#d4a640' }),
  'hotel-desert': T('hotel', 'Desert Oasis', 'Warm sand and burnt orange', 'Desert camps, villas', { bg: '#fbf5ec', surface: '#ffffff', ink: '#3a2716', muted: '#7d6650', accent: '#d2691e', accentInk: '#ffffff', line: '#efdfc8', header: '#fbf5ec', headerInk: '#3a2716', hero: 'glow', font: 'serif', radius: 18, btn: 999, layout: 'split', art2: '#6f8a5c' }),
  'hotel-luxe': T('hotel', 'Grand Luxe', 'Black and gold, five-star feel', 'Luxury hotels, banquet venues', { bg: '#0e0d0b', surface: '#181612', ink: '#f5efe2', muted: '#bdb3a0', accent: '#d4af37', accentInk: '#0e0d0b', line: '#d4af3733', header: '#0e0d0b', headerInk: '#f5efe2', hero: 'solid', heroBg: '#0e0d0b', font: 'display', radius: 2, btn: 0, layout: 'cover', art2: '#7a6a45' }),
  'hotel-guesthouse': T('hotel', 'Cozy Guest House', 'Cream and leaf green, homely', 'Guest houses, B&Bs, homestays', { bg: '#fdfaf3', surface: '#ffffff', ink: '#2a2b1f', muted: '#66695a', accent: '#5a8a3c', accentInk: '#ffffff', line: '#ebe5d3', header: '#fffdf8', headerInk: '#2a2b1f', hero: 'glow', font: 'rounded', radius: 24, btn: 14, layout: 'split', art2: '#e7a95a' }),
  'hotel-garden': T('hotel', 'Garden Retreat', 'Fresh green and white, centred', 'Garden resorts, farmhouses', { bg: '#f3f8f2', surface: '#ffffff', ink: '#173222', muted: '#506b5a', accent: '#2e8b57', accentInk: '#ffffff', line: '#d6e8d9', header: '#ffffff', headerInk: '#173222', hero: 'glow', font: 'serif', radius: 20, btn: 999, layout: 'center', art2: '#f2c14e' }),
});

/** Layout and sample-picture palette for the older hand-made presets. */
export const PRESET_EXTRAS = Object.freeze({
  classic: { layout: 'split', art: { bg: '#2a1d16', surface: '#fff8ef', accent: '#ff952f', accent2: '#a94b28', ink: '#0b0b0d' } },
  bistro: { layout: 'split', art: { bg: '#fff0dc', surface: '#fffdf9', accent: '#c25c2e', accent2: '#e89348', ink: '#30231d' } },
  minimal: { layout: 'split', art: { bg: '#f6f4f0', surface: '#ffffff', accent: '#242424', accent2: '#b8b0a6', ink: '#242424' } },
  midnight: { layout: 'split', art: { bg: '#1b2a52', surface: '#eef1ff', accent: '#ffc568', accent2: '#6482be', ink: '#0b1020' } },
  summit: { layout: 'split', art: { bg: '#FFE3C4', surface: '#ffffff', accent: '#E8701A', accent2: '#A84B0A', ink: '#1C1714' } },
  street: { layout: 'split', art: { bg: '#ffd400', surface: '#ffffff', accent: '#e63027', accent2: '#111111', ink: '#111111' } },
  cafe: { layout: 'split', art: { bg: '#e8d2b8', surface: '#fffaf4', accent: '#8a5a3b', accent2: '#c79a6b', ink: '#3b2a20' } },
  desi: { layout: 'split', art: { bg: '#7a1f2a', surface: '#fbefd9', accent: '#d4a640', accent2: '#3a0d12', ink: '#2a090d' } },
  bakery: { layout: 'split', art: { bg: '#ffd1df', surface: '#ffffff', accent: '#e0567f', accent2: '#f2a7bd', ink: '#4a2a33' } },
  fresh: { layout: 'split', art: { bg: '#c9efd6', surface: '#ffffff', accent: '#1f8a4c', accent2: '#f2c14e', ink: '#12301f' } },
  noir: { layout: 'split', art: { bg: '#1a1a1a', surface: '#f4f4f4', accent: '#b89b5e', accent2: '#555555', ink: '#0c0c0c' } },
  care: { layout: 'split', art: { bg: '#c6ecea', surface: '#ffffff', accent: '#0f8a8a', accent2: '#12343b', ink: '#12343b' } },
  resort: { layout: 'split', art: { bg: '#2f527f', surface: '#fffdf8', accent: '#c9a227', accent2: '#f7f2ea', ink: '#1b2a3f' } },
  blush: { layout: 'split', art: { bg: '#f3c9df', surface: '#ffffff', accent: '#b0487f', accent2: '#e9b9d3', ink: '#3e2238' } },
});

export const artPaletteOf = def => ({ bg: def.bg, surface: def.surface, accent: def.accent, accent2: def.art2, ink: def.ink });

function heroBackground(d) {
  if (d.hero === 'solid') return d.heroBg || d.surface;
  if (d.hero === 'gradient') return `linear-gradient(140deg,${d.heroBg || d.surface},${d.bg} 70%)`;
  if (d.hero === 'stripes') return `radial-gradient(circle at 85% 25%,${d.accent}26 0,transparent 50%),repeating-linear-gradient(45deg,${d.bg} 0 16px,${d.surface} 16px 32px)`;
  return `radial-gradient(ellipse at 85% 25%,${d.accent}33 0,transparent 55%),radial-gradient(ellipse at 10% 90%,${d.art2}2e 0,transparent 50%),${d.bg}`;
}

/** Scoped CSS for one generated template. Only token values from NEW_TEMPLATES are used. */
export function templateCss(id, d) {
  const s = '.site-template-' + id;
  const darkHero = d.layout === 'cover' || (d.hero === 'solid' && ['#0', '#1'].includes(String(d.heroBg || '').slice(0, 2)));
  const heroInk = darkHero ? '#ffffff' : d.ink;
  const heroMuted = darkHero ? '#ffffffcc' : d.muted;
  const card = `background:${d.surface};border:1px solid ${d.line};border-radius:${d.radius}px;box-shadow:0 10px 30px ${d.ink}0f`;
  return [
    `body${s}{background:${d.bg};color:${d.ink};font-family:${FONTS[d.font] || FONTS.sans}}`,
    `${s} a{color:${d.accent}}${s} a:focus-visible{outline-color:${d.accent}}`,
    `${s} .site-header{background:${d.header};border-bottom:1px solid ${d.line}}${s} .site-header .wordmark,${s} .site-header .site-nav a{color:${d.headerInk}}`,
    `${s} .wordmark{letter-spacing:${d.font === 'display' || d.font === 'serif' ? '.08em' : '.04em'}}`,
    `${s} .hero{background:${heroBackground(d)};border-bottom:1px solid ${d.line};color:${heroInk}}`,
    `${s} .hero h1{letter-spacing:${d.font === 'sans' || d.font === 'rounded' ? '-.045em' : '-.01em'};font-weight:${d.font === 'display' ? 600 : 800}}`,
    `${s} .hero p{color:${heroMuted}}${s} .hero-kicker{color:${darkHero ? d.accent : d.accent}}`,
    `${s} .info-card p,${s} .dish p{color:${d.muted}}`,
    `${s} .btn{background:${d.accent};color:${d.accentInk};border-radius:${d.btn}px}${s} .btn:hover{filter:brightness(1.08);background:${d.accent}}`,
    `${s} .feature{${card};color:${d.ink}}${s} .feature p{color:${d.muted}}`,
    `${s} .feature span,${s} .feature strong,${s} .dish-footer strong,${s} .section-heading em{color:${d.accent}}`,
    `${s} .dish,${s} .info-card{${card}}`,
    `${s} .dish-photo,${s} .feature-photo,${s} .site-gallery img{border-radius:${Math.max(0, d.radius - 6)}px}`,
    `${s} .category-nav a{color:${d.ink};border-color:${d.line};border-radius:${d.btn}px}`,
    `${s} .site-footer{background:${d.header};border-top:1px solid ${d.line}}${s} .site-footer .wordmark,${s} .site-footer a{color:${d.headerInk}}`,
    `${s} .site-banner{background:${d.accent};color:${d.accentInk}}`,
    `${s} .faq-item,${s} .team-card,${s} .amenity{${card}}${s} .team-avatar{background:${d.accent};color:${d.accentInk}}`,
  ].join('\n');
}

export const NEW_TEMPLATE_CSS = Object.entries(NEW_TEMPLATES).map(([id, d]) => templateCss(id, d)).join('\n');
