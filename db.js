// Node ESM — Unknown OTP persistent JSON store
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.resolve(__dirname, 'data.json');

const DEFAULT = {
  firebases: [],          // { id, url, label, addedAt }
  users: {},              // uid -> { accessExpiresAt, referrals, referredBy, referralCount, captchaVerified, joiningBonusClaimed }
  channels: [],           // { id, label, url }
  packages: [],           // { id, label, price, hours, active }
  upi: { upi_id: '', payee_name: 'Unknown OTP', qr_file_id: '' },
  payments: {},           // pay_id -> request
  settings: {
    referral_hours: 3,
    joining_bonus_hours: 1,
    captcha_enabled: true,
    maintenance: false,
  },
  knownUsers: [],
  lastMessages: {},
  deviceCache: {},        // optional last-seen SMS hashes per fb
};

let cache = null;

async function load() {
  if (cache) return cache;
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    cache = { ...JSON.parse(JSON.stringify(DEFAULT)), ...JSON.parse(raw) };
    for (const k of Object.keys(DEFAULT)) {
      if (cache[k] === undefined) cache[k] = JSON.parse(JSON.stringify(DEFAULT[k]));
    }
  } catch {
    cache = JSON.parse(JSON.stringify(DEFAULT));
    await save();
  }
  return cache;
}

async function save() {
  await fs.writeFile(DATA_FILE, JSON.stringify(cache, null, 2));
}

export async function getDb() {
  return load();
}

export async function persist() {
  await save();
}

/* ---- users / access ---- */
export async function ensureUser(uid) {
  const db = await load();
  const key = String(uid);
  if (!db.users[key]) {
    db.users[key] = {
      accessExpiresAt: 0,
      referrals: [],
      referredBy: null,
      referralCount: 0,
      captchaVerified: false,
      joiningBonusClaimed: false,
    };
  }
  if (!db.knownUsers.includes(Number(uid))) {
    db.knownUsers.push(Number(uid));
  }
  await save();
  return db.users[key];
}

export async function getUser(uid) {
  return ensureUser(uid);
}

export async function grantAccess(uid, seconds) {
  const u = await ensureUser(uid);
  const now = Date.now() / 1000;
  const cur = u.accessExpiresAt || 0;
  u.accessExpiresAt = cur > now ? cur + seconds : now + seconds;
  await save();
  return u.accessExpiresAt;
}

export async function revokeAccess(uid) {
  const u = await ensureUser(uid);
  u.accessExpiresAt = 0;
  await save();
}

export async function hasAccess(uid, adminIds = []) {
  if (adminIds.includes(Number(uid))) return true;
  const u = await ensureUser(uid);
  return (u.accessExpiresAt || 0) > Date.now() / 1000;
}

export async function remainingSeconds(uid) {
  const u = await ensureUser(uid);
  return Math.max(0, Math.floor((u.accessExpiresAt || 0) - Date.now() / 1000));
}

export function formatRemaining(sec) {
  if (sec <= 0) return 'Expired';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/* ---- firebases ---- */
export async function listFirebases() {
  const db = await load();
  return db.firebases;
}

export async function addFirebase(url, label = '') {
  const db = await load();
  const clean = String(url).trim().replace(/\/$/, '');
  if (!clean.includes('firebaseio.com') && !clean.includes('firebasedatabase.app')) {
    throw new Error('URL must be *.firebaseio.com or *.firebasedatabase.app');
  }
  if (db.firebases.some((f) => f.url === clean)) {
    throw new Error('Already added');
  }
  if (db.firebases.length >= 40) throw new Error('Max 40 firebases');
  const row = {
    id: `fb_${Date.now()}`,
    url: clean,
    label: label || clean.split('//')[1]?.split('.')[0] || 'fb',
    addedAt: new Date().toISOString(),
  };
  db.firebases.push(row);
  await save();
  return row;
}

export async function addFirebaseBulk(urls) {
  const added = [];
  const errors = [];
  for (const u of urls) {
    try {
      added.push(await addFirebase(u));
    } catch (e) {
      errors.push(`${u}: ${e.message}`);
    }
  }
  return { added, errors };
}

export async function removeFirebase(id) {
  const db = await load();
  const before = db.firebases.length;
  db.firebases = db.firebases.filter((f) => f.id !== id);
  await save();
  return before !== db.firebases.length;
}

/* ---- channels ---- */
export async function getChannels() {
  const db = await load();
  return db.channels;
}

export async function setChannels(list) {
  const db = await load();
  db.channels = list;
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

/* ---- packages / upi / payments ---- */
export async function getPackages() {
  return (await load()).packages;
}

export async function savePackages(pkgs) {
  const db = await load();
  db.packages = pkgs;
  await save();
}

export async function getUpi() {
  return (await load()).upi;
}

export async function setUpi( partial ) {
  const db = await load();
  db.upi = { ...db.upi, ...partial };
  await save();
  return db.upi;
}

export async function getSettings() {
  return (await load()).settings;
}

export async function setSettings(partial) {
  const db = await load();
  db.settings = { ...db.settings, ...partial };
  await save();
  return db.settings;
}

export async function savePayment(id, row) {
  const db = await load();
  db.payments[id] = row;
  await save();
}

export async function getPayment(id) {
  return (await load()).payments[id];
}

export async function listPayments() {
  return (await load()).payments;
}

export async function allUserIds() {
  return (await load()).knownUsers;
}

/* ---- device cache for SMS dedupe ---- */
export async function getSeenKey(fbId, key) {
  const db = await load();
  return (db.deviceCache[fbId] || {})[key];
}

export async function markSeen(fbId, key) {
  const db = await load();
  if (!db.deviceCache[fbId]) db.deviceCache[fbId] = {};
  db.deviceCache[fbId][key] = Date.now();
  // prune old
  const cutoff = Date.now() - 86400000;
  for (const [k, t] of Object.entries(db.deviceCache[fbId])) {
    if (t < cutoff) delete db.deviceCache[fbId][k];
  }
  await save();
}

/* ---- backup ---- */
export async function exportRaw() {
  return load();
}

export async function importRaw(data) {
  cache = { ...JSON.parse(JSON.stringify(DEFAULT)), ...data };
  await save();
}
