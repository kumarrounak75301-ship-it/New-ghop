import { Markup } from 'telegraf';

export function mainKeyboard() {
  return Markup.keyboard([
    ['🔢 GET NUMBER', '💳 BUY ACCESS'],
    ['👨‍💻 DEVELOPER', '📊 TRAFFIC'],
    ['❓ HELP', '⚙️ ADMIN PANEL'],
  ]).resize();
}

export function adminKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('📊 Statistics', 'adm_stats')],
    [Markup.button.callback('📢 Broadcast', 'adm_broadcast')],
    [
      Markup.button.callback('➕ Add Numbers', 'adm_add'),
      Markup.button.callback('🗑 Delete Numbers', 'adm_del'),
    ],
    [
      Markup.button.callback('🔗 Force Join', 'adm_fj'),
      Markup.button.callback('🔥 Firebase', 'adm_fb'),
    ],
    [
      Markup.button.callback('🎁 Gift Access', 'adm_gift'),
      Markup.button.callback('📦 Packages', 'adm_pkg'),
    ],
    [
      Markup.button.callback('💰 Payment', 'adm_pay'),
      Markup.button.callback('⬅️ Close', 'adm_close'),
    ],
  ]);
}

export function deleteCountriesKeyboard(countries) {
  const rows = [];
  for (const c of countries) {
    rows.push([Markup.button.callback(`🗑 ${c}`, `del_c:${c}`)]);
  }
  rows.push([Markup.button.callback('⬅️ Back', 'adm_back')]);
  return Markup.inlineKeyboard(rows);
}

export function forceJoinAdminKeyboard(channels) {
  const rows = (channels || []).map((c, i) => [
    Markup.button.callback(
      `${c.private ? '🔒' : '📢'} ${c.title || c.id}`,
      `fj_info:${i}`
    ),
    Markup.button.callback('🗑', `fj_rm:${i}`),
  ]);
  rows.push([Markup.button.callback('➕ Add Channel', 'adm_fj_add')]);
  rows.push([Markup.button.callback('⬅️ Back', 'adm_back')]);
  return Markup.inlineKeyboard(rows);
}
