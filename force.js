/**
 * UNKNOWN OTP — Force Join (public + private)
 * Public: real membership via getChatMember
 * Private: join-request recorded = fulfilled (no admin approval needed)
 */
import { getForceJoinChannels } from './db.js';

/** chatId -> Set of userIds who sent join request */
const pendingRequests = new Map();

export function markJoinRequest(chatId, userId) {
  const key = String(chatId);
  if (!pendingRequests.has(key)) pendingRequests.set(key, new Set());
  pendingRequests.get(key).add(Number(userId));
}

export function hasJoinRequest(chatId, userId) {
  const set = pendingRequests.get(String(chatId));
  return !!(set && set.has(Number(userId)));
}

export function isPrivateChannel(ch) {
  if (!ch) return false;
  if (ch.private === true || ch.request === true) return true;
  const id = String(ch.id || '');
  const url = String(ch.url || '');
  if (id.startsWith('-100') || /^-?\d+$/.test(id)) return true;
  if (url.includes('t.me/+') || url.includes('joinchat/')) return true;
  return false;
}

export async function isMember(ctx, chatId) {
  try {
    const m = await ctx.telegram.getChatMember(chatId, ctx.from.id);
    return ['creator', 'administrator', 'member', 'restricted'].includes(m.status);
  } catch {
    return false;
  }
}

/**
 * Per-channel status for one user.
 * Returns { id, title, url, private, status, statusLabel }
 * status: 'joined' | 'not_joined' | 'request_sent' | 'not_requested'
 */
export async function channelStatuses(ctx) {
  const channels = await getForceJoinChannels();
  const out = [];
  for (const ch of channels) {
    const priv = isPrivateChannel(ch);
    let status;
    let statusLabel;
    if (priv) {
      const member = await isMember(ctx, ch.id);
      const req = hasJoinRequest(ch.id, ctx.from.id);
      if (member || req) {
        status = 'request_sent';
        statusLabel = member ? '✅ JOINED' : '✅ REQUEST SENT';
      } else {
        status = 'not_requested';
        statusLabel = '⏳ NOT REQUESTED';
      }
    } else {
      const member = await isMember(ctx, ch.id);
      if (member) {
        status = 'joined';
        statusLabel = '✅ JOINED';
      } else {
        status = 'not_joined';
        statusLabel = '❌ NOT JOINED';
      }
    }
    out.push({
      id: ch.id,
      title: ch.title || ch.id,
      url: ch.url || (String(ch.id).startsWith('@') ? `https://t.me/${String(ch.id).slice(1)}` : ''),
      private: priv,
      status,
      statusLabel,
    });
  }
  return out;
}

export async function allJoined(ctx) {
  const statuses = await channelStatuses(ctx);
  if (!statuses.length) return true;
  return statuses.every((s) =>
    s.private
      ? s.status === 'request_sent' || s.status === 'joined'
      : s.status === 'joined'
  );
}

/** HTML status table + caption */
export function forceJoinCaptionHtml(firstName, statuses) {
  const name = (firstName || 'User').replace(/[<>&]/g, '');
  const rows = statuses
    .map(
      (s, i) =>
        `<tr><td>${i + 1}. ${s.title}</td><td><b>${s.statusLabel}</b></td></tr>`
    )
    .join('');
  return `
<h1>🔒 CHANNEL JOIN REQUIRED</h1>
<p>Welcome <b>${name}</b></p>
<p>━━━━━━━━━━━━━━━━━━━━━━━</p>
<p><b>UNKNOWN OTP</b> · Official: @UNKNOWNxLOOTERS</p>
<p>Join / request every channel below, then tap <b>CHECK JOIN</b>.</p>
<table bordered striped>
<tr><th>Channel</th><th>Status</th></tr>
${rows}
</table>
<p>Public → must JOIN · Private → REQUEST SENT is enough</p>
`;
}

/** Plain HTML (non-rich) fallback */
export function forceJoinCaptionText(firstName, statuses) {
  const name = firstName || 'User';
  const lines = [
    '🔒 <b>CHANNEL JOIN REQUIRED</b>',
    '━━━━━━━━━━━━━━━━━━━━',
    `👋 Welcome <b>${esc(name)}</b>`,
    '',
    '<b>UNKNOWN OTP</b>',
    'Official: @UNKNOWNxLOOTERS',
    '',
    '<b>Status</b>',
  ];
  statuses.forEach((s, i) => {
    lines.push(`${i + 1}. ${esc(s.title)} — <b>${s.statusLabel}</b>`);
  });
  lines.push('');
  lines.push('Public → JOIN  ·  Private → REQUEST SENT');
  lines.push('Then tap <b>CHECK JOIN</b>');
  return lines.join('\n');
}

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Inline keyboard: JOIN/REQUEST urls + CHECK JOIN */
export function joinKeyboardFromStatuses(statuses) {
  const rows = statuses.map((s) => {
    if (s.status === 'joined' || s.status === 'request_sent') {
      return [{ text: `${s.statusLabel} · ${s.title}`.slice(0, 64), callback_data: 'fj_ok' }];
    }
    const label = s.private ? `📩 REQUEST · ${s.title}` : `📢 JOIN · ${s.title}`;
    if (s.url) return [{ text: label.slice(0, 64), url: s.url }];
    return [{ text: label.slice(0, 64), callback_data: 'verify' }];
  });
  rows.push([{ text: '✅ CHECK JOIN', callback_data: 'verify' }]);
  return { inline_keyboard: rows };
}

export async function buildForceJoinUI(ctx) {
  const statuses = await channelStatuses(ctx);
  return {
    statuses,
    text: forceJoinCaptionText(ctx.from.first_name, statuses),
    htmlRich: forceJoinCaptionHtml(ctx.from.first_name, statuses),
    keyboard: joinKeyboardFromStatuses(statuses),
    ok: statuses.length === 0 || statuses.every((s) =>
      s.private
        ? s.status === 'request_sent' || s.status === 'joined'
        : s.status === 'joined'
    ),
  };
}
