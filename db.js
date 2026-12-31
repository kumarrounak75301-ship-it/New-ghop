import fs from 'fs/promises';
import path from 'path';

const DATA_FILE = path.resolve('./data.json');
const DEFAULT = {
  users: {},
  firebases: [],
  channels: [],
  packages: [
    { id: 'pkg1', price: 49, hours: 24, label: '₹49 — 24h', active: true },
    { id: 'pkg2', price: 99, hours: 72, label: '₹99 — 72h', active: true },
  ],
  upi: { upi_id: '', payee_name: 'UNKNOWN OTP', qr_file_id: '' },
  payments: {},
  settings: {
    referral_hours: 3,
    joining_bonus_hours: 1,
    maintenance: false,
    captcha: true,
  },
  deviceCache: { devices: {}, updatedAt: 0 },
};

let _cache = null;

async function load() {
  if (_cache) return _cache;
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    _cache = { ...JSON.parse(JSON.stringify(DEFAULT)), ...JSON.parse(raw) };
    _cache.users = _cache.users || {};
    _cache.firebases = _cache.firebases || [];
    _cache.channels = _cache.channels || [];
    _cache.packages = _cache.packages || DEFAULT.packages;
    _cache.upi = { ...DEFAULT.upi, ...(_cache.upi || {}) };
    _cache.payments = _cache.payments || {};
    _cache.settings = { ...DEFAULT.settings, ...(_cache.settings || {}) };
    _cache.deviceCache = _cache.deviceCache || { devices: {}, updatedAt: 0 };
  } catch {
    _cache = JSON.parse(JSON.stringify(DEFAULT));
    await save();
  }
  return _cache;
}

async function save() {
  await fs.writeFile(DATA_FILE, JSON.stringify(_cache, null, 2));
}

export async function getDb() {
  return load();
}

export async function saveDb() {
  return save();
}

export async function ensureUser(uid, extra = {}) {
  const db = await load();
  const id = String(uid);
  if (!db.users[id]) {
    db.users[id] = {
      id: Number(uid),
      accessUntil: 0,
      joining_bonus_claimed: false,
      referred_by: null,
      createdAt: Date.now(),
      ...extra,
    };
    await save();
  } else {
    Object.assign(db.users[id], extra);
  }
  return db.users[id];
}

export async function getUser(uid) {
  const db = await load();
  return db.users[String(uid)] || null;
}

export async function setUserAccess(uid, untilMs) {
  const u = await ensureUser(uid);
  u.accessUntil = untilMs;
  await save();
  return u;
}

export async function addUserHours(uid, hours) {
  const u = await ensureUser(uid);
  const now = Date.now();
  const base = Math.max(u.accessUntil || 0, now);
  u.accessUntil = base + hours * 3600 * 1000;
  await save();
  return u;
}

export async function listUserIds() {
  const db = await load();
  return Object.keys(db.users).map(Number);
}

export async function getFirebases() {
  const db = await load();
  return db.firebases;
}

export async function addFirebase(url, tag) {
  const db = await load();
  if (db.firebases.some((f) => f.url === url)) return null;
  const t = tag || `FB${db.firebases.length + 1}`;
  db.firebases.push({ url, tag: t });
  await save();
  return { url, tag: t };
}

export async function removeFirebase(index) {
  const db = await load();
  if (index < 0 || index >= db.firebases.length) return false;
  db.firebases.splice(index, 1);
  db.firebases.forEach((f, i) => { f.tag = `FB${i + 1}`; });
  await save();
  return true;
}

export async function getChannels() {
  const db = await load();
  return db.channels;
}

export async function setChannels(channels) {
  const db = await load();
  db.channels = channels;
  await save();
}

export async function addChannel(ch) {
  const db = await load();
  db.channels.push(ch);
  await save();
}

export async function removeChannel(index) {
  const db = await load();
  if (index < 0 || index >= db.channels.length) return false;
  db.channels.splice(index, 1);
  await save();
  return true;
}

export async function getPackages() {
  const db = await load();
  return db.packages;
}

export async function savePackages(pkgs) {
  const db = await load();
  db.packages = pkgs;
  await save();
}

export async function getUpi() {
  const db = await load();
  return db.upi;
}

export async function setUpi(partial) {
  const db = await load();
  Object.assign(db.upi, partial);
  await save();
  return db.upi;
}

export async function getSettings() {
  const db = await load();
  return db.settings;
}

export async function setSettings(partial) {
  const db = await load();
  Object.assign(db.settings, partial);
  await save();
  return db.settings;
}

export async function addPayment(p) {
  const db = await load();
  const id = `pay_${Date.now()}`;
  db.payments[id] = { id, ...p, status: 'pending', createdAt: Date.now() };
  await save();
  return db.payments[id];
}

export async function getPayment(id) {
  const db = await load();
  return db.payments[id] || null;
}

export async function updatePayment(id, partial) {
  const db = await load();
  if (!db.payments[id]) return null;
  Object.assign(db.payments[id], partial);
  await save();
  return db.payments[id];
}

export async function setDeviceCache(devices) {
  const db = await load();
  db.deviceCache = { devices, updatedAt: Date.now() };
  await save();
}

export async function getDeviceCache() {
  const db = await load();
  return db.deviceCache || { devices: {}, updatedAt: 0 };
}
