let platformToken='';const status=document.querySelector('#status');
async function loadAssistants(){const r=await fetch('/api/platform/voice-assistants',{headers:{Authorization:'Bearer '+platformToken}});const data=await r.json();if(!r.ok)throw Error(data.error||'Assistant list unavailable');const root=document.querySelector('#assistant-list');root.replaceChildren();for(const a of data.assistants){const p=document.createElement('p');p.textContent=a.assistant_id+' · '+a.restaurant_name+' · '+(a.active?'Active':'Disabled');root.append(p)}if(!data.assistants.length)root.textContent='No assistants mapped yet.'}
document.querySelector('#assistant-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!platformToken) return;
  const form = event.currentTarget;
  const button = form.querySelector('button');
  const output = document.querySelector('#assistant-status');
  if (button.disabled) return;
  const id = document.querySelector('#assistant-id').value.trim();
  const restaurant_id = Number(document.querySelector('#assistant-restaurant-id').value);
  if (!id) {
    output.textContent = 'Enter the Vapi assistant ID.';
    return;
  }
  button.disabled = true;
  output.textContent = 'Saving mapping…';
  try {
    await platformApi('/api/platform/voice-assistants/' + encodeURIComponent(id), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restaurant_id, active: true }),
    });
    form.reset();
    output.textContent = 'Mapping saved.';
    await loadAssistants().catch(() => {
      output.textContent = 'Mapping saved. Reload the page to refresh the list.';
    });
  } catch (error) {
    output.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
const form = document.querySelector('#login');
const loginScreen = document.querySelector('#platform-login-screen');
const workspace = document.querySelector('#platform-workspace');
const loginStatus = document.querySelector('#login-status');
const signIn = form.querySelector('button');
const signOut = document.querySelector('#platform-sign-out');

async function loadSummary() {
  const summary = await platformApi('/api/platform/summary');
  for (const key of ['restaurants', 'users', 'orders']) {
    document.getElementById(key).textContent = summary[key];
  }
}

async function confirmDeleteTenant(tenant, button) {
  button.disabled = true;
  try {
    const preview = await platformApi('/api/platform/restaurants/' + tenant.id + '/delete-preview');
    if (preview.blockers.length) { window.alert('Cannot delete ' + tenant.name + ':\n\n' + preview.blockers.join('\n')); return; }
    const c = preview.counts;
    const typed = window.prompt('PERMANENTLY delete "' + tenant.name + '" (' + tenant.slug + ')?\n\n'
      + c.orders + ' orders, ' + c.menu_items + ' menu items, ' + c.customers + ' customers and all chats, calls, website and settings will be deleted.\n'
      + (preview.logins_removed.length ? 'Logins removed: ' + preview.logins_removed.join(', ') + '\n' : '')
      + '\nThis cannot be undone. Type the restaurant name to confirm:');
    if (typed === null) return;
    const result = await platformApi('/api/platform/restaurants/' + tenant.id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm_name: typed }) });
    window.alert('Deleted ' + result.deleted + ' (' + result.rows + ' records).');
    await loadTenants();
  } catch (error) { window.alert(error.message); }
  finally { button.disabled = false; }
}

// ---- One page per type of business (restaurants, clinics, hotels, salons) ----
const BIZ = {
  restaurant: { title: 'Restaurants', one: 'restaurant', activity: 'orders' },
  clinic: { title: 'Clinics', one: 'clinic', activity: 'appointments' },
  hotel: { title: 'Hotels', one: 'hotel', activity: 'reservations' },
  salon: { title: 'Salons', one: 'salon', activity: 'appointments' },
};
let bizAll = null, bizType = 'restaurant', kapsoEnabled = false;
const bizEl = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const bizDate = v => { if (!v) return '—'; const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v).slice(0, 10) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
function bizCounts() {
  if (!bizAll) return;
  for (const key of Object.keys(BIZ)) { const n = bizAll.filter(t => (t.category || 'restaurant') === key).length; for (const el of document.querySelectorAll('[data-type-count="' + key + '"]')) el.textContent = n ? String(n) : ''; }
}
// Kapso WhatsApp setup link made by the platform owner, to send to a business owner who needs help.
const WA_MESSAGE = url => 'Assalam o Alaikum! Apna business WhatsApp number Mar-Khoor se jodne ke liye ye link kholein aur steps follow karein (Facebook login + SMS code):\n' + url + '\n\nOpen this link to connect your business WhatsApp number to Mar-Khoor.';
async function makeSetupLink(t, button, card) {
  if (t.whatsapp && !window.confirm(t.name + ' already has WhatsApp connected. Make a new setup link anyway?')) return;
  button.disabled = true;
  card.querySelector('.biz-wa-link')?.remove();
  const box = bizEl('div', 'biz-wa-link');
  try {
    const result = await platformApi('/api/platform/restaurants/' + t.id + '/whatsapp/kapso/link', { method: 'POST' });
    const field = bizEl('input', 'biz-wa-url'); field.type = 'text'; field.readOnly = true; field.value = result.url; field.setAttribute('aria-label', 'Setup link for ' + t.name);
    field.addEventListener('focus', () => field.select());
    const copy = bizEl('button', 'btn btn-ghost btn-sm', 'Copy'); copy.type = 'button';
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(result.url); copy.textContent = 'Copied'; }
      catch { field.focus(); field.select(); copy.textContent = 'Press Ctrl+C'; }
      setTimeout(() => { copy.textContent = 'Copy'; }, 2500);
    });
    const send = bizEl('a', 'btn btn-primary btn-sm', 'Send on WhatsApp');
    send.href = 'https://wa.me/?text=' + encodeURIComponent(WA_MESSAGE(result.url)); send.target = '_blank'; send.rel = 'noopener';
    const until = result.expires_at ? bizDate(result.expires_at) : null;
    const note = bizEl('small', 'muted', (until ? 'Works until ' + until + '. ' : 'Works for 30 days. ') + 'Making a new link stops the old one. The number connects to ' + t.name + ' only.');
    const row = bizEl('div', 'biz-wa-row'); row.append(field, copy, send);
    box.append(row, note);
  } catch (error) { box.append(bizEl('small', 'biz-wa-error', error.message)); }
  finally { button.disabled = false; }
  card.append(box);
}
function bizRender() {
  const info = BIZ[bizType] || BIZ.restaurant;
  const list = document.getElementById('biz-list'); if (!list || !bizAll) return;
  const q = (document.getElementById('biz-search')?.value || '').trim().toLowerCase();
  const f = document.getElementById('biz-filter')?.value || '';
  const mine = bizAll.filter(t => (t.category || 'restaurant') === bizType);
  const shown = mine.filter(t => (!q || [t.name, t.slug, t.owners, '#' + t.id].join(' ').toLowerCase().includes(q))
    && (!f || (f === 'active' ? t.plan_status === 'active' : f === 'none' ? !t.plan : t.whatsapp)));
  document.getElementById('biz-title').textContent = info.title;
  document.getElementById('biz-sub').textContent = mine.length + ' ' + (mine.length === 1 ? info.one : info.title.toLowerCase()) + ' on Mar-Khoor';
  const kpi = (n, label) => { const k = bizEl('div', 'biz-kpi'); k.append(bizEl('b', null, String(n)), bizEl('span', null, label)); return k; };
  document.getElementById('biz-kpis').replaceChildren(
    kpi(mine.length, 'Total'), kpi(mine.filter(t => t.plan_status === 'active').length, 'Paid plan'), kpi(mine.filter(t => !t.plan).length, 'No plan yet'),
    kpi(mine.filter(t => t.whatsapp).length, 'WhatsApp connected'),
    kpi(mine.reduce((a, t) => a + (bizType === 'restaurant' ? t.orders : t.bookings), 0), info.activity[0].toUpperCase() + info.activity.slice(1)));
  list.replaceChildren(...shown.map(t => {
    const card = bizEl('article', 'biz-card');
    const top = bizEl('div', 'biz-card-top');
    top.append(bizEl('strong', null, t.name), bizEl('span', 'biz-id', '#' + t.id));
    const badges = bizEl('div', 'biz-badges');
    badges.append(bizEl('span', 'biz-badge ' + (t.plan_status === 'active' ? 'ok' : t.plan ? 'warn' : ''), t.plan ? (t.plan + ' · ' + (t.plan_status || '')) : 'No plan'));
    if (t.whatsapp) badges.append(bizEl('span', 'biz-badge ok', 'WhatsApp'));
    if (t.pending_bookings) badges.append(bizEl('span', 'biz-badge warn', t.pending_bookings + ' new'));
    const facts = bizEl('dl', 'biz-facts');
    for (const [k, v] of [['Owner', t.owners || '—'], ['Address', t.slug], ['Country', t.country_code + ' · ' + t.currency], ['Team', t.members + (t.members === 1 ? ' login' : ' logins')], [info.activity[0].toUpperCase() + info.activity.slice(1), String(bizType === 'restaurant' ? t.orders : t.bookings)], ['Joined', bizDate(t.created_at)], ['Last activity', bizDate(t.last_activity)]]) { facts.append(bizEl('dt', null, k), bizEl('dd', null, v)); }
    const actions = bizEl('div', 'biz-actions');
    const link = (label, href) => { const a = bizEl('a', 'btn btn-ghost btn-sm', label); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };
    actions.append(link('Website', '/r/' + encodeURIComponent(t.slug)));
    if (bizType !== 'restaurant') actions.append(link('Booking page', '/book.html?b=' + encodeURIComponent(t.slug)));
    else actions.append(link('Menu', '/menu.html?restaurant=' + encodeURIComponent(t.slug)));
    if (kapsoEnabled) {
      const wa = bizEl('button', 'btn btn-ghost btn-sm', t.whatsapp ? 'New WhatsApp setup link' : 'WhatsApp setup link'); wa.type = 'button';
      wa.title = 'Make a link the owner opens to connect their own WhatsApp number';
      wa.addEventListener('click', () => makeSetupLink(t, wa, card));
      actions.append(wa);
    }
    const del = bizEl('button', 'btn btn-quiet btn-sm biz-delete', 'Delete'); del.type = 'button';
    del.addEventListener('click', async () => { await confirmDeleteTenant(t, del); bizAll = null; await bizLoad(); });
    actions.append(del);
    card.append(top, badges, facts, actions);
    return card;
  }));
  if (!shown.length) list.append(bizEl('p', 'muted biz-empty', mine.length ? 'Nothing matches your search.' : 'No ' + info.title.toLowerCase() + ' yet.'));
}
async function bizLoad() {
  try { const data = await platformApi('/api/platform/restaurants'); kapsoEnabled = data.kapso_enabled === true; bizAll = data.restaurants; bizCounts(); bizRender(); }
  catch (error) { const list = document.getElementById('biz-list'); if (list) list.textContent = error.message; }
}
window.mkBizPage = {
  show(type) { bizType = BIZ[type] ? type : 'restaurant'; if (bizAll) bizRender(); else bizLoad(); },
};
document.getElementById('biz-search')?.addEventListener('input', bizRender);
document.getElementById('biz-filter')?.addEventListener('change', bizRender);

async function loadTenants() {
  const { restaurants, kapso_enabled } = await platformApi('/api/platform/restaurants');
  kapsoEnabled = kapso_enabled === true;
  const root = document.querySelector('#tenant-list');
  root.replaceChildren();
  for (const tenant of restaurants) {
    const row = document.createElement('p');
    row.className = 'tenant-row';
    const text = document.createElement('span');
    text.textContent = '#' + tenant.id + ' · ' + tenant.name + ' · ' + (BIZ[tenant.category]?.one || 'restaurant') + ' · ' + tenant.slug + ' · ' + tenant.country_code + ' · ' + tenant.members + ' members';
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'btn btn-ghost btn-sm tenant-delete'; remove.textContent = 'Delete';
    remove.addEventListener('click', () => confirmDeleteTenant(tenant, remove));
    row.append(text, remove);
    root.append(row);
  }
  if (!restaurants.length) root.textContent = 'No businesses yet.';
  bizAll = restaurants; bizCounts(); if (location.hash.startsWith('#biz-')) bizRender();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (signIn.disabled) return;
  signIn.disabled = true;
  loginStatus.textContent = 'Signing in…';
  try {
    const response = await fetch('/auth/platform-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: form.querySelector('#email').value, password: form.querySelector('#password').value }),
    });
    const { token, expiresIn, error } = await response.json();
    if (!response.ok || !token) throw Error(error || 'Sign-in failed');

    platformToken = token;
    form.reset();
    loginStatus.textContent = '';
    loginScreen.hidden = true;
    workspace.hidden = false;
    document.querySelector('#platform-heading').focus();
    window.setTimeout(() => window.location.reload(), expiresIn * 1000);

    const panels = [
      [loadSummary, '#status'],
      [loadTenants, '#tenant-list'],
      [loadAssistants, '#assistant-list'],
      [loadWhatsAppNumbers, '#wa-number-list'],
      [loadWhatsAppSignup, '#wa-signup-status'],
      [() => loadWorkerMetrics(token), '#worker-status'],
      [loadWorkerSwitch, '#worker-switch-status'],
      [loadRoutes, '#route-list'],
      [loadSubscriptions, '#subscription-list'],
      [loadRevenue, '#revenue-mrr'],
      [loadOrders, '#order-list'],
      [loadNumbers, '#number-list'],
      [loadHealth, '#health-status'],
      [loadDomains, '#domain-list'],
    ];
    await Promise.all(panels.map(async ([load, output]) => {
      try { await load(); }
      catch (error) { document.querySelector(output).textContent = error.message; }
    }));
  } catch (error) {
    loginStatus.textContent = error.message;
  } finally {
    signIn.disabled = false;
  }
});

signOut.addEventListener('click', async () => {
  signOut.disabled = true;
  try {
    await platformApi('/auth/logout', { method: 'POST' });
    window.location.reload();
  } catch (error) {
    status.textContent = error.message;
    signOut.disabled = false;
  }
});

async function loadWorkerMetrics(token) {
  const output = document.querySelector('#worker-status');
  const metrics = document.querySelector('#worker-metrics');
  output.textContent = 'Loading worker metrics…';
  metrics.replaceChildren();
  try {
    const response = await fetch('/api/platform/whatsapp-ai/monitor', {
      headers: { Authorization: 'Bearer ' + token },
    });
    if (!response.ok) throw Error('WhatsApp monitoring is currently unavailable.');
    const data = await response.json();
    if (token !== platformToken) return;
    const totals = [
      ['Delayed jobs', data.delayed_pending],
      ['Stalled jobs', data.stale_processing],
      ...data.jobs.map(job => ['Jobs · ' + job.status, job.count]),
      ...data.outbound_last_24h.map(item => ['Last 24 hours · ' + item.status, item.count]),
    ];
    for (const [label, count] of totals) {
      const term = document.createElement('dt');
      const value = document.createElement('dd');
      term.textContent = label;
      value.textContent = count;
      const box = document.createElement('div'); box.append(term, value);
      metrics.append(box);
    }
    output.textContent = 'Worker and delivery counts loaded.';
  } catch (error) {
    if (token === platformToken) output.textContent = error.message;
  }
}

// Phone number routes and plan orders.
const usd = cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
async function platformApi(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...options.headers, Authorization: 'Bearer ' + platformToken } });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Request failed');
  return data;
}
const nextStatuses = { pending_payment: ['paid', 'cancelled'], paid: ['provisioning', 'cancelled'], provisioning: ['active', 'cancelled'], active: ['cancelled'], cancelled: [] };
async function loadRoutes() {
  const { routes } = await platformApi('/api/platform/number-routes');
  const root = document.querySelector('#route-list');
  root.replaceChildren();
  for (const route of routes) {
    const row = document.createElement('p');
    row.textContent = route.country_code + ' · ' + route.provider + ' · ' + (route.mode === 'unavailable' ? 'not available'
      : usd(route.monthly_minor) + ' / month · ' + usd(route.setup_minor ?? 0) + ' setup') + (route.requirements ? ' · ' + route.requirements : '');
    root.append(row);
  }
  if (!routes.length) root.textContent = 'No routes yet. A country without a route cannot order a number.';
}
const subscriptionActions = {
  pending_payment: [['active', 'Confirm payment'], ['cancelled', 'Cancel']],
  active: [['past_due', 'Mark past due'], ['cancelled', 'Cancel']],
  past_due: [['active', 'Confirm payment'], ['cancelled', 'Cancel']],
  cancelled: [],
};
const subscriptionStatus = message => { document.querySelector('#subscription-status').textContent = message; };
const revenueMoney = (minor, currency) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(minor) / 100); } catch { return (Number(minor) / 100).toFixed(2) + ' ' + currency; } };
async function loadRevenue() {
  const report = await platformApi('/api/platform/revenue');
  const line = text => { const p = document.createElement('p'); p.textContent = text; return p; };
  const mrr = Object.entries(report.mrr_minor_by_currency || {});
  document.querySelector('#revenue-mrr').replaceChildren(...(mrr.length ? mrr.map(([currency, minor]) => line('MRR ' + currency + ': ' + revenueMoney(minor, currency) + ' / month')) : [line('No active paid plans yet.')]),
    line('Subscription statuses: ' + ((report.subscription_statuses || []).map(s => s.status + ' ' + s.count).join(' · ') || 'none')));
  const plans = [...(report.plans || []).map(p => ({ ...p, name: p.plan_key })), ...(report.tools || []).map(t => ({ ...t, name: 'tool: ' + t.tool_key }))];
  document.querySelector('#revenue-plans').replaceChildren(...(plans.length ? plans.map(p => line(p.name + ' (' + p.billing_cycle + ') · ' + p.subscriptions + ' active · ' + revenueMoney(p.mrr_minor, p.currency) + ' / month')) : [line('None active.')]));
  const kinds = { subscription: 'Plan invoices', tool: 'Tool invoices', order: 'Customer card payments' };
  document.querySelector('#revenue-monthly').replaceChildren(...((report.monthly || []).length ? report.monthly.map(m => line(m.month + ' · ' + (kinds[m.kind] || m.kind) + ' · ' + m.payments + ' payments · ' + revenueMoney(m.amount_minor, m.currency) + (Number(m.refunded_minor) ? ' (refunded ' + revenueMoney(m.refunded_minor, m.currency) + ')' : '') + (Number(m.fee_minor) ? ' · platform fees ' + revenueMoney(m.fee_minor, m.currency) : ''))) : [line('No payments recorded yet. Plan invoices appear here after Stripe sends invoice.paid.')]));
}
async function loadSubscriptions() {
  const { subscriptions } = await platformApi('/api/platform/subscriptions');
  const root = document.querySelector('#subscription-list');
  root.replaceChildren();
  for (const sub of subscriptions) {
    const row = document.createElement('p');
    const price = sub.price_minor == null ? 'price to confirm'
      : new Intl.NumberFormat(undefined, { style: 'currency', currency: sub.currency, maximumFractionDigits: sub.price_minor % 100 ? 2 : 0 }).format(sub.price_minor / 100);
    row.textContent = sub.restaurant_name + ' (' + sub.country_code + ') · ' + sub.plan_key + ' · ' + sub.billing_cycle + ' · ' + price + ' · '
      + sub.status.replace('_', ' ') + ' · AI number: ' + (sub.voice_number || 'none') + ' ';
    for (const [next, label] of subscriptionActions[sub.status] || []) {
      const button = document.createElement('button');
      button.textContent = label;
      button.addEventListener('click', async () => {
        if (next === 'active' && sub.plan_key !== 'starter' && !confirm('Confirm payment for ' + sub.restaurant_name + '? This also buys an AI phone number with Telnyx (real money).')) return;
        button.disabled = true;
        subscriptionStatus(next === 'active' ? 'Confirming payment and setting up the AI number…' : 'Saving…');
        try {
          const result = await platformApi('/api/platform/subscriptions/' + sub.restaurant_id + '/status', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: next }) });
          subscriptionStatus('Saved: ' + result.status.replace('_', ' ') + '.' + (result.voice ? ' AI number: ' + result.voice.detail : ''));
          await Promise.all([loadSubscriptions(), loadNumbers()]);
        } catch (error) { subscriptionStatus(error.message); button.disabled = false; }
      });
      row.append(button);
    }
    if (sub.status === 'active' && sub.plan_key !== 'starter' && !/· active$/.test(sub.voice_number || '')) {
      const retry = document.createElement('button');
      retry.textContent = 'Set up AI number';
      retry.addEventListener('click', async () => {
        if (!confirm('Set up the AI number for ' + sub.restaurant_name + '? If none exists yet this buys one with Telnyx (real money).')) return;
        retry.disabled = true;
        subscriptionStatus('Setting up the AI number…');
        try {
          const result = await platformApi('/api/platform/subscriptions/' + sub.restaurant_id + '/voice-number', { method: 'POST' });
          subscriptionStatus('AI number: ' + result.voice.detail);
          await Promise.all([loadSubscriptions(), loadNumbers()]);
        } catch (error) { subscriptionStatus(error.message); retry.disabled = false; }
      });
      row.append(retry);
    }
    root.append(row);
  }
  if (!subscriptions.length) root.textContent = 'No restaurant has chosen a plan yet.';
}
async function loadOrders() {
  const { orders } = await platformApi('/api/platform/plan-orders');
  const root = document.querySelector('#order-list');
  root.replaceChildren();
  for (const order of orders) {
    const row = document.createElement('p');
    row.textContent = '#' + order.id + ' · ' + order.restaurant_name + ' (' + order.country_code + ') · ' + order.features.join(', ')
      + (order.number_mode === 'new' ? ' + number' : '') + ' · ' + usd(order.monthly_minor) + ' / month · first payment '
      + usd(order.first_payment_minor) + ' · ' + order.status.replace('_', ' ') + ' ';
    for (const next of nextStatuses[order.status] || []) {
      const button = document.createElement('button');
      button.textContent = next.replace('_', ' ');
      button.addEventListener('click', async () => {
        try {
          await platformApi('/api/platform/plan-orders/' + order.id + '/status', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: next }) });
          await loadOrders();
        } catch (error) { document.querySelector('#route-status').textContent = error.message; }
      });
      row.append(button);
    }
    if (order.number_mode === 'new' && ['paid', 'provisioning'].includes(order.status)) {
      const find = document.createElement('button');
      find.textContent = 'Find numbers';
      find.addEventListener('click', () => findNumbers(order));
      row.append(find);
    }
    root.append(row);
  }
  if (!orders.length) root.textContent = 'No plan orders yet.';
}
const numberStatus = message => { document.querySelector('#number-status').textContent = message; };
async function findNumbers(order) {
  const root = document.querySelector('#number-candidates');
  root.replaceChildren();
  numberStatus('Searching ' + order.country_code + '…');
  try {
    const data = await platformApi('/api/platform/plan-orders/' + order.id + '/number-candidates');
    numberStatus(data.candidates.length ? 'Pick one number for order #' + order.id + '.' : 'No numbers found for ' + order.country_code + '.');
    for (const item of data.candidates) {
      const row = document.createElement('p');
      row.textContent = item.phone_number + ' · provider cost ' + (item.monthly_cost ?? '?') + ' ' + (item.currency ?? '') + ' / month, upfront ' + (item.upfront_cost ?? '?') + ' ';
      const buy = document.createElement('button');
      buy.textContent = 'Buy this number';
      buy.addEventListener('click', async () => {
        if (!confirm('Buy ' + item.phone_number + ' for order #' + order.id + '? This spends real money.')) return;
        buy.disabled = true;
        try {
          const result = await platformApi('/api/platform/plan-orders/' + order.id + '/number', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone_number: item.phone_number, confirm_purchase: true }) });
          numberStatus(result.note || ('Number ' + result.phone_number + ' is ' + result.status + '.'));
          root.replaceChildren();
          await Promise.all([loadNumbers(), loadOrders()]);
        } catch (error) { numberStatus(error.message); buy.disabled = false; }
      });
      row.append(buy);
      root.append(row);
    }
  } catch (error) { numberStatus(error.message); }
}
async function loadNumbers() {
  const { numbers } = await platformApi('/api/platform/numbers');
  const root = document.querySelector('#number-list');
  root.replaceChildren();
  for (const n of numbers) {
    const row = document.createElement('p');
    row.textContent = n.phone_number + ' · ' + n.restaurant_name + ' · ' + (n.plan_order_id ? 'order #' + n.plan_order_id : 'subscription') + ' · ' + n.status.replace('_', ' ') + (n.last_error ? ' · ' + n.last_error : '') + ' ';
    if (['pending_provider', 'import_failed'].includes(n.status)) {
      const retry = document.createElement('button');
      retry.textContent = 'Retry import';
      retry.addEventListener('click', async () => {
        try { const result = await platformApi('/api/platform/numbers/' + n.id + '/retry', { method: 'POST' }); numberStatus('Number is ' + result.status + '.'); await loadNumbers(); }
        catch (error) { numberStatus(error.message); }
      });
      row.append(retry);
    }
    root.append(row);
  }
  if (!numbers.length) root.textContent = 'No numbers bought yet.';
}
document.querySelector('#route-form').addEventListener('submit', async event => {
  event.preventDefault();
  const output = document.querySelector('#route-status');
  if (!platformToken) { output.textContent = 'Sign in first.'; return; }
  const mode = document.querySelector('#route-mode').value;
  const cents = id => { const value = document.querySelector(id).value; return value === '' ? null : Math.round(Number(value) * 100); };
  const body = { provider: document.querySelector('#route-provider').value, mode, requirements: document.querySelector('#route-requirements').value.trim() };
  if (mode !== 'unavailable') { body.monthly_minor = cents('#route-monthly'); body.setup_minor = cents('#route-setup') ?? 0; }
  try {
    await platformApi('/api/platform/number-routes/' + encodeURIComponent(document.querySelector('#route-country').value.trim().toUpperCase()), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    output.textContent = 'Route saved.';
    await loadRoutes();
  } catch (error) { output.textContent = error.message; }
});

// Integration health and custom domains.
const healthNames={whatsapp:'WhatsApp Business',ai:'OpenAI (AI replies, website text, menu import)',voice:'AI Call Assistant (Vapi)',numbers:'Dedicated numbers (Telnyx)',domains:'Custom domains (Hostinger API)',billing:'Plan payments (Stripe)',email:'Email (password reset)',payments:'Online payments (Stripe)'};
const healthLabels={live:['Live','tag-ok'],configured:['Configured · needs live test','tag-info'],missing:['Settings missing','tag-bad'],deferred:['Off by design','tag-warn']};
function renderWorkerHealth(data){
 const box=document.querySelector('#health-workers');
 if(!box||!data.workers)return;
 const labels={ok:['Running','tag-ok'],starting:['Starting','tag-warn'],failing:['Failing','tag-bad'],stale:['Not running','tag-bad'],disabled:['Off','']};
 const rows=data.workers.workers.map(w=>{const p=document.createElement('p');const tag=document.createElement('span');const [label,cls]=labels[w.status]||[w.status,''];tag.className='tag '+cls;tag.textContent=label;p.append(document.createTextNode(w.name.replace(/_/g,' ')+' '),tag,document.createTextNode((w.last_run_seconds_ago!=null?' · last run '+w.last_run_seconds_ago+'s ago':'')+(w.reason?' · '+w.reason:'')+(w.last_error?' · '+w.last_error:'')));return p;});
 const tracking=document.createElement('p');tracking.className='small muted';tracking.textContent=data.error_tracking?'Error alerts: on (ERROR_TRACKING_WEBHOOK_URL).':'Error alerts: off. Set ERROR_TRACKING_WEBHOOK_URL to get alerts.';
 box.replaceChildren(...rows,tracking);
}
async function loadHealth(){
 const data=await platformApi('/api/platform/integrations/health');
 renderWorkerHealth(data);
 const list=document.querySelector('#health-list');
 list.replaceChildren(...Object.entries(data.channels).map(([key,channel])=>{
  const card=document.createElement('article');card.className='health-card';card.dataset.status=channel.status;
  const head=document.createElement('div');head.className='health-head';
  const name=document.createElement('strong');name.textContent=healthNames[key]||key;
  const tag=document.createElement('span');const [label,cls]=healthLabels[channel.status]||[channel.status,''];tag.className='tag '+cls;tag.textContent=label;
  head.append(name,tag);card.append(head);
  if(channel.note){const note=document.createElement('p');note.textContent=channel.note;card.append(note);}
  if(channel.missing?.length){const missing=document.createElement('p');missing.className='health-missing';missing.textContent='Missing: '+channel.missing.join(', ');card.append(missing);}
  return card;
 }));
 document.querySelector('#health-status').textContent='Checked '+new Date(data.checked_at).toLocaleTimeString();
}
document.querySelector('#health-refresh').addEventListener('click',()=>loadHealth().catch(error=>{document.querySelector('#health-status').textContent=error.message;}));
document.querySelector('#test-openai').addEventListener('click',async event=>{
 const button=event.currentTarget;button.disabled=true;document.querySelector('#health-status').textContent='Testing OpenAI…';
 try{const result=await platformApi('/api/platform/integrations/test-openai',{method:'POST'});document.querySelector('#health-status').textContent=result.message;}
 catch(error){document.querySelector('#health-status').textContent=error.message;}finally{button.disabled=false;}
});
async function loadDomains(){
 const {domains,automatic}=await platformApi('/api/platform/domains');
 const root=document.querySelector('#domain-list');
 if(!domains.length)root.textContent='No restaurant has added a custom domain yet.';
 else root.replaceChildren(...domains.map(item=>{
  const row=document.createElement('p');
  row.textContent=item.domain+' · '+item.name+' (#'+item.restaurant_id+') · '+(item.stage?'automatic: '+item.stage:item.status)+(item.ssl_status?' · SSL '+item.ssl_status:'')+(item.setup_error||item.last_error?' · '+(item.setup_error||item.last_error):'');
  if(automatic&&item.stage&&item.stage!=='live'){const check=document.createElement('button');check.type='button';check.textContent='Check now';check.addEventListener('click',async()=>{check.disabled=true;try{await platformApi('/api/platform/domains/'+item.restaurant_id+'/check',{method:'POST'});await loadDomains();}catch(error){row.append(' · '+error.message);check.disabled=false;}});row.append(check);}
  if(!item.stage&&(item.status==='verified'||item.status==='connected')){
   const button=document.createElement('button');button.type='button';button.textContent=item.status==='connected'?'Mark not connected':'Mark connected';
   button.addEventListener('click',async()=>{button.disabled=true;try{await platformApi('/api/platform/domains/'+item.restaurant_id+'/status',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:item.status==='connected'?'verified':'connected'})});await loadDomains();}catch(error){row.append(' · '+error.message);button.disabled=false;}});
   row.append(button);
  }
  return row;
 }));
 const {requests,enabled}=await platformApi('/api/platform/domain-requests');
 const list=document.querySelector('#domain-request-list');
 if(!requests.length){list.textContent=enabled?'No domain requests.':'Buying domains needs HOSTINGER_API_TOKEN on the server.';return;}
 const money=(cents,cur)=>new Intl.NumberFormat(undefined,{style:'currency',currency:cur||'USD'}).format(cents/100);
 list.replaceChildren(...requests.map(request=>{
  const row=document.createElement('p');
  const price=request.price_cents==null?'':' · customer pays '+money(request.price_cents,request.currency)+' first year'+(request.cost_cents!=null?' · Hostinger cost '+money(request.cost_cents,request.currency)+' · profit '+money(request.profit_cents,request.currency):'');
  row.textContent=request.domain+' · '+request.name+' (#'+request.restaurant_id+')'+price+' · '+request.status+(request.paid?' · PAID':'')+(request.error?' · '+request.error:'');
  if(['requested','failed'].includes(request.status)){
   const paid=document.createElement('button');paid.type='button';paid.textContent=request.paid?'Mark unpaid':'Mark paid';
   paid.addEventListener('click',async()=>{paid.disabled=true;try{await platformApi('/api/platform/domain-requests/'+request.id+'/paid',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({paid:!request.paid})});await loadDomains();}catch(error){row.append(' · '+error.message);paid.disabled=false;}});
   const buy=document.createElement('button');buy.type='button';buy.textContent='Buy now';buy.disabled=!request.paid;buy.title=request.paid?'':'Mark it paid first';
   buy.addEventListener('click',async()=>{if(!confirm('Buy '+request.domain+(request.cost_cents!=null?' for '+money(request.cost_cents,request.currency):'')+' from your Hostinger account? This spends real money.'))return;buy.disabled=true;try{await platformApi('/api/platform/domain-requests/'+request.id+'/purchase',{method:'POST'});await loadDomains();}catch(error){row.append(' · '+error.message);buy.disabled=false;}});
   const reject=document.createElement('button');reject.type='button';reject.textContent='Reject';
   reject.addEventListener('click',async()=>{reject.disabled=true;try{await platformApi('/api/platform/domain-requests/'+request.id+'/reject',{method:'PUT'});await loadDomains();}catch(error){row.append(' · '+error.message);reject.disabled=false;}});
   row.append(paid,buy,reject);
  }
  return row;
 }));
}

async function loadWhatsAppNumbers() {
  const data = await platformApi('/api/platform/whatsapp-numbers');
  const root = document.querySelector('#wa-number-list');
  root.replaceChildren();
  for (const n of data.numbers) {
    const row = document.createElement('div'); row.className = 'row';
    const main = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = (n.display_phone_number || 'Number not readable') + (n.verified_name ? ' · ' + n.verified_name : '');
    const meta = document.createElement('p'); meta.className = 'small muted';
    meta.textContent = 'Restaurant #' + n.restaurant_id + ' ' + n.restaurant_name + ' · Phone number ID ' + n.phone_number_id + (n.quality_rating ? ' · Quality ' + n.quality_rating : '') + (n.lookup_error ? ' · ' + n.lookup_error : '');
    main.append(title, meta);
    const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = n.active ? 'Active' : 'Off';
    const pilot = document.createElement('button'); pilot.type = 'button'; pilot.className = 'btn btn-sm ' + (n.ai_pilot ? 'btn-quiet' : 'btn-dark');
    pilot.textContent = n.ai_pilot ? 'AI pilot: ON (turn off)' : 'Turn on AI pilot';
    pilot.title = 'Lets this restaurant use WhatsApp AI replies without a paid plan';
    pilot.addEventListener('click', async () => {
      pilot.disabled = true;
      try { await platformApi('/api/platform/restaurants/' + n.restaurant_id + '/whatsapp-ai-pilot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: !n.ai_pilot }) }); await loadWhatsAppNumbers(); }
      catch (error) { pilot.textContent = error.message; pilot.disabled = false; }
    });
    const ai = document.createElement('p'); ai.className = 'small muted'; ai.textContent = 'AI replies: ' + (n.ai_enabled ? 'on' : 'off') + (n.ai_pilot ? ' · pilot (free)' : '');
    main.append(ai);
    const actions = document.createElement('div'); actions.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    const calls = document.createElement('button'); calls.type = 'button'; calls.className = 'btn btn-sm ' + (n.calling_on ? 'btn-quiet' : 'btn-dark');
    calls.textContent = n.calling_on ? 'WhatsApp calls: ON (turn off)' : 'Turn on WhatsApp calls';
    calls.title = 'Customers can call this number inside WhatsApp; the restaurant voice assistant answers (pilot)';
    const callInfo = document.createElement('p'); callInfo.className = 'small muted';
    calls.addEventListener('click', async () => {
      calls.disabled = true; callInfo.textContent = n.calling_on ? 'Turning off…' : 'Setting up calling (Vapi + Meta)…';
      try { await platformApi('/api/platform/restaurants/' + n.restaurant_id + '/whatsapp-calling', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: !n.calling_on }) }); await loadWhatsAppNumbers(); }
      catch (error) { callInfo.textContent = error.message; calls.disabled = false; }
    });
    if (n.calling_on) platformApi('/api/platform/restaurants/' + n.restaurant_id + '/whatsapp-calling').then(s => {
      const metaReady = s.meta?.status === 'ENABLED' && s.meta?.sip_status === 'ENABLED';
      const vapiReady = s.vapi?.configured === true && s.vapi?.sip_uri_matches === true && s.vapi?.assistant_matches === true;
      const routingWarnings = [];
      if (s.tenant_conflict_ids?.length) routingWarnings.push('SHARED WHATSAPP NUMBER across restaurants ' + s.tenant_conflict_ids.join(', '));
      if (s.active_assistant_matches === false) routingWarnings.push('active restaurant AI assistant mismatch');
      if (s.number_assignment_matches === false) routingWarnings.push('WhatsApp number not assigned to this restaurant');
      callInfo.textContent = 'WhatsApp calls: Meta ' + (metaReady ? 'ON' : 'check needed') +
        ' · Vapi SIP ' + (vapiReady ? 'matched' : 'check needed') +
        ' · Config ' + (s.config_checks_passed === true ? 'READY (real call not verified)' : 'NOT VERIFIED') +
        (s.error ? ' · Meta: ' + s.error : '') +
        (s.vapi?.error ? ' · Vapi: ' + s.vapi.error : '') +
        (routingWarnings.length ? ' · ROUTING WARNING: ' + routingWarnings.join('; ') : '');
    }).catch(() => {});
    main.append(callInfo);
    actions.append(tag, pilot, calls);
    row.append(main, actions); root.append(row);
  }
  if (!data.numbers.length) root.textContent = 'No WhatsApp number is connected to any restaurant yet, so incoming WhatsApp messages are ignored.';
}
document.querySelector('#wa-number-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!platformToken) return;
  const button = event.currentTarget.querySelector('button'), output = document.querySelector('#wa-number-status');
  const id = document.querySelector('#wa-phone-id').value.trim(), restaurant_id = Number(document.querySelector('#wa-restaurant-id').value);
  button.disabled = true; output.textContent = 'Saving…';
  try {
    await platformApi('/api/platform/whatsapp-numbers/' + encodeURIComponent(id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ restaurant_id, active: true }) });
    event.currentTarget?.reset?.(); output.textContent = 'Saved.';
    await loadWhatsAppNumbers();
  } catch (error) { output.textContent = error.message; } finally { button.disabled = false; }
});

document.querySelector('#waba-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!platformToken) return;
  const form = event.currentTarget, button = form.querySelector('button'), output = document.querySelector('#waba-status');
  const id = document.querySelector('#waba-id').value.trim();
  button.disabled = true; output.textContent = 'Connecting…';
  try {
    const data = await platformApi('/api/platform/whatsapp-accounts/' + encodeURIComponent(id) + '/subscribe', { method: 'POST' });
    output.textContent = data.subscribed ? 'Done. Messages to this WhatsApp account now reach Mar-Khoor' + (data.apps.length ? ' (apps: ' + data.apps.join(', ') + ').' : '.') : 'Meta did not confirm the subscription.';
  } catch (error) { output.textContent = error.message; } finally { button.disabled = false; }
});

async function loadWhatsAppSignup() {
  const data = await platformApi('/api/platform/whatsapp-signup');
  document.querySelector('#wa-signup-app').value = data.app_id || '';
  document.querySelector('#wa-signup-config').value = data.config_id || '';
  document.querySelector('#wa-signup-status').textContent = data.app_id && data.config_id
    ? (data.app_secret_set ? 'On: restaurants can connect WhatsApp themselves.' : 'Saved, but META_APP_SECRET is missing on the server.')
    : 'Off: add the App ID and Configuration ID to turn it on.';
}
document.querySelector('#wa-signup-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!platformToken) return;
  const button = event.currentTarget.querySelector('button'), output = document.querySelector('#wa-signup-status');
  button.disabled = true; output.textContent = 'Saving…';
  try {
    await platformApi('/api/platform/whatsapp-signup', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app_id: document.querySelector('#wa-signup-app').value.trim(), config_id: document.querySelector('#wa-signup-config').value.trim() }) });
    await loadWhatsAppSignup();
  } catch (error) { output.textContent = error.message; } finally { button.disabled = false; }
});

async function loadWorkerSwitch() {
  const { mode } = await platformApi('/api/platform/whatsapp-ai/switch');
  const button = document.querySelector('#worker-switch');
  document.querySelector('#worker-switch-status').textContent = mode === 'on'
    ? 'AI replies are ON for paid restaurants and pilots.' : 'AI replies are OFF for every restaurant.';
  button.textContent = mode === 'on' ? 'Turn off for everyone' : 'Turn on';
  button.dataset.mode = mode; button.disabled = false;
}
document.querySelector('#worker-switch')?.addEventListener('click', async event => {
  const button = event.currentTarget;
  if (!platformToken) return;
  if (button.dataset.mode === 'on' && !confirm('Stop WhatsApp AI replies for every restaurant?')) return;
  button.disabled = true;
  try { await platformApi('/api/platform/whatsapp-ai/switch', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: button.dataset.mode !== 'on' }) }); }
  catch (error) { document.querySelector('#worker-switch-status').textContent = error.message; }
  await loadWorkerSwitch().catch(() => {});
});
