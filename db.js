/**
 * UNKNOWN OTP — storage layer
 * Firebase Realtime Database primary, local data.json fallback.
 * Credentials only via env: FIREBASE_DB_URL + FIREBASE_CREDENTIALS
 */
import fs from 'fs/promises';
import path from 'path';
import { createRequire } from 'module';

const DATA_FILE = path.resolve('./data.json');
const DEFAULT = {
  numbers: [],
  users: [],
  lastMessages: {},
  access: {},
  forceJoin: [],
  payment: { upi: '', qr_url: '', note: '' },
  packages: [],
  config: {},
};

let _cache = null;
let _fbReady = false;
let _fbDb = null;

function envCred() {
  return (process.env.FIREBASE_CREDENTIALS || process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
}

export async function connectDb() {
  const url = (process.env.FIREBASE_DB_URL || '').trim();
  const credRaw = envCred();
  if (url && credRaw) {
    try {
      const require = createRequire(import.meta.url);
      const admin = require('firebase-admin');
      if (!admin.apps.length) {
        let serviceAccount;
        if (credRaw.startsWith('{')) {
          serviceAccount = JSON.parse(credRaw);
        } else if (credRaw.includes('BEGIN') || credRaw.length > 200) {
          try {
            serviceAccount = JSON.parse(Buffer.from(credRaw, 'base64').toString('utf8'));
          } catch {
            serviceAccount = JSON.parse(credRaw);
          }
        } else {
          const raw = await fs.readFile(credRaw, 'utf8');
          serviceAccount = JSON.parse(raw);
        }
        admin.initializeApp({
          credential: admin.credential.cert(serviceAccount),
          databaseURL: url,
        });
      }
      _fbDb = admin.database();
      _fbReady = true;
      console.log('[db] Firebase Realtime Database connected');
      await migrateLocalToFirebase();
      return;
    } catch (e) {
      console.error('[db] Firebase init failed, using local JSON:', e.message);
      _fbReady = false;
    }
  } else {
    console.log('[db] Firebase env not set — local JSON fallback');
  }
  await loadLocal();
  console.log('[db] file storage ready');
}

async function loadLocal() {
  if (_cache) return _cache;
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    _cache = { ...DEFAULT, ...JSON.parse(raw) };
    for (const k of Object.keys(DEFAULT)) {
      if (_cache[k] === undefined) _cache[k] = DEFAULT[k];
    }
  } catch {
    _cache = JSON.parse(JSON.stringify(DEFAULT));
    await saveLocal();
  }
  return _cache;
}

async function saveLocal() {
  if (!_cache) return;
  await fs.writeFile(DATA_FILE, JSON.stringify(_cache, null, 2));
}

async function fbGet(p) {
  if (!_fbReady) return null;
  try {
    const snap = await _fbDb.ref(p).get();
    return snap.exists() ? snap.val() : null;
  } catch (e) {
    console.warn('[db] fbGet', p, e.message);
    return null;
  }
}

async function fbSet(p, val) {
  if (!_fbReady) return false;
  try {
    await _fbDb.ref(p).set(val);
    return true;
  } catch (e) {
    console.warn('[db] fbSet', p, e.message);
    return false;
  }
}

async function fbUpdate(p, val) {
  if (!_fbReady) return false;
  try {
    await _fbDb.ref(p).update(val);
    return true;
  } catch (e) {
    console.warn('[db] fbUpdate', p, e.message);
    return false;
  }
}

async function migrateLocalToFirebase() {
  try {
    const local = await loadLocal();
    const remoteUsers = await fbGet('bot/users');
    if (!remoteUsers && local.users?.length) {
      const map = {};
      for (const u of local.users) map[String(u.id || u)] = u;
      await fbSet('bot/users', map);
      console.log('[db] migrated users → Firebase');
    }
    const remoteNums = await fbGet('bot/numbers');
    if (!remoteNums && local.numbers?.length) {
      const map = {};
      for (const n of local.numbers) map[String(n.number).replace(/\W/g, '_')] = n;
      await fbSet('bot/numbers', map);
      console.log('[db] migrated numbers → Firebase');
    }
  } catch (e) {
    console.warn('[db] migrate:', e.message);
  }
}

/* ---------------- Users ---------------- */
export async function upsertUser(user) {
  const id = String(user.id);
  const row = {
    id: Number(user.id),
    username: user.username || '',
    first_name: user.first_name || '',
    joined: true,
    lastSeen: new Date().toISOString(),
  };
  if (_fbReady) {
    const prev = (await fbGet(`bot/users/${id}`)) || {};
    await fbSet(`bot/users/${id}`, { ...prev, ...row });
  }
  const db = await loadLocal();
  const i = db.users.findIndex((u) => Number(u.id) === Number(user.id));
  if (i >= 0) db.users[i] = { ...db.users[i], ...row };
  else db.users.push(row);
  await saveLocal();
  return row;
}

export async function listUsers() {
  if (_fbReady) {
    const map = (await fbGet('bot/users')) || {};
    return Object.values(map);
  }
  const db = await loadLocal();
  return db.users || [];
}

export async function countAll() {
  const users = await listUsers();
  const numbers = await listNumbers({});
  const available = numbers.filter((n) => !n.received && !n.picked).length;
  return { users: users.length, numbers: numbers.length, available };
}

/* ---------------- Numbers ---------------- */
function numKey(number) {
  return String(number).replace(/\W/g, '_');
}

export async function upsertNumber({
  number, iso = '??', service = 'any', otp, received, ownerId, picked, sms,
}) {
  const key = numKey(number);
  let row = {
    number: String(number),
    iso,
    service,
    received: false,
    addedAt: new Date().toISOString(),
  };
  if (_fbReady) {
    const prev = (await fbGet(`bot/numbers/${key}`)) || {};
    row = { ...prev, ...row };
  } else {
    const db = await loadLocal();
    const existing = db.numbers.find((n) => n.number === String(number));
    if (existing) row = { ...existing };
  }
  if (iso) row.iso = iso;
  if (service) row.service = service;
  if (otp !== undefined) row.otp = otp;
  if (sms !== undefined) row.sms = sms;
  if (received !== undefined) {
    row.received = received;
    row.receivedAt = new Date().toISOString();
  }
  if (ownerId !== undefined) row.ownerId = ownerId;
  if (picked !== undefined) row.picked = picked;

  if (_fbReady) await fbSet(`bot/numbers/${key}`, row);

  const db = await loadLocal();
  const i = db.numbers.findIndex((n) => n.number === String(number));
  if (i >= 0) db.numbers[i] = row;
  else db.numbers.push(row);
  await saveLocal();
  return row;
}

export async function setNumberOwner(number, ownerId) {
  return upsertNumber({ number, ownerId, picked: true });
}

export async function findNumber(query) {
  const numbers = await listNumbers({});
  return numbers.find((n) => String(n.number).includes(String(query)));
}

export async function listNumbers(filter = {}) {
  let list = [];
  if (_fbReady) {
    const map = (await fbGet('bot/numbers')) || {};
    list = Object.values(map);
  } else {
    const db = await loadLocal();
    list = [...(db.numbers || [])];
  }
  if (filter.received === false) list = list.filter((n) => !n.received);
  if (filter.received === true) list = list.filter((n) => n.received);
  if (filter.service) list = list.filter((n) => (n.service || 'any') === filter.service);
  if (filter.iso) list = list.filter((n) => n.iso === filter.iso);
  if (filter.available) list = list.filter((n) => !n.received && !n.picked);
  return list;
}

export async function distinctIso() {
  const nums = await listNumbers({});
  return [...new Set(nums.map((n) => n.iso || '??'))].sort();
}

export async function deleteByIso(iso) {
  const nums = await listNumbers({});
  const keep = nums.filter((n) => n.iso !== iso);
  if (_fbReady) {
    await fbSet('bot/numbers', null);
    for (const n of keep) await fbSet(`bot/numbers/${numKey(n.number)}`, n);
  }
  const db = await loadLocal();
  db.numbers = keep;
  await saveLocal();
  return nums.length - keep.length;
}

export async function trafficByService() {
  const nums = await listNumbers({});
  const map = {};
  for (const n of nums) {
    const s = n.service || 'any';
    map[s] = (map[s] || 0) + 1;
  }
  return Object.entries(map).map(([service, count]) => ({ service, count }));
}

/* ---------------- Access ---------------- */
export async function getAccess(userId) {
  const id = String(userId);
  if (_fbReady) {
    const a = await fbGet(`bot/access/${id}`);
    if (a) return a;
  }
  const db = await loadLocal();
  return (db.access && db.access[id]) || { expiresAt: 0 };
}

export async function grantAccess(userId, seconds) {
  const id = String(userId);
  const prev = await getAccess(userId);
  const now = Date.now() / 1000;
  const base = Math.max(now, Number(prev.expiresAt) || 0);
  const row = { expiresAt: base + seconds, updatedAt: new Date().toISOString() };
  if (_fbReady) await fbSet(`bot/access/${id}`, row);
  const db = await loadLocal();
  db.access = db.access || {};
  db.access[id] = row;
  await saveLocal();
  return row;
}

export async function revokeAccess(userId) {
  const id = String(userId);
  const row = { expiresAt: 0, updatedAt: new Date().toISOString() };
  if (_fbReady) await fbSet(`bot/access/${id}`, row);
  const db = await loadLocal();
  db.access = db.access || {};
  db.access[id] = row;
  await saveLocal();
}

export async function hasAccess(userId, adminIds = []) {
  if (adminIds.includes(Number(userId))) return true;
  const a = await getAccess(userId);
  return Number(a.expiresAt || 0) > Date.now() / 1000;
}

/* ---------------- Force join config ---------------- */
export async function getForceJoinChannels() {
  if (_fbReady) {
    const remote = await fbGet('bot/force_join');
    if (Array.isArray(remote) && remote.length) return remote;
    if (remote && typeof remote === 'object') return Object.values(remote);
  }
  const db = await loadLocal();
  if (db.forceJoin?.length) return db.forceJoin;
  // defaults from env official channel
  const ch = (process.env.OFFICIAL_CHANNEL || '@UNKNOWNxLOOTERS').replace(/^@/, '');
  return [
    { id: `@${ch}`, title: 'Official Channel', url: `https://t.me/${ch}`, private: false },
  ];
}

export async function setForceJoinChannels(list) {
  if (_fbReady) await fbSet('bot/force_join', list);
  const db = await loadLocal();
  db.forceJoin = list;
  await saveLocal();
}

export async function addForceJoinChannel(ch) {
  const list = await getForceJoinChannels();
  if (list.some((c) => String(c.id) === String(ch.id))) return list;
  list.push(ch);
  await setForceJoinChannels(list);
  return list;
}

export async function removeForceJoinChannel(id) {
  let list = await getForceJoinChannels();
  list = list.filter((c) => String(c.id) !== String(id));
  await setForceJoinChannels(list);
  return list;
}

/* ---------------- Payment & packages ---------------- */
export async function getPayment() {
  if (_fbReady) {
    const p = await fbGet('bot/payment');
    if (p) return p;
  }
  const db = await loadLocal();
  return db.payment || { upi: '', qr_url: '', note: '' };
}

export async function setPayment(data) {
  if (_fbReady) await fbSet('bot/payment', data);
  const db = await loadLocal();
  db.payment = data;
  await saveLocal();
}

export async function getPackages() {
  if (_fbReady) {
    const p = await fbGet('bot/packages');
    if (Array.isArray(p)) return p;
    if (p && typeof p === 'object') return Object.values(p);
  }
  const db = await loadLocal();
  return db.packages || [];
}

export async function setPackages(list) {
  if (_fbReady) await fbSet('bot/packages', list);
  const db = await loadLocal();
  db.packages = list;
  await saveLocal();
}

export async function addPackage(pkg) {
  const list = await getPackages();
  pkg.id = pkg.id || `pkg_${Date.now()}`;
  list.push(pkg);
  await setPackages(list);
  return pkg;
}

/* ---------------- last message ---------------- */
export async function setLastMessage(chatId, messageId) {
  if (_fbReady) await fbSet(`bot/lastMessages/${chatId}`, messageId);
  const db = await loadLocal();
  db.lastMessages = db.lastMessages || {};
  db.lastMessages[String(chatId)] = messageId;
  await saveLocal();
}

export async function getLastMessage(chatId) {
  if (_fbReady) {
    const v = await fbGet(`bot/lastMessages/${chatId}`);
    if (v != null) return v;
  }
  const db = await loadLocal();
  return (db.lastMessages && db.lastMessages[String(chatId)]) || null;
}

/** Watch numbers for OTP updates (Firebase). Returns unsubscribe. */
export function watchNumbers(onChange) {
  if (!_fbReady || !_fbDb) return () => {};
  const ref = _fbDb.ref('bot/numbers');
  const handler = (snap) => {
    const val = snap.val() || {};
    onChange(Object.values(val));
  };
  ref.on('value', handler);
  return () => ref.off('value', handler);
}

export function isFirebaseReady() {
  return _fbReady;
}
