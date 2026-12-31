# Unknown OTP Bot

Full OTP dashboard — multi-Firebase, force-join with live status, buy access, referral, admin tools.

**No external OTP API.** Pure Firebase SMS monitor.

## Welcome video

Bundled `welcome.mp4` plays on join / start screen (the anime clip you provided).

Override:
- Local: replace `welcome.mp4` in the folder
- Remote: set `WELCOME_VIDEO_URL=https://...direct.mp4`

## Features

- Multi-Firebase (add / bulk / manage / check, up to 40)
- Force Join with **CHANNEL STATUS** at top (✅ Joined / ❌ Not joined)
- Captcha
- Referral + joining bonus + gift access
- Buy packages (UPI + QR + proof approve/reject)
- Admin tools
- SMS monitor + idle auto-stop

## Deploy

```bash
export BOT_TOKEN=your_telegram_bot_token
export ADMIN_IDS=your_id
export BOT_USERNAME=Unknown_OTP_Bot   # optional

pip install -r requirements.txt
python ZYRO_FINAL.py
```

Railway: Worker service + Procfile (`worker: python ZYRO_FINAL.py`).

Keep `welcome.mp4` in the same directory as `ZYRO_FINAL.py` so the interface video loads.
