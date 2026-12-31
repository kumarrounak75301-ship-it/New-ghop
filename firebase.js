import fetch from 'node-fetch';

const TIMEOUT = 10000;
const MSGS_LIMIT = 5;

function normalizeUrl(url) {
  let u = String(url || '').trim().replace(/\/+$/, '');
  if (!u) return null;
  if (!u.startsWith('http')) u = 'https://' + u;
  if (!u.includes('firebaseio.com') && !u.includes('firebasedatabase.app')) return null;
  return u;
}

async function fbGet(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (!text || text === 'null') return null;
    return JSON.parse(text);
  } finally {
    clearTimeout(t);
  }
}

function isOnline(info) {
  if (!info || typeof info !== 'object') return false;
  const s = String(info.status || info.state || info.connection || '').toLowerCase();
  if (['online', 'connected', 'active', 'true', '1'].includes(s)) return true;
  if (info.online === true || info.isOnline === true) return true;
  const last = info.lastSeen || info.last_seen || info.updatedAt;
  if (last) {
    const ts = typeof last === 'number' ? last : Date.parse(last);
    if (!Number.isNaN(ts) && Date.now() - ts < 5 * 60 * 1000) return true;
  }
  return false;
}

function deviceName(info, id) {
  if (!info || typeof info !== 'object') return id.slice(0, 12);
  for (const k of ['modelName', 'model', 'deviceName', 'name', 'phoneModel']) {
    if (info[k]) return String(info[k]).slice(0, 40);
  }
  return id.slice(0, 12);
}

function extractPhone(info) {
  if (!info || typeof info !== 'object') return '';
  for (const k of ['phone', 'phoneNumber', 'number', 'msisdn', 'simNumber']) {
    if (info[k]) return String(info[k]);
  }
  return '';
}

/** Fetch devices from one Firebase RTDB URL */
export async function fetchDevicesFromOne(fbUrl, fbTag, { onlyOnline = false, max = 80 } = {}) {
  const base = normalizeUrl(fbUrl);
  if (!base) return [];
  const out = [];
  try {
    // Common paths used by SMS panels
    const paths = ['/clients.json', '/devices.json', '/phones.json', '/.json'];
    let data = null;
    for (const p of paths) {
      try {
        data = await fbGet(base + p);
        if (data && typeof data === 'object') break;
      } catch {
        /* try next */
      }
    }
    if (!data || typeof data !== 'object') return [];

    // If root has clients/devices nested
    if (data.clients && typeof data.clients === 'object') data = data.clients;
    else if (data.devices && typeof data.devices === 'object') data = data.devices;

    for (const [cid, info] of Object.entries(data)) {
      if (!info || typeof info !== 'object') continue;
      if (cid.startsWith('.') || cid === 'messages' || cid === 'sms') continue;
      const online = isOnline(info);
      if (onlyOnline && !online) continue;
      out.push({
        id: `${fbTag}|${cid}`,
        cid,
        fbUrl: base,
        fbTag,
        name: deviceName(info, cid),
        phone: extractPhone(info),
        online,
        raw: info,
      });
      if (out.length >= max) break;
    }
  } catch (e) {
    console.warn('[FB]', fbTag, e.message);
  }
  return out;
}

export async function fetchAllDevices(firebases, opts = {}) {
  const lists = await Promise.all(
    firebases.map((f) => fetchDevicesFromOne(f.url, f.tag, opts)),
  );
  return lists.flat();
}

function newestMessages(msgs, limit = MSGS_LIMIT) {
  if (!msgs) return [];
  let arr = [];
  if (Array.isArray(msgs)) {
    arr = msgs.map((m, i) => ({ key: String(i), ...m }));
  } else if (typeof msgs === 'object') {
    arr = Object.entries(msgs).map(([key, m]) => ({ key, ...(m || {}) }));
  }
  arr.sort((a, b) => {
    const ta = a.timestamp || a.time || a.date || a.createdAt || 0;
    const tb = b.timestamp || b.time || b.date || b.createdAt || 0;
    return (typeof tb === 'number' ? tb : Date.parse(tb) || 0) -
      (typeof ta === 'number' ? ta : Date.parse(ta) || 0);
  });
  return arr.slice(0, limit);
}

export async function fetchLastSms(fbUrl, deviceCid, limit = MSGS_LIMIT) {
  const base = normalizeUrl(fbUrl);
  if (!base) return [];
  const paths = [
    `/clients/${deviceCid}/messages.json`,
    `/clients/${deviceCid}/sms.json`,
    `/devices/${deviceCid}/messages.json`,
    `/devices/${deviceCid}/sms.json`,
    `/${deviceCid}/messages.json`,
    `/${deviceCid}/sms.json`,
  ];
  for (const p of paths) {
    try {
      const data = await fbGet(base + p);
      if (data) return newestMessages(data, limit);
    } catch {
      /* next */
    }
  }
  return [];
}

export function extractOtp(body) {
  if (!body) return null;
  const m = String(body).match(/\b(\d{4,8})\b/);
  return m ? m[1] : null;
}

export { normalizeUrl };
