# UNKNOWN OTP BOT

Rebranded Firebase OTP dashboard bot (mafia-style inline UI + full admin).

## Features
- **Generate Number** via Firebase panels (no external OTP API key)
- Multi-Firebase (up to 40) device list + SMS monitor
- Force Join with **live status table** (✅ joined / ❌ not joined)
- Captcha, referral hours, joining bonus
- Buy packages + UPI + custom QR + payee name
- Payment proof (screenshot + 12-digit UTR) → admin approve/reject
- Admin panel (inline): Firebase, gift access, packages, UPI/QR/payee, broadcast, channels, stats, maintenance, captcha

### Admin slash commands
| Command | Description |
|---------|-------------|
| `/admin` | Admin panel |
| `/addqr` | Upload custom payment QR (send photo next) |
| `/removeqr` | Remove custom QR |
| `/changepayee NAME` | Change payee name |
| `/setpayee NAME` | Same as changepayee |
| `/addfirebase URL` | Quick-add Firebase RTDB URL |

## Deploy (Railway)
1. Upload this folder
2. Env: `BOT_TOKEN`, `ADMIN_IDS`
3. Start: `node index.js` (Worker service, long polling)

## Local
```bash
cp .env.example .env
npm install
node index.js
```
