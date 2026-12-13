/*! AI Caller local number: price in the owner's currency, required documents and confirmation.
 *  The number is always in the business's own country so call forwarding stays a domestic call.
 *  Nothing is bought until the owner ticks the price box and presses Confirm. */
(() => {
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const money = price => {
    if (!price || price.minor == null) return '';
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: price.currency }).format(price.minor / 100); }
    catch { return price.currency + ' ' + (price.minor / 100).toFixed(2); }
  };
  const countryName = code => { try { return new Intl.DisplayNames(undefined, { type: 'region' }).of(code) || code; } catch { return code; } };
  const REVIEW = { none: 'no documents needed', pending_review: 'pending review', action_required: 'more information needed', active: 'active', declined: 'declined' };
  const NUMBER = { ordering: 'being ordered', pending_provider: 'waiting for the phone company', import_failed: 'connecting to the AI', active: 'active' };
  const toBase64 = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  function field(label, input) { const wrap = el('label', 'field'); wrap.append(el('span', null, label), input); return wrap; }
  function textInput(name, placeholder, max = 200) { const i = el('input', 'input'); i.name = name; i.maxLength = max; if (placeholder) i.placeholder = placeholder; return i; }

  /**
   * box: container. opts: { api(path, options), restaurantId, onUseOwn() } — api is the dashboard's
   * authenticated JSON helper; onUseOwn switches the wizard to "Connect my own number".
   */
  async function render(box, opts) {
    if (!box || !opts?.api) return;
    const base = '/api/restaurants/' + opts.restaurantId + '/local-number';
    const json = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const card = el('div', 'fwd-card local-number');
    const status = el('p', 'small', ''); status.setAttribute('role', 'status');
    box.replaceChildren(card);

    // Only offered when the dashboard passes onUseOwn (the own-number option is switched off for now).
    const ownButton = () => {
      if (!opts.onUseOwn) return '';
      const b = el('button', 'btn btn-quiet btn-sm', 'Use Connect my own number');
      b.type = 'button';
      b.addEventListener('click', () => opts.onUseOwn());
      return b;
    };
    const advice = data => { if (data?.advice) card.append(el('p', 'hint', data.advice)); };

    function showUnavailable(data) {
      card.replaceChildren(el('strong', null, 'Local AI number'), el('p', 'hint', data?.message || 'A local AI number is not available in your country yet. Please check again later.'));
      advice(data);
      card.append(ownButton());
    }

    function showConfirmed(data) {
      card.replaceChildren(el('strong', null, 'Local AI number' + (data.country ? ' in ' + countryName(data.country) : '')));
      if (data.monthly) card.append(el('p', null, 'Price confirmed: ' + money(data.monthly) + ' per month' + (data.upfront?.minor ? ' + ' + money(data.upfront) + ' one-time' : '') + '.'));
      card.append(el('p', null, 'Documents: ' + (REVIEW[data.requirements_status] || data.requirements_status) + '.'));
      if (data.number) card.append(el('p', null, 'Number ' + data.number.phone_number + ': ' + (NUMBER[data.number.status] || data.number.status) + '.'));
      else card.append(el('p', 'hint', 'The number is bought and connected right after your plan payment is confirmed.'));
      if (data.requirements_status === 'declined') card.append(el('p', 'hint', 'The phone company declined the documents. Contact support to send new ones.'), ownButton());
    }

    function showStart(data) {
      card.replaceChildren(el('strong', null, 'Local AI number'),
        el('p', 'hint', 'Your AI number is always in your own country, so forwarding calls to it is charged at local (domestic) rates by your phone company — never international.'));
      advice(data);
      if (data?.message) card.append(el('p', 'hint', data.message));
      const check = el('button', 'btn btn-primary btn-sm', 'Check local number price');
      check.type = 'button';
      check.addEventListener('click', async () => {
        check.disabled = true; status.textContent = 'Checking numbers in your country…';
        try { const r = await opts.api(base + '/quote', json()); route(r.local_number); }
        catch (e) {
          check.disabled = false;
          if (e.code === 'sales_off' || e.status === 409) showUnavailable({ message: e.message, advice: data?.advice });
          else status.textContent = e.message;
        }
      });
      card.append(check, status);
    }

    function showQuote(data) {
      card.replaceChildren(el('strong', null, 'Local AI number in ' + countryName(data.country)));
      const price = el('p', 'local-price');
      price.append(el('strong', null, money(data.monthly) + ' per month'));
      if (data.upfront?.minor) price.append(document.createTextNode(' + ' + money(data.upfront) + ' one-time'));
      card.append(price, el('p', 'hint', 'Forward your calls to this number at local rates. The price is held for 15 minutes.'));
      advice(data);
      const values = {};
      const reqs = data.requirements || [];
      if (reqs.length) card.append(el('p', 'small', 'The phone company in ' + countryName(data.country) + ' needs these before the number is activated:'));
      for (const item of reqs) {
        const box2 = el('div', 'local-req');
        box2.append(el('strong', 'small', item.name));
        if (item.description) box2.append(el('p', 'hint', item.description));
        if (item.type === 'textual') {
          const input = textInput('req-' + item.id, item.example || '', 500);
          input.addEventListener('input', () => { values[item.id] = input.value; });
          box2.append(input);
        } else if (item.type === 'address') {
          const address = {};
          for (const [key, label] of [['business_name', 'Business name'], ['street_address', 'Street and number'], ['locality', 'City'], ['administrative_area', 'Region (optional)'], ['postal_code', 'Postal code']]) {
            const input = textInput(key, '');
            input.addEventListener('input', () => { address[key] = input.value; values[item.id] = address; });
            box2.append(field(label, input));
          }
        } else if (item.type === 'document') {
          const file = el('input', 'input'); file.type = 'file'; file.accept = 'application/pdf,image/jpeg,image/png';
          const note = el('span', 'small', item.uploaded ? 'Uploaded: ' + (item.filename || 'file') : 'PDF, JPG or PNG, up to 700 KB');
          file.addEventListener('change', async () => {
            const f = file.files?.[0]; if (!f) return;
            if (f.size > 700 * 1024) { note.textContent = 'The file must be smaller than 700 KB'; return; }
            note.textContent = 'Uploading…';
            try {
              await opts.api(base + '/document', json({ requirement_id: item.id, filename: f.name, mime: f.type, content_base64: await toBase64(f) }));
              note.textContent = 'Uploaded: ' + f.name;
            } catch (e) { note.textContent = e.message; }
          });
          box2.append(file, note);
        }
        card.append(box2);
      }
      const agree = el('label', 'check');
      const tick = el('input'); tick.type = 'checkbox';
      agree.append(tick, document.createTextNode(' I agree to pay ' + money(data.monthly) + ' per month' + (data.upfront?.minor ? ' and ' + money(data.upfront) + ' one-time' : '') + ' for this local number.'));
      const confirm = el('button', 'btn btn-primary btn-sm', 'Confirm price');
      confirm.type = 'button'; confirm.disabled = true;
      tick.addEventListener('change', () => { confirm.disabled = !tick.checked; });
      confirm.addEventListener('click', async () => {
        if (!tick.checked) return;
        confirm.disabled = true; status.textContent = 'Sending…';
        try {
          const r = await opts.api(base + '/confirm', json({ confirm_price: true, monthly_minor: data.monthly.minor, currency: data.monthly.currency, values }));
          route({ ...r.local_number, number: r.local_number?.number });
        } catch (e) {
          confirm.disabled = false; status.textContent = e.message;
          if (e.status === 409 && /expired|changed/i.test(e.message)) showStart({ message: e.message, advice: data.advice });
        }
      });
      card.append(agree, confirm, status, ownButton());
    }

    function route(data) {
      if (!data) return showStart(null);
      if (data.status === 'unavailable') return showUnavailable(data);
      if (data.status === 'confirmed' || data.status === 'ordered') return showConfirmed(data);
      if (data.status === 'quoted' && data.quote_expires_at && Date.parse(data.quote_expires_at) > Date.now()) return showQuote(data);
      return showStart(data);
    }

    try { const r = await opts.api(base); route(r.local_number); }
    catch { showStart(null); }
  }

  window.mkLocalNumber = { render };
})();
