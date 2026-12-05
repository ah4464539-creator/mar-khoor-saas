// Domains bought for businesses through the platform's Hostinger account are resold with a margin:
// the business pays the Hostinger price plus a percentage and a fixed service fee (registration,
// DNS, SSL and connecting it to their website are included).
//   DOMAIN_MARKUP_PERCENT=40        percent added on top of the Hostinger price (default 40)
//   DOMAIN_SERVICE_FEE_CENTS=500    fixed fee per year in the price currency's cents (default 500)
const int = (value, fallback, max) => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 && n <= max ? n : fallback;
};

export function domainMargin(env = process.env) {
  return { percent: int(env.DOMAIN_MARKUP_PERCENT, 40, 500), feeCents: int(env.DOMAIN_SERVICE_FEE_CENTS, 500, 100000) };
}

/** Customer price for a Hostinger price (cents), rounded up to end in 99 cents. */
export function resalePrice(costCents, env = process.env) {
  const cost = Number(costCents);
  if (!Number.isFinite(cost) || cost <= 0) return 0;
  const { percent, feeCents } = domainMargin(env);
  const raw = Math.ceil(cost * (100 + percent) / 100) + feeCents;
  return Math.ceil((raw + 1) / 100) * 100 - 1;
}
