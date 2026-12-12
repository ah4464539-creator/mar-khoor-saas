# Connect WhatsApp through Kapso

Businesses connect **their own WhatsApp number** from the Mar-Khoor dashboard, and the WhatsApp AI turns on by itself. Kapso is a Meta Tech Provider, so Mar-Khoor itself does not need Tech Provider status, Meta business verification or an NTN for this. A business can keep using the WhatsApp Business app on the same number ("coexistence").

## How it works

1. **Business:** clicks **Connect your WhatsApp number**, in the setup wizard or in Settings.
2. **Mar-Khoor:** creates a Kapso customer for the business (once) and a fresh setup link, then sends the browser to Kapso's hosted page (`src/kapso.js` → `createSetupLink`).
3. **Business:** logs in with Facebook and picks or adds its number on Kapso's page.
4. **Kapso:** sends the business back to `/restaurant.html?wa=connected&setup_link_id=…&phone_number_id=…`.
5. **Mar-Khoor:** checks the result before turning anything on.
   - The dashboard posts the IDs to `/api/restaurants/:id/whatsapp/kapso/confirm`.
   - The server checks that the setup link is the one it made for this business, and asks Kapso to confirm the number belongs to that business's Kapso customer.
   - It then links the number (`linkNumber`).
6. **Kapso:** also sends the signed project webhook `whatsapp.phone_number.created` to `/integrations/webhooks/kapso/project`. This links the number even if the owner closes the browser early. Linking is safe to repeat.
7. **Linking:**
   - creates a per-number Kapso webhook (`kind: meta`) to `/integrations/webhooks/kapso/whatsapp`
   - adds the number to `whatsapp_numbers`
   - turns on `whatsapp_ai_settings`
8. **Messages:**
   - Incoming messages arrive in the raw Meta format, signed with `KAPSO_WEBHOOK_SECRET`, and go through the same handler as Meta's own webhook.
   - Replies use the existing senders. `tokenForNumber` returns a marker for Kapso numbers, and `src/kapso-fetch.js` sends those requests to Kapso's Meta proxy with the Kapso API key.

Tenant identity comes from our own `kapso_customers` table, never from redirect parameters or webhook bodies alone.

## One-time setup (owner)

1. In Kapso (app.kapso.ai), create a project. Copy the **project ID** and create a **project API key**.
2. Choose a long random secret (24+ characters) for `KAPSO_WEBHOOK_SECRET`.
3. In Kapso → Integrations → Webhooks → **Platform webhooks**, add a webhook:
   - URL: `https://mar-khoor.com/integrations/webhooks/kapso/project`
   - Event: `whatsapp.phone_number.created`
   - Secret: the same value as `KAPSO_WEBHOOK_SECRET`
4. In hPanel → Node.js → Environment variables, add these one by one, then restart the app:
   - `KAPSO_API_KEY`
   - `KAPSO_PROJECT_ID`
   - `KAPSO_WEBHOOK_SECRET`
5. Run `npm run migrate` from the hPanel terminal. The app also creates the two tables on first use.
6. Test with a real number:
   - Dashboard → **Connect your WhatsApp number** → finish Kapso's page.
   - The dashboard should say "Connected … AI replies are on".
   - Message the number: the AI should reply.
   - Send a voice note and a picture: both should be handled.

When the three variables are set, the dashboard shows the Kapso button. The old "number + code" form then hides, unless `WHATSAPP_NUMBER_CODE=1`. Numbers connected earlier through Meta keep working unchanged.

## Costs

- **Kapso:** charges per connected number, under your Kapso plan.
- **Meta conversation fees:** the default (`customer_managed`) means each business's own WhatsApp account pays them. Meta's free monthly allowance applies.

## To check on the first live connection

- **Voice notes and payment screenshots:** these download media through Kapso's proxy. The media URL check accepts Meta hosts and the Kapso API host. If Kapso returns another host, add it in `isWhatsAppMediaUrl` (`src/kapso-fetch.js`).
- **Meta webhook signature:** the Kapso `meta` webhook is assumed to sign with `X-Webhook-Signature`, like other Kapso webhooks. If messages are rejected with 401 in the logs, check Kapso's delivery log for the header it sends.
