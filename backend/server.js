import 'dotenv/config';
import express from 'express';
//import { sync } from './src/sync.js';
import { getDb, save } from './src/cache.js';
import { eligibility } from './src/rules.js';
import { startSync, syncState } from './src/sync.js';
const app = express();
app.use(express.json());

function buildDashboard() {
  const db = getDb();
  const mails = Object.values(db.mails).sort((a, b) => b.mailDate.localeCompare(a.mailDate));

  // latest mail per company wins (handles "update:" mails)
  const seen = new Set();
  const eligible = [];
  for (const m of mails.filter((m) => m.type === 'registration')) {
    const key = m.company.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    const { ok, reason } = eligibility(m);
    if (ok) eligible.push({ ...m, reason });
  }

  const shortlistAll = mails.filter((m) => m.type === 'shortlist');
  const shortlist = shortlistAll.filter((m) => m.matched && !m.hidden);

  return {
    eligible,
    shortlist,
    syncedAt: db.meta.syncedAt || null,
    sync: { ...syncState },
    stats: {
      mailsStored: mails.length,
      registrations: seen.size,
      shortlistMailsChecked: shortlistAll.length,
    },
  };
}





app.get('/api/dashboard', (req, res) => res.json(buildDashboard()));

app.post('/api/sync', (req, res) => {
  startSync();
  res.json({ started: true });
});
app.post('/api/hide', (req, res) => {
  const m = getDb().mails[req.body?.id];
  if (m) {
    m.hidden = true;
    save();
  }
  res.json({ ok: true });
});
// Debug view: every stored mail with the eligibility decision (use this to check the parser)
app.get('/api/debug/all', (req, res) => {
  const out = Object.values(getDb().mails)
    .filter((m) => m.type !== 'skip')
    .map((m) => (m.type === 'registration' ? { ...m, decision: eligibility(m) } : m));
  res.json(out);
});

const port = Number(process.env.PORT || 5000);
app.listen(port, '127.0.0.1', () => console.log(`API on http://127.0.0.1:${port}`));