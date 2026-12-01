# API keys — how to add them after you've built and tested locally

Nothing in this guide is needed to run the app. Without any keys the app works fully: the on-device AI answers questions, categorises,
forecasts and scores your finances, offline. Keys only switch on optional online features.

## 1. Claude (online AI Coach) — available in this build
What it does: when online, the AI Coach can phrase answers with Claude. The app only sends a numeric summary (totals by category,
budgets, goals) — never your notes or individual transactions. If the key is missing, wrong, or the service is down, the coach silently
falls back to the on-device AI.

1. Create an account at https://console.anthropic.com and add billing (the API is pay-as-you-go).
2. In the console open **API Keys → Create key**. Copy it once; it starts with `sk-ant-`.
3. Open `backend/.env` and set:
   ```
   ANTHROPIC_API_KEY=sk-ant-your-key-here
   AI_MODEL=claude-sonnet-5-5
   ```
4. Restart the backend (`npm run dev` in `backend`). Visit http://localhost:4000/health — it should now show `"ai": true`.
5. In the app open **AI Coach**. The badge reads "Claude + on-device" when you're online.
6. Never put the key in the web app or commit it to Git. It lives only in `backend/.env` (already git-ignored). On a host such as
   Render/Railway/Fly, add `ANTHROPIC_API_KEY` as an environment variable in the dashboard instead of using the file.
7. Set a monthly spend limit in the Anthropic console and rotate the key if it is ever exposed.

## 2. WhatsApp (future — not built in this zip)
When the WhatsApp feature is built it needs Meta's WhatsApp Business Cloud API:
1. https://developers.facebook.com → create an app (type **Business**) → add the **WhatsApp** product.
2. Note the **Phone number ID** and **WhatsApp Business Account ID**. Meta gives a test number and a 24-hour temporary token for development.
3. For production create a **System User** in Meta Business Settings and generate a **permanent access token** with the
   `whatsapp_business_messaging` and `whatsapp_business_management` permissions. Add and verify your own business number.
4. Configure a webhook: callback URL `https://YOUR-DOMAIN/whatsapp/webhook` (HTTPS is required) and a verify token you choose; subscribe to **messages**.
5. Messages you send to a customer outside a 24-hour customer-service window must use a **pre-approved message template**.
6. Expected variables: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`.
Until then, reminders in a finished build open WhatsApp/email with the message pre-filled — they need no keys.

## 3. Email reminders (optional, future)
Use any SMTP provider (e.g. Brevo, Resend, Mailgun, or your host's mail service). Typical variables: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.

## 4. Before you go live
- Change `JWT_SECRET` in `backend/.env` to a long random string.
- Serve the app over HTTPS (required for installing the PWA and for the service worker outside localhost).
- Set `VITE_API_URL` in `web/.env` to your deployed API address and rebuild (`npm run build`).
- Back up the SQLite file (`backend/ledger.db`) or move to a managed database before real customers use it.
