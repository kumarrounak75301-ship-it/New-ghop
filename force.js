import { Markup } from 'telegraf';
import { getChannels } from './db.js';

const MEMBER = new Set(['creator', 'administrator', 'member', 'restricted']);

export async function isMember(ctx, chatId) {
  try {
    const m = await ctx.telegram.getChatMember(chatId, ctx.from.id);
    return MEMBER.has(m.status);
  } catch {
    return false;
  }
}

/** Returns [{ channel, joined }] for live status table */
export async function getChannelStatus(ctx) {
  const channels = await getChannels();
  const rows = [];
  for (const ch of channels) {
    const joined = await isMember(ctx, ch.id);
    rows.push({ channel: ch, joined });
  }
  return rows;
}

export async function allJoined(ctx) {
  const rows = await getChannelStatus(ctx);
  if (!rows.length) return true;
  return rows.every((r) => r.joined);
}

export function buildForceJoinText(firstName, statusRows) {
  const name = (firstName || 'User').replace(/[<>&]/g, '');
  let text =
    `🛡 <b>CHANNEL JOIN REQUIRED</b>\n\n` +
    `👋 Hi <b>${name}</b>!\n\n` +
    `📢 Join all channels below, then tap <b>CHECK MEMBERSHIP</b>\n`;

  if (statusRows && statusRows.length) {
    text += `\n<b>📊 LIVE JOIN STATUS</b>\n<pre>`;
    for (const { channel, joined } of statusRows) {
      const label = String(channel.label || channel.id).slice(0, 28);
      text += `${joined ? '✅ JOINED    ' : '❌ NOT JOINED'} | ${label}\n`;
    }
    text += `</pre>`;
    const ok = statusRows.filter((r) => r.joined).length;
    text += `\n📈 <b>${ok}/${statusRows.length}</b> channels joined`;
  }
  return text;
}

export function forceJoinKeyboard(statusRows) {
  const rows = [];
  for (const { channel, joined } of statusRows || []) {
    if (joined) continue;
    if (channel.url) {
      rows.push([Markup.button.url(`📢 JOIN ${channel.label || 'Channel'}`, channel.url)]);
    }
  }
  rows.push([Markup.button.callback('✅ CHECK MEMBERSHIP', 'force_verify')]);
  return Markup.inlineKeyboard(rows);
}
