# UNKOWN LOOTERS OTP Bot

Channel: https://t.me/UNKOWN_LOOTERS

## Features
- Generate Number (inline keyboard)
- Multi-Firebase SMS OTP dashboard
- Force Join + Captcha
- **Live join status table** (✅ JOINED / ❌ NOT JOINED per channel)
- Referral system + joining bonus
- Buy packages + payment proof (UTR)
- Admin panel (inline): Firebase, gift access, packages, UPI, broadcast, force-join channels, etc.

### New admin slash commands
| Command | Description |
|---------|-------------|
| `/addqr` | Upload custom payment QR photo (next image) |
| `/removeqr` | Remove custom QR (fallback to auto-generated) |
| `/changepayee <name>` | Change UPI payee name |
| `/setpayee <name>` | Same as changepayee |
| `/admin` | Open admin panel |

UPI Settings (admin panel) also has: SET/CHANGE UPI, PAYEE, ADD/CHANGE/REMOVE QR.

## Railway deploy

1. New Project → Deploy from GitHub / upload this folder
2. Start command / Procfile: `python ZYRO_FINAL.py`
3. Env:
   - `BOT_TOKEN` (required)
   - `ADMIN_IDS=6361596911` (comma-separated)
4. Railway service type: **Worker** (long polling)
5. If Web service: disable HTTP healthcheck

## Local

```bash
pip install -r requirements.txt
export BOT_TOKEN=...
export ADMIN_IDS=...
python ZYRO_FINAL.py
```
