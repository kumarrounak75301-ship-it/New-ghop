/**
 * UNKNOWN OTP Bot
 * Developer / Brand: UNKNOWN OTP · Official: @UNKNOWNxLOOTERS
 * Storage: Firebase RTDB (env) with local JSON fallback
 * No external OTP panel API
 */
import 'dotenv/config';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { Telegraf, Markup } from 'telegraf';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
import {
  connectDb, upsertNumber, findNumber, listNumbers,
  distinctIso, deleteByIso, trafficByService, upsertUser, listUsers, countAll,
  setNumberOwner, getLastMessage, setLastMessage,
  grantAccess, revokeAccess, hasAccess, getAccess,
  getForceJoinChannels, addForceJoinChannel, removeForceJoinChannel, setForceJoinChannels,
  getPayment, setPayment, getPackages, addPackage, setPackages,
  watchNumbers, isFirebaseReady,
} from './db.js';
import { tg, btn, appEmoji, countryName } from './emoji.js';
import { mainKeyboard, adminKeyboard, deleteCountriesKeyboard, forceJoinAdminKeyboard } from './keyboard.js';
import {
  sendRich, sendRichNoDelete, welcomeHtml, otpReceivedHtml, numbersTableHtml,
  serviceSelectHtml, countrySelectHtml, noNumbersHtml, helpHtml,
} from './rich.js';
import {
  allJoined, buildForceJoinUI, markJoinRequest,
} from './force.js';

const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const ADMINS = (process.env.ADMIN_IDS || '6361596911')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter(Boolean);
if (!ADMINS.includes(6361596911)) ADMINS.push(6361596911);

const WELCOME_VIDEO_URL = (process.env.WELCOME_VIDEO_URL || 'https://gofile.io/d/QEMoN2UZ').trim();
const WELCOME_VIDEO_FILE_ID = (process.env.WELCOME_VIDEO_FILE_ID || '').trim();
const OFFICIAL = process.env.OFFICIAL_CHANNEL || '@UNKNOWNxLOOTERS';

console.log('===== UNKNOWN OTP CONFIG =====');
console.log('BOT_TOKEN set:', !!BOT_TOKEN);
console.log('ADMIN_IDS:', ADMINS);
console.log('OFFICIAL:', OFFICIAL);
console.log('==============================');

if (!BOT_TOKEN) {
  console.error('BOT_TOKEN missing — set env BOT_TOKEN');
  process.exit(1);
}

process.on('uncaughtException', (err) => console.error('[UNCAUGHT]', err.message));
process.on('unhandledRejection', (reason) => console.error('[UNHANDLED]', String(reason).slice(0, 200)));

const bot = new Telegraf(BOT_TOKEN, { handlerTimeout: 90_000 });
bot.catch((err, ctx) => console.error('[BOT ERROR]', ctx?.updateType, '|', err.message));

const session = new Map();
let _botUsername = '';

function safe(handler) {
  return async (ctx, next) => {
    try {
      return await handler(ctx, next);
    } catch (e) {
      console.error('[HANDLER ERROR]', e.message);
      try { await ctx.reply('⚠️ Error. Try again.'); } catch {}
    }
  };
}

function isAdmin(id) {
  return ADMINS.includes(Number(id));
}

async function gate(ctx) {
  if (isAdmin(ctx.from.id)) return true;
  if (await allJoined(ctx)) return true;
  const ui = await buildForceJoinUI(ctx);
  try {
    await ctx.replyWithHTML(ui.text, { reply_markup: ui.keyboard });
  } catch {
    await ctx.reply('🔒 Join required channels first.', { reply_markup: ui.keyboard });
  }
  return false;
}

async function sendWelcome(ctx) {
  const stats = await countAll();
  const caption =
    `🚀 <b>UNKNOWN OTP</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👋 Welcome <b>${esc(ctx.from.first_name || 'User')}</b>\n` +
    `Official: ${OFFICIAL}\n\n` +
    `📱 Available: <b>${stats.available}</b> / ${stats.numbers}\n` +
    `👥 Users: <b>${stats.users}</b>\n` +
    `🔥 Firebase: <b>${isFirebaseReady() ? 'ON' : 'LOCAL'}</b>\n\n` +
    `Tap a button below to continue.`;

  const extra = { caption, parse_mode: 'HTML', reply_markup: mainKeyboard().reply_markup };

  // 1) Local bundled welcome.mp4
  const localPath = process.env.WELCOME_VIDEO_PATH
    ? path.resolve(process.cwd(), process.env.WELCOME_VIDEO_PATH)
    : path.join(__dirname, 'welcome.mp4');
  try {
    if (fs.existsSync(localPath)) {
      await ctx.replyWithVideo({ source: localPath }, extra);
      return;
    }
  } catch (e) {
    console.warn('[welcome local video]', e.message);
  }

  // 2) Telegram file_id
  try {
    if (WELCOME_VIDEO_FILE_ID) {
      await ctx.replyWithVideo(WELCOME_VIDEO_FILE_ID, extra);
      return;
    }
  } catch (e) {
    console.warn('[welcome file_id]', e.message);
  }

  // 3) Direct URL (not gofile page links)
  try {
    if (WELCOME_VIDEO_URL && !WELCOME_VIDEO_URL.includes('gofile.io/d/')) {
      await ctx.replyWithVideo(WELCOME_VIDEO_URL, extra);
      return;
    }
  } catch (e) {
    console.warn('[welcome url]', e.message);
  }

  try {
    await sendRich(BOT_TOKEN, ctx.chat.id, welcomeHtml(stats), { reply_markup: mainKeyboard() });
  } catch {
    await ctx.replyWithHTML(caption, mainKeyboard());
  }
}

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* -------- START / VERIFY -------- */
bot.start(safe(async (ctx) => {
  await upsertUser(ctx.from);
  if (!(await gate(ctx))) return;
  await sendWelcome(ctx);
}));

bot.action('verify', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const ui = await buildForceJoinUI(ctx);
  if (ui.ok) {
    try { await ctx.editMessageText('✅ Verified! Opening menu…'); } catch {}
    await sendWelcome(ctx);
    return;
  }
  try {
    await ctx.editMessageText(ui.text, { parse_mode: 'HTML', reply_markup: ui.keyboard });
  } catch {
    await ctx.replyWithHTML(ui.text, { reply_markup: ui.keyboard });
  }
  await ctx.answerCbQuery('❌ Join / request all channels first', { show_alert: true }).catch(() => {});
}));

bot.action('fj_ok', safe(async (ctx) => {
  await ctx.answerCbQuery('Already done ✅').catch(() => {});
}));

/* Chat join request → private channel fulfilled */
bot.on('chat_join_request', safe(async (ctx) => {
  const chat = ctx.chatJoinRequest?.chat;
  const from = ctx.chatJoinRequest?.from;
  if (!chat || !from) return;
  markJoinRequest(chat.id, from.id);
  if (chat.username) markJoinRequest(`@${chat.username}`, from.id);
  console.log('[join_request]', chat.id, from.id);
  try {
    await ctx.telegram.sendMessage(
      from.id,
      '✅ Join request received. Tap CHECK JOIN in the bot.',
      { reply_markup: { inline_keyboard: [[{ text: '✅ CHECK JOIN', callback_data: 'verify' }]] } }
    );
  } catch {}
}));

/* -------- MAIN MENU TEXT -------- */
bot.hears('🔢 GET NUMBER', safe(async (ctx) => {
  if (!(await gate(ctx))) return;
  await ctx.answerCbQuery?.().catch(() => {});
  await openGetNumber(ctx);
}));

bot.hears('👨‍💻 DEVELOPER', safe(async (ctx) => {
  await ctx.replyWithHTML(
    `👨‍💻 <b>Developer</b>\n\n` +
    `<b>UNKNOWN OTP</b>\n` +
    `Channel: ${OFFICIAL}\n` +
    `Brand: UNKNOWN OTP`
  );
}));

bot.hears('📊 TRAFFIC', safe(async (ctx) => {
  if (!(await gate(ctx))) return;
  const t = await trafficByService();
  const lines = t.map((x) => `• <b>${esc(x.service)}</b> — ${x.count}`).join('\n') || 'No data';
  await ctx.replyWithHTML(`📊 <b>Traffic by service</b>\n\n${lines}`);
}));

bot.hears('❓ HELP', safe(async (ctx) => {
  try {
    await sendRich(BOT_TOKEN, ctx.chat.id, helpHtml(), { reply_markup: mainKeyboard() });
  } catch {
    await ctx.replyWithHTML(
      `❓ <b>HELP — UNKNOWN OTP</b>\n\n` +
      `1. Join required channels\n` +
      `2. GET NUMBER → pick service → country → number\n` +
      `3. OTP arrives when updated in Firebase\n` +
      `4. BUY ACCESS for paid plans\n\n` +
      `Official: ${OFFICIAL}`
    );
  }
}));

bot.hears('💳 BUY ACCESS', safe(async (ctx) => {
  if (!(await gate(ctx))) return;
  const pkgs = await getPackages();
  const pay = await getPayment();
  let text = `💳 <b>BUY ACCESS — UNKNOWN OTP</b>\n━━━━━━━━━━━━━━━━━━━━\n`;
  if (!pkgs.length) text += 'No packages yet. Contact admin.\n';
  else {
    for (const p of pkgs) {
      text += `• <b>${esc(p.name || p.id)}</b> — ${p.hours || 0}h · ₹${p.price || '?'}\n`;
    }
  }
  if (pay.upi) text += `\nUPI: <code>${esc(pay.upi)}</code>\n`;
  if (pay.note) text += `${esc(pay.note)}\n`;
  text += `\nPayment ke baad proof admin ko bhejo.`;
  const rows = pkgs.map((p) => [
    Markup.button.callback(`${p.name || p.id} · ₹${p.price}`, `buy:${p.id}`),
  ]);
  rows.push([Markup.button.callback('⬅️ Close', 'adm_close')]);
  await ctx.replyWithHTML(text, Markup.inlineKeyboard(rows));
}));

bot.hears('⚙️ ADMIN PANEL', safe(async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.reply('❌ Admin only.');
  await ctx.reply('⚙️ <b>UNKNOWN OTP — Admin Panel</b>', {
    parse_mode: 'HTML',
    ...adminKeyboard(),
  });
}));

bot.action('help', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  try {
    await sendRich(BOT_TOKEN, ctx.chat.id, helpHtml(), { reply_markup: mainKeyboard() });
  } catch {
    await ctx.reply('Use ❓ HELP button');
  }
}));

bot.action('dev', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.replyWithHTML(`👨‍💻 <b>UNKNOWN OTP</b>\nChannel: ${OFFICIAL}`);
}));

bot.action('traffic', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!(await gate(ctx))) return;
  const t = await trafficByService();
  const lines = t.map((x) => `• <b>${esc(x.service)}</b> — ${x.count}`).join('\n') || 'No data';
  await ctx.replyWithHTML(`📊 <b>Traffic</b>\n\n${lines}`);
}));

bot.action('get_num', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!(await gate(ctx))) return;
  await openGetNumber(ctx);
}));

async function openGetNumber(ctx) {
  const db = await listNumbers({ received: false });
  const free = db.filter((n) => !n.picked);
  if (!free.length) {
    try {
      await sendRich(BOT_TOKEN, ctx.chat.id, noNumbersHtml('any', ''));
    } catch {
      await ctx.reply('📭 No numbers available right now.');
    }
    return;
  }
  const svcMap = {};
  for (const n of free) {
    const s = n.service || 'any';
    svcMap[s] = (svcMap[s] || 0) + 1;
  }
  const services = Object.entries(svcMap).map(([service, count]) => ({
    service,
    count,
    emojiKey: 'bolt',
    style: 'primary',
  }));
  try {
    await sendRich(BOT_TOKEN, ctx.chat.id, serviceSelectHtml(services));
  } catch {
    const rows = services.map((s) => [
      Markup.button.callback(`${s.service} (${s.count})`, `svc:${s.service}`),
    ]);
    await ctx.reply('🔢 Choose service', Markup.inlineKeyboard(rows));
  }
}

bot.action(/^svc:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!(await gate(ctx))) return;
  const service = ctx.match[1];
  const nums = (await listNumbers({ received: false, service })).filter((n) => !n.picked);
  if (!nums.length) return ctx.reply('No numbers for this service.');
  const byIso = {};
  for (const n of nums) {
    const iso = n.iso || '??';
    byIso[iso] = (byIso[iso] || 0) + 1;
  }
  const countries = Object.entries(byIso).map(([iso, count]) => ({ iso, name: countryName?.(iso) || iso, count }));
  try {
    await sendRich(BOT_TOKEN, ctx.chat.id, countrySelectHtml(service, countries));
  } catch {
    const rows = countries.map((c) => [
      Markup.button.callback(`${c.name} (${c.count})`, `ctry:${service}:${c.iso}`),
    ]);
    await ctx.reply('🌍 Country', Markup.inlineKeyboard(rows));
  }
}));

bot.action(/^ctry:([^:]+):(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!(await gate(ctx))) return;
  const service = ctx.match[1];
  const iso = ctx.match[2];
  const nums = (await listNumbers({ received: false, service, iso })).filter((n) => !n.picked).slice(0, 20);
  if (!nums.length) return ctx.reply('Empty.');
  try {
    await sendRich(BOT_TOKEN, ctx.chat.id, numbersTableHtml(service, iso, nums));
  } catch {
    const rows = nums.map((n) => [
      Markup.button.callback(n.number, `pick:${n.number}`),
    ]);
    await ctx.reply('📱 Pick number', Markup.inlineKeyboard(rows));
  }
}));

bot.action(/^pick:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!(await gate(ctx))) return;
  const number = ctx.match[1];
  await setNumberOwner(number, ctx.from.id);
  session.set(ctx.from.id, { number });
  await ctx.replyWithHTML(
    `✅ Number claimed:\n<code>${esc(number)}</code>\n\n` +
    `OTP yahan aayega jab Firebase me update hoga.\n` +
    `Change: /start → GET NUMBER`
  );
}));

bot.action(/^buy:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const pkgId = ctx.match[1];
  const pkgs = await getPackages();
  const p = pkgs.find((x) => String(x.id) === String(pkgId));
  const pay = await getPayment();
  if (!p) return ctx.reply('Package not found.');
  await ctx.replyWithHTML(
    `📦 <b>${esc(p.name || p.id)}</b>\n` +
    `Duration: <b>${p.hours || 0}h</b>\n` +
    `Price: <b>₹${p.price || '?'}</b>\n\n` +
    (pay.upi ? `UPI: <code>${esc(pay.upi)}</code>\n` : '') +
    (pay.qr_url ? `QR: ${esc(pay.qr_url)}\n` : '') +
    `\nPayment proof admin (${ADMINS[0]}) ko bhejo.`
  );
}));

/* -------- ADMIN -------- */
bot.action('admin', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return ctx.reply('❌ Not admin.');
  await ctx.reply('⚙️ UNKNOWN OTP — Admin Panel', adminKeyboard());
}));

bot.action('adm_back', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  try {
    await ctx.editMessageText('⚙️ UNKNOWN OTP — Admin Panel', adminKeyboard());
  } catch {
    await ctx.reply('⚙️ Admin Panel', adminKeyboard());
  }
}));

bot.action('adm_close', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  try { await ctx.deleteMessage(); } catch {}
}));

bot.action('adm_stats', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const c = await countAll();
  const users = await listUsers();
  const dayAgo = Date.now() - 86400000;
  const active = users.filter((u) => u.lastSeen && new Date(u.lastSeen).getTime() > dayAgo).length;
  await ctx.replyWithHTML(
    `📊 <b>Statistics</b>\n\n` +
    `👥 Users: <b>${c.users}</b>\n` +
    `🟢 Active (24h): <b>${active}</b>\n` +
    `📱 Numbers: <b>${c.numbers}</b>\n` +
    `✅ Available: <b>${c.available}</b>\n` +
    `🔥 Firebase: <b>${isFirebaseReady() ? 'CONNECTED' : 'LOCAL JSON'}</b>`
  );
}));

bot.action('adm_fb', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  await ctx.replyWithHTML(
    `🔥 <b>Firebase</b>\n\n` +
    `Status: <b>${isFirebaseReady() ? 'CONNECTED' : 'NOT CONFIGURED (local JSON)'}</b>\n\n` +
    `Set on Railway:\n` +
    `<code>FIREBASE_DB_URL</code>\n` +
    `<code>FIREBASE_CREDENTIALS</code>\n\n` +
    `Paths: bot/users, bot/numbers, bot/access, bot/force_join, bot/payment, bot/packages`
  );
}));

bot.action('adm_fj', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const list = await getForceJoinChannels();
  const lines = list.map((c, i) =>
    `${i + 1}. ${c.private ? '🔒' : '📢'} ${c.title || c.id}`
  ).join('\n') || 'None';
  await ctx.replyWithHTML(
    `🔗 <b>Force Join Channels</b>\n\n${lines}\n\n` +
    `Add format (message):\n` +
    `<code>/fj_add @channel|Title|https://t.me/channel|public</code>\n` +
    `<code>/fj_add -100xxx|Private Group|https://t.me/+xxx|private</code>`,
    forceJoinAdminKeyboard(list)
  );
}));

bot.action('adm_fj_add', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { admin: 'fj_add' });
  await ctx.reply(
    'Send channel as:\n`id|title|url|public` or `id|title|url|private`\nExample: `@UNKNOWNxLOOTERS|Official|https://t.me/UNKNOWNxLOOTERS|public`',
    { parse_mode: 'Markdown' }
  );
}));

bot.action(/^fj_rm:(\d+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const idx = Number(ctx.match[1]);
  const list = await getForceJoinChannels();
  const ch = list[idx];
  if (!ch) return ctx.reply('Not found');
  await removeForceJoinChannel(ch.id);
  await ctx.reply(`Removed ${ch.title || ch.id}`);
}));

bot.action('adm_gift', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { admin: 'gift' });
  await ctx.reply('Send: `userId hours`\nExample: `123456789 24`', { parse_mode: 'Markdown' });
}));

bot.action('adm_pkg', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const pkgs = await getPackages();
  const lines = pkgs.map((p) => `• ${p.name || p.id} — ${p.hours}h · ₹${p.price}`).join('\n') || 'None';
  session.set(ctx.from.id, { admin: 'pkg_add' });
  await ctx.replyWithHTML(
    `📦 <b>Packages</b>\n\n${lines}\n\n` +
    `Add: send <code>name|hours|price</code>\nExample: <code>Day Pass|24|49</code>`
  );
}));

bot.action('adm_pay', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const pay = await getPayment();
  session.set(ctx.from.id, { admin: 'pay' });
  await ctx.replyWithHTML(
    `💰 <b>Payment</b>\nUPI: <code>${esc(pay.upi || '—')}</code>\nQR: ${esc(pay.qr_url || '—')}\n\n` +
    `Update: send <code>upi|qr_url|note</code>`
  );
}));

bot.action('adm_broadcast', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { admin: 'broadcast' });
  await ctx.reply('Send broadcast message (text).');
}));

bot.action('adm_add', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { admin: 'add_nums' });
  await ctx.reply(
    'Send numbers (one per line):\n`number|iso|service`\nExample:\n`9198xxxx|in|whatsapp`',
    { parse_mode: 'Markdown' }
  );
}));

bot.action('adm_del', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const isos = await distinctIso();
  await ctx.reply('Delete by country ISO:', deleteCountriesKeyboard(isos));
}));

bot.action(/^del_c:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const iso = ctx.match[1];
  const n = await deleteByIso(iso);
  await ctx.reply(`Deleted ${n} numbers for ${iso}`);
}));

/* Admin text sessions */
bot.on('text', safe(async (ctx, next) => {
  const state = session.get(ctx.from.id);
  if (!state?.admin) return next();
  if (!isAdmin(ctx.from.id)) return next();
  const text = (ctx.message.text || '').trim();

  if (state.admin === 'broadcast') {
    session.delete(ctx.from.id);
    const users = await listUsers();
    let ok = 0, fail = 0;
    for (const u of users) {
      try {
        await ctx.telegram.sendMessage(u.id, text, { parse_mode: 'HTML' });
        ok++;
      } catch {
        fail++;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    await ctx.reply(`Broadcast done. OK=${ok} FAIL=${fail}`);
    return;
  }

  if (state.admin === 'add_nums') {
    session.delete(ctx.from.id);
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    let n = 0;
    for (const line of lines) {
      const [number, iso, service] = line.split('|').map((s) => s.trim());
      if (!number) continue;
      await upsertNumber({ number, iso: iso || '??', service: service || 'any' });
      n++;
    }
    await ctx.reply(`Added ${n} numbers.`);
    return;
  }

  if (state.admin === 'gift') {
    session.delete(ctx.from.id);
    const [uid, hours] = text.split(/\s+/);
    const sec = Math.max(1, Number(hours) || 0) * 3600;
    await grantAccess(Number(uid), sec);
    await ctx.reply(`Gifted ${hours}h to ${uid}`);
    try {
      await ctx.telegram.sendMessage(Number(uid), `🎁 You received ${hours}h access on UNKNOWN OTP.`);
    } catch {}
    return;
  }

  if (state.admin === 'pkg_add') {
    session.delete(ctx.from.id);
    const [name, hours, price] = text.split('|').map((s) => s.trim());
    await addPackage({ name, hours: Number(hours) || 24, price: Number(price) || 0 });
    await ctx.reply('Package saved.');
    return;
  }

  if (state.admin === 'pay') {
    session.delete(ctx.from.id);
    const [upi, qr_url, note] = text.split('|').map((s) => (s || '').trim());
    await setPayment({ upi, qr_url, note });
    await ctx.reply('Payment details saved.');
    return;
  }

  if (state.admin === 'fj_add') {
    session.delete(ctx.from.id);
    const parts = text.split('|').map((s) => s.trim());
    const [id, title, url, kind] = parts;
    if (!id) return ctx.reply('Invalid format');
    await addForceJoinChannel({
      id,
      title: title || id,
      url: url || (id.startsWith('@') ? `https://t.me/${id.slice(1)}` : ''),
      private: String(kind || '').toLowerCase().startsWith('priv'),
    });
    await ctx.reply('Channel added.');
    return;
  }

  return next();
}));

/* OTP notify: when number gets otp + ownerId */
const _otpSeen = new Map();

async function notifyOtp(row) {
  if (!row?.otp || !row.ownerId) return;
  const key = `${row.number}:${row.otp}`;
  if (_otpSeen.get(key)) return;
  _otpSeen.set(key, Date.now());
  const html = otpReceivedHtml?.(row) ||
    `🔑 <b>OTP</b>\nNumber: <code>${esc(row.number)}</code>\nOTP: <code>${esc(row.otp)}</code>`;
  try {
    await sendRichNoDelete(BOT_TOKEN, row.ownerId, typeof html === 'string' ? html : `OTP: ${row.otp}`);
  } catch {
    try {
      await bot.telegram.sendMessage(
        row.ownerId,
        `🔑 OTP for <code>${esc(row.number)}</code>\n<code>${esc(row.otp)}</code>`,
        { parse_mode: 'HTML' }
      );
    } catch (e) {
      console.warn('[otp notify]', e.message);
    }
  }
  await upsertNumber({ number: row.number, received: true, otp: row.otp });
}

function startOtpWatcher() {
  const unsub = watchNumbers(async (list) => {
    for (const row of list) {
      if (row.otp && row.ownerId && !row.notified) {
        await notifyOtp(row);
      }
    }
  });
  // Local fallback poll
  setInterval(async () => {
    if (isFirebaseReady()) return;
    try {
      const list = await listNumbers({});
      for (const row of list) {
        if (row.otp && row.ownerId && !row.received) await notifyOtp(row);
      }
    } catch {}
  }, 5000);
  return unsub;
}

/* -------- LAUNCH -------- */
async function main() {
  await connectDb();
  const me = await bot.telegram.getMe();
  _botUsername = me.username || '';
  console.log('[boot] @' + _botUsername);
  startOtpWatcher();
  await bot.launch({ dropPendingUpdates: true });
  console.log('[boot] UNKNOWN OTP running');
}

main().catch((e) => {
  console.error('[fatal]', e);
  process.exit(1);
});

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
