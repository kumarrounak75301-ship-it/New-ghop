# UNKNOWN OTP

**Brand:** UNKNOWN OTP  
**Official channel:** [@UNKNOWNxLOOTERS](https://t.me/UNKNOWNxLOOTERS)  
**Admin ID:** `6361596911`

Telegram virtual-number / OTP bot (Telegraf).  
External number-panel **API removed**. Numbers + OTPs come from **Firebase Realtime Database** (or local `data.json` fallback).

## Features

- UNKNOWN OTP branding (welcome, help, admin, captions)
- Force Join: **public** (must join) + **private** (join-request enough)
- Join **status table** (JOINED / NOT JOINED / REQUEST SENT / NOT REQUESTED)
- CHECK JOIN refreshes status
- Admin panel: stats, broadcast, add/delete numbers, force-join, Firebase status, gift access, packages, payment
- Welcome video via `WELCOME_VIDEO_FILE_ID` or direct `WELCOME_VIDEO_URL`
- Railway-ready

## Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `BOT_TOKEN` | **yes** | Telegram bot token (never hardcode) |
| `ADMIN_IDS` | recommended | Comma-separated; default includes `6361596911` |
| `FIREBASE_DB_URL` | for cloud DB | `https://PROJECT-default-rtdb.firebaseio.com` |
| `FIREBASE_CREDENTIALS` | for cloud DB | Service account JSON string, file path, or base64 |
| `OFFICIAL_CHANNEL` | optional | default `@UNKNOWNxLOOTERS` |
| `WELCOME_VIDEO_FILE_ID` | optional | Telegram `file_id` (best) |
| `WELCOME_VIDEO_URL` | optional | Direct mp4 URL (gofile *page* links usually fail) |
| `BOT_USERNAME` | optional | Without `@` |

## Firebase structure

```
bot/
  users/{uid}
  numbers/{safeNumber}   # { number, iso, service, otp, ownerId, picked, received }
  access/{uid}           # { expiresAt }
  force_join[]           # { id, title, url, private }
  payment                # { upi, qr_url, note }
  packages[]             # { id, name, hours, price }
  lastMessages/{chatId}
```

Rules (Admin SDK bypasses; still lock public access):

```json
{
  "rules": {
    "bot": {
      ".read": false,
      ".write": false
    }
  }
}
```

### How OTPs enter the system

1. Admin **Add Numbers** in bot, or write to `bot/numbers` in Firebase.
2. User claims a number (ownerId set).
3. When `otp` field is set on that node (Firebase console, Cloud Function, or your uploader), bot notifies the owner.

No `OTP_API_KEY` / numberpanel.tech.

## Local run

```bash
cp .env.example .env
# edit BOT_TOKEN, ADMIN_IDS, Firebase…
npm install
npm start
```

## Railway

1. New project → deploy this folder (GitHub or CLI).
2. Variables: at least `BOT_TOKEN`, `ADMIN_IDS=6361596911`.
3. Optional Firebase vars for persistent storage.
4. **Start command:** `npm start` (or `node index.js`).
5. Service type: worker (no HTTP port required).

```bash
npm install
npm start
```

## Force join admin

```
/fj_add style via Admin → Force Join → Add
Format: id|title|url|public
         id|title|url|private
```

Bot must be **admin** in public channels to call `getChatMember`.  
For private channels enable **join requests** and add the bot so `chat_join_request` updates are received.

## Removed

- `OTP_API_KEY`, `OTP_API_URL`, panel poller / Bearer fetch to numberpanel.tech
- Old MAFIAN / FG_MAFIAN branding

## Files

| File | Role |
|------|------|
| `index.js` | Bot entry, menus, admin, OTP notify |
| `db.js` | Firebase + JSON storage |
| `force.js` | Public/private join + status UI |
| `keyboard.js` | Reply / admin keyboards |
| `rich.js` | Rich HTML messages |
| `emoji.js` | Emoji helpers |
| `package.json` | Dependencies + start script |
