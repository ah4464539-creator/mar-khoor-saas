// Sending for numbers connected through Kapso.
//
// Every WhatsApp sender in Mar-Khoor calls the Meta Graph API with a token from tokenForNumber().
// For a Kapso-connected number that token is a marker, "kapso:<phone_number_id>", not a real Meta
// token. kapsoAwareFetch() turns such a request into the same call on Kapso's Meta proxy
// (https://api.kapso.ai/meta/whatsapp/<version>/...) with the Kapso API key, so the senders
// themselves do not change. Requests without the marker pass through untouched.
//
// Installed once on globalThis.fetch by installKapsoFetch() (imported by whatsapp-signup-core.js,
// which every sender already imports). The Kapso key is only ever sent to the Kapso API host.

const MARKER = /^Bearer kapso:([0-9]{5,64})$/;
const GRAPH_HOST = 'graph.facebook.com';

export const kapsoMarker = phoneNumberId => 'kapso:' + phoneNumberId;

function headerObject(headers) {
  const out = new Headers(headers || undefined);
  return out;
}

/** Wraps a fetch implementation. Exported for tests. */
export function kapsoAwareFetch(baseFetch, env = process.env) {
  return async function fetchWithKapso(input, init = {}) {
    if (typeof input !== 'string' && !(input instanceof URL)) return baseFetch(input, init);
    const headers = headerObject(init.headers);
    const match = MARKER.exec(headers.get('authorization') || '');
    if (!match) return baseFetch(input, init);
    const phoneNumberId = match[1];
    const url = new URL(String(input));
    const apiBase = new URL(String(env.KAPSO_API_BASE_URL || 'https://api.kapso.ai').replace(/\/+$/, ''));
    if (apiBase.protocol !== 'https:') throw Error('KAPSO_API_BASE_URL must be https');
    headers.delete('authorization');

    if (url.hostname === GRAPH_HOST) {
      if (!env.KAPSO_API_KEY) throw Error('KAPSO_API_KEY is not set; cannot send for a Kapso-connected number');
      // /v23.0/<rest> on Meta -> /meta/whatsapp/<version>/<rest> on Kapso.
      const rest = url.pathname.replace(/^\/v[0-9]{1,2}\.[0-9]{1,2}\//, '');
      const version = /^v\d{1,2}\.\d{1,2}$/.test(env.KAPSO_GRAPH_VERSION || '') ? env.KAPSO_GRAPH_VERSION : 'v24.0';
      const target = new URL(apiBase.origin + '/meta/whatsapp/' + version + '/' + rest + url.search);
      // Media lookups (GET /<media_id>) need to say which number the media belongs to.
      if (/^[0-9]{5,64}$/.test(rest) && !target.searchParams.has('phone_number_id')) target.searchParams.set('phone_number_id', phoneNumberId);
      headers.set('X-API-Key', env.KAPSO_API_KEY);
      return baseFetch(target.toString(), { ...init, headers, redirect: 'error' });
    }
    // A media download URL handed back by the proxy: send the key only to the Kapso API host.
    if (url.origin === apiBase.origin) {
      if (!env.KAPSO_API_KEY) throw Error('KAPSO_API_KEY is not set');
      headers.set('X-API-Key', env.KAPSO_API_KEY);
    }
    return baseFetch(url.toString(), { ...init, headers });
  };
}

/** Media download URLs we accept from Meta, or from Kapso's API host for Kapso-connected numbers. */
export function isWhatsAppMediaUrl(url, env = process.env) {
  if (typeof url !== 'string') return false;
  if (/^https:\/\/[a-z0-9.-]+\.(fbsbx|facebook|whatsapp)\.(com|net)\//i.test(url)) return true;
  try {
    const apiOrigin = new URL(String(env.KAPSO_API_BASE_URL || 'https://api.kapso.ai').replace(/\/+$/, '')).origin;
    return apiOrigin.startsWith('https://') && new URL(url).origin === apiOrigin;
  } catch { return false; }
}

let installed = false;
export function installKapsoFetch(target = globalThis) {
  if (installed || typeof target.fetch !== 'function') return;
  target.fetch = kapsoAwareFetch(target.fetch.bind(target));
  installed = true;
}
installKapsoFetch();
