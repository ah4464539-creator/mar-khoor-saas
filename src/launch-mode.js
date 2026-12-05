// Free testing mode (owner's request, Dec 2026). Nobody uses the platform yet, so until pricing is
// switched on every plan and tool is free, nothing is charged and no Stripe payment is opened.
// The website stays published. After testing succeeds: set the prices and PAYMENTS_ENABLED=1.
//   PAYMENTS_ENABLED=1              charge for plans and tools again (unset = free testing)
//   NUMBER_SALES_COUNTRIES=GR       new AI numbers only in these countries (comma list; unset = all)
//   AI_CALLING_PAUSED_COUNTRIES=PK  AI Calling shows "coming soon" in these countries (comma list;
//                                   unset = PK, "none" = no country paused)
//   AI_CALLING_TEST_RESTAURANT_IDS=12  businesses that may get a confirmed local AI number without a
//                                   plan that includes one (the owner still confirms the price,
//                                   because a number costs the platform real money)
// Existing paid Stripe subscriptions are not touched; their webhooks keep working.

export const freeTesting = (env = process.env) => env.PAYMENTS_ENABLED !== '1';
export const FREE_TESTING_LABEL = 'Free while testing';
export const FREE_TESTING_MESSAGE = 'Mar-Khoor is in free testing: every plan and tool is free and no payment is taken.';

// AI Calling is on hold in Pakistan for now (owner, Dec 2026): a local number or a SIM gateway costs too
// much there. Website, WhatsApp AI and bookings keep working. Other countries can use AI Calling.
export const DEFAULT_AI_CALLING_PAUSED = 'PK';
export const AI_CALLING_PAUSED_MESSAGE = 'AI Calling is coming soon in your country. Your website, WhatsApp AI and bookings work now.';
export function aiCallingPausedCountries(env = process.env) {
  const raw = env.AI_CALLING_PAUSED_COUNTRIES === undefined || env.AI_CALLING_PAUSED_COUNTRIES === '' ? DEFAULT_AI_CALLING_PAUSED : env.AI_CALLING_PAUSED_COUNTRIES;
  if (String(raw).trim().toLowerCase() === 'none') return new Set();
  return new Set(String(raw).split(',').map(code => code.trim().toUpperCase()).filter(code => /^[A-Z]{2}$/.test(code)));
}
export const aiCallingPausedIn = (country, env = process.env) => aiCallingPausedCountries(env).has(String(country || '').toUpperCase());

/** null = every country; otherwise the set of two-letter codes where new numbers may be sold. */
export function numberSalesCountries(env = process.env) {
  const list = String(env.NUMBER_SALES_COUNTRIES || '').split(',').map(code => code.trim().toUpperCase()).filter(code => /^[A-Z]{2}$/.test(code));
  return list.length ? new Set(list) : null;
}
export function numberSalesAllowedIn(country, env = process.env) {
  if (aiCallingPausedIn(country, env)) return false;
  const allowed = numberSalesCountries(env);
  return !allowed || allowed.has(String(country || '').toUpperCase());
}

export function testRestaurantIds(env = process.env) {
  return new Set(String(env.AI_CALLING_TEST_RESTAURANT_IDS || '').split(',').map(id => Number(id.trim())).filter(id => Number.isSafeInteger(id) && id > 0));
}
export const isTestRestaurant = (restaurantId, env = process.env) => testRestaurantIds(env).has(Number(restaurantId));
