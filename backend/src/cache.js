import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'cache.json');
const KEEP_DAYS = 30;

let db = { meta: {}, mails: {} };
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
db.meta ||= {};
db.mails ||= {};

export const getDb = () => db;

export function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(db, null, 1));
}

// If NEO_ID changes, shortlist results are stale -> drop them so they get re-checked
export function checkNeo(neo) {
  const h = crypto.createHash('sha1').update(neo).digest('hex');
  if (db.meta.neoHash !== h) {
    for (const [id, m] of Object.entries(db.mails)) if (m.type === 'shortlist') delete db.mails[id];
    db.meta.neoHash = h;
  }
}

export function prune() {
  const limit = Date.now() - KEEP_DAYS * 864e5;
  for (const [id, m] of Object.entries(db.mails)) {
    if (new Date(m.mailDate).getTime() < limit) delete db.mails[id];
  }
}