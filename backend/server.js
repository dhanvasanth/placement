import 'dotenv/config';
import express from 'express';
import { sync } from './src/sync.js';
import { getDb } from './src/cache.js';
import { eligibility } from './src/rules.js';

const app = express();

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
  const shortlist = shortlistAll.filter((m) => m.matched);

  return {
    eligible,
    shortlist,
    syncedAt: db.meta.syncedAt || null,
    stats: {
      mailsStored: mails.length,
      registrations: seen.size,
      shortlistMailsChecked: shortlistAll.length,
    },
  };
}

app.get('/api/dashboard', (req, res) => res.json(buildDashboard()));

app.post('/api/sync', async (req, res) => {
  try {
    const { fresh } = await sync();
    res.json({ ...buildDashboard(), fresh });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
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