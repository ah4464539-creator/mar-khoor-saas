# Country-wise number routing and plan orders

A restaurant registers (`POST /auth/register`), logs in, and adds services and an optional **new phone number** to a plan order (its cart). The price of the number depends on the restaurant's country.

## Status: implemented, not yet tested against a live database or a number provider
- No provider API is called yet. Every number is provisioned **by hand** by the super admin (buy the number with the provider, import it into Vapi, link it to the restaurant's assistant, then mark the order active).
- A route cannot be set to `auto` yet; the API rejects it until a provider adapter exists.
- Payment is **not** collected online. The super admin confirms payment manually and moves the order to `paid`.

## Number routes (super admin)
`GET /api/platform/number-routes`, `PUT /api/platform/number-routes/:country` (two-letter code, e.g. `AE`)

```json
{ "provider": "telnyx", "mode": "manual", "monthly_minor": 2500, "setup_minor": 500, "requirements": "Trade licence and proof of address" }
```
- `provider`: `telnyx`, `twilio`, `didww` or `manual`
- `mode`: `manual` (done by hand) or `unavailable` (not offered). Prices are **USD cents**.
- A stored route overrides the same country in `PLAN_CATALOG_JSON`. Countries with no route show "availability pending" and cannot be ordered.
- Check the provider's current price and documents before setting a route. Some countries (for example Pakistan) need identity documents and proof of address, so approval takes time.

## Plan catalog (`PLAN_CATALOG_JSON`, optional)
USD cents. Services without a price show "pricing pending" and cannot be ordered.
```json
{ "services": { "website": 1900, "webAi": 2900, "whatsapp": 2900, "voice": 4900 }, "voiceMinutes": 300, "voiceExtra": 15 }
```

## Plan orders
- Restaurant admin: `GET/POST /api/restaurants/:id/plan-orders`, `POST /api/restaurants/:id/plan-orders/:orderId/cancel` (only before payment).
- Super admin: `GET /api/platform/plan-orders`, `PUT /api/platform/plan-orders/:orderId/status` with `{ "status": "paid" }`.
- The country comes from the restaurant's record and the quote is computed on the server; nothing price-related is trusted from the request.
- One open order per restaurant. Status moves forward only: `pending_payment` -> `paid` -> `provisioning` -> `active` (or `cancelled`).
- Run `npm run migrate` to create the `number_routes` and `plan_orders` tables.

## Adding a provider later
A provider adapter should expose: search numbers, order a number, submit documents, check status, import into Vapi and link the assistant. Add providers only when a country needs a cheaper or easier option than the existing ones.

## Telnyx provisioning (human-confirmed)
**Status: built and unit-tested against mocks that follow Telnyx's and Vapi's published API reference. Not yet tried against the live Telnyx or Vapi APIs.**

Nothing is bought automatically. Flow for an order that asked for a new number:
1. Route the country to `telnyx` with mode `manual` (super admin, "Phone numbers by country").
2. The restaurant places the order, you confirm payment (status `paid`).
3. Map exactly one active Vapi assistant to the restaurant (existing Voice integrations panel).
4. In "Plan orders" press **Find numbers**. The server searches Telnyx (`GET /v2/available_phone_numbers`, local numbers with voice). Compare the provider cost shown with the price you charge.
5. Press **Buy this number** and confirm. The server claims the number in `restaurant_numbers`, orders it (`POST /v2/number_orders`), and when Telnyx reports `success` imports it into Vapi (`POST /phone-number`, provider `telnyx`) bound to the restaurant's assistant. The plan order moves to `provisioning`; move it to `active` yourself when the restaurant has tested a call.
6. If Telnyx leaves the order `pending` (many countries need identity documents or a requirement group first) the number shows `pending provider`. Finish the documents in the Telnyx portal, then press **Retry import**. A failed import shows `import failed` and can be retried; the number is already paid for at that point.

Environment variables (names only): `TELNYX_API_KEY`, `VAPI_API_KEY`, `VAPI_TELNYX_CREDENTIAL_ID` (the Telnyx credential you add once in Vapi), and optionally `TELNYX_REQUIREMENT_GROUP_<COUNTRY>` (for example `TELNYX_REQUIREMENT_GROUP_AE`) for countries that need a requirement group on the order.

Each order carries a customer reference (`mar-khoor-<order>-<uuid>`). If Telnyx gives an error answer, the row is `failed` (nothing was bought). If Telnyx does not answer at all (timeout), the purchase outcome is unknown: the row stays claimed with the reference in `last_error`, no second purchase is possible, and you must check the Telnyx portal for that reference before doing anything else. The buy request must also carry `confirm_purchase: true`, which the admin screen sends only after the confirmation dialog.

Safety: super admin only; one number per order and one order per number (database unique keys, so a double click cannot buy twice); keys never leave the server; every purchase and retry is written to the audit log. Telnyx only lets you order numbers returned by a recent search, so buy soon after searching. Verify the first purchase in a country with a cheap local number before promising prices to restaurants.


## Automatic AI Caller number for paid subscriptions
**Status: built and unit-tested against mocks of Telnyx's and Vapi's published APIs. Not yet run against the live APIs: watch the first purchase.**

When the super admin presses **Confirm payment** under **Subscriptions** for a Premium or Enterprise plan (both include a dedicated number), the server:
1. makes sure the restaurant has exactly one active Vapi assistant, copying `VAPI_TEMPLATE_ASSISTANT_ID` if it has none (the copy keeps the template's model, voice, transcriber and tools; every `[RESTAURANT_NAME]` in its text becomes the restaurant's name; Mar-Khoor identifies the restaurant from the assistant id on each tool call);
2. if the restaurant has no number yet, searches Telnyx in its country and picks the first local voice number whose cost Telnyx states in USD and is within `TELNYX_MAX_MONTHLY_USD` / `TELNYX_MAX_UPFRONT_USD` (default 15 / 15);
3. claims it (one subscription number per restaurant, enforced by a unique key), orders it from Telnyx and imports it into Vapi bound to the assistant; the restaurant's setup box then shows the number.

Countries that need documents leave the number `pending provider`; a background job checks every 15 minutes and connects it when Telnyx activates it (it never buys anything). **Set up AI number** re-runs the steps by hand. Starter does not include a number. Restaurants keep their own number by forwarding calls to the AI number.

Requirements: a Telnyx route for the country (mode `manual`) under **Phone numbers by country**; server settings `TELNYX_API_KEY`, `VAPI_API_KEY`, `VAPI_TEMPLATE_ASSISTANT_ID` (without them the panel says which are missing and nothing is bought). `VAPI_TELNYX_CREDENTIAL_ID` is optional: without it the Telnyx credential saved in Vapi (Integrations → Telnyx) is looked up; database migration `db/migrations/voice-autoprovision.sql` (after a backup).

## AI Caller "Forward my calls": local number only (owner confirms the price)
Forwarding is charged by the owner's phone company, so the AI number must be in the business's own country (domestic rate, never international).

- **Before this change:** forward mode only took a pre-stocked number from `registration_voice_inventory` for `restaurants.country_code` (stocked by hand with `scripts/stock-registration-number.js`; no code path picked another country). Automatic purchases (`src/voice-autoprovision.js`) searched Telnyx in the restaurant's country, but bought **without** the owner seeing or confirming a price.
- **Now** (`src/local-numbers.js`, owner API `/api/restaurants/:id/local-number`, panel `public/local-number.js`):
  1. `POST …/local-number/quote` searches Telnyx in `restaurants.country_code` only: `local` numbers with voice first, then `national`. Results with a `+1` prefix outside the NANP countries, or whose Telnyx region is another country, are dropped. Nothing is ever searched in another country.
  2. It reads `GET /v2/requirements` (country, number type, `ordering`) and returns the documents/fields needed (ID, VAT, address, LOI…). A requirement of type `action` makes the country "not available".
  3. The price shown is the country route's `monthly_minor`/`setup_minor` when set (never below the provider cost), else the Telnyx cost; converted to the restaurant's currency with the plan FX rates (rounded up). The quote is held 15 minutes.
  4. `POST …/local-number/document` uploads each required document (PDF/JPG/PNG, max 700 KB) to `POST /v2/documents`.
  5. `POST …/local-number/confirm` needs `confirm_price: true` and the exact `monthly_minor` + `currency` shown. Address values go to `POST /v2/addresses`, then one `POST /v2/requirement_groups` is created. Review status (`pending_review`, `active`, `action_required`, `declined`) is refreshed every 15 minutes and shown in the setup box and the dashboard card "Local AI number".
  6. The purchase still happens only in `provisionSubscriptionNumber` (paid plan / number add-on), and now **only with a confirmed request**, for the same number type and country, never above the confirmed provider cost (a higher price sends the owner back to confirm). The requirement group goes on the order's phone number entry.
- No local number → the owner sees "Local number not available - use Connect my own number (SIM gateway / PBX) instead". No US fallback.
- Pakistan: "Connect my own number" stays the default; the wizard explains the cost difference.
- No country route = Telnyx is used (a route with another provider or mode `unavailable` blocks it). Migration: `db/migrations/2026-12-03-local-numbers.sql` (the app also creates the table on first use).
