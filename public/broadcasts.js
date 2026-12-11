// Owner dashboard: WhatsApp broadcasts (one approved template to many customers). restaurant.js calls
// window.mkBroadcasts.init({ restaurantId, api }) when a business opens; the page loads when the
// "#broadcasts" view is shown. Text is always inserted with textContent.
(() => {
  const $ = id => document.getElementById(id);
  let ctx = null, audience = null, openId = null, timer = null;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const when = value => { const d = new Date(value); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(); };
  const base = () => '/api/restaurants/' + ctx.restaurantId + '/broadcasts';
  const STATUS = { sending: 'Sending', done: 'Finished', cancelled: 'Cancelled' };
  const pct = (a, b) => b ? Math.round(a * 100 / b) + '%' : '0%';

  function statsLine(b) {
    const s = b.stats;
    return [b.total + ' customers', s.sent + ' sent', s.delivered + ' delivered (' + pct(s.delivered, s.sent) + ')', s.read + ' read',
      s.failed ? s.failed + ' failed' : '', s.skipped ? s.skipped + ' skipped' : '', s.pending + s.sending ? (s.pending + s.sending) + ' waiting' : ''].filter(Boolean).join(' · ');
  }

  function row(b) {
    const item = el('li', 'call-row');
    const button = el('button', 'call-open');
    button.type = 'button';
    const tags = el('span', 'call-tags');
    tags.append(el('span', b.status === 'sending' ? 'tag tag-ember' : 'tag', STATUS[b.status] || b.status));
    button.append(el('strong', '', b.name), el('small', 'muted', when(b.created_at) + ' · template ' + b.template.name), el('small', '', statsLine(b)), tags);
    button.addEventListener('click', () => openBroadcast(b.id));
    item.append(button);
    return item;
  }

  function showAudience() {
    const note = $('bc-audience'), send = $('bc-send');
    if (!audience) { note.textContent = ''; send.disabled = true; return; }
    const n = audience.customers;
    note.textContent = n
      ? n + ' customer' + (n === 1 ? '' : 's') + ' wrote to your WhatsApp in the last ' + audience.days + ' days and have not opted out. They will receive this message.' + (n > audience.max ? ' That is more than ' + audience.max + ' — choose fewer days.' : '')
      : 'No customers yet. Customers appear here after they message your WhatsApp number.';
    send.disabled = !n || n > audience.max;
    send.textContent = n ? 'Send to ' + n + ' customer' + (n === 1 ? '' : 's') : 'Send';
  }

  async function load() {
    if (!ctx) return;
    const list = $('bc-list'), status = $('bc-status');
    try {
      const data = await ctx.api(base() + '?days=' + encodeURIComponent($('bc-days').value || '365'));
      audience = data.audience; showAudience();
      list.replaceChildren(...data.broadcasts.map(row));
      status.textContent = data.broadcasts.length ? '' : 'No broadcasts yet.';
      clearTimeout(timer);
      // While one is sending, refresh the numbers every 15 seconds.
      if (data.broadcasts.some(b => b.status === 'sending') && location.hash === '#broadcasts') timer = setTimeout(load, 15000);
      if (openId) openBroadcast(openId, { quiet: true });
    } catch (error) { status.textContent = error.message; }
  }

  async function openBroadcast(id, { quiet = false } = {}) {
    const panel = $('bc-detail'), body = $('bc-detail-body');
    openId = id;
    if (!quiet) { body.replaceChildren(el('p', 'muted', 'Loading…')); panel.hidden = false; }
    try {
      const { broadcast: b } = await ctx.api(base() + '/' + id);
      const parts = [el('h3', '', b.name), el('p', 'small muted', (STATUS[b.status] || b.status) + ' · ' + when(b.created_at) + ' · template ' + b.template.name + ' (' + b.template.language + ')' + (b.template.params.length ? ' · values: ' + b.template.params.join(' | ') : '')),
        el('p', '', statsLine(b))];
      if (b.status === 'sending') {
        const cancel = el('button', 'btn btn-ghost btn-sm', 'Stop sending');
        cancel.type = 'button';
        cancel.addEventListener('click', async () => {
          if (!confirm('Stop this broadcast? Customers who already got it keep it; the rest will not be sent.')) return;
          try { await ctx.api(base() + '/' + id + '/cancel', { method: 'POST' }); load(); } catch (error) { alert(error.message); }
        });
        parts.push(cancel);
      }
      const table = el('table', 'cu-table'), head = el('tr');
      for (const h of ['Customer', 'Status', 'Delivery', 'Note']) head.append(el('th', '', h));
      const thead = el('thead'); thead.append(head);
      const tbody = el('tbody');
      for (const r of b.recipients) {
        const tr = el('tr');
        tr.append(el('td', '', '+' + r.customer), el('td', '', r.status), el('td', '', r.delivery || ''), el('td', 'small muted', r.error || ''));
        tbody.append(tr);
      }
      table.append(thead, tbody);
      const wrap = el('div', 'cu-table-wrap'); wrap.append(table);
      parts.push(wrap);
      body.replaceChildren(...parts);
      panel.hidden = false;
    } catch (error) { if (!quiet) body.replaceChildren(el('p', 'muted', error.message)); }
  }

  async function submit(event) {
    event.preventDefault();
    if (!ctx || !audience?.customers) return;
    const note = $('bc-note');
    const params = $('bc-params').value.split('\n').map(v => v.trim()).filter(Boolean);
    const payload = { name: $('bc-name').value, template: { name: $('bc-template').value.trim(), language: $('bc-language').value.trim() || 'en', params }, days: Number($('bc-days').value) || 365, confirm_count: audience.customers };
    if (!confirm('Send "' + payload.template.name + '" to ' + audience.customers + ' customers now? This cannot be undone, and Meta charges for each template message.')) return;
    note.textContent = 'Starting…';
    try {
      const result = await ctx.api(base(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      note.textContent = 'Started: sending to ' + result.total + ' customers (about 40 a minute).';
      $('bc-form').reset(); $('bc-language').value = 'en'; $('bc-days').value = '365';
      openId = result.id; load();
    } catch (error) {
      note.textContent = error.message;
      if (error.status === 409) load();
    }
  }

  window.mkBroadcasts = {
    init(next) {
      ctx = next; audience = null; openId = null; clearTimeout(timer);
      $('bc-list')?.replaceChildren();
      if ($('bc-detail')) $('bc-detail').hidden = true;
      if (location.hash === '#broadcasts') load();
    },
  };
  document.addEventListener('DOMContentLoaded', () => {
    $('bc-form')?.addEventListener('submit', submit);
    $('bc-days')?.addEventListener('change', () => load());
    $('bc-refresh')?.addEventListener('click', () => load());
    $('bc-detail-close')?.addEventListener('click', () => { $('bc-detail').hidden = true; openId = null; });
  });
  window.addEventListener('hashchange', () => { if (location.hash === '#broadcasts') load(); else clearTimeout(timer); });
})();
