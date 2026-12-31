// Force-join with per-channel status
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

/** @returns {{ channel, joined }[]} */
export async function channelStatuses(ctx) {
  const channels = await getChannels();
  const out = [];
  for (const c of channels) {
    const joined = await isMember(ctx, c.id);
    out.push({ channel: c, joined });
  }
  return out;
}

export async function allJoined(ctx) {
  const st = await channelStatuses(ctx);
  if (!st.length) return true;
  return st.every((s) => s.joined);
}

export function statusCaption(firstName, statuses) {
  const name = (firstName || 'User').replace(/[<>&]/g, '');
  const lines = [
    `🛡 <b>Unknown OTP — JOIN REQUIRED</b>`,
    ``,
    `👋 Hi <b>${name}</b>!`,
    ``,
    `<b>CHANNEL STATUS</b>`,
  ];
  if (statuses?.length) {
    for (const { channel, joined } of statuses) {
      const icon = joined ? '✅' : '❌';
      const label = (channel.label || channel.id || 'channel').replace(/[<>&]/g, '');
      lines.push(`${icon} <code>${label}</code> — ${joined ? 'Joined' : 'Not joined'}`);
    }
  } else {
    lines.push(`(no channels configured)`);
  }
  lines.push(``, `Join every ❌ channel, then tap <b>CHECK MEMBERSHIP</b>`);
  return lines.join('\n');
}

export function joinKeyboard(statuses) {
  const rows = [];
  const list = statuses?.length
    ? statuses.filter((s) => !s.joined).map((s) => s.channel)
    : [];
  for (const c of list) {
    if (c.url) {
      rows.push([{ text: `❌ JOIN ${c.label || c.id}`, url: c.url }]);
    }
  }
  rows.push([{ text: '✅ CHECK MEMBERSHIP', callback_data: 'verify' }]);
  return { inline_keyboard: rows };
}

export function fullJoinKeyboard(channels) {
  const rows = (channels || []).map((c) =>
    c.url ? [{ text: `JOIN ${c.label || c.id}`, url: c.url }] : null
  ).filter(Boolean);
  rows.push([{ text: '✅ CHECK MEMBERSHIP', callback_data: 'verify' }]);
  return { inline_keyboard: rows };
}
