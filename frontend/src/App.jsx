import { useEffect, useState } from 'react';

const j = async (url, opt) => {
  const r = await fetch(url, opt);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d;
};

const color = (s) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 45% 42%)`;
};
const initials = (s) =>
  s.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const dt = (iso) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null;
const dOnly = (iso) =>
  iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : null;
const short = (iso) => {
  const x = new Date(iso);
  return x.toDateString() === new Date().toDateString()
    ? x.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
const todayStr = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
const isPast = (d) => !!d && d < todayStr();
const isClosed = (iso) => iso && new Date(iso) < new Date();

function Row({ k, v }) {
  if (!v) return null;
  return (
    <div className="row">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

function Avatar({ name }) {
  return <div className="avatar" style={{ background: color(name) }}>{initials(name)}</div>;
}

export default function App() {
  const [tab, setTab] = useState('eligible');
  const [data, setData] = useState({ eligible: [], shortlist: [], syncedAt: null });
  const [selId, setSelId] = useState(null);
  //const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  //const [fresh, setFresh] = useState(null);

  const syncing = !!data.sync?.running;

  async function refresh() {
    try { setData(await j('/api/dashboard')); } catch {}
  }
  async function sync() {
    setError('');
    try {
      await j('/api/sync', { method: 'POST' });
      await refresh();
    } catch (e) {
      setError(e.message);
    }
  }
    async function remove(id) {
    if (!window.confirm('Remove this from the list?')) return;
    try {
      await j('/api/hide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (selId === id) setSelId(null);
      await refresh();
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => { refresh().then(sync); }, []);

  useEffect(() => {
    if (!syncing) return;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [syncing]);

  const list = data[tab] || [];
  const sel = list.find((x) => x.id === selId);

  return (
    <div className={`app ${sel ? 'show-detail' : ''}`}>
      <aside className="sidebar">
        <header className="top">
          <h1>Placement Hub</h1>
          <button onClick={sync} disabled={syncing} title="Refresh">{syncing ? '…' : '⟳'}</button>
        </header>

        <div className="tabs">
          <button className={tab === 'eligible' ? 'on' : ''} onClick={() => { setTab('eligible'); setSelId(null); }}>
            Eligible <b>{data.eligible.length}</b>
          </button>
          <button className={tab === 'shortlist' ? 'on' : ''} onClick={() => { setTab('shortlist'); setSelId(null); }}>
            Shortlisted <b>{data.shortlist.length}</b>
          </button>
        </div>

        <div className={`status ${error ? 'err' : ''}`}>
                    {error ||
            data.sync?.error ||
            (syncing
              ? data.sync.total
                ? `Reading mails… ${data.sync.done}/${data.sync.total}`
                : 'Checking Gmail…'
              : data.syncedAt
              ? `Synced ${short(data.syncedAt)}${data.sync?.fresh ? ` · ${data.sync.fresh} new mail(s)` : ''}`
              : 'Not synced yet')}
        </div>

        <ul className="chats">
          {list.length === 0 && (
            <li className="empty">
              {tab === 'eligible' ? 'No eligible companies in the last 7 days.' : 'You are not in any shortlist yet.'}
            </li>
          )}
          {list.map((c) => (
            <li
              key={c.id}
              className={`${c.id === selId ? 'active' : ''} ${tab === 'shortlist' && isPast(c.date) ? 'past' : ''}`}
              onClick={() => setSelId(c.id)}
            >
              <Avatar name={c.company} />
              <div className="meta">
                <div className="line1">
                  <span className="name">{c.company}</span>
                  <span className="time">{short(c.mailDate)}</span>
                </div>
                <div className="line2">
                  {tab === 'eligible' ? (
                    <>
                      {c.ctcText || 'CTC n/a'} ·{' '}
                      {c.deadline ? (isClosed(c.deadline) ? <i className="closed">Closed</i> : `Apply by ${dt(c.deadline)}`) : 'No deadline'}
                    </>
                  ) : (
                    <>
                      {[dOnly(c.date), c.time].filter(Boolean).join(', ') || 'Date TBA'} · {c.venue || 'Venue TBA'}
                    </>
                  )}
                </div>
              </div>
              {tab === 'shortlist' && (
                <button
                  className="del"
                  title="Remove"
                  onClick={(e) => {
                    e.stopPropagation();
                    remove(c.id);
                  }}
                >
                  🗑
                </button>
              )}
            </li>
          ))}
        </ul>
      </aside>

      <main className="detail">
        {!sel ? (
          <div className="placeholder">
            <h2>Placement Hub</h2>
            <p>Select a company to see the details.</p>
          </div>
        ) : (
          <>
            <header className="dhead">
              <button className="back" onClick={() => setSelId(null)}>←</button>
              <Avatar name={sel.company} />
              <div>
                <div className="name">{sel.company}</div>
                <div className="sub">{tab === 'eligible' ? sel.category : sel.round || 'Shortlist announcement'}</div>
              </div>
            </header>
            <div className="chat-area">
              <div className="bubble">
                {tab === 'eligible' ? (
                  <>
                    <Row k="Category" v={sel.category} />
                    <Row k="Summary" v={sel.summary} />
                    <Row k="How to apply" v={sel.howToApply} />
                    <Row k="CTC" v={sel.ctcText} />
                    <Row k="Stipend" v={sel.stipend} />
                    <Row
                      k="Apply before"
                      v={sel.deadline && (<>{dt(sel.deadline)} {isClosed(sel.deadline) && <i className="closed">Closed</i>}</>)}
                    />
                    <Row k="Role" v={sel.role} />
                    <Row k="Branches" v={sel.branches} />
                    <Row k="Criteria" v={sel.criteria} />
                    <Row k="Date of visit" v={sel.visit} />
                    <Row k="Location" v={sel.location} />
                    <Row k="Why eligible" v={sel.reason} />
                    <div className="links">
                      {sel.applyLink && <a href={sel.applyLink} target="_blank" rel="noreferrer">Open apply link</a>}
                      {sel.website && (
                        <a href={sel.website.startsWith('http') ? sel.website : `https://${sel.website}`} target="_blank" rel="noreferrer">
                          Website
                        </a>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <Row k="Round" v={sel.round} />
                    <Row k="Date" v={dOnly(sel.date)} />
                    <Row k="Time" v={sel.time} />
                    <Row k="Venue" v={sel.venue} />
                    <Row k="Mode" v={sel.mode} />
                    <Row k="Summary" v={sel.summary} />
                    <Row k="Instructions" v={sel.instructions} />
                    <Row k="Mail subject" v={sel.subject} />
                  </>
                )}
                <div className="stamp">{new Date(sel.mailDate).toLocaleString('en-IN')}</div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}