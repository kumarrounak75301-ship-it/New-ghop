import { Markup } from 'telegraf';

export function mainMenuKb() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🔢 GENERATE NUMBER', 'generate_number')],
    [
      Markup.button.callback('💎 BUY ACCESS', 'buy_packages'),
      Markup.button.callback('🎁 REFER', 'refer_info'),
    ],
    [
      Markup.button.callback('📊 MY STATUS', 'my_status'),
      Markup.button.callback('❓ HELP', 'help'),
    ],
    [Markup.button.callback('⚙️ ADMIN PANEL', 'admin')],
  ]);
}

export function adminPanelKb(settings = {}) {
  const maint = settings.maintenance ? '🟢 TURN BOT ON' : '🔴 TURN BOT OFF';
  const captcha = settings.captcha ? '🔓 CAPTCHA OFF' : '🔐 CAPTCHA ON';
  return Markup.inlineKeyboard([
    [Markup.button.callback('➕ ADD FIREBASE', 'adm_add_fb')],
    [Markup.button.callback('🔥 MANAGE FIREBASES', 'adm_list_fb')],
    [Markup.button.callback('📈 BOT STATISTICS', 'adm_stats')],
    [Markup.button.callback('🎁 GIFT ACCESS', 'adm_gift')],
    [Markup.button.callback('💎 BUY PACKAGES', 'adm_packages')],
    [Markup.button.callback('⏱ REFERRAL HOURS', 'adm_ref_hours')],
    [Markup.button.callback('🎉 JOINING BONUS', 'adm_join_bonus')],
    [Markup.button.callback('💳 UPI / QR / PAYEE', 'adm_upi')],
    [Markup.button.callback('📢 BROADCAST', 'adm_broadcast')],
    [Markup.button.callback(maint, 'adm_toggle_maint')],
    [Markup.button.callback(captcha, 'adm_toggle_captcha')],
    [Markup.button.callback('📌 ADD FORCE JOIN CHANNEL', 'adm_add_channel')],
    [Markup.button.callback('🛡 FORCE JOIN CHANNELS', 'adm_channels')],
    [Markup.button.callback('⬅️ CLOSE', 'adm_close')],
  ]);
}

export function upiKb(upi) {
  const rows = [];
  if (upi.upi_id) {
    rows.push([Markup.button.callback('✏️ CHANGE UPI', 'adm_upi_set')]);
    rows.push([Markup.button.callback('🗑 REMOVE UPI', 'adm_upi_remove')]);
  } else {
    rows.push([Markup.button.callback('➕ SET UPI', 'adm_upi_set')]);
  }
  rows.push([Markup.button.callback(`👤 PAYEE: ${(upi.payee_name || 'UNKNOWN OTP').slice(0, 18)}`, 'adm_payee_set')]);
  if (upi.qr_file_id) {
    rows.push([Markup.button.callback('📷 CHANGE QR', 'adm_qr_set')]);
    rows.push([Markup.button.callback('🗑 REMOVE QR', 'adm_qr_remove')]);
  } else {
    rows.push([Markup.button.callback('📷 ADD QR PHOTO', 'adm_qr_set')]);
  }
  rows.push([Markup.button.callback('⬅️ ADMIN PANEL', 'admin')]);
  return Markup.inlineKeyboard(rows);
}

export function devicesKb(devices, page = 0, perPage = 8) {
  const start = page * perPage;
  const slice = devices.slice(start, start + perPage);
  const rows = slice.map((d) => [
    Markup.button.callback(
      `${d.online ? '🟢' : '🔴'} ${d.phone || d.name}`.slice(0, 40),
      `dev:${d.id}`,
    ),
  ]);
  const nav = [];
  if (page > 0) nav.push(Markup.button.callback('⬅️ Prev', `devpage:${page - 1}`));
  if (start + perPage < devices.length) nav.push(Markup.button.callback('Next ➡️', `devpage:${page + 1}`));
  if (nav.length) rows.push(nav);
  rows.push([Markup.button.callback('🔄 REFRESH', 'generate_number')]);
  rows.push([Markup.button.callback('⬅️ MENU', 'menu')]);
  return Markup.inlineKeyboard(rows);
}

export function deviceViewKb(deviceId) {
  return Markup.inlineKeyboard([
    [Markup.button.callback('📩 LAST SMS', `sms:${deviceId}`)],
    [Markup.button.callback('📡 START MONITOR', `smsmon:${deviceId}`)],
    [Markup.button.callback('⏹ STOP MONITOR', `smsmon_stop:${deviceId}`)],
    [Markup.button.callback('⬅️ DEVICES', 'generate_number')],
  ]);
}

export function packagesKb(packages) {
  const rows = packages
    .filter((p) => p.active !== false)
    .map((p) => [Markup.button.callback(p.label || `₹${p.price} — ${p.hours}h`, `buy:${p.id}`)]);
  rows.push([Markup.button.callback('⬅️ MENU', 'menu')]);
  return Markup.inlineKeyboard(rows);
}

export function paymentKb(pkgId) {
  return Markup.inlineKeyboard([
    [Markup.button.callback('📤 SUBMIT PROOF', `buy_submit:${pkgId}`)],
    [Markup.button.callback('⬅️ PACKAGES', 'buy_packages')],
  ]);
}

export function payActionKb(payId) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('✅ APPROVE', `pay_ok:${payId}`),
      Markup.button.callback('❌ REJECT', `pay_no:${payId}`),
    ],
  ]);
}
