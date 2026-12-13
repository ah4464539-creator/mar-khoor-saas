// Owner dashboard: returns and refunds on orders (src/order-refunds.js).
// - Each order card: "Refunded" / "Partly refunded" / "Refund requested" tag and, for the owner,
//   a "Return / refund" form (full or part, reason, how the money went back, note).
// - Live orders page: customer refund requests from WhatsApp with Approve / Decline.
// Orders paid online by card keep their own "Refund payment" button (Stripe).
(function () {
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  let meta = null; // { reasons, methods }

  async function loadMeta(ctx) {
    if (meta) return meta;
    const r = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/refunds');
    meta = { reasons: r.reasons || {}, methods: r.methods || {} };
    return meta;
  }
  const toMinor = text => { const n = Number(String(text).replace(',', '.')); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null; };
  const select = (options, label) => { const s = el('select', 'input'); s.setAttribute('aria-label', label); for (const [v, t] of Object.entries(options)) { const o = el('option', null, t); o.value = v; s.append(o); } return s; };
  const sentNote = r => (r?.customer_message?.sent ? ' The customer got a WhatsApp message.' : '');

  /** Form used for a new refund and for approving a request. */
  async function refundForm(ctx, { left, onSubmit, withReason = true, submitText }) {
    const m = await loadMeta(ctx);
    const form = el('form', 'refund-form');
    form.style.cssText = 'display:grid;gap:8px;margin-top:8px';
    const amount = el('input', 'input'); amount.type = 'number'; amount.min = '0'; amount.step = '0.01'; amount.value = (left / 100).toFixed(2); amount.setAttribute('aria-label', 'Refund amount');
    const hint = el('small', 'muted', 'Up to ' + ctx.money(left) + '. Leave the full amount for a full refund.');
    const reason = withReason ? select(m.reasons, 'Reason') : null;
    const method = select(m.methods, 'How the money goes back');
    const note = el('input', 'input'); note.maxLength = 500; note.placeholder = 'Note (optional)'; note.setAttribute('aria-label', 'Note');
    const row = el('div'); row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
    const go = el('button', 'btn btn-sm btn-primary', submitText || 'Save refund'); go.type = 'submit';
    const cancel = el('button', 'btn btn-sm btn-ghost', 'Close'); cancel.type = 'button';
    const out = el('small', null, ''); out.setAttribute('role', 'status');
    cancel.addEventListener('click', () => form.remove());
    row.append(go, cancel);
    form.append(el('label', 'small', 'Amount'), amount, hint, ...(reason ? [el('label', 'small', 'Reason'), reason] : []), el('label', 'small', 'Money goes back by'), method, note, row, out);
    form.addEventListener('click', e => e.stopPropagation());
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const minor = toMinor(amount.value);
      if (!minor) { out.textContent = 'Enter an amount above zero.'; return; }
      if (minor > left) { out.textContent = 'That is more than ' + ctx.money(left) + '.'; return; }
      if (!window.confirm('Confirm: you gave back ' + ctx.money(minor) + ' to the customer (' + method.selectedOptions[0].textContent + ')?')) return;
      go.disabled = true; out.textContent = 'Saving…';
      try { await onSubmit({ amount_minor: minor === left ? null : minor, reason: reason?.value, method: method.value, note: note.value }, out); }
      catch (error) { out.textContent = error.message; go.disabled = false; }
    });
    return form;
  }

  /** Adds the refund tag and the owner's "Return / refund" button to an order card. */
  function decorate({ order, details, bottom, ctx }) {
    const refunded = Number(order.refunded_minor) || 0, total = Number(order.total_minor) || 0;
    let tag = null;
    if (refunded >= total && total > 0) tag = el('span', 'tag tag-warn', '↩ Refunded');
    else if (refunded > 0) tag = el('span', 'tag tag-warn', '↩ Partly refunded · ' + ctx.money(refunded));
    else if (order.refund_requested) tag = el('span', 'tag tag-warn needs-check', '↩ Refund requested');
    if (tag && bottom) bottom.append(tag.cloneNode(true));
    if (tag) details.append(tag);
    if (!ctx.isOwner || order.payment_method === 'stripe' || refunded >= total || total <= 0) return;
    if (!['completed', 'cancelled', 'ready'].includes(order.status) && !order.refund_requested) return;
    const box = el('div', 'owner-payment-check');
    const open = el('button', 'btn btn-sm btn-ghost', 'Return / refund'); open.type = 'button';
    open.addEventListener('click', async e => {
      e.stopPropagation();
      if (box.querySelector('form')) return;
      try {
        box.append(await refundForm(ctx, {
          left: total - refunded,
          onSubmit: async (body, out) => {
            const r = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/orders/' + order.id + '/returns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            out.textContent = 'Saved: ' + ctx.money(r.refund.amount_minor) + ' refunded.' + sentNote(r);
            ctx.setStatus('Order #' + order.id + ' refund saved.' + sentNote(r));
            await ctx.refresh();
          },
        }));
      } catch (error) { ctx.setStatus(error.message); }
    });
    box.append(open);
    details.append(box);
  }

  /** Customer refund requests (from WhatsApp) at the top of Live orders. */
  async function loadRequests(ctx) {
    const root = document.querySelector('#refund-requests');
    if (!root) return;
    if (!ctx.isOwner) { root.hidden = true; return; }
    let data;
    try { data = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/refunds'); meta = { reasons: data.reasons || {}, methods: data.methods || {} }; }
    catch { root.hidden = true; return; }
    const list = data.refunds || [];
    root.hidden = !list.length;
    if (!list.length) { root.replaceChildren(); return; }
    const head = el('div', 'card-head');
    head.append(el('h2', null, '↩ Refund requests (' + list.length + ')'));
    const rows = list.map(r => {
      const row = el('div', 'refund-request');
      row.style.cssText = 'display:grid;gap:6px;padding:10px 0;border-top:1px solid var(--line, #eee)';
      const line = el('div');
      line.append(el('strong', null, 'Order #' + r.order_id), document.createTextNode(' · ' + (r.customer_name || 'Customer') + ' · ' + ctx.money(r.total_minor) + ' · ' + r.reason_label));
      row.append(line);
      if (r.note) row.append(el('small', 'muted', '“' + r.note + '”'));
      const acts = el('div'); acts.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
      const approve = el('button', 'btn btn-sm btn-primary', 'Approve refund'); approve.type = 'button';
      const decline = el('button', 'btn btn-sm btn-ghost', 'Decline'); decline.type = 'button';
      const out = el('small', null, ''); out.setAttribute('role', 'status');
      const left = Math.max(0, Number(r.total_minor) - (Number(ctx.refundedFor?.(r.order_id)) || 0));
      approve.addEventListener('click', async () => {
        if (row.querySelector('form')) return;
        row.append(await refundForm(ctx, {
          left: left || Number(r.total_minor), withReason: false, submitText: 'Approve refund',
          onSubmit: async (body, formOut) => {
            const res = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/refunds/' + r.id + '/decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'approve', ...body }) });
            formOut.textContent = 'Approved.' + sentNote(res);
            ctx.setStatus('Order #' + r.order_id + ' refunded.' + sentNote(res));
            await ctx.refresh();
          },
        }));
      });
      decline.addEventListener('click', async () => {
        if (!window.confirm('Decline the refund request for order #' + r.order_id + '? The customer gets a WhatsApp message.')) return;
        decline.disabled = true; approve.disabled = true; out.textContent = 'Saving…';
        try {
          const res = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/refunds/' + r.id + '/decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'decline' }) });
          ctx.setStatus('Refund request for order #' + r.order_id + ' declined.' + sentNote(res));
          await ctx.refresh();
        } catch (error) { out.textContent = error.message; decline.disabled = false; approve.disabled = false; }
      });
      acts.append(approve, decline);
      row.append(acts, out);
      return row;
    });
    root.replaceChildren(head, ...rows);
  }

  window.mkRefunds = { decorate, loadRequests, reset() { meta = null; } };
})();
