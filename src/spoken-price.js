// Prices for the AI to say out loud. The database keeps prices ×100 (price_minor: 42000 = Rs 420).
// When the AI saw price_minor it sometimes said "42,000" and later "420". The AI now gets the
// real amount only, with the currency's spoken name instead of a code: "420 rupees", not "PKR 420".

// Spoken name of each currency: [one, many]. Unknown codes fall back to the code itself.
export const CURRENCY_WORDS = Object.freeze({
  PKR: ['rupee', 'rupees'], INR: ['rupee', 'rupees'], LKR: ['rupee', 'rupees'], NPR: ['rupee', 'rupees'],
  USD: ['dollar', 'dollars'], CAD: ['Canadian dollar', 'Canadian dollars'], AUD: ['Australian dollar', 'Australian dollars'],
  NZD: ['New Zealand dollar', 'New Zealand dollars'], SGD: ['Singapore dollar', 'Singapore dollars'], HKD: ['Hong Kong dollar', 'Hong Kong dollars'],
  EUR: ['euro', 'euros'], GBP: ['pound', 'pounds'], CHF: ['Swiss franc', 'Swiss francs'],
  AED: ['dirham', 'dirhams'], MAD: ['dirham', 'dirhams'], SAR: ['riyal', 'riyals'], QAR: ['riyal', 'riyals'], OMR: ['rial', 'rials'],
  KWD: ['dinar', 'dinars'], BHD: ['dinar', 'dinars'], JOD: ['dinar', 'dinars'], EGP: ['Egyptian pound', 'Egyptian pounds'],
  TRY: ['lira', 'lira'], BDT: ['taka', 'taka'], MYR: ['ringgit', 'ringgit'], IDR: ['rupiah', 'rupiah'], PHP: ['peso', 'pesos'],
  MXN: ['peso', 'pesos'], ZAR: ['rand', 'rand'], NGN: ['naira', 'naira'], KES: ['shilling', 'shillings'], CNY: ['yuan', 'yuan'],
  JPY: ['yen', 'yen'], KRW: ['won', 'won'], THB: ['baht', 'baht'], BRL: ['real', 'reais'], SEK: ['krona', 'kronor'], NOK: ['krone', 'kroner'], DKK: ['krone', 'kroner'], PLN: ['zloty', 'zloty'],
});

const major = minor => Math.round(Number(minor) || 0) / 100;

export function currencyWord(currency, amount) {
  const code = String(currency || '').toUpperCase().slice(0, 3);
  const words = CURRENCY_WORDS[code];
  return words ? words[amount === 1 ? 0 : 1] : code;
}

/** "420 rupees", "1 rupee", "19.99 euros". */
export function priceText(minor, currency = 'PKR') {
  const amount = major(minor);
  const number = Number.isInteger(amount) ? amount.toLocaleString('en-US') : amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return number + ' ' + currencyWord(currency, amount);
}

/** Menu items for the AI: price_minor replaced by price (real amount) and price_text. */
export function spokenMenu(items, currency) {
  return (items || []).map(({ price_minor, ...rest }) => ({ ...rest, price: major(price_minor), price_text: priceText(price_minor, currency) }));
}

export const PRICE_NOTE = 'Prices are the real amounts. Say each price as the number followed by the currency name in the language of the customer, as in price_text ("420 rupees"; in Urdu or Hindi "420 rupay", in Arabic "420 rupiya"), never a code like PKR, INR or USD. Never multiply or divide prices.';
