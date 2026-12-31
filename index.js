import 'dotenv/config';
import { Telegraf, Markup } from 'telegraf';
import {
  ensureUser, getUser, addUserHours, listUserIds, getFirebases, addFirebase,
  removeFirebase, getChannels, addChannel, removeChannel, getPackages, savePackages,
  getUpi, setUpi, getSettings, setSettings, addPayment, getPayment, updatePayment,
  setDeviceCache, getDeviceCache, getDb, saveDb,
} from './db.js';
import { fetchAllDevices, fetchLastSms, extractOtp, normalizeUrl } from './firebase.js';
import {
  allJoined, getChannelStatus, buildForceJoinText, forceJoinKeyboard,
} from './force.js';
import {
  mainMenuKb, adminPanelKb, upiKb, devicesKb, deviceViewKb,
  packagesKb, paymentKb, payActionKb,
} from './keyboard.js';

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMINS = (process.env.ADMIN_IDS || '')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter(Boolean);
const BOT_NAME = process.env.BOT_NAME || 'UNKNOWN OTP BOT';
const CONTACT = process.env.CONTACT_ADMIN || 'UNKOWN_LOOTERS';

if (!BOT_TOKEN) {
  console.error('BOT_TOKEN missing');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN, { handlerTimeout: 90_000 });
bot.catch((err, ctx) => console.error('[BOT]', ctx?.updateType, err.message));

const session = new Map(); // userId -> { awaiting, ... }
const smsMonitors = new Map(); // userId -> interval

function isAdmin(uid) {
  return ADMINS.includes(Number(uid));
}

function safe(handler) {
  return async (ctx, next) => {
    try {
      return await handler(ctx, next);
    } catch (e) {
      console.error('[HANDLER]', e.message);
      try { await ctx.reply('⚠️ Error. Try again.'); } catch {}
    }
  };
}

function hasAccess(user, uid) {
  if (isAdmin(uid)) return true;
  if (!user) return false;
  return (user.accessUntil || 0) > Date.now();
}

function accessLeft(user) {
  if (!user) return '0h';
  const ms = (user.accessUntil || 0) - Date.now();
  if (ms <= 0) return 'Expired';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m`;
}

function welcomeText(firstName, user, uid) {
  const name = (firstName || 'User').replace(/[<>&]/g, '');
  const acc = isAdmin(uid) ? '♾ Unlimited (Admin)' : accessLeft(user);
  return (
    `🔥 <b>${BOT_NAME}</b>\n\n` +
    `👋 Welcome <b>${name}</b>\n` +
    `🆔 <code>${uid}</code>\n` +
    `⏱ Access: <b>${acc}</b>\n\n` +
    `Tap <b>GENERATE NUMBER</b> to pick a live device & read OTP.\n` +
    `Need time? Use <b>BUY ACCESS</b> or <b>REFER</b>.`
  );
}

async function requireJoin(ctx) {
  if (isAdmin(ctx.from.id)) return true;
  const channels = await getChannels();
  if (!channels.length) return true;
  const ok = await allJoined(ctx);
  if (ok) return true;
  const status = await getChannelStatus(ctx);
  await ctx.reply(buildForceJoinText(ctx.from.first_name, status), {
    parse_mode: 'HTML',
    ...forceJoinKeyboard(status),
  });
  return false;
}

async function requireAccess(ctx) {
  const uid = ctx.from.id;
  await ensureUser(uid);
  if (!(await requireJoin(ctx))) return false;
  const user = await getUser(uid);
  if (hasAccess(user, uid)) return true;
  await ctx.reply(
    `⛔ <b>Access expired</b>\n\nBuy a package or refer friends to unlock.`,
    { parse_mode: 'HTML', ...Markup.inlineKeyboard([
      [Markup.button.callback('💎 BUY ACCESS', 'buy_packages')],
      [Markup.button.callback('🎁 REFER', 'refer_info')],
      [Markup.button.callback('⬅️ MENU', 'menu')],
    ]) },
  );
  return false;
}

/* ========== START ========== */
bot.start(safe(async (ctx) => {
  const uid = ctx.from.id;
  const payload = (ctx.startPayload || '').trim();
  const user = await ensureUser(uid);

  // referral: start=ref_123
  if (payload.startsWith('ref_') && !user.referred_by) {
    const refId = Number(payload.slice(4));
    if (refId && refId !== uid) {
      user.referred_by = refId;
      await saveDb();
      const settings = await getSettings();
      await addUserHours(refId, settings.referral_hours || 3);
      try {
        await ctx.telegram.sendMessage(refId, `🎁 Referral success! +${settings.referral_hours || 3}h access.`);
      } catch {}
    }
  }

  // joining bonus once
  const settings = await getSettings();
  if (!user.joining_bonus_claimed && !isAdmin(uid)) {
    const h = settings.joining_bonus_hours || 0;
    if (h > 0) {
      await addUserHours(uid, h);
      user.joining_bonus_claimed = true;
      await saveDb();
    }
  }

  if (!(await requireJoin(ctx))) return;
  const u = await getUser(uid);
  await ctx.reply(welcomeText(ctx.from.first_name, u, uid), {
    parse_mode: 'HTML',
    ...mainMenuKb(),
  });
}));

bot.action('menu', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!(await requireJoin(ctx))) return;
  const u = await getUser(ctx.from.id);
  try {
    await ctx.editMessageText(welcomeText(ctx.from.first_name, u, ctx.from.id), {
      parse_mode: 'HTML',
      ...mainMenuKb(),
    });
  } catch {
    await ctx.reply(welcomeText(ctx.from.first_name, u, ctx.from.id), {
      parse_mode: 'HTML',
      ...mainMenuKb(),
    });
  }
}));

bot.action('help', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.reply(
    `<b>${BOT_NAME} — Help</b>\n\n` +
    `🔢 Generate Number → pick live Firebase device\n` +
    `📩 Last SMS / Monitor → read OTP\n` +
    `💎 Buy Access → UPI + QR + proof\n` +
    `🎁 Refer → share link, earn hours\n\n` +
    `Contact: @${CONTACT}`,
    { parse_mode: 'HTML', ...mainMenuKb() },
  );
}));

bot.action('my_status', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const u = await getUser(ctx.from.id);
  await ctx.reply(
    `📊 <b>Your Status</b>\n\n` +
    `🆔 <code>${ctx.from.id}</code>\n` +
    `⏱ Access: <b>${isAdmin(ctx.from.id) ? 'Unlimited' : accessLeft(u)}</b>\n` +
    `🎁 Joining bonus: ${u?.joining_bonus_claimed ? 'Claimed' : 'Pending'}`,
    { parse_mode: 'HTML', ...mainMenuKb() },
  );
}));

bot.action('refer_info', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const me = await ctx.telegram.getMe();
  const link = `https://t.me/${me.username}?start=ref_${ctx.from.id}`;
  const settings = await getSettings();
  await ctx.reply(
    `🎁 <b>Referral</b>\n\n` +
    `Share this link. Each join = <b>+${settings.referral_hours || 3}h</b> for you.\n\n` +
    `<code>${link}</code>`,
    { parse_mode: 'HTML', ...Markup.inlineKeyboard([
      [Markup.button.url('📤 Share', `https://t.me/share/url?url=${encodeURIComponent(link)}`)],
      [Markup.button.callback('⬅️ MENU', 'menu')],
    ]) },
  );
}));

/* ========== FORCE JOIN ========== */
bot.action('force_verify', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const status = await getChannelStatus(ctx);
  const ok = status.length === 0 || status.every((r) => r.joined);
  if (ok) {
    try { await ctx.deleteMessage(); } catch {}
    const u = await getUser(ctx.from.id);
    await ctx.reply(welcomeText(ctx.from.first_name, u, ctx.from.id), {
      parse_mode: 'HTML',
      ...mainMenuKb(),
    });
  } else {
    await ctx.answerCbQuery('❌ Join all channels first!', { show_alert: true }).catch(() => {});
    try {
      await ctx.editMessageText(buildForceJoinText(ctx.from.first_name, status), {
        parse_mode: 'HTML',
        ...forceJoinKeyboard(status),
      });
    } catch {
      await ctx.reply(buildForceJoinText(ctx.from.first_name, status), {
        parse_mode: 'HTML',
        ...forceJoinKeyboard(status),
      });
    }
  }
}));

/* ========== GENERATE / DEVICES (Firebase) ========== */
bot.action('generate_number', safe(async (ctx) => {
  await ctx.answerCbQuery('Loading devices…').catch(() => {});
  if (!(await requireAccess(ctx))) return;

  const settings = await getSettings();
  if (settings.maintenance && !isAdmin(ctx.from.id)) {
    return ctx.reply('🛠 Maintenance mode. Try later.');
  }

  const fbs = await getFirebases();
  if (!fbs.length) {
    return ctx.reply('⚠️ No Firebase panels configured. Ask admin.', mainMenuKb());
  }

  const devices = await fetchAllDevices(fbs, { onlyOnline: false, max: 60 });
  await setDeviceCache(Object.fromEntries(devices.map((d) => [d.id, d])));

  if (!devices.length) {
    return ctx.reply('📭 No devices found on panels.', {
      ...Markup.inlineKeyboard([
        [Markup.button.callback('🔄 RETRY', 'generate_number')],
        [Markup.button.callback('⬅️ MENU', 'menu')],
      ]),
    });
  }

  const online = devices.filter((d) => d.online).length;
  const text =
    `🔢 <b>SELECT DEVICE</b>\n\n` +
    `📡 Panels: ${fbs.length}\n` +
    `📱 Devices: ${devices.length} (🟢 ${online} online)\n\n` +
    `Tap a device to read SMS / OTP.`;

  try {
    await ctx.editMessageText(text, { parse_mode: 'HTML', ...devicesKb(devices, 0) });
  } catch {
    await ctx.reply(text, { parse_mode: 'HTML', ...devicesKb(devices, 0) });
  }
}));

bot.action(/^devpage:(\d+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const page = Number(ctx.match[1]);
  const cache = await getDeviceCache();
  const devices = Object.values(cache.devices || {});
  await ctx.editMessageReplyMarkup(devicesKb(devices, page).reply_markup).catch(() => {});
}));

bot.action(/^dev:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!(await requireAccess(ctx))) return;
  const id = ctx.match[1];
  const cache = await getDeviceCache();
  const d = cache.devices?.[id];
  if (!d) return ctx.reply('Device expired. Generate again.', mainMenuKb());
  const text =
    `📱 <b>${d.name}</b>\n` +
    `📞 <code>${d.phone || '—'}</code>\n` +
    `🏷 ${d.fbTag} · ${d.online ? '🟢 Online' : '🔴 Offline'}\n\n` +
    `Choose action:`;
  try {
    await ctx.editMessageText(text, { parse_mode: 'HTML', ...deviceViewKb(id) });
  } catch {
    await ctx.reply(text, { parse_mode: 'HTML', ...deviceViewKb(id) });
  }
}));

bot.action(/^sms:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery('Fetching SMS…').catch(() => {});
  if (!(await requireAccess(ctx))) return;
  const id = ctx.match[1];
  const cache = await getDeviceCache();
  const d = cache.devices?.[id];
  if (!d) return ctx.reply('Device not found.', mainMenuKb());
  const msgs = await fetchLastSms(d.fbUrl, d.cid, 5);
  if (!msgs.length) {
    return ctx.reply('📭 No SMS yet.', deviceViewKb(id));
  }
  let text = `📩 <b>Last SMS — ${d.phone || d.name}</b>\n\n`;
  for (const m of msgs) {
    const body = String(m.body || m.message || m.sms || m.text || JSON.stringify(m)).slice(0, 200);
    const sender = m.address || m.sender || m.from || '?';
    const otp = extractOtp(body);
    text += `👤 <b>${sender}</b>\n<code>${body}</code>\n`;
    if (otp) text += `🔑 OTP: <code>${otp}</code>\n`;
    text += '\n';
  }
  await ctx.reply(text, { parse_mode: 'HTML', ...deviceViewKb(id) });
}));

bot.action(/^smsmon:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery('Monitor started (2 min)').catch(() => {});
  if (!(await requireAccess(ctx))) return;
  const id = ctx.match[1];
  const uid = ctx.from.id;
  const cache = await getDeviceCache();
  const d = cache.devices?.[id];
  if (!d) return ctx.reply('Device not found.');

  stopMonitor(uid);
  const seen = new Set();
  const baseline = await fetchLastSms(d.fbUrl, d.cid, 10);
  for (const m of baseline) seen.add(m.key || JSON.stringify(m));

  const started = Date.now();
  const iv = setInterval(async () => {
    if (Date.now() - started > 120000) {
      stopMonitor(uid);
      try { await ctx.telegram.sendMessage(uid, '⏹ SMS monitor stopped (timeout).'); } catch {}
      return;
    }
    try {
      const msgs = await fetchLastSms(d.fbUrl, d.cid, 8);
      for (const m of msgs) {
        const key = m.key || JSON.stringify(m);
        if (seen.has(key)) continue;
        seen.add(key);
        const body = String(m.body || m.message || m.sms || m.text || '').slice(0, 300);
        const sender = m.address || m.sender || m.from || '?';
        const otp = extractOtp(body);
        let text = `🔔 <b>New SMS</b>\n📱 ${d.phone || d.name}\n👤 ${sender}\n<code>${body}</code>`;
        if (otp) text += `\n🔑 OTP: <code>${otp}</code>`;
        await ctx.telegram.sendMessage(uid, text, { parse_mode: 'HTML' });
      }
    } catch (e) {
      console.warn('[monitor]', e.message);
    }
  }, 2500);
  smsMonitors.set(uid, iv);
  await ctx.reply(`📡 Monitoring <b>${d.phone || d.name}</b> for 2 minutes…`, {
    parse_mode: 'HTML',
    ...deviceViewKb(id),
  });
}));

bot.action(/^smsmon_stop:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery('Stopped').catch(() => {});
  stopMonitor(ctx.from.id);
  await ctx.reply('⏹ Monitor stopped.', deviceViewKb(ctx.match[1]));
}));

function stopMonitor(uid) {
  const iv = smsMonitors.get(uid);
  if (iv) clearInterval(iv);
  smsMonitors.delete(uid);
}

/* ========== BUY / UPI ========== */
bot.action('buy_packages', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!(await requireJoin(ctx))) return;
  const pkgs = await getPackages();
  await ctx.reply('💎 <b>Buy Access</b>\n\nSelect a package:', {
    parse_mode: 'HTML',
    ...packagesKb(pkgs),
  });
}));

bot.action(/^buy:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const pkgId = ctx.match[1];
  const pkgs = await getPackages();
  const pkg = pkgs.find((p) => p.id === pkgId);
  if (!pkg) return ctx.reply('Package not found.');
  const upi = await getUpi();
  if (!upi.upi_id) return ctx.reply('⚠️ UPI not configured. Contact admin.');

  const payUrl =
    `upi://pay?pa=${encodeURIComponent(upi.upi_id)}` +
    `&pn=${encodeURIComponent(upi.payee_name || BOT_NAME)}` +
    `&am=${Number(pkg.price).toFixed(2)}&cu=INR&tn=${encodeURIComponent('OTP-' + pkgId)}`;
  const qrApi = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=10&data=${encodeURIComponent(payUrl)}`;
  const photo = upi.qr_file_id || qrApi;

  const caption =
    `💳 <b>PAYMENT</b>\n\n` +
    `📦 ${pkg.label || pkg.id}\n` +
    `💰 ₹${pkg.price} · ⏳ ${pkg.hours}h\n` +
    `🏦 UPI: <code>${upi.upi_id}</code>\n` +
    `👤 Payee: ${upi.payee_name || BOT_NAME}\n\n` +
    `1) Scan QR / pay via UPI\n` +
    `2) Tap SUBMIT PROOF\n` +
    `3) Send screenshot + 12-digit UTR in caption`;

  await ctx.replyWithPhoto(photo, {
    caption,
    parse_mode: 'HTML',
    ...paymentKb(pkgId),
  });
}));

bot.action(/^buy_submit:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  session.set(ctx.from.id, { awaiting: 'payment_proof', pkgId: ctx.match[1] });
  await ctx.reply(
    '📤 Send payment <b>screenshot</b> with <b>12-digit UTR</b> in the caption.',
    { parse_mode: 'HTML' },
  );
}));

/* ========== ADMIN ========== */
bot.command('admin', safe(async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.reply('⛔ Admin only.');
  const settings = await getSettings();
  await ctx.reply(`⚙️ <b>${BOT_NAME} — Admin Panel</b>`, {
    parse_mode: 'HTML',
    ...adminPanelKb(settings),
  });
}));

bot.action('admin', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('Not admin', { show_alert: true });
  const settings = await getSettings();
  try {
    await ctx.editMessageText(`⚙️ <b>${BOT_NAME} — Admin Panel</b>`, {
      parse_mode: 'HTML',
      ...adminPanelKb(settings),
    });
  } catch {
    await ctx.reply(`⚙️ <b>${BOT_NAME} — Admin Panel</b>`, {
      parse_mode: 'HTML',
      ...adminPanelKb(settings),
    });
  }
}));

bot.action('adm_close', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  try { await ctx.deleteMessage(); } catch {}
}));

bot.action('adm_stats', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const db = await getDb();
  const users = Object.keys(db.users).length;
  const fbs = db.firebases.length;
  const active = Object.values(db.users).filter((u) => (u.accessUntil || 0) > Date.now()).length;
  await ctx.reply(
    `📈 <b>Stats</b>\n\nUsers: ${users}\nActive access: ${active}\nFirebases: ${fbs}\nChannels: ${db.channels.length}\nPackages: ${db.packages.length}`,
    { parse_mode: 'HTML', ...adminPanelKb(await getSettings()) },
  );
}));

bot.action('adm_add_fb', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'add_fb' });
  await ctx.reply('➕ Send Firebase RTDB URL\nExample:\n<code>https://xxx.firebaseio.com</code>', { parse_mode: 'HTML' });
}));

bot.action('adm_list_fb', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const fbs = await getFirebases();
  if (!fbs.length) return ctx.reply('No firebases.', adminPanelKb(await getSettings()));
  const rows = fbs.map((f, i) => [
    Markup.button.callback(`🗑 ${f.tag}`, `adm_del_fb:${i}`),
  ]);
  rows.push([Markup.button.callback('⬅️ ADMIN', 'admin')]);
  const text = fbs.map((f, i) => `${i + 1}. <b>${f.tag}</b>\n<code>${f.url}</code>`).join('\n\n');
  await ctx.reply(`🔥 <b>Firebases</b>\n\n${text}`, { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
}));

bot.action(/^adm_del_fb:(\d+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  await removeFirebase(Number(ctx.match[1]));
  await ctx.reply('✅ Removed.', adminPanelKb(await getSettings()));
}));

bot.action('adm_gift', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'gift' });
  await ctx.reply('🎁 Send: <code>USER_ID HOURS</code>\nExample: <code>123456789 24</code>', { parse_mode: 'HTML' });
}));

bot.action('adm_packages', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const pkgs = await getPackages();
  const text = pkgs.map((p) => `• <code>${p.id}</code> ${p.label || ''} ₹${p.price}/${p.hours}h`).join('\n');
  await ctx.reply(
    `💎 <b>Packages</b>\n\n${text || 'None'}\n\nTo add: send\n<code>pkg_id price hours label</code>`,
    {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([
        [Markup.button.callback('➕ ADD PACKAGE', 'adm_pkg_add')],
        [Markup.button.callback('⬅️ ADMIN', 'admin')],
      ]),
    },
  );
}));

bot.action('adm_pkg_add', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'pkg_add' });
  await ctx.reply('Send: <code>id price hours Label text</code>\nExample: <code>p3 149 168 Week Pass</code>', { parse_mode: 'HTML' });
}));

bot.action('adm_ref_hours', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'ref_hours' });
  await ctx.reply('⏱ Send referral hours number (e.g. <code>3</code>)', { parse_mode: 'HTML' });
}));

bot.action('adm_join_bonus', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'join_bonus' });
  await ctx.reply('🎉 Send joining bonus hours (e.g. <code>1</code>)', { parse_mode: 'HTML' });
}));

bot.action('adm_upi', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const upi = await getUpi();
  await ctx.reply(
    `💳 <b>UPI Settings</b>\n\n` +
    `UPI: <code>${upi.upi_id || 'not set'}</code>\n` +
    `Payee: <b>${upi.payee_name || BOT_NAME}</b>\n` +
    `QR: ${upi.qr_file_id ? 'Custom set' : 'Auto-generate'}`,
    { parse_mode: 'HTML', ...upiKb(upi) },
  );
}));

bot.action('adm_upi_set', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'upi_set' });
  await ctx.reply('Send UPI ID (e.g. <code>name@upi</code>)', { parse_mode: 'HTML' });
}));

bot.action('adm_upi_remove', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  await setUpi({ upi_id: '' });
  await ctx.reply('✅ UPI removed.', upiKb(await getUpi()));
}));

bot.action('adm_payee_set', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'payee_set' });
  await ctx.reply('👤 Send new payee name');
}));

bot.action('adm_qr_set', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'qr_set' });
  await ctx.reply('📷 Send QR image as photo');
}));

bot.action('adm_qr_remove', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  await setUpi({ qr_file_id: '' });
  await ctx.reply('✅ Custom QR removed.', upiKb(await getUpi()));
}));

bot.action('adm_broadcast', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'broadcast' });
  await ctx.reply('📢 Send broadcast message (text)');
}));

bot.action('adm_toggle_maint', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const s = await getSettings();
  await setSettings({ maintenance: !s.maintenance });
  await ctx.reply(`Maintenance: ${!s.maintenance ? 'ON' : 'OFF'}`, adminPanelKb(await getSettings()));
}));

bot.action('adm_toggle_captcha', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const s = await getSettings();
  await setSettings({ captcha: !s.captcha });
  await ctx.reply(`Captcha: ${!s.captcha ? 'ON' : 'OFF'}`, adminPanelKb(await getSettings()));
}));

bot.action('adm_add_channel', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'add_channel' });
  await ctx.reply(
    '📌 Send channel as:\n<code>@username | Label | https://t.me/username</code>\n' +
    'Or numeric id:\n<code>-100123 | My Channel | https://t.me/+xxx</code>',
    { parse_mode: 'HTML' },
  );
}));

bot.action('adm_channels', safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const chs = await getChannels();
  if (!chs.length) return ctx.reply('No channels.', adminPanelKb(await getSettings()));
  const rows = chs.map((c, i) => [Markup.button.callback(`🗑 ${c.label}`, `adm_del_ch:${i}`)]);
  rows.push([Markup.button.callback('⬅️ ADMIN', 'admin')]);
  const text = chs.map((c, i) => `${i + 1}. ${c.label}\n<code>${c.id}</code>`).join('\n\n');
  await ctx.reply(`🛡 <b>Force Join Channels</b>\n\n${text}`, {
    parse_mode: 'HTML',
    ...Markup.inlineKeyboard(rows),
  });
}));

bot.action(/^adm_del_ch:(\d+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  await removeChannel(Number(ctx.match[1]));
  await ctx.reply('✅ Channel removed.', adminPanelKb(await getSettings()));
}));

bot.action(/^pay_ok:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const pay = await getPayment(ctx.match[1]);
  if (!pay || pay.status !== 'pending') return ctx.reply('Already processed.');
  await updatePayment(pay.id, { status: 'approved' });
  const pkgs = await getPackages();
  const pkg = pkgs.find((p) => p.id === pay.pkgId);
  const hours = pkg?.hours || 24;
  await addUserHours(pay.userId, hours);
  try {
    await ctx.telegram.sendMessage(pay.userId, `✅ Payment approved! +${hours}h access granted.`);
  } catch {}
  await ctx.reply(`Approved. +${hours}h → ${pay.userId}`);
}));

bot.action(/^pay_no:(.+)$/, safe(async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  const pay = await getPayment(ctx.match[1]);
  if (!pay) return;
  await updatePayment(pay.id, { status: 'rejected' });
  try {
    await ctx.telegram.sendMessage(pay.userId, '❌ Payment rejected. Contact admin.');
  } catch {}
  await ctx.reply('Rejected.');
}));

/* ========== SLASH: QR / PAYEE / FIREBASE ========== */
bot.command('addqr', safe(async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  session.set(ctx.from.id, { awaiting: 'qr_set' });
  await ctx.reply('📷 Send QR photo now');
}));

bot.command('removeqr', safe(async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await setUpi({ qr_file_id: '' });
  await ctx.reply('✅ Custom QR removed.');
}));

bot.command(['changepayee', 'setpayee'], safe(async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const name = (ctx.message.text || '').split(' ').slice(1).join(' ').trim();
  if (name) {
    await setUpi({ payee_name: name.slice(0, 60) });
    return ctx.reply(`✅ Payee: ${name}`);
  }
  session.set(ctx.from.id, { awaiting: 'payee_set' });
  await ctx.reply('Send payee name');
}));

bot.command('addfirebase', safe(async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const url = (ctx.message.text || '').split(' ').slice(1).join(' ').trim();
  const n = normalizeUrl(url);
  if (!n) return ctx.reply('Usage: /addfirebase https://xxx.firebaseio.com');
  const added = await addFirebase(n);
  if (!added) return ctx.reply('Already exists or failed.');
  await ctx.reply(`✅ Added ${added.tag}\n<code>${added.url}</code>`, { parse_mode: 'HTML' });
}));

/* ========== TEXT / PHOTO ROUTER ========== */
bot.on('photo', safe(async (ctx) => {
  const uid = ctx.from.id;
  const s = session.get(uid);
  if (s?.awaiting === 'qr_set' && isAdmin(uid)) {
    const fileId = ctx.message.photo.at(-1).file_id;
    await setUpi({ qr_file_id: fileId });
    session.delete(uid);
    await ctx.reply('✅ Custom QR saved!');
    return;
  }
  if (s?.awaiting === 'payment_proof') {
    const caption = (ctx.message.caption || '').trim();
    const utr = caption.replace(/\D/g, '');
    if (utr.length !== 12) {
      return ctx.reply('⚠️ Caption mein 12-digit UTR likho.');
    }
    const fileId = ctx.message.photo.at(-1).file_id;
    const pay = await addPayment({
      userId: uid,
      pkgId: s.pkgId,
      utr,
      photo_file_id: fileId,
    });
    session.delete(uid);
    await ctx.reply('✅ Proof submitted. Wait for admin approval.');
    for (const adminId of ADMINS) {
      try {
        await ctx.telegram.sendPhoto(adminId, fileId, {
          caption: `💳 Payment proof\nUser: ${uid}\nUTR: ${utr}\nPkg: ${s.pkgId}\nID: ${pay.id}`,
          ...payActionKb(pay.id),
        });
      } catch {}
    }
  }
}));

bot.on('text', safe(async (ctx) => {
  if (ctx.message.text?.startsWith('/')) return;
  const uid = ctx.from.id;
  const s = session.get(uid);
  if (!s?.awaiting) return;
  const text = ctx.message.text.trim();

  if (s.awaiting === 'add_fb' && isAdmin(uid)) {
    const n = normalizeUrl(text);
    if (!n) return ctx.reply('Invalid Firebase URL');
    const added = await addFirebase(n);
    session.delete(uid);
    if (!added) return ctx.reply('Already exists');
    return ctx.reply(`✅ ${added.tag} added`, adminPanelKb(await getSettings()));
  }
  if (s.awaiting === 'gift' && isAdmin(uid)) {
    const [idStr, hStr] = text.split(/\s+/);
    const tid = Number(idStr);
    const hours = Number(hStr);
    if (!tid || !hours) return ctx.reply('Format: USER_ID HOURS');
    await addUserHours(tid, hours);
    session.delete(uid);
    try { await ctx.telegram.sendMessage(tid, `🎁 Admin gifted you +${hours}h access!`); } catch {}
    return ctx.reply(`✅ Gifted ${hours}h → ${tid}`);
  }
  if (s.awaiting === 'pkg_add' && isAdmin(uid)) {
    const parts = text.split(/\s+/);
    const id = parts[0];
    const price = Number(parts[1]);
    const hours = Number(parts[2]);
    const label = parts.slice(3).join(' ') || `₹${price} — ${hours}h`;
    if (!id || !price || !hours) return ctx.reply('id price hours label');
    const pkgs = await getPackages();
    pkgs.push({ id, price, hours, label, active: true });
    await savePackages(pkgs);
    session.delete(uid);
    return ctx.reply('✅ Package added', adminPanelKb(await getSettings()));
  }
  if (s.awaiting === 'ref_hours' && isAdmin(uid)) {
    const h = Number(text);
    if (!h) return ctx.reply('Number only');
    await setSettings({ referral_hours: h });
    session.delete(uid);
    return ctx.reply(`✅ Referral = ${h}h`);
  }
  if (s.awaiting === 'join_bonus' && isAdmin(uid)) {
    const h = Number(text);
    if (Number.isNaN(h)) return ctx.reply('Number only');
    await setSettings({ joining_bonus_hours: h });
    session.delete(uid);
    return ctx.reply(`✅ Joining bonus = ${h}h`);
  }
  if (s.awaiting === 'upi_set' && isAdmin(uid)) {
    if (!/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(text)) {
      return ctx.reply('Invalid UPI format');
    }
    await setUpi({ upi_id: text });
    session.delete(uid);
    return ctx.reply(`✅ UPI set: ${text}`, upiKb(await getUpi()));
  }
  if (s.awaiting === 'payee_set' && isAdmin(uid)) {
    await setUpi({ payee_name: text.slice(0, 60) });
    session.delete(uid);
    return ctx.reply(`✅ Payee: ${text}`, upiKb(await getUpi()));
  }
  if (s.awaiting === 'broadcast' && isAdmin(uid)) {
    session.delete(uid);
    const ids = await listUserIds();
    let ok = 0;
    for (const id of ids) {
      try {
        await ctx.telegram.sendMessage(id, `📢 ${text}`);
        ok++;
      } catch {}
    }
    return ctx.reply(`Broadcast done: ${ok}/${ids.length}`);
  }
  if (s.awaiting === 'add_channel' && isAdmin(uid)) {
    const parts = text.split('|').map((x) => x.trim());
    if (parts.length < 2) return ctx.reply('Format: id | Label | url');
    const id = parts[0];
    const label = parts[1];
    const url = parts[2] || (id.startsWith('@') ? `https://t.me/${id.replace('@', '')}` : '');
    await addChannel({ id, label, url });
    session.delete(uid);
    return ctx.reply(`✅ Channel added: ${label}`, adminPanelKb(await getSettings()));
  }
}));

/* ========== LAUNCH ========== */
console.log('===== UNKNOWN OTP BOT =====');
console.log('BOT_TOKEN set:', !!BOT_TOKEN);
console.log('ADMIN_IDS:', ADMINS);
console.log('===========================');

bot.launch().then(() => console.log(`${BOT_NAME} running…`));
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
