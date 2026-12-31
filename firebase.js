// Firebase Realtime DB SMS poller (no external OTP API)
import fetch from 'node-fetch';
import { listFirebases, getSeenKey, markSeen } from './db.js';

const OTP_RE = [
  /\b(?:OTP|code|verification|verify|login|passcode)\D{0,20}(\d{4,8})\b/i,
  /\b(\d{4,8})\b(?:\D{0,20})(?:OTP|code|verification|verify|login)/i,
  /\b(\d{4,8})\b/,
];

export function extractOtp(text) {
  const s = String(text || '');
  for (const re of OTP_RE) {
    const m = s.match(re);
    if (m) return m[1];
  }
  return null;
}

function toJsonUrl(base) {
  let u = base.trim().replace(/\/$/, '');
  if (!u.endsWith('.json')) {
    // try common SMS paths
    return [
      `${u}/.json`,
      `${u}/sms/.json`,
      `${u}/messages/.json`,
      `${u}/data/.json`,
    ];
  }
  return [u];
}

async function fetchNode(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function walkMessages(node, out = [], path = '') {
  if (node == null) return out;
  if (typeof node === 'string') {
    out.push({ path, text: node });
    return out;
  }
  if (typeof node !== 'object') return out;
  // common shapes: { body, message, sms, text, content }
  const text =
    node.body || node.message || node.sms || node.text || node.content || node.msg;
  if (typeof text === 'string' && text.length > 3) {
    out.push({
      path,
      text,
      from: node.from || node.sender || node.address || '',
      ts: node.timestamp || node.time || node.date || 0,
    });
  }
  for (const [k, v] of Object.entries(node)) {
    if (v && typeof v === 'object') walkMessages(v, out, path ? `${path}/${k}` : k);
  }
  return out;
}

/**
 * Poll all firebases once. Yields { fb, otp, text, key } for new OTPs.
 */
export async function pollOnce() {
  const fbs = await listFirebases();
  const found = [];
  for (const fb of fbs) {
    const urls = toJsonUrl(fb.url);
    let data = null;
    for (const u of urls) {
      data = await fetchNode(u);
      if (data != null) break;
    }
    if (data == null) continue;
    const msgs = walkMessages(data);
    for (const m of msgs.slice(-30)) {
      const otp = extractOtp(m.text);
      if (!otp) continue;
      const key = `${m.path}|${otp}|${String(m.text).slice(0, 40)}`;
      if (await getSeenKey(fb.id, key)) continue;
      await markSeen(fb.id, key);
      found.push({
        fb,
        otp,
        text: m.text,
        from: m.from,
        key,
      });
    }
  }
  return found;
}

export function startPollLoop(onOtp, intervalMs = 3000) {
  let stopped = false;
  (async () => {
    while (!stopped) {
      try {
        const items = await pollOnce();
        for (const item of items) {
          try {
            await onOtp(item);
          } catch (e) {
            console.error('[firebase] onOtp', e.message);
          }
        }
      } catch (e) {
        console.error('[firebase] poll', e.message);
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  })();
  return () => {
    stopped = true;
  };
}
