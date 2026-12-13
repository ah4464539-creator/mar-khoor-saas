/*! "Connect WhatsApp" for restaurant owners: Meta Embedded Signup in a popup, then the server
 *  finishes the setup (token, webhooks, number registration, linking to this restaurant). */
(() => {
  let ctx = null, config = null, sdk = null, session = null;
  const $$ = sel => [...document.querySelectorAll(sel)];
  const text = (el, value) => { if (el) el.textContent = value; };
  const FREE_NOTE = 'Every month the first 1,000 WhatsApp replies are free (Meta). For more, add a card in WhatsApp Manager.';
  // A second line under the status, so the free-replies note stays visible.
  function note(box) {
    let el = box.querySelector('.wa-connect-note');
    if (!el) { el = document.createElement('p'); el.className = 'wa-connect-note hint'; box.append(el); }
    const link = document.createElement('a');
    link.href = 'https://business.facebook.com/wa/manage/home/'; link.target = '_blank'; link.rel = 'noopener'; link.textContent = 'Open WhatsApp Manager';
    el.replaceChildren(document.createTextNode(FREE_NOTE + ' '), link);
  }

  function loadSdk(appId, version) {
    if (sdk) return sdk;
    sdk = new Promise((resolve, reject) => {
      window.fbAsyncInit = () => { window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version }); resolve(window.FB); };
      const s = document.createElement('script');
      s.src = 'https://connect.facebook.net/en_US/sdk.js'; s.async = true; s.defer = true; s.crossOrigin = 'anonymous';
      s.onerror = () => { sdk = null; reject(Error('Could not load Facebook. Check your connection or ad blocker.')); };
      document.head.append(s);
    });
    return sdk;
  }

  // Meta posts the WABA and phone number IDs to this window when the popup finishes.
  window.addEventListener('message', event => {
    if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return;
    let data; try { data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch { return; }
    if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
    if (/^FINISH/.test(data.event)) session = { waba_id: data.data?.waba_id, phone_number_id: data.data?.phone_number_id };
    else if (data.event === 'CANCEL') session = { cancelled: true };
    else if (data.event === 'ERROR') session = { error: data.data?.error_message || 'Meta reported an error' };
  });

  // "Number + code" activation: no Facebook login. Built once per box.
  function otpForm(box) {
    let form = box.querySelector('.wa-otp');
    if (form) return form;
    form = document.createElement('div'); form.className = 'wa-otp';
    const make = (tag, attrs = {}, kids = []) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'text') n.textContent = v; else if (k === 'hidden') n.hidden = v; else n.setAttribute(k, v); } n.append(...kids); return n; };
    const field = (label, input) => make('div', { class: 'field' }, [make('label', {}, [label, input])]);
    const strongNot = make('strong', { text: 'not' });
    form.append(
      make('p', { class: 'wa-otp-title' }, [make('strong', { text: 'Activate WhatsApp with your number' })]),
      field('WhatsApp number for your business', make('input', { class: 'input', 'data-phone': '', name: 'wa-otp-phone', type: 'tel', inputmode: 'tel', autocomplete: 'tel', maxlength: '32', placeholder: '+92 300 1234567' })),
      field('Name customers will see', make('input', { class: 'input', name: 'wa-otp-name', maxlength: '120', placeholder: 'e.g. Urban Cafe' })),
      make('div', { class: 'wa-otp-row' }, [
        make('select', { class: 'input', name: 'wa-otp-method', 'aria-label': 'How to receive the code' }, [make('option', { value: 'SMS', text: 'Code by SMS' }), make('option', { value: 'VOICE', text: 'Code by phone call' })]),
        make('button', { type: 'button', class: 'btn btn-primary', 'data-otp-send': '', text: 'Send code' }),
      ]),
      make('div', { class: 'wa-otp-row', 'data-otp-code': '', hidden: true }, [
        make('input', { class: 'input', name: 'wa-otp-code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', placeholder: '6-digit code', 'aria-label': '6-digit code' }),
        make('button', { type: 'button', class: 'btn btn-primary', 'data-otp-verify': '', text: 'Activate' }),
      ]),
      make('p', { class: 'hint' }, ['This number must ', strongNot, ' be active in the WhatsApp or WhatsApp Business app (delete WhatsApp from it first, or use a new SIM). It must be able to receive an SMS or a call.']),
      make('p', { class: 'wa-otp-status', role: 'status' }),
    );
    box.append(form);
    window.mkPhone?.scan?.();
    const status = form.querySelector('.wa-otp-status'), phone = form.querySelector('[name="wa-otp-phone"]'), name = form.querySelector('[name="wa-otp-name"]');
    const setupWa = document.querySelector('#setup-wa');
    const prefill = () => {
      if (!phone.value && setupWa?.value) { phone.value = setupWa.value; window.mkPhone?.sync?.(); }
      if (!name.value) name.value = (document.querySelector('#owner-restaurant-label')?.textContent || '').trim().replace(/^Restaurant$/, '');
    };
    prefill(); setupWa?.addEventListener('change', prefill);
    form.querySelector('[data-otp-send]').addEventListener('click', async e => {
      const button = e.currentTarget; button.disabled = true; text(status, 'Asking Meta to send your code…');
      try {
        const r = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/whatsapp/number/start', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: phone.value, display_name: name.value, method: form.querySelector('[name="wa-otp-method"]').value }) });
        form.querySelector('[data-otp-code]').hidden = false;
        form.querySelector('[name="wa-otp-code"]').focus();
        text(status, (r.method === 'VOICE' ? 'You will get a call on ' : 'Code sent by SMS to ') + r.phone + '. Type the 6-digit code above.');
        button.textContent = 'Send a new code';
      } catch (error) { text(status, error.message); }
      finally { button.disabled = false; }
    });
    form.querySelector('[data-otp-verify]').addEventListener('click', async e => {
      const button = e.currentTarget; button.disabled = true; text(status, 'Activating…');
      try {
        const r = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/whatsapp/number/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: form.querySelector('[name="wa-otp-code"]').value }) });
        text(status, '✅ WhatsApp is active on ' + r.phone + '. AI replies are on. Meta reviews the name “' + r.display_name + '” (usually within a day); messages work meanwhile.');
        await refresh(false);
      } catch (error) { text(status, error.message); }
      finally { button.disabled = false; }
    });
    return form;
  }

  // Kapso: the business connects its own number on Kapso's hosted page (it can keep the WhatsApp Business app).
  const KAPSO_ERRORS = {
    facebook_auth_failed: 'Facebook login was cancelled. You can try again any time.',
    phone_verification_failed: 'The number could not be verified. Check the code from WhatsApp/SMS and try again.',
    waba_limit_reached: 'Your Facebook business has too many WhatsApp accounts. Remove one in WhatsApp Manager, then try again.',
    token_exchange_failed: 'Facebook did not finish the connection. Please try again.',
    link_expired: 'That setup link expired. Click the button again for a new one.',
    already_used: 'That setup link was already used. Click the button again for a new one.',
  };
  const RETURN_KEYS = ['wa', 'setup_link_id', 'status', 'phone_number_id', 'business_account_id', 'provisioned_phone_number_id', 'display_phone_number', 'error_code'];
  function renderKapso(box, button, status) {
    const linked = config.kapso.numbers?.[0];
    box.hidden = false; button.hidden = false; button.disabled = false;
    button.textContent = linked ? 'Connect another WhatsApp number' : 'Connect your WhatsApp number';
    note(box);
    if (linked) text(status, '✅ Connected: ' + (linked.display_phone_number || 'WhatsApp number') + (linked.verified_name ? ' · ' + linked.verified_name : '') + '. AI replies are on.');
    else text(status, 'Takes about 3 minutes. Use your existing business number: you can keep using the WhatsApp Business app on it. You log in with Facebook, confirm the number, and Mar-Khoor turns on the AI.');
    const form = box.querySelector('.wa-otp'); if (form) form.hidden = true;
    renderLinkedList(box);
  }
  // One row per connected number with Disconnect; "Change number" = disconnect, then connect the new one.
  function renderLinkedList(box) {
    let list = box.querySelector('.wa-linked-list');
    const numbers = config.kapso.numbers || [];
    if (!numbers.length) { if (list) list.remove(); return; }
    if (!list) { list = document.createElement('div'); list.className = 'wa-linked-list'; list.style.cssText = 'display:grid;gap:6px'; box.querySelector('.wa-connect-status')?.after(list); }
    list.replaceChildren(...numbers.map(n => {
      const row = document.createElement('div'); row.className = 'wa-linked-row'; row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center';
      const label = document.createElement('span'); label.textContent = (n.display_phone_number || 'WhatsApp number') + (n.verified_name ? ' · ' + n.verified_name : '');
      const change = document.createElement('button'); change.type = 'button'; change.className = 'btn btn-ghost btn-sm'; change.textContent = 'Change number';
      const off = document.createElement('button'); off.type = 'button'; off.className = 'btn btn-ghost btn-sm'; off.textContent = 'Disconnect';
      change.addEventListener('click', () => kapsoUnlink(box, n, true));
      off.addEventListener('click', () => kapsoUnlink(box, n, false));
      row.append(label, change, off);
      return row;
    }));
  }
  async function kapsoUnlink(box, number, thenConnect) {
    const status = box.querySelector('.wa-connect-status');
    const shown = number.display_phone_number || 'this number';
    const question = thenConnect
      ? 'Change number: ' + shown + ' will be disconnected and the AI will stop replying on it. Then you connect your new number. Continue?'
      : 'Disconnect ' + shown + '? The AI will stop replying on it. Your WhatsApp number and chats are not deleted, and you can connect it again any time.';
    if (!window.confirm(question)) return;
    for (const b of box.querySelectorAll('button')) b.disabled = true;
    text(status, 'Disconnecting ' + shown + '…');
    try {
      await ctx.api('/api/restaurants/' + ctx.restaurantId + '/whatsapp/kapso/unlink', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone_number_id: number.phone_number_id }) });
      await refresh(false);
      text(status, shown + ' is disconnected. The AI no longer replies on it.');
      if (thenConnect) await kapsoConnect(box);
    } catch (error) {
      text(status, error.message || 'Could not disconnect the number. Please try again.');
      for (const b of box.querySelectorAll('button')) b.disabled = false;
    }
  }
  async function kapsoConnect(box) {
    const status = box.querySelector('.wa-connect-status'), button = box.querySelector('button');
    button.disabled = true; text(status, 'Opening WhatsApp setup…');
    try {
      const r = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/whatsapp/kapso/link', { method: 'POST' });
      if (!/^https:\/\//.test(r?.url || '')) throw Error('Could not start WhatsApp setup. Please try again.');
      window.location.assign(r.url);
    } catch (error) { text(status, error.message || 'Could not start WhatsApp setup. Please try again.'); button.disabled = false; }
  }
  // Back from Kapso: ?wa=connected&setup_link_id=…&phone_number_id=… or ?wa=failed&error_code=…
  async function kapsoReturn() {
    const q = new URLSearchParams(window.location.search);
    const outcome = q.get('wa');
    if (outcome !== 'connected' && outcome !== 'failed') return null;
    const kept = new URLSearchParams([...q].filter(([k]) => !RETURN_KEYS.includes(k))).toString();
    window.history.replaceState(null, '', window.location.pathname + (kept ? '?' + kept : '') + window.location.hash);
    if (outcome === 'failed') return KAPSO_ERRORS[q.get('error_code')] || 'WhatsApp was not connected. You can try again any time.';
    try {
      const r = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/whatsapp/kapso/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setup_link_id: q.get('setup_link_id'), phone_number_id: q.get('phone_number_id') }) });
      return '✅ Connected: ' + (r.display_phone_number || 'your WhatsApp number') + '. AI replies are on. Send it a message to try it.';
    } catch (error) { return error.message || 'Your number is connecting. Refresh this page in a minute.'; }
  }

  function render() {
    for (const box of $$('[data-wa-connect]')) {
      const button = box.querySelector('button'), status = box.querySelector('.wa-connect-status');
      if (!config) { button.disabled = true; text(status, 'Loading…'); continue; }
      if (config.kapso?.enabled) { renderKapso(box, button, status); continue; }
      const linked = config.numbers?.[0];
      const codeOn = Boolean(config.number_code?.available), codeDone = config.number_code?.status?.status === 'registered';
      box.hidden = !config.enabled && !linked && !codeOn;
      button.hidden = !config.enabled;
      button.disabled = !config.enabled;
      button.textContent = linked ? 'Connect another WhatsApp number' : 'Connect WhatsApp with Facebook';
      note(box);
      if (codeDone) text(status, '✅ Connected: ' + config.number_code.status.phone + ' · ' + config.number_code.status.display_name + '. AI replies are on.');
      else if (linked) text(status, '✅ Connected: ' + (linked.display_phone_number || 'WhatsApp number') + (linked.verified_name ? ' · ' + linked.verified_name : ''));
      else text(status, config.enabled ? 'Takes about 2 minutes. You log in with Facebook, pick or add your WhatsApp Business number, and we set up everything else.' : '');
      const form = codeOn ? otpForm(box) : box.querySelector('.wa-otp');
      if (form) form.hidden = !codeOn || codeDone || Boolean(linked);
    }
  }

  async function connect(box) {
    const status = box.querySelector('.wa-connect-status'), button = box.querySelector('button');
    button.disabled = true; session = null; text(status, 'Opening Facebook…');
    try {
      const FB = await loadSdk(config.app_id, config.graph_version);
      const code = await new Promise(resolve => FB.login(r => resolve(r?.authResponse?.code || null), {
        config_id: config.config_id, response_type: 'code', override_default_response_type: true, extras: { setup: {} },
      }));
      // The message event can arrive just after the login callback.
      for (let i = 0; i < 20 && !session && code; i++) await new Promise(r => setTimeout(r, 150));
      if (!code || session?.cancelled) { text(status, 'WhatsApp was not connected. You can try again any time.'); return; }
      if (session?.error) { text(status, 'Meta: ' + session.error); return; }
      if (!session?.waba_id || !session?.phone_number_id) { text(status, 'Facebook finished without a WhatsApp number. Please try again and choose a number.'); return; }
      text(status, 'Finishing setup…');
      const result = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/whatsapp/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, ...session }) });
      text(status, '✅ Connected: ' + (result.display_phone_number || 'your WhatsApp number') + (result.registered ? '. AI replies are on.' : '. Almost done: Meta still needs to finish registering this number.'));
      await refresh(false);
    } catch (error) {
      text(status, error.message || 'Connection failed. Please try again.');
    } finally { button.disabled = !(config?.enabled || config?.kapso?.enabled); }
  }

  async function refresh(draw = true) {
    try { config = await ctx.api('/api/restaurants/' + ctx.restaurantId + '/whatsapp/signup'); } catch { config = { enabled: false, numbers: [] }; }
    if (draw) render();
    else { const keep = $$('[data-wa-connect] .wa-connect-status').map(s => s.textContent); render(); $$('[data-wa-connect] .wa-connect-status').forEach((s, i) => { s.textContent = keep[i]; }); }
  }

  window.mkWhatsAppConnect = {
    init(context) {
      ctx = context;
      for (const box of $$('[data-wa-connect]')) {
        if (box.dataset.ready) continue; box.dataset.ready = '1';
        box.querySelector('button').addEventListener('click', () => (config?.kapso?.enabled ? kapsoConnect(box) : connect(box)));
      }
      return (async () => {
        const message = await kapsoReturn();
        await refresh();
        if (message) {
          $$('[data-wa-connect] .wa-connect-status').forEach(s => { s.textContent = message; });
          $$('[data-wa-connect]').find(b => !b.hidden && b.offsetParent)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      })();
    },
  };
})();
