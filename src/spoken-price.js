// Prices for the AI to say out loud. The database keeps prices ×100 (price_minor: 42000 = Rs 420).
// When the AI saw price_minor it sometimes said "42,000" and later "420". The AI now gets the
// real amount only (price: 420, price_text: "PKR 420"), never the ×100 number.
const major = minor => Math.round(Number(minor) || 0) / 100;

export function priceText(minor, currency = 'PKR') {
  const amount = major(minor);
  const text = Number.isInteger(amount) ? amount.toLocaleString('en-US') : amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return String(currency || '').toUpperCase().slice(0, 3) + ' ' + text;
}

/** Menu items for the AI: price_minor replaced by price (real amount) and price_text. */
export function spokenMenu(items, currency) {
  return (items || []).map(({ price_minor, ...rest }) => ({ ...rest, price: major(price_minor), price_text: priceText(price_minor, currency) }));
}

export const PRICE_NOTE = 'Prices are the real amounts in the restaurant currency. Say each price exactly as price_text (for example "PKR 420" is four hundred and twenty rupees). Never multiply or divide prices.';
