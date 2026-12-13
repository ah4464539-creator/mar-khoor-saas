import test from 'node:test';
import assert from 'node:assert/strict';
import { searchNumbers, numberMatchesCountry, listRequirements, orderNumber, requirementStatus } from '../src/providers/telnyx.js';
import {
  quoteLocalNumber, confirmLocalNumber, uploadLocalNumberDocument, getLocalNumber, refreshRequirementStatuses,
  ownerPrice, pickLocal, LOCAL_UNAVAILABLE_MESSAGE, resetLocalNumbersTable,
} from '../src/local-numbers.js';
import { provisionSubscriptionNumber } from '../src/voice-autoprovision.js';
import { finishSetup } from '../src/setup-integrations.js';

const NOW = Date.parse('2026-12-03T10:00:00Z');

// ---- fake Telnyx / Vapi -------------------------------------------------------------------------
function telnyx({ numbers = {}, requirements = [], groupStatus = 'pending-approval', orderStatus = 'pending', failOrder = false } = {}) {
  const calls = [];
  const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const fetcher = async (url, options = {}) => {
    const u = new URL(url);
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ method: options.method || 'GET', path: u.pathname, query: u.searchParams, body });
    if (u.host === 'api.vapi.ai') return reply({ id: 'vapi-phone-1' });
    if (u.pathname === '/v2/available_phone_numbers') {
      const key = u.searchParams.get('filter[country_code]') + ':' + u.searchParams.get('filter[phone_number_type]');
      return reply({ data: numbers[key] ?? [] });
    }
    if (u.pathname === '/v2/requirements') return reply({ data: requirements.length ? [{ record_type: 'requirement', requirements_types: requirements }] : [] });
    if (u.pathname === '/v2/addresses') return reply({ data: { id: '1293384261075731499' } });
    if (u.pathname === '/v2/documents') return reply({ data: { id: '6a09cdc3-8948-47f0-aa62-74ac943d6c58' } });
    if (u.pathname === '/v2/requirement_groups') return reply({ data: { id: 'rg-1', status: groupStatus } });
    if (u.pathname.startsWith('/v2/requirement_groups/')) return reply({ data: { id: 'rg-1', status: groupStatus } });
    if (u.pathname === '/v2/number_orders') return failOrder ? reply({ errors: [{ detail: 'Not sold' }] }, 422) : reply({ data: { id: 'order-1', status: orderStatus } });
    return reply({ errors: [{ detail: 'unexpected ' + u.pathname }] }, 404);
  };
  return { fetcher, calls };
}
const offer = (phone_number, monthly = '1.50', extra = {}) => ({ phone_number, features: [{ name: 'voice' }], cost_information: { monthly_cost: monthly, upfront_cost: '1.00', currency: 'USD' }, ...extra });

// ---- fake MariaDB for the queries these modules make ----------------------------------------------
function fakeDb({ restaurant = { id: 7, name: 'Taverna', country_code: 'GR', currency: 'EUR' }, route = null, request = null, subscription = { plan_key: 'premium', status: 'active' } } = {}) {
  const db = { request, numbers: [], integrations: [], executed: [] };
  db.execute = async (sql, params = []) => {
    db.executed.push(sql);
    const s = sql.replace(/\s+/g, ' ');
    if (/^CREATE TABLE/.test(s)) return [{}];
    if (/FROM restaurants WHERE id=/.test(s)) return [[restaurant]];
    if (/FROM number_routes/.test(s)) return [route ? [route] : []];
    if (/^SELECT \* FROM local_number_requests/.test(s) || /^SELECT status,requirements_status FROM local_number_requests/.test(s)) return [db.request ? [{ ...db.request }] : []];
    if (/^SELECT restaurant_id,requirement_group_id/.test(s)) return [db.request?.requirement_group_id && ['pending_review', 'action_required'].includes(db.request.requirements_status) ? [{ ...db.request }] : []];
    if (/^INSERT INTO local_number_requests\(restaurant_id,country_code,status,last_error\)/.test(s)) {
      db.request = { ...(db.request || {}), restaurant_id: params[0], country_code: params[1], status: 'unavailable', last_error: params[2], sample_number: null, quote_expires_at: null, requirements_status: db.request?.requirements_status ?? 'none' };
      return [{ affectedRows: 1 }];
    }
    if (/^INSERT INTO local_number_requests/.test(s)) {
      const [restaurant_id, country_code, number_type, sample_number, pm, pu, prm, pru, display_currency, display_monthly_minor, display_upfront_minor, quote_expires_at, requirements_json, documents_json] = params;
      db.request = { restaurant_id, country_code, number_type, sample_number, provider_monthly_usd_cents: pm, provider_upfront_usd_cents: pu, price_monthly_usd_cents: prm, price_upfront_usd_cents: pru,
        display_currency, display_monthly_minor, display_upfront_minor, quote_expires_at, status: 'quoted', requirements_json, documents_json, requirement_group_id: null, requirements_status: 'none', last_error: null };
      return [{ affectedRows: 1 }];
    }
    if (/^UPDATE local_number_requests SET documents_json=/.test(s)) { if (db.request?.status === 'quoted') db.request.documents_json = params[0]; return [{ affectedRows: 1 }]; }
    if (/^UPDATE local_number_requests SET status='confirmed'/.test(s)) {
      if (db.request?.status !== 'quoted') return [{ affectedRows: 0 }];
      Object.assign(db.request, { status: 'confirmed', confirmed_by: params[0], requirement_group_id: params[1], requirements_status: params[2] });
      return [{ affectedRows: 1 }];
    }
    if (/^UPDATE local_number_requests SET status='ordered'/.test(s)) { if (db.request?.status === 'confirmed') db.request.status = 'ordered'; return [{ affectedRows: 1 }]; }
    if (/^UPDATE local_number_requests SET status='quoted'/.test(s)) { if (db.request?.status === 'confirmed') Object.assign(db.request, { status: 'quoted', quote_expires_at: new Date(0), last_error: params[0] }); return [{ affectedRows: 1 }]; }
    if (/^UPDATE local_number_requests SET status='unavailable'/.test(s)) { if (db.request?.status === 'confirmed') Object.assign(db.request, { status: 'unavailable', last_error: params[0] }); return [{ affectedRows: 1 }]; }
    if (/^UPDATE local_number_requests SET requirements_status=/.test(s)) { db.request.requirements_status = params[0]; return [{ affectedRows: 1 }]; }
    // purchase path
    if (/FROM restaurant_subscriptions/.test(s)) return [subscription ? [subscription] : []];
    if (/FROM restaurant_tools/.test(s)) return [[]];
    if (/FROM restaurant_addons/.test(s)) return [[{ dedicated_number: 1 }]]; // paid number add-on
    if (/FROM registration_voice_inventory/.test(s)) return [[]];
    if (/^SELECT id,phone_number,status FROM restaurant_numbers/.test(s) || /^SELECT phone_number,status FROM restaurant_numbers/.test(s)) return [db.numbers.filter(n => n.status !== 'failed')];
    if (/^SELECT phone_number FROM restaurant_numbers/.test(s)) return [db.numbers.filter(n => n.status === 'active')];
    if (/FROM voice_assistants/.test(s)) return [[{ assistant_id: 'asst-1' }]];
    if (/^INSERT INTO restaurant_numbers/.test(s)) { db.numbers.push({ id: 1, phone_number: params[3], country_code: params[2], status: 'ordering' }); return [{ insertId: 1 }]; }
    if (/^UPDATE restaurant_numbers SET status='pending_provider'/.test(s)) { db.numbers[0].status = 'pending_provider'; return [{}]; }
    if (/^UPDATE restaurant_numbers SET status='active'/.test(s)) { db.numbers[0].status = 'active'; return [{}]; }
    if (/^UPDATE restaurant_numbers SET status='failed'/.test(s)) { db.numbers[0].status = 'failed'; return [{}]; }
    if (/^UPDATE restaurant_numbers/.test(s)) return [{}];
    // setup box
    if (/^SELECT kind,mode,value,status,detail,updated_at FROM restaurant_integrations/.test(s)) return [db.integrations];
    if (/^UPDATE restaurant_integrations SET status=\?,detail=\? WHERE restaurant_id=\? AND kind=\?/.test(s)) {
      const item = db.integrations.find(i => i.kind === params[3]); if (item) Object.assign(item, { status: params[0], detail: params[1] }); return [{}];
    }
    if (/restaurant_integrations|restaurant_setup/.test(s)) return [{}];
    throw Error('Unexpected SQL in test: ' + s.slice(0, 120));
  };
  return db;
}

const deps = (fake, extra = {}) => ({ salesEnabled: true, telnyxKey: 'test-key', fetcher: fake.fetcher, loadRates: async () => ({ rates: { EUR: 0.92, PKR: 280 } }), now: () => NOW, maxMonthlyUsd: 50, maxUpfrontUsd: 50, ...extra });
const purchaseDeps = (fake, extra = {}) => ({ fetcher: fake.fetcher, allowPurchases: true, telnyxKey: 'test-key', vapiKey: 'vapi-key', credentialId: 'cred-1', templateAssistantId: 'tmpl-1',
  maxMonthlyUsd: 50, maxUpfrontUsd: 50, requirementGroup: () => undefined, ...extra });
test.beforeEach(() => resetLocalNumbersTable());

// ---- provider client ---------------------------------------------------------------------------
test('search asks Telnyx for voice numbers of one type in the given country only', async () => {
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567')] } });
  const found = await searchNumbers({ apiKey: 'k', country: 'GR', type: 'local', fetcher: fake.fetcher });
  assert.equal(found[0].phone_number, '+302101234567');
  assert.equal(found[0].country_code, 'GR');
  const q = fake.calls[0].query;
  assert.equal(q.get('filter[country_code]'), 'GR');
  assert.equal(q.get('filter[phone_number_type]'), 'local');
  assert.deepEqual(q.getAll('filter[features][]'), ['voice']);
  await assert.rejects(searchNumbers({ apiKey: 'k', country: 'GR', type: 'premium', fetcher: fake.fetcher }), /Invalid number type/);
});

test('a US (+1) or wrong-region number is never returned for another country', async () => {
  assert.equal(numberMatchesCountry({ phone_number: '+12025550100' }, 'GR'), false);
  assert.equal(numberMatchesCountry({ phone_number: '+12025550100' }, 'US'), true);
  assert.equal(numberMatchesCountry({ phone_number: '+302101234567', region_information: [{ region_type: 'country_code', region_name: 'CY' }] }, 'GR'), false);
  assert.equal(numberMatchesCountry({ phone_number: '+302101234567', region_information: [{ region_type: 'country_code', region_name: 'GR' }] }, 'GR'), true);
  const fake = telnyx({ numbers: { 'GR:local': [offer('+12025550100'), offer('+442071234567', '1', { region_information: [{ region_type: 'country_code', region_name: 'GB' }] })] } });
  assert.deepEqual(await searchNumbers({ apiKey: 'k', country: 'GR', fetcher: fake.fetcher }), []);
});

test('requirements are read with GET /requirements and flattened', async () => {
  const fake = telnyx({ requirements: [
    { id: 'req-id', name: 'Proof of identity', type: 'document', description: 'Passport or ID card' },
    { id: 'req-vat', name: 'VAT number', type: 'textual' },
    { id: 'req-addr', name: 'Local address', type: 'address' },
    { id: 'req-vat', name: 'duplicate', type: 'textual' },
  ] });
  const list = await listRequirements({ apiKey: 'k', country: 'GR', type: 'local', fetcher: fake.fetcher });
  assert.deepEqual(list.map(r => [r.id, r.type]), [['req-id', 'document'], ['req-vat', 'textual'], ['req-addr', 'address']]);
  assert.equal(fake.calls[0].query.get('filter[action]'), 'ordering');
});

test('the number order carries the requirement group on the phone number entry', async () => {
  const fake = telnyx();
  await orderNumber({ apiKey: 'k', phoneNumber: '+302101234567', requirementGroupId: 'rg-1', fetcher: fake.fetcher });
  assert.deepEqual(fake.calls[0].body.phone_numbers, [{ phone_number: '+302101234567', requirement_group_id: 'rg-1' }]);
});

test('Telnyx review states map to pending review / active / declined', () => {
  assert.equal(requirementStatus('pending-approval'), 'pending_review');
  assert.equal(requirementStatus('approved'), 'active');
  assert.equal(requirementStatus('declined'), 'declined');
  assert.equal(requirementStatus('action-required'), 'action_required');
});

test('prices convert to the owner currency, rounded up; no rate keeps USD', () => {
  assert.deepEqual(ownerPrice(150, 'EUR', { rates: { EUR: 0.92 } }), { currency: 'EUR', minor: 138 });
  assert.deepEqual(ownerPrice(150, 'PKR', null), { currency: 'USD', minor: 150 });
  assert.deepEqual(ownerPrice(150, 'USD', null), { currency: 'USD', minor: 150 });
  assert.equal(pickLocal([offer('+302101234567', null)], { maxMonthlyUsd: 50, maxUpfrontUsd: 50 }), null); // unknown price: never offered
});

// ---- quote ----------------------------------------------------------------------------------------
test('quote: Greek restaurant gets a Greek local number priced in euros, with its requirements', async () => {
  const db = fakeDb();
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567', '1.50')] }, requirements: [{ id: 'req-id', name: 'ID', type: 'document' }] });
  const result = await quoteLocalNumber(db, 7, deps(fake));
  assert.equal(result.status, 200);
  const q = result.body.local_number;
  assert.equal(q.available, true);
  assert.equal(q.country, 'GR');
  assert.equal(q.number_type, 'local');
  assert.deepEqual(q.monthly, { currency: 'EUR', minor: 138 });
  assert.deepEqual(q.requirements.map(r => r.id), ['req-id']);
  assert.ok(fake.calls.every(c => c.path !== '/v2/available_phone_numbers' || c.query.get('filter[country_code]') === 'GR'));
  assert.ok(!fake.calls.some(c => c.path === '/v2/number_orders'), 'a quote never buys');
});

test('quote prefers local numbers and uses national numbers of the same country when no local one exists', async () => {
  const db = fakeDb();
  const fake = telnyx({ numbers: { 'GR:national': [offer('+302111234567', '2')] } });
  const result = await quoteLocalNumber(db, 7, deps(fake));
  assert.equal(result.body.local_number.number_type, 'national');
  const types = fake.calls.filter(c => c.path === '/v2/available_phone_numbers').map(c => c.query.get('filter[phone_number_type]'));
  assert.deepEqual(types, ['local', 'national']);
});

test('quote: no local number -> clear message, no US fallback', async () => {
  const db = fakeDb();
  const fake = telnyx({ numbers: { 'US:local': [offer('+12025550100')] } });
  const result = await quoteLocalNumber(db, 7, deps(fake));
  assert.equal(result.body.local_number.status, 'unavailable');
  assert.equal(result.body.local_number.message, LOCAL_UNAVAILABLE_MESSAGE);
  assert.ok(fake.calls.every(c => c.query.get('filter[country_code]') !== 'US'));
  assert.equal(db.request.status, 'unavailable');
});

test('quote: Telnyx "no coverage" (e.g. Pakistan) is shown as not offered, not as an outage', async () => {
  const db = fakeDb({ restaurant: { id: 7, name: 'Urban Cafe', country_code: 'PK', currency: 'PKR' } });
  const fetcher = async () => ({ ok: false, status: 400, json: async () => ({ errors: [{ detail: 'No coverage found in the specified country based on the provided search parameters.' }] }) });
  const result = await quoteLocalNumber(db, 7, deps({ fetcher }));
  assert.equal(result.status, 200);
  assert.equal(result.body.local_number.status, 'unavailable');
  assert.equal(result.body.local_number.message, LOCAL_UNAVAILABLE_MESSAGE);
  assert.equal(db.request.status, 'unavailable');
});

test('quote: a country route set to unavailable or another provider is not offered', async () => {
  const db = fakeDb({ route: { provider: 'telnyx', mode: 'unavailable' } });
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567')] } });
  const result = await quoteLocalNumber(db, 7, deps(fake));
  assert.equal(result.body.local_number.message, LOCAL_UNAVAILABLE_MESSAGE);
  assert.equal(fake.calls.length, 0);
});

test('quote: the country price set by the platform is shown when it is above the provider cost', async () => {
  const db = fakeDb({ route: { provider: 'telnyx', mode: 'manual', monthly_minor: 900, setup_minor: 0 } });
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567', '1.50')] } });
  const q = (await quoteLocalNumber(db, 7, deps(fake))).body.local_number;
  assert.deepEqual(q.monthly, { currency: 'EUR', minor: 828 });
  assert.equal(db.request.provider_monthly_usd_cents, 150);
});

test('quote: Pakistan explains the documents and price', async () => {
  const db = fakeDb({ restaurant: { id: 9, name: 'Karahi', country_code: 'PK', currency: 'PKR' } });
  const fake = telnyx({ numbers: { 'PK:local': [offer('+924212345678', '10')] } });
  const q = (await quoteLocalNumber(db, 9, deps(fake))).body.local_number;
  assert.equal(q.own_number_recommended, true);
  assert.match(q.advice, /CNIC/);
  assert.deepEqual(q.monthly, { currency: 'PKR', minor: 280000 });
});

test('quote is refused while number sales are switched off', async () => {
  const result = await quoteLocalNumber(fakeDb(), 7, deps(telnyx(), { salesEnabled: false }));
  assert.equal(result.status, 409);
});

// ---- documents and confirmation ---------------------------------------------------------------------
async function quoted(requirements = []) {
  const db = fakeDb();
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567', '1.50')] }, requirements });
  await quoteLocalNumber(db, 7, deps(fake));
  return { db, fake };
}
const pdf = Buffer.from('%PDF-1.4 test').toString('base64');

test('documents: only PDF/JPG/PNG under 700 KB for a listed document requirement', async () => {
  const { db, fake } = await quoted([{ id: 'req-id', name: 'ID', type: 'document' }]);
  assert.equal((await uploadLocalNumberDocument(db, 7, { requirement_id: 'req-id', mime: 'text/html', content_base64: pdf }, deps(fake))).status, 400);
  assert.equal((await uploadLocalNumberDocument(db, 7, { requirement_id: 'req-id', mime: 'image/png', content_base64: pdf }, deps(fake))).status, 400);
  assert.equal((await uploadLocalNumberDocument(db, 7, { requirement_id: 'req-id', mime: 'application/pdf', content_base64: Buffer.alloc(701 * 1024, 37).toString('base64') }, deps(fake))).status, 413);
  assert.equal((await uploadLocalNumberDocument(db, 7, { requirement_id: 'other', mime: 'application/pdf', content_base64: pdf }, deps(fake))).status, 400);
  const ok = await uploadLocalNumberDocument(db, 7, { requirement_id: 'req-id', filename: 'id.pdf', mime: 'application/pdf', content_base64: pdf }, deps(fake));
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(db.request.documents_json)['req-id'].document_id, '6a09cdc3-8948-47f0-aa62-74ac943d6c58');
});

test('confirm requires the tick and the exact price shown', async () => {
  const { db, fake } = await quoted();
  assert.equal((await confirmLocalNumber(db, 7, { monthly_minor: 138, currency: 'EUR' }, deps(fake))).status, 400);
  assert.equal((await confirmLocalNumber(db, 7, { confirm_price: true, monthly_minor: 100, currency: 'EUR' }, deps(fake))).status, 409);
  assert.equal((await confirmLocalNumber(db, 7, { confirm_price: true, monthly_minor: 138, currency: 'USD' }, deps(fake))).status, 409);
  assert.equal(db.request.status, 'quoted');
});

test('confirm after the quote expired is refused', async () => {
  const { db, fake } = await quoted();
  const later = deps(fake, { now: () => NOW + 16 * 60 * 1000 });
  const result = await confirmLocalNumber(db, 7, { confirm_price: true, monthly_minor: 138, currency: 'EUR' }, later);
  assert.equal(result.status, 409);
  assert.match(result.body.error, /expired/);
});

test('confirm: missing documents or fields are asked for before anything is sent', async () => {
  const { db, fake } = await quoted([{ id: 'req-id', name: 'ID', type: 'document' }, { id: 'req-vat', name: 'VAT number', type: 'textual' }]);
  const before = fake.calls.length;
  const result = await confirmLocalNumber(db, 7, { confirm_price: true, monthly_minor: 138, currency: 'EUR' }, deps(fake));
  assert.equal(result.status, 400);
  assert.match(result.body.error, /Upload: ID/);
  assert.equal(fake.calls.length, before);
});

test('confirm: documents, VAT and address go into one requirement group; review status is pending', async () => {
  const { db, fake } = await quoted([
    { id: 'req-id', name: 'ID', type: 'document' }, { id: 'req-vat', name: 'VAT number', type: 'textual' }, { id: 'req-addr', name: 'Address', type: 'address' }]);
  await uploadLocalNumberDocument(db, 7, { requirement_id: 'req-id', filename: 'id.pdf', mime: 'application/pdf', content_base64: pdf }, deps(fake));
  let provisioned = 0;
  const result = await confirmLocalNumber(db, 7, { confirm_price: true, monthly_minor: 138, currency: 'EUR', values: {
    'req-vat': 'EL123456789', 'req-addr': { business_name: 'Taverna', street_address: 'Ermou 1', locality: 'Athens', postal_code: '10563' } } },
  deps(fake, { provision: async () => { provisioned++; return { status: 'skipped', detail: 'unpaid' }; } }), 42);
  assert.equal(result.status, 200);
  assert.equal(provisioned, 1);
  const group = fake.calls.find(c => c.path === '/v2/requirement_groups');
  assert.equal(group.body.country_code, 'GR');
  assert.deepEqual(group.body.regulatory_requirements, [
    { requirement_id: 'req-id', field_value: '6a09cdc3-8948-47f0-aa62-74ac943d6c58' },
    { requirement_id: 'req-vat', field_value: 'EL123456789' },
    { requirement_id: 'req-addr', field_value: '1293384261075731499' }]);
  assert.equal(fake.calls.find(c => c.path === '/v2/addresses').body.country_code, 'GR');
  assert.equal(db.request.status, 'confirmed');
  assert.equal(db.request.requirements_status, 'pending_review');
  assert.equal(result.body.local_number.requirements_status, 'pending_review');
  assert.ok(!fake.calls.some(c => c.path === '/v2/number_orders'));
  assert.equal((await confirmLocalNumber(db, 7, { confirm_price: true, monthly_minor: 138, currency: 'EUR' }, deps(fake))).status, 409, 'no second confirmation');
});

test('review status refresh moves pending review to active', async () => {
  const db = fakeDb({ request: { restaurant_id: 7, requirement_group_id: 'rg-1', requirements_status: 'pending_review' } });
  const out = await refreshRequirementStatuses(db, { telnyxKey: 'k', fetcher: telnyx({ groupStatus: 'approved' }).fetcher });
  assert.deepEqual(out, [{ restaurant_id: 7, requirements_status: 'active' }]);
  assert.equal(db.request.requirements_status, 'active');
});

test('dashboard status shows the confirmed price, review state and number', async () => {
  const db = fakeDb({ request: { restaurant_id: 7, country_code: 'GR', number_type: 'local', status: 'ordered', display_currency: 'EUR', display_monthly_minor: 138, display_upfront_minor: 92, requirements_json: '[]', requirements_status: 'pending_review' } });
  db.numbers.push({ id: 1, phone_number: '+302101234567', status: 'pending_provider' });
  const view = (await getLocalNumber(db, 7)).body.local_number;
  assert.equal(view.requirements_status, 'pending_review');
  assert.deepEqual(view.monthly, { currency: 'EUR', minor: 138 });
  assert.deepEqual(view.number, { phone_number: '+302101234567', status: 'pending_provider' });
});

// ---- purchase (voice-autoprovision) ---------------------------------------------------------------
const confirmedRequest = (extra = {}) => ({ restaurant_id: 7, country_code: 'GR', number_type: 'local', status: 'confirmed', provider_monthly_usd_cents: 150, provider_upfront_usd_cents: 100,
  requirement_group_id: 'rg-1', requirements_status: 'pending_review', ...extra });

test('purchase: nothing is bought until the owner confirmed the price', async () => {
  const db = fakeDb();
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567')] } });
  const result = await provisionSubscriptionNumber(db, 7, purchaseDeps(fake));
  assert.equal(result.status, 'needs_confirmation');
  assert.ok(!fake.calls.some(c => c.path === '/v2/number_orders' || c.path === '/v2/available_phone_numbers'));
});

test('purchase: buys the confirmed type in the restaurant country with its requirement group', async () => {
  const db = fakeDb({ request: confirmedRequest() });
  const fake = telnyx({ numbers: { 'GR:local': [offer('+12025550100', '1'), offer('+302101234567', '1.50')] } });
  const result = await provisionSubscriptionNumber(db, 7, purchaseDeps(fake));
  assert.equal(result.status, 'pending_provider');
  assert.equal(result.phone_number, '+302101234567');
  const order = fake.calls.find(c => c.path === '/v2/number_orders');
  assert.deepEqual(order.body.phone_numbers, [{ phone_number: '+302101234567', requirement_group_id: 'rg-1' }]);
  assert.equal(db.request.status, 'ordered');
  assert.equal(db.numbers[0].country_code, 'GR');
});

test('purchase: a higher provider price sends the owner back to confirm; nothing is bought', async () => {
  const db = fakeDb({ request: confirmedRequest() });
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567', '3.00')] } });
  const result = await provisionSubscriptionNumber(db, 7, purchaseDeps(fake));
  assert.equal(result.status, 'needs_confirmation');
  assert.ok(!fake.calls.some(c => c.path === '/v2/number_orders'));
  assert.equal(db.request.status, 'quoted');
});

test('purchase: no local number left -> unavailable message, never another country', async () => {
  const db = fakeDb({ request: confirmedRequest() });
  const fake = telnyx({ numbers: { 'US:local': [offer('+12025550100')] } });
  const result = await provisionSubscriptionNumber(db, 7, purchaseDeps(fake));
  assert.equal(result.status, 'unavailable');
  assert.match(result.detail, /not available in your country yet/);
  assert.ok(!fake.calls.some(c => c.path === '/v2/number_orders'));
  assert.ok(fake.calls.every(c => c.query.get('filter[country_code]') !== 'US'));
});

test('purchase: declined documents stop the purchase', async () => {
  const db = fakeDb({ request: confirmedRequest({ requirements_status: 'declined' }) });
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567')] } });
  assert.equal((await provisionSubscriptionNumber(db, 7, purchaseDeps(fake))).status, 'needs_documents');
  assert.ok(!fake.calls.some(c => c.path === '/v2/number_orders'));
});

test('purchase: a provider error frees the slot and keeps the confirmation for a retry', async () => {
  const db = fakeDb({ request: confirmedRequest() });
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567')] }, failOrder: true });
  assert.equal((await provisionSubscriptionNumber(db, 7, purchaseDeps(fake))).status, 'failed');
  assert.equal(db.request.status, 'confirmed');
});

// ---- setup box ----------------------------------------------------------------------------------------
test('setup box: forward mode without a local number shows the "use your own number" message', async () => {
  const db = fakeDb({ request: { restaurant_id: 7, country_code: 'GR', status: 'unavailable', requirements_status: 'none' } });
  db.integrations.push({ kind: 'ai_caller', mode: 'forward', value: '+302101111111', status: 'pending', detail: null });
  const result = await finishSetup(db, 7, {});
  const caller = result.body.integrations.find(i => i.kind === 'ai_caller');
  assert.equal(caller.detail, LOCAL_UNAVAILABLE_MESSAGE + '.');
});

test('setup box: confirmed local number shows the document review status', async () => {
  const db = fakeDb({ request: { restaurant_id: 7, country_code: 'GR', status: 'confirmed', requirements_status: 'pending_review' } });
  db.integrations.push({ kind: 'ai_caller', mode: 'forward', value: '+302101111111', status: 'pending', detail: null });
  const caller = (await finishSetup(db, 7, {})).body.integrations.find(i => i.kind === 'ai_caller');
  assert.match(caller.detail, /documents: pending review/);
});

// ---- private test mode: only listed countries, test businesses without a paid plan ----------------
test('quote: countries outside NUMBER_SALES_COUNTRIES get the "use your own number" message without a search', async () => {
  const db = fakeDb({ restaurant: { id: 9, name: 'Karahi', country_code: 'PK', currency: 'PKR' } });
  const fake = telnyx({ numbers: { 'PK:local': [offer('+924212345678')] } });
  const result = await quoteLocalNumber(db, 9, deps(fake, { salesAllowedIn: country => country === 'GR' }));
  assert.equal(result.body.local_number.message, LOCAL_UNAVAILABLE_MESSAGE);
  assert.equal(fake.calls.length, 0);
});

test('purchase: a listed test business buys its confirmed local number without a paid plan', async () => {
  const db = fakeDb({ request: confirmedRequest(), subscription: null });
  db.execute = (orig => async (sql, params) => /FROM restaurant_addons/.test(sql) ? [[]] : orig(sql, params))(db.execute);
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567')] } });
  assert.equal((await provisionSubscriptionNumber(db, 7, purchaseDeps(fake))).status, 'skipped', 'not a test business: needs a paid plan');
  const result = await provisionSubscriptionNumber(db, 7, purchaseDeps(fake, { isTestRestaurant: id => id === 7 }));
  assert.equal(result.status, 'pending_provider');
  assert.equal(result.phone_number, '+302101234567');
});

test('purchase: never in a country outside NUMBER_SALES_COUNTRIES', async () => {
  const db = fakeDb({ request: confirmedRequest() });
  const fake = telnyx({ numbers: { 'GR:local': [offer('+302101234567')] } });
  const result = await provisionSubscriptionNumber(db, 7, purchaseDeps(fake, { salesAllowedIn: country => country === 'CY' }));
  assert.equal(result.status, 'unavailable');
  assert.equal(fake.calls.length, 0);
});
