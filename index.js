// Unknown OTP — Node/Telegraf
// Features from Unknown (Firebase, force-join status, access, referral, buy, UPI/QR, backup)
// API OTP panel removed
import 'dotenv/config';
import { Telegraf, Markup } from 'telegraf';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  ensureUser, hasAccess, grantAccess, remainingSeconds, formatRemaining,
  listFirebases, addFirebase, addFirebaseBulk, removeFirebase,
  getChannels, setChannels, addChannel, removeChannel,
  getPackages, savePackages, getUpi, setUpi, getSettings, setSettings,
  savePayment, getPayment, allUserIds, exportRaw, importRaw, getUser,
} from './db.js';
import { channelStatuses, allJoined, statusCaption, joinKeyboard } from './force.js';
import { startPollLoop, extractOtp } from './firebase.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const ADMINS = (process.env.ADMIN_IDS || '')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter(Boolean);
const BOT_USERNAME = process.env.BOT_USERNAME || 'Unknown_OTP_Bot';

if (!BOT_TOKEN) {
  console.error('BOT_TOKEN missing');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN, { handlerTimeout: 90_000 });
bot.catch((err, ctx) => console.error('[BOT]', ctx?.updateType, err.message));

const session = new Map(); // uid -> { action, ... }
const monitors = new Map(); // uid -> true (user wants live OTPs)

function isAdmin(uid) {
  return ADMINS.includes(Number(uid));
}

function sess(uid) {
  if (!session.has(uid)) session.set(uid, {});
  return session.get(uid);
}

/* ---------- keyboards ---------- */
function mainKb(admin) {
  const rows = [
    ['📡 GENERATE / MONITOR', '💳 BUY ACCESS'],
    ['🔗 MY REFERRAL', '❓ HELP'],
  ];
  if (admin) rows.push(['⚙️ ADMIN']);
  return Markup.keyboard(rows).resize();
}

function adminKb() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('➕ Add Firebase', 'adm_fb_add')],
    [Markup.button.callback('📦 Bulk Add Firebase', 'adm_fb_bulk')],
    [Markup.button.callback('📋 Manage Firebases', 'adm_fb_list')],
    [Markup.button.callback('🎁 Gift Access', 'adm_gift')],
    [Markup.button.callback('💎 Buy Packages', 'adm_pkgs')],
    [Markup.button.callback('💳 UPI Settings', 'adm_upi')],
    [Markup.button.callback('⏱ Referral Hours', 'adm_ref_h')],
    [Markup.button.callback('🎉 Joining Bonus', 'adm_join_h')],
    [Markup.button.callback('📢 Broadcast', 'adm_bc')],
    [Markup.button.callback('🛡 Force-Join Channels', 'adm_ch')],
    [Markup.button.callback('🔐 Toggle Captcha', 'adm_captcha')],
    [Markup.button.callback('🛠 Toggle Maintenance', 'adm_maint')],
    [Markup.button.callback('📊 Stats', 'adm_stats')],
  ]);
}

function upiKb(upi) {
  const rows = [
    [Markup.button.callback(upi.upi_id ? 'Change UPI' : 'Set UPI', 'upi_set')],
    [Markup.button.callback('Set Payee / Receiver Name', 'upi_name')],
    [Markup.button.callback(upi.qr_file_id ? 'Change QR Image' : 'Add QR Image', 'upi_qr')],
  ];
  if (upi.upi_id) rows.push([Markup.button.callback('Remove UPI', 'upi_rm')]);
  if (upi.qr_file_id) rows.push([Markup.button.callback('Remove QR Image', 'upi_qr_rm')]);
  rows.push([Markup.button.callback('⬅️ Admin', 'adm_back')]);
  return Markup.inlineKeyboard(rows);
}

/* ---------- gate ---------- */
async function gate(ctx) {
  if (isAdmin(ctx.from.id)) return true;
  const settings = await getSettings();
  if (settings.maintenance) {
    await ctx.reply('🛠 Maintenance mode. Try later.');
    return false;
  }
  if (!(await allJoined(ctx))) {
    const st = await channelStatuses(ctx);
    const cap = statusCaption(ctx.from.first_name, st);
    const welcomePath = path.join(__dirname, 'welcome.mp4');
    try {
      if (fs.existsSync(welcomePath)) {
        await ctx.replyWithVideo(
          { source: welcomePath },
          { caption: cap, parse_mode: 'HTML', ...Markup.inlineKeyboard(joinKeyboard(st).inline_keyboard) }
        );
      } else {
        await ctx.replyWithHTML(cap, Markup.inlineKeyboard(joinKeyboard(st).inline_keyboard));
      }
    } catch {
      await ctx.replyWithHTML(cap, Markup.inlineKeyboard(joinKeyboard(st).inline_keyboard));
    }
    return false;
  }
  return true;
}

/* ---------- start ---------- */
bot.start(async (ctx) => {
  const uid = ctx.from.id;
  await ensureUser(uid);
  const payload = (ctx.startPayload || '').trim();
  if (payload.startsWith('ref_')) {
    const refId = Number(payload.slice(4));
    if (refId && refId !== uid && !isAdmin(refId)) {
      const u = await getUser(uid);
      if (!u.referredBy) {
        u.referredBy = refId;
        await ensureUser(refId);
        const ref = await getUser(refId);
        if (!ref.referrals.includes(uid)) {
          ref.referrals.push(uid);
          ref.referralCount = ref.referrals.length;
          const settings = await getSettings();
          await grantAccess(refId, Math.round((settings.referral_hours || 3) * 3600));
        }
        const { persist } = await import('./db.js');
        // users already mutated via getUser objects — ensure save
        const dbMod = await import('./db.js');
        const db = await dbMod.getDb();
        db.users[String(uid)] = u;
        db.users[String(refId)] = ref;
        await dbMod.persist();
      }
    }
  }

  // joining bonus once
  const settings = await getSettings();
  const u = await getUser(uid);
  if (!u.joiningBonusClaimed && !isAdmin(uid)) {
    u.joiningBonusClaimed = true;
    const dbMod = await import('./db.js');
    const db = await dbMod.getDb();
    db.users[String(uid)] = u;
    await dbMod.persist();
    if ((settings.joining_bonus_hours || 0) > 0) {
      await grantAccess(uid, Math.round(settings.joining_bonus_hours * 3600));
    }
  }

  if (!(await gate(ctx))) return;

  const rem = isAdmin(uid) ? 'Unlimited ♾️' : formatRemaining(await remainingSeconds(uid));
  const link = `https://t.me/${BOT_USERNAME}?start=ref_${uid}`;
  await ctx.replyWithHTML(
    `👑 <b>Unknown OTP</b>\n\n` +
      `👋 Hii <b>${ctx.from.first_name || 'User'}</b>\n\n` +
      `⏳ <b>ACCESS:</b> <code>${rem}</code>\n\n` +
      `📢 <b>YOUR REFERRAL:</b>\n<code>${link}</code>\n\n` +
      `Tap menu below.`,
    mainKb(isAdmin(uid))
  );
});

bot.action('verify', async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (await allJoined(ctx)) {
    try { await ctx.deleteMessage(); } catch {}
    const uid = ctx.from.id;
    const rem = isAdmin(uid) ? 'Unlimited ♾️' : formatRemaining(await remainingSeconds(uid));
    await ctx.replyWithHTML(
      `✅ All channels joined!\n\n⏳ ACCESS: <code>${rem}</code>`,
      mainKb(isAdmin(uid))
    );
  } else {
    const st = await channelStatuses(ctx);
    await ctx.answerCbQuery('Join all channels first!', { show_alert: true }).catch(() => {});
    try {
      await ctx.editMessageCaption(statusCaption(ctx.from.first_name, st), {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard(joinKeyboard(st).inline_keyboard),
      });
    } catch {
      await ctx.replyWithHTML(
        statusCaption(ctx.from.first_name, st),
        Markup.inlineKeyboard(joinKeyboard(st).inline_keyboard)
      );
    }
  }
});

/* ---------- user menu ---------- */
bot.hears('❓ HELP', async (ctx) => {
  await ctx.replyWithHTML(
    `<b>Unknown OTP</b>\n\n` +
      `• Join required channels\n` +
      `• Buy access or refer friends\n` +
      `• GENERATE / MONITOR — live OTP from Firebase\n` +
      `• Admin manages Firebase list + UPI + packages`
  );
});

bot.hears('🔗 MY REFERRAL', async (ctx) => {
  const uid = ctx.from.id;
  await ensureUser(uid);
  const u = await getUser(uid);
  const settings = await getSettings();
  const link = `https://t.me/${BOT_USERNAME}?start=ref_${uid}`;
  await ctx.replyWithHTML(
    `🔗 <b>Referral</b>\n\n` +
      `<code>${link}</code>\n\n` +
      `Count: <b>${u.referralCount || 0}</b>\n` +
      `Reward: <b>${settings.referral_hours}h</b> per referral`
  );
});

bot.hears('💳 BUY ACCESS', async (ctx) => {
  if (!(await gate(ctx))) return;
  const pkgs = (await getPackages()).filter((p) => p.active !== false);
  if (!pkgs.length) {
    return ctx.reply('No packages yet. Ask admin.');
  }
  const rows = pkgs.map((p) => [
    Markup.button.callback(
      `${p.label || p.id} — ₹${p.price} / ${p.hours}h`,
      `buy:${p.id}`
    ),
  ]);
  await ctx.reply('💎 Choose package:', Markup.inlineKeyboard(rows));
});

bot.action(/^buy:(.+)$/, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const id = ctx.match[1];
  const pkg = (await getPackages()).find((p) => String(p.id) === String(id));
  if (!pkg) return ctx.reply('Package not found.');
  const upi = await getUpi();
  if (!upi.upi_id) return ctx.reply('UPI not configured. Contact admin.');

  const payUrl =
    `upi://pay?pa=${encodeURIComponent(upi.upi_id)}` +
    `&pn=${encodeURIComponent(upi.payee_name || 'Unknown OTP')}` +
    `&am=${Number(pkg.price).toFixed(2)}&cu=INR&tn=${encodeURIComponent('OTP-' + id)}`;
  const qrUrl =
    `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=10&data=${encodeURIComponent(payUrl)}`;

  const caption =
    `💳 <b>PAYMENT</b>\n\n` +
    `📦 ${pkg.label || id}\n` +
    `💰 ₹${pkg.price}\n` +
    `⏳ ${pkg.hours}h\n` +
    `🏦 UPI: <code>${upi.upi_id}</code>\n` +
    `🏷 Name: ${upi.payee_name || 'Unknown OTP'}\n\n` +
    `1) Scan QR / pay\n` +
    `2) SUBMIT PROOF — screenshot + 12-digit UTR in caption`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('✅ SUBMIT PROOF', `proof:${id}`)],
  ]);

  try {
    if (upi.qr_file_id) {
      await ctx.replyWithPhoto(upi.qr_file_id, { caption, parse_mode: 'HTML', ...kb });
    } else {
      await ctx.replyWithPhoto(qrUrl, { caption, parse_mode: 'HTML', ...kb });
    }
  } catch {
    await ctx.replyWithHTML(caption + `\n\n🔗 <code>${payUrl}</code>`, kb);
  }
});

bot.action(/^proof:(.+)$/, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).awaitProof = ctx.match[1];
  await ctx.reply('Send payment screenshot. Put 12-digit UTR in the caption.');
});

bot.on('photo', async (ctx) => {
  const uid = ctx.from.id;
  const s = sess(uid);

  // admin custom QR
  if (isAdmin(uid) && s.action === 'upi_qr') {
    const fileId = ctx.message.photo.at(-1).file_id;
    await setUpi({ qr_file_id: fileId });
    s.action = null;
    return ctx.reply('✅ Custom QR saved.', upiKb(await getUpi()));
  }

  // payment proof
  if (!s.awaitProof) return;
  const pkgId = s.awaitProof;
  s.awaitProof = null;
  const caption = ctx.message.caption || '';
  const utr = (caption.match(/\d{12}/) || [])[0];
  if (!utr) {
    return ctx.reply('❌ Caption me 12-digit UTR likho. Phir se photo bhejo.');
  }
  const pkg = (await getPackages()).find((p) => String(p.id) === String(pkgId));
  if (!pkg) return ctx.reply('Package missing.');
  const payId = `pay_${Date.now()}`;
  await savePayment(payId, {
    id: payId,
    user_id: uid,
    pkg_id: pkgId,
    hours: pkg.hours,
    price: pkg.price,
    utr,
    status: 'pending',
    photo: ctx.message.photo.at(-1).file_id,
    at: new Date().toISOString(),
  });
  await ctx.reply('✅ Proof submitted. Admin review karega.');
  for (const aid of ADMINS) {
    try {
      await ctx.telegram.sendPhoto(aid, ctx.message.photo.at(-1).file_id, {
        caption: `Payment #${payId}\nUser: ${uid}\nUTR: ${utr}\n₹${pkg.price} / ${pkg.hours}h`,
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback('✅ Approve', `payok:${payId}`),
            Markup.button.callback('❌ Reject', `payno:${payId}`),
          ],
        ]),
      });
    } catch {}
  }
});

bot.action(/^payok:(.+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  const pay = await getPayment(ctx.match[1]);
  if (!pay || pay.status !== 'pending') return ctx.reply('Already handled.');
  pay.status = 'approved';
  await savePayment(pay.id, pay);
  await grantAccess(pay.user_id, Math.round(Number(pay.hours) * 3600));
  await ctx.reply('Approved.');
  try {
    await ctx.telegram.sendMessage(pay.user_id, `✅ Payment approved. +${pay.hours}h access.`);
  } catch {}
});

bot.action(/^payno:(.+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  const pay = await getPayment(ctx.match[1]);
  if (!pay || pay.status !== 'pending') return ctx.reply('Already handled.');
  pay.status = 'rejected';
  await savePayment(pay.id, pay);
  await ctx.reply('Rejected.');
  try {
    await ctx.telegram.sendMessage(pay.user_id, '❌ Payment rejected.');
  } catch {}
});

/* ---------- monitor ---------- */
bot.hears('📡 GENERATE / MONITOR', async (ctx) => {
  if (!(await gate(ctx))) return;
  const uid = ctx.from.id;
  if (!(await hasAccess(uid, ADMINS))) {
    return ctx.replyWithHTML(
      '⛔ Access expired.\nBuy a package or use referral.\n/start'
    );
  }
  monitors.set(uid, true);
  const fbs = await listFirebases();
  await ctx.replyWithHTML(
    `📡 <b>Monitor ON</b>\nFirebases: <b>${fbs.length}</b>\nNew OTPs will be sent here.\n\nSend /stopmon to stop.`
  );
});

bot.command('stopmon', async (ctx) => {
  monitors.delete(ctx.from.id);
  await ctx.reply('Monitor stopped.');
});

/* ---------- admin ---------- */
bot.hears('⚙️ ADMIN', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.reply('⛔ Admin only.');
  await ctx.reply('🛠 Admin Panel', adminKb());
});

bot.command('admin', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.reply('⛔ Admin only.');
  await ctx.reply('🛠 Admin Panel', adminKb());
});

bot.action('adm_back', async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  if (!isAdmin(ctx.from.id)) return;
  await ctx.editMessageText('🛠 Admin Panel', adminKb()).catch(() =>
    ctx.reply('🛠 Admin Panel', adminKb())
  );
});

bot.action('adm_fb_add', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).action = 'fb_add';
  await ctx.reply('Send Firebase URL (*.firebaseio.com or *.firebasedatabase.app)');
});

bot.action('adm_fb_bulk', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).action = 'fb_bulk';
  await ctx.reply('Send multiple Firebase URLs (one per line)');
});

bot.action('adm_fb_list', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  const fbs = await listFirebases();
  if (!fbs.length) return ctx.reply('No firebases.');
  const rows = fbs.map((f) => [
    Markup.button.callback(`🗑 ${f.label || f.id}`, `fbdel:${f.id}`),
  ]);
  await ctx.reply(`Firebases (${fbs.length}):\n` + fbs.map((f) => `• ${f.url}`).join('\n'), {
    ...Markup.inlineKeyboard(rows),
  });
});

bot.action(/^fbdel:(.+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  await removeFirebase(ctx.match[1]);
  await ctx.reply('Removed.');
});

bot.action('adm_gift', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).action = 'gift';
  await ctx.reply('Send: <user_id> <hours>\nExample: 123456 24');
});

bot.action('adm_pkgs', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  const pkgs = await getPackages();
  const lines = pkgs.map((p) => `• ${p.id} | ${p.label} | ₹${p.price} | ${p.hours}h`).join('\n') || '(none)';
  await ctx.reply(
    `Packages:\n${lines}\n\nAdd: send\naddpkg|id|label|price|hours\nRemove: delpkg|id`,
    Markup.inlineKeyboard([[Markup.button.callback('⬅️ Admin', 'adm_back')]])
  );
  sess(ctx.from.id).action = 'pkg_edit';
});

bot.action('adm_upi', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  const upi = await getUpi();
  await ctx.reply(
    `💳 UPI Settings\n\nUPI: ${upi.upi_id || 'Not set'}\nPayee: ${upi.payee_name}\nCustom QR: ${upi.qr_file_id ? 'Yes' : 'No'}`,
    upiKb(upi)
  );
});

bot.action('upi_set', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).action = 'upi_set';
  await ctx.reply('Send UPI ID (name@upi)');
});

bot.action('upi_name', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).action = 'upi_name';
  await ctx.reply('Send payee / receiver name');
});

bot.action('upi_qr', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).action = 'upi_qr';
  await ctx.reply('Send QR image (photo)');
});

bot.action('upi_rm', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  await setUpi({ upi_id: '' });
  await ctx.reply('UPI removed.', upiKb(await getUpi()));
});

bot.action('upi_qr_rm', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  await setUpi({ qr_file_id: '' });
  await ctx.reply('Custom QR removed.', upiKb(await getUpi()));
});

bot.action('adm_ref_h', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).action = 'ref_h';
  await ctx.reply('Send referral hours (number)');
});

bot.action('adm_join_h', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).action = 'join_h';
  await ctx.reply('Send joining bonus hours (number)');
});

bot.action('adm_bc', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  sess(ctx.from.id).action = 'bc';
  await ctx.reply('Send broadcast message text');
});

bot.action('adm_ch', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  const ch = await getChannels();
  const lines = ch.map((c, i) => `${i}. ${c.label} (${c.id})`).join('\n') || '(none)';
  await ctx.reply(
    `Force-join channels:\n${lines}\n\nAdd: chadd|@id|Label|https://t.me/...\nDel: chdel|index`
  );
  sess(ctx.from.id).action = 'ch_edit';
});

bot.action('adm_captcha', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  const s = await getSettings();
  s.captcha_enabled = !s.captcha_enabled;
  await setSettings({ captcha_enabled: s.captcha_enabled });
  await ctx.reply(`Captcha: ${s.captcha_enabled ? 'ON' : 'OFF'}`);
});

bot.action('adm_maint', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  const s = await getSettings();
  s.maintenance = !s.maintenance;
  await setSettings({ maintenance: s.maintenance });
  await ctx.reply(`Maintenance: ${s.maintenance ? 'ON' : 'OFF'}`);
});

bot.action('adm_stats', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  await ctx.answerCbQuery().catch(() => {});
  const fbs = await listFirebases();
  const users = await allUserIds();
  const pkgs = await getPackages();
  await ctx.reply(
    `📊 Stats\nUsers: ${users.length}\nFirebases: ${fbs.length}\nPackages: ${pkgs.length}\nMonitors: ${monitors.size}`
  );
});

/* ---------- backup ---------- */
bot.command('getbackup', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.reply('⛔ Admin only.');
  const data = await exportRaw();
  const buf = Buffer.from(JSON.stringify(data, null, 2), 'utf8');
  await ctx.replyWithDocument({
    source: buf,
    filename: `unknown_otp_backup_${Date.now()}.json`,
  });
});

bot.command('addbackup', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.reply('⛔ Admin only.');
  sess(ctx.from.id).action = 'backup';
  await ctx.reply('Send backup .json file now. /cancelbackup to cancel.');
});

bot.command('cancelbackup', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  sess(ctx.from.id).action = null;
  await ctx.reply('Cancelled.');
});

bot.on('document', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  if (sess(ctx.from.id).action !== 'backup') return;
  sess(ctx.from.id).action = null;
  try {
    const file = await ctx.telegram.getFile(ctx.message.document.file_id);
    const url = `https://api.telegram.org/file/bot${BOT_TOKEN}/${file.file_path}`;
    const res = await fetch(url);
    const text = await res.text();
    const data = JSON.parse(text);
    await importRaw(data);
    await ctx.reply('✅ Backup restored.');
  } catch (e) {
    await ctx.reply(`❌ Restore failed: ${e.message}`);
  }
});

/* ---------- text router for admin actions ---------- */
bot.on('text', async (ctx) => {
  const uid = ctx.from.id;
  if (!isAdmin(uid)) return;
  const s = sess(uid);
  const text = (ctx.message.text || '').trim();
  if (!s.action) return;
  if (text.startsWith('/')) return;

  try {
    if (s.action === 'fb_add') {
      s.action = null;
      const row = await addFirebase(text);
      return ctx.reply(`✅ Added ${row.url}`);
    }
    if (s.action === 'fb_bulk') {
      s.action = null;
      const urls = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const { added, errors } = await addFirebaseBulk(urls);
      return ctx.reply(`Added: ${added.length}\nErrors:\n${errors.join('\n') || 'none'}`);
    }
    if (s.action === 'gift') {
      s.action = null;
      const [idStr, hStr] = text.split(/\s+/);
      const tid = Number(idStr);
      const hours = Number(hStr);
      if (!tid || !hours) return ctx.reply('Format: user_id hours');
      await grantAccess(tid, Math.round(hours * 3600));
      return ctx.reply(`✅ Gifted ${hours}h to ${tid}`);
    }
    if (s.action === 'upi_set') {
      s.action = null;
      if (!/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(text)) {
        return ctx.reply('Invalid UPI');
      }
      await setUpi({ upi_id: text });
      return ctx.reply(`✅ UPI: ${text}`, upiKb(await getUpi()));
    }
    if (s.action === 'upi_name') {
      s.action = null;
      await setUpi({ payee_name: text.slice(0, 64) });
      return ctx.reply(`✅ Payee: ${text.slice(0, 64)}`, upiKb(await getUpi()));
    }
    if (s.action === 'ref_h') {
      s.action = null;
      const h = Number(text.replace(',', '.'));
      if (!(h >= 0)) return ctx.reply('Invalid number');
      await setSettings({ referral_hours: h });
      return ctx.reply(`✅ Referral hours: ${h}`);
    }
    if (s.action === 'join_h') {
      s.action = null;
      const h = Number(text.replace(',', '.'));
      if (!(h >= 0)) return ctx.reply('Invalid number');
      await setSettings({ joining_bonus_hours: h });
      return ctx.reply(`✅ Joining bonus: ${h}h`);
    }
    if (s.action === 'bc') {
      s.action = null;
      const users = await allUserIds();
      let ok = 0;
      for (const id of users) {
        try {
          await ctx.telegram.sendMessage(id, text);
          ok++;
        } catch {}
      }
      return ctx.reply(`Broadcast done: ${ok}/${users.length}`);
    }
    if (s.action === 'pkg_edit') {
      if (text.startsWith('addpkg|')) {
        const [, id, label, price, hours] = text.split('|');
        const pkgs = await getPackages();
        pkgs.push({
          id: id || `p_${Date.now()}`,
          label: label || id,
          price: Number(price) || 0,
          hours: Number(hours) || 1,
          active: true,
        });
        await savePackages(pkgs);
        s.action = null;
        return ctx.reply('Package added.');
      }
      if (text.startsWith('delpkg|')) {
        const id = text.split('|')[1];
        let pkgs = await getPackages();
        pkgs = pkgs.filter((p) => String(p.id) !== String(id));
        await savePackages(pkgs);
        s.action = null;
        return ctx.reply('Package removed.');
      }
    }
    if (s.action === 'ch_edit') {
      if (text.startsWith('chadd|')) {
        const parts = text.split('|');
        await addChannel({
          id: parts[1],
          label: parts[2] || parts[1],
          url: parts[3] || `https://t.me/${String(parts[1] || '').replace(/^@/, '')}`,
        });
        s.action = null;
        return ctx.reply('Channel added.');
      }
      if (text.startsWith('chdel|')) {
        await removeChannel(Number(text.split('|')[1]));
        s.action = null;
        return ctx.reply('Channel removed.');
      }
    }
  } catch (e) {
    s.action = null;
    await ctx.reply(`Error: ${e.message}`);
  }
});

/* ---------- seed default channel if empty ---------- */
async function seed() {
  const ch = await getChannels();
  if (!ch.length) {
    const envCh = process.env.FORCE_CHANNELS || '';
    if (envCh) {
      const list = envCh.split(',').map((item) => {
        const [id, label, url] = item.split('|').map((s) => s.trim());
        return {
          id,
          label: label || id,
          url: url || `https://t.me/${id.replace(/^@/, '')}`,
        };
      });
      await setChannels(list);
    } else {
      await setChannels([
        {
          id: '@UNKOWN_LOOTERS',
          label: '@UNKOWN_LOOTERS',
          url: 'https://t.me/UNKOWN_LOOTERS',
        },
      ]);
    }
  }
  const pkgs = await getPackages();
  if (!pkgs.length) {
    await savePackages([
      { id: 'p1', label: '1 Day', price: 49, hours: 24, active: true },
      { id: 'p2', label: '3 Days', price: 99, hours: 72, active: true },
      { id: 'p3', label: '7 Days', price: 199, hours: 168, active: true },
    ]);
  }
}

/* ---------- OTP push to monitors ---------- */
startPollLoop(async (item) => {
  if (!monitors.size) return;
  const msg =
    `🔐 <b>OTP</b>\n` +
    `<code>${item.otp}</code>\n\n` +
    `${(item.text || '').slice(0, 200)}\n` +
    `📡 ${item.fb.label || item.fb.id}`;
  for (const uid of monitors.keys()) {
    if (!(await hasAccess(uid, ADMINS))) {
      monitors.delete(uid);
      continue;
    }
    try {
      await bot.telegram.sendMessage(uid, msg, { parse_mode: 'HTML' });
    } catch {}
  }
}, 3000);

seed().then(() => {
  bot.launch().then(() => {
    console.log('Unknown OTP bot online');
    console.log('Admins:', ADMINS);
  });
});

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
