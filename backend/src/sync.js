import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { getDb, save, checkNeo, prune } from './cache.js';
import { isRegistration, parseRegistration, parseShortlist, excelToText, containsNeo } from './parser.js';
import { extractWithLLM } from './extract.js';
// import { ImapFlow } from 'imapflow';
// import { simpleParser } from 'mailparser';
// import { getDb, save, checkNeo, prune } from './cache.js';
// import { isRegistration, parseRegistration, parseShortlist, excelToText } from './parser.js';

let running = null;
export const syncState = { running: false, total: 0, done: 0, fresh: 0, error: '' };

export function startSync() {
  if (running) return;
  Object.assign(syncState, { running: true, total: 0, done: 0, fresh: 0, error: '' });
  running = doSync()
    .catch((e) => {
      syncState.error = e.message;
      console.error(e.message);
    })
    .finally(() => {
      syncState.running = false;
      running = null;
    });
}

// async function processMail(id, source, neo) {
//   const mail = await simpleParser(source);
//   const subject = mail.subject || '';
//   const text = mail.text || '';
//   const mailDate = (mail.date || new Date()).toISOString();
//   const sheets = (mail.attachments || []).filter((a) => /\.(xlsx|xls|csv)$/i.test(a.filename || ''));

//   let rec;
//   if (isRegistration(text)) {
//     rec = { type: 'registration', ...parseRegistration({ subject, text }) };
//   } else if (sheets.length || /shortlist/i.test(`${subject} ${text}`)) {
//     const excelText = sheets.map((a) => excelToText(a.content)).join('\n');
//     rec = { type: 'shortlist', ...parseShortlist({ subject, text, excelText, neo }) };
//   } else {
//     rec = { type: 'other' };
//   }
//   return { id, subject, mailDate, ...rec };
// }

function ruleBased({ subject, text, excelText, neo, hasSheet }) {
  if (isRegistration(text)) return { type: 'registration', ...parseRegistration({ subject, text }) };
  if (hasSheet || /shortlist/i.test(`${subject} ${text}`))
    return { type: 'shortlist', ...parseShortlist({ subject, text, excelText, neo }) };
  return { type: 'other' };
}

async function processMail(id, source, neo) {
  const mail = await simpleParser(source);
  const subject = mail.subject || '';
    // forwarded mails have "> > >" quote marks and *bold* stars on every line
  const text = (mail.text || '')
    .replace(/^(?:[ \t]*>)+[ \t]?/gm, '')
    .replace(/\*+/g, '')
    .replace(/[ \t]+/g, ' ');
  const mailDate = (mail.date || new Date()).toISOString();
  const sheets = (mail.attachments || []).filter((a) => /\.(xlsx|xls|csv)$/i.test(a.filename || ''));
  const excelText = sheets.map((a) => excelToText(a.content)).join('\n');
  const hasSheet = sheets.length > 0;

  let rec;
  try {
    rec = await extractWithLLM({ subject, text, mailDate, neoLen: neo.length, hasSheet });
    rec.parsedBy = 'llm';
  } catch (e) {
    console.error(`LLM failed for "${subject.slice(0, 50)}": ${e.message} -> using rule parser`);
    rec = ruleBased({ subject, text, excelText, neo, hasSheet });
    rec.parsedBy = 'rules';
  }

  // Neo ID matching is always plain code, never the LLM
  if (rec.type === 'shortlist') rec.matched = containsNeo(`${subject}\n${text}\n${excelText}`, neo);
  return { id, subject, mailDate, ...rec };
}

async function doSync() {
  // const { GMAIL_USER, GMAIL_APP_PASSWORD, NEO_ID } = process.env;
  // if (!GMAIL_USER || !GMAIL_APP_PASSWORD || !NEO_ID)
  //   throw new Error('Fill GMAIL_USER, GMAIL_APP_PASSWORD and NEO_ID in backend/.env');
  const { GMAIL_USER, GMAIL_APP_PASSWORD, NEO_ID, GROQ_API_KEY } = process.env;
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD || !NEO_ID || !GROQ_API_KEY)
    throw new Error('Fill GMAIL_USER, GMAIL_APP_PASSWORD, NEO_ID and GROQ_API_KEY in backend/.env');

  const neo = NEO_ID.trim().toUpperCase();
  checkNeo(neo);
  const db = getDb();
  if (db.meta.parser !== 'llm-v1') {
    db.mails = {};
    db.meta.parser = 'llm-v1';
  }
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
          if (db.mails[id] && db.mails[id].parsedBy !== 'rules') continue;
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
        console.log(`${raw.length} new mail(s) to read...`);
        syncState.total = raw.length;
        raw.reverse();

        for (const { id, source } of raw) {
          try {
            const prev = db.mails[id];
            db.mails[id] = await processMail(id, source, neo);
            if (prev?.hidden) db.mails[id].hidden = true;
            fresh++;
            syncState.fresh = fresh;
            save();
          } catch (e) {
            console.error('Could not parse a mail:', e.message);
          }
          syncState.done++;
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