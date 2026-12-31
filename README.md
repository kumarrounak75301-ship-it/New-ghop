# Unknown OTP Bot (Node / Mafia base)

Mafia Node bot + **all Unknown OTP features**. External OTP API **removed**.

## Features

- Multi-Firebase (add / bulk / manage) — SMS poll, no numberpanel API
- Force-join with **CHANNEL STATUS** (✅ / ❌) on join screen
- Welcome video (`welcome.mp4`)
- Access hours, referral, joining bonus, gift access
- Buy packages + UPI + custom QR upload + payee name
- Payment proof → admin approve/reject
- `/getbackup` `/addbackup` `/cancelbackup`
- Admin panel: Firebase, UPI, packages, channels, broadcast, captcha, maintenance

## Branding

**Unknown OTP**

## Env

```bash
BOT_TOKEN=...
ADMIN_IDS=123,456
BOT_USERNAME=Unknown_OTP_Bot
```

## Start

```bash
npm install
node index.js
```

Railway: `node index.js` (Procfile worker)

## Admin quick

- `/admin` or ⚙️ ADMIN
- Add Firebase URL(s)
- UPI Settings → Set UPI, Payee name, Add QR image
- Packages: `addpkg|id|label|price|hours`
- Channels: `chadd|@id|Label|https://t.me/...`
