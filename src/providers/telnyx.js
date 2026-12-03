// Telnyx REST v2 client (search and order numbers). Built from Telnyx's published API reference;
// NOT yet exercised against the live Telnyx API. Spends real money when ordering.
export const E164 = /^\+[1-9][0-9]{6,14}$/;
const BASE = 'https://api.telnyx.com/v2';

async function call(fetcher, apiKey, path, options = {}) {
  const response = await fetcher(BASE + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  let data = null;
  try { data = await response.json(); } catch { /* non-JSON error body */ }
  if (!response.ok) {
    const detail = String(data?.errors?.[0]?.detail ?? data?.errors?.[0]?.title ?? 'Telnyx request failed').slice(0, 200);
    throw Object.assign(Error(detail), { providerStatus: response.status });
  }
  return data;
}

// North American Numbering Plan countries share +1. A +1 number is never "local" anywhere else,
// so a +1 result for another country is dropped (never a silent US fallback).
const NANP = new Set(['US', 'CA', 'PR', 'VI', 'GU', 'AS', 'MP', 'AG', 'AI', 'BB', 'BM', 'BS', 'DM', 'DO', 'GD', 'JM', 'KN', 'KY', 'LC', 'MS', 'SX', 'TC', 'TT', 'VC', 'VG']);
export const NUMBER_TYPES = Object.freeze(['local', 'national', 'mobile', 'toll_free', 'shared_cost']);

/** True when Telnyx's own region data (when present) and the dialling prefix fit the country. */
export function numberMatchesCountry(item, country) {
  if (typeof item?.phone_number !== 'string') return false;
  if (item.phone_number.startsWith('+1') !== NANP.has(country)) return false;
  const regions = Array.isArray(item.region_information) ? item.region_information : [];
  const stated = regions.find(region => region?.region_type === 'country_code')?.region_name;
  return !stated || String(stated).toUpperCase() === country;
}

export async function searchNumbers({ apiKey, country, type = 'local', limit = 5, fetcher = fetch }) {
  if (!/^[A-Z]{2}$/.test(country)) throw Error('Invalid country');
  if (!NUMBER_TYPES.includes(type)) throw Error('Invalid number type');
  const query = new URLSearchParams({ 'filter[country_code]': country, 'filter[phone_number_type]': type, 'filter[limit]': String(Math.min(Math.max(limit, 1), 10)), 'filter[best_effort]': 'false' });
  query.append('filter[features][]', 'voice');
  const data = await call(fetcher, apiKey, '/available_phone_numbers?' + query);
  return (data?.data ?? [])
    .filter(item => typeof item?.phone_number === 'string' && E164.test(item.phone_number) && !item.best_effort)
    .filter(item => numberMatchesCountry(item, country))
    .filter(item => !Array.isArray(item.features) || item.features.some(f => f?.name === 'voice'))
    .map(item => ({
      phone_number: item.phone_number,
      phone_number_type: type,
      country_code: country,
      monthly_cost: item.cost_information?.monthly_cost ?? null,
      upfront_cost: item.cost_information?.upfront_cost ?? null,
      currency: item.cost_information?.currency ?? null,
    }));
}

// ---- Regulatory requirements (documents, VAT, address, LOI) before ordering in many countries ----
const ID = /^[A-Za-z0-9-]{1,64}$/;
const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** GET /requirements for ordering one number type in one country. Returns [] when nothing is needed. */
export async function listRequirements({ apiKey, country, type = 'local', fetcher = fetch }) {
  if (!/^[A-Z]{2}$/.test(country)) throw Error('Invalid country');
  if (!NUMBER_TYPES.includes(type)) throw Error('Invalid number type');
  const query = new URLSearchParams({ 'filter[country_code]': country, 'filter[phone_number_type]': type, 'filter[action]': 'ordering' });
  const data = await call(fetcher, apiKey, '/requirements?' + query);
  const out = [];
  for (const record of Array.isArray(data?.data) ? data.data : []) {
    for (const item of Array.isArray(record?.requirements_types) ? record.requirements_types : []) {
      if (!ID.test(item?.id ?? '') || out.some(seen => seen.id === item.id)) continue;
      const kind = ['textual', 'address', 'document', 'action'].includes(item.type) ? item.type : 'textual';
      out.push({ id: item.id, name: text(item.name, 120) || 'Requirement', type: kind, description: text(item.description, 500), example: text(item.example, 200) });
    }
  }
  return out;
}

/** POST /addresses. Returns the address id used as the field value of an address requirement. */
export async function createAddress({ apiKey, country, address, customerReference, fetcher = fetch }) {
  const body = {
    business_name: text(address.business_name, 120), first_name: text(address.first_name, 60), last_name: text(address.last_name, 60),
    street_address: text(address.street_address, 200), extended_address: text(address.extended_address, 200) || undefined,
    locality: text(address.locality, 100), administrative_area: text(address.administrative_area, 100) || undefined,
    postal_code: text(address.postal_code, 20), country_code: country, customer_reference: customerReference,
  };
  const data = await call(fetcher, apiKey, '/addresses', { method: 'POST', body: JSON.stringify(body) });
  const id = String(data?.data?.id ?? '');
  if (!ID.test(id)) throw Error('Telnyx returned no address id');
  return id;
}

/** POST /documents with the file as base64. Returns the document id. */
export async function uploadDocument({ apiKey, filename, contentBase64, customerReference, fetcher = fetch }) {
  const data = await call(fetcher, apiKey, '/documents', { method: 'POST', body: JSON.stringify({ file: contentBase64, filename: text(filename, 120), customer_reference: customerReference }) });
  const id = String(data?.data?.id ?? '');
  if (!ID.test(id)) throw Error('Telnyx returned no document id');
  return id;
}

/** POST /requirement_groups. values: [{ requirement_id, field_value }]. */
export async function createRequirementGroup({ apiKey, country, type = 'local', values, customerReference, fetcher = fetch }) {
  const body = { country_code: country, phone_number_type: type, action: 'ordering', customer_reference: customerReference, regulatory_requirements: values };
  const data = await call(fetcher, apiKey, '/requirement_groups', { method: 'POST', body: JSON.stringify(body) });
  const id = String(data?.data?.id ?? '');
  if (!ID.test(id)) throw Error('Telnyx returned no requirement group id');
  return { id, status: requirementStatus(data.data.status) };
}

export async function getRequirementGroup({ apiKey, id, fetcher = fetch }) {
  if (!ID.test(id)) throw Error('Invalid requirement group id');
  const data = await call(fetcher, apiKey, '/requirement_groups/' + id);
  return { id, status: requirementStatus(data?.data?.status) };
}

/** Telnyx review states -> what the owner sees: pending_review, active, action_required or declined. */
export function requirementStatus(value) {
  const status = String(value ?? '').toLowerCase().replace(/_/g, '-');
  if (status === 'approved' || status === 'fulfilled') return 'active';
  if (status === 'declined' || status === 'rejected') return 'declined';
  if (status === 'action-required' || status === 'unapproved') return 'action_required';
  return 'pending_review';
}

// Only numbers returned by a recent search can be ordered. Some countries need a requirement group.
// customerReference lets you find the order in the Telnyx portal if the outcome of a call is unknown.
export async function orderNumber({ apiKey, phoneNumber, requirementGroupId, customerReference, fetcher = fetch }) {
  if (!E164.test(phoneNumber)) throw Error('Invalid phone number');
  // Telnyx reads the requirement group from each phone_numbers entry.
  const entry = { phone_number: phoneNumber };
  if (requirementGroupId) entry.requirement_group_id = requirementGroupId;
  const body = { phone_numbers: [entry] };
  if (customerReference) body.customer_reference = customerReference;
  const data = await call(fetcher, apiKey, '/number_orders', { method: 'POST', body: JSON.stringify(body) });
  const id = data?.data?.id;
  if (typeof id !== 'string' || !id) throw Error('Telnyx returned no order id');
  return { orderId: id.slice(0, 64), status: String(data.data.status ?? 'pending').slice(0, 32) };
}

export async function getOrderStatus({ apiKey, orderId, fetcher = fetch }) {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(orderId)) throw Error('Invalid order id');
  const data = await call(fetcher, apiKey, '/number_orders/' + orderId);
  return String(data?.data?.status ?? 'pending').slice(0, 32);
}
