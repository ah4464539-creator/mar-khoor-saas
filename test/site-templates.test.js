import test from 'node:test';
import assert from 'node:assert/strict';
import { SITE_TEMPLATES, TEMPLATE_INFO, templatesFor, defaultTemplateFor, templateLayout, renderSitePage, sanitizeSiteConfig, seoHead, SITE_LANGUAGES } from '../src/site-builder.js';
import { NEW_TEMPLATES } from '../src/site-templates.js';
import { sampleArt, ART_CATEGORIES } from '../src/site-art.js';

const restaurant = { id: 1, name: 'Hunza View <Hotel>', slug: 'hunza', country_code: 'PK', currency: 'PKR', locale: 'en' };

test('every business type has at least 10 templates of its own', () => {
  for (const category of ['restaurant', 'clinic', 'salon', 'hotel']) {
    const ids = templatesFor(category);
    assert.ok(ids.length >= 10, category + ' has ' + ids.length);
    for (const id of ids) assert.ok(SITE_TEMPLATES[id] && TEMPLATE_INFO[id]);
    if (category !== 'restaurant') for (const id of ids) assert.deepEqual(TEMPLATE_INFO[id].types, [category]);
  }
  assert.equal(defaultTemplateFor('clinic'), templatesFor('clinic')[0]);
});

test('generated template tokens are plain colours and known values', () => {
  for (const [id, t] of Object.entries(NEW_TEMPLATES)) {
    assert.match(id, /^[a-z]+-[a-z]+$/);
    for (const key of ['bg', 'surface', 'ink', 'muted', 'accent', 'accentInk', 'header', 'headerInk', 'art2']) assert.match(t[key], /^#[0-9a-f]{6}$/i, id + '.' + key);
    assert.match(t.line, /^#[0-9a-f]{6}([0-9a-f]{2})?$/i);
    assert.ok(['split', 'center', 'cover'].includes(t.layout));
    assert.equal(templateLayout(id), t.layout);
  }
});

test('sample art is a self-contained SVG for every category', () => {
  for (const category of ART_CATEGORIES) for (let i = 0; i < 6; i++) {
    const svg = sampleArt(category, i, { accent: '"><script>', bg: '#123456' });
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.doesNotMatch(svg, /<script|href=|url\(http/);
  }
});

test('pages render with layout class, sample picture and escaped text', () => {
  for (const id of Object.keys(SITE_TEMPLATES)) {
    const html = renderSitePage({ restaurant, config: { template: id }, items: [] }, { booking: { category: 'hotel', label: 'Book', title: 'Rooms', services: [] } });
    assert.match(html, new RegExp('site-template-' + id + ' layout-(split|center|cover)'));
    assert.match(html, /data:image\/svg\+xml;base64,/);
    assert.doesNotMatch(html, /<Hotel>/);
  }
  const off = renderSitePage({ restaurant, config: { template: 'hotel-luxe', sampleArt: false }, items: [] });
  assert.doesNotMatch(off, /data:image\/svg/);
  const cover = renderSitePage({ restaurant, config: { template: 'hotel-luxe', cover: '/media/12-0123456789abcdef.webp' }, items: [] });
  assert.match(cover, /class="hero-bg" src="\/media\/12-0123456789abcdef\.webp"/);
});

test('sample gallery only in previews', () => {
  const live = renderSitePage({ restaurant, config: { template: 'salon-zen' }, items: [] });
  const preview = renderSitePage({ restaurant, config: { template: 'salon-zen' }, items: [] }, { samples: true });
  assert.doesNotMatch(live, /class="site-gallery"/);
  assert.equal((preview.match(/<li><img src="data:image\/svg/g) || []).length, 4);
});

test('faq, team and amenities are cleaned and rendered', () => {
  const c = sanitizeSiteConfig({ sections: ['faq', 'team', 'amenities', 'bogus'], faq: [{ q: 'Parking?', a: 'Yes <b>free</b>' }, { q: 'no answer' }], team: [{ name: 'Dr Ayesha Khan', role: 'Dentist' }, { role: 'nobody' }], amenities: ['Wi-Fi', 'Wi-Fi', '', 'Pool'] }, restaurant);
  assert.deepEqual(c.sections, ['faq', 'team', 'amenities']);
  assert.equal(c.faq.length, 1);
  assert.equal(c.team.length, 1);
  assert.deepEqual(c.amenities, ['Wi-Fi', 'Pool']);
  const html = renderSitePage({ restaurant, config: c, items: [] });
  assert.match(html, /Yes &lt;b&gt;free&lt;\/b&gt;/);
  assert.match(html, /team-avatar" aria-hidden="true">AK</);
  assert.match(html, /class="amenity">Pool</);
});

test('every language has labels for the new sections', async () => {
  const { renderSitePage: render } = await import('../src/site-builder.js');
  for (const language of Object.keys(SITE_LANGUAGES)) {
    const html = render({ restaurant, config: { language, sections: ['faq'], faq: [{ q: 'Q', a: 'A' }] }, items: [] });
    assert.doesNotMatch(html, /<h2>undefined<\/h2>/, language);
  }
});

test('SEO: canonical, share tags and safe schema.org JSON', () => {
  const config = sanitizeSiteConfig({ phone: '+92 300 1234567', address: 'Mall Road </script><script>alert(1)</script>', cover: '/media/12-0123456789abcdef.webp', sections: ['faq'], faq: [{ q: 'Q?', a: 'A.' }] }, restaurant);
  const head = seoHead({ restaurant, config, category: 'hotel', siteUrl: 'https://hunza.pk/' });
  assert.match(head, /<link rel="canonical" href="https:\/\/hunza\.pk\/">/);
  assert.match(head, /og:image" content="https:\/\/hunza\.pk\/media\/12-0123456789abcdef\.webp"/);
  assert.match(head, /"@type":"Hotel"/);
  assert.match(head, /"@type":"FAQPage"/);
  assert.doesNotMatch(head, /<\/script><script>alert/);
  assert.doesNotMatch(seoHead({ restaurant, config, siteUrl: 'javascript:alert(1)' }), /canonical|ld\+json/);
});

test('cover templates use a wide scene of the whole place until a cover photo is added', async () => {
  const { templateScene } = await import('../src/site-builder.js');
  const html = renderSitePage({ restaurant, config: { template: 'hotel-mountain' }, items: [] });
  assert.ok(html.includes('class="hero-bg sample-art" src="' + templateScene('hotel-mountain') + '"'));
  const svg = Buffer.from(templateScene('salon-barber').split(',')[1], 'base64').toString();
  assert.match(svg, /viewBox="0 0 1600 900"/);
  assert.doesNotMatch(svg, /<script|href=/);
});
