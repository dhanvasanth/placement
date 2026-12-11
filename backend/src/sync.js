import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { getDb, save, checkNeo, prune } from './cache.js';
import { isRegistration, parseRegistration, parseShortlist, excelToText } from './parser.js';

let running = null;
export function sync() {
  if (!running) running = doSync().finally(() => (running = null));
  return running;
}

async function processMail(id, source, neo) {
  const mail = await simpleParser(source);
  const subject = mail.subject || '';
  const text = mail.text || '';
  const mailDate = (mail.date || new Date()).toISOString();
  const sheets = (mail.attachments || []).filter((a) => /\.(xlsx|xls|csv)$/i.test(a.filename || ''));

  let rec;
  if (isRegistration(text)) {
    rec = { type: 'registration', ...parseRegistration({ subject, text }) };
  } else if (sheets.length || /shortlist/i.test(`${subject} ${text}`)) {
    const excelText = sheets.map((a) => excelToText(a.content)).join('\n');
    rec = { type: 'shortlist', ...parseShortlist({ subject, text, excelText, neo }) };
  } else {
    rec = { type: 'other' };
  }
  return { id, subject, mailDate, ...rec };
}

async function doSync() {
  const { GMAIL_USER, GMAIL_APP_PASSWORD, NEO_ID } = process.env;
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD || !NEO_ID)
    throw new Error('Fill GMAIL_USER, GMAIL_APP_PASSWORD and NEO_ID in backend/.env');

  const neo = NEO_ID.trim().toUpperCase();
  checkNeo(neo);
  const db = getDb();

  const days = Number(process.env.DAYS || 7);
  const since = new Date(Date.now() - days * 864e5);
  const hints = (process.env.SENDER_HINT || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);

  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD.replace(/\s/g, '') },
    logger: false,
  });

  let fresh = 0;
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = (await client.search({ since }, { uid: true })) || [];
      if (uids.length) {
        // 1) cheap pass: headers only, skip anything already cached
        const heads = await client.fetchAll(uids.join(','), { uid: true, envelope: true }, { uid: true });
        const todo = new Map();
        for (const h of heads) {
          const id = h.envelope.messageId || `uid-${h.uid}`;
          if (db.mails[id]) continue;
          const from = (h.envelope.from || []).map((f) => `${f.name || ''} ${f.address || ''}`).join(' ').toLowerCase();
          if (hints.length && !hints.some((x) => from.includes(x))) {
            db.mails[id] = { id, type: 'skip', mailDate: new Date(h.envelope.date || Date.now()).toISOString() };
            continue;
          }
          todo.set(h.uid, id);
        }

        // 2) download full source only for new mails
        const raw = [];
        if (todo.size) {
          for await (const msg of client.fetch([...todo.keys()].join(','), { uid: true, source: true }, { uid: true })) {
            raw.push({ id: todo.get(msg.uid), source: msg.source });
          }
        }
        for (const { id, source } of raw) {
          try {
            db.mails[id] = await processMail(id, source, neo);
            fresh++;
          } catch (e) {
            console.error('Could not parse a mail:', e.message);
          }
        }
      }
    } finally {
      lock.release();
    }
  } catch (e) {
    if (e.authenticationFailed)
      throw new Error('Gmail rejected the login. Check GMAIL_USER / app password, and that IMAP is enabled.');
    throw e;
  } finally {
    try { await client.logout(); } catch {}
  }

  prune();
  db.meta.syncedAt = new Date().toISOString();
  save();
  return { fresh };
}