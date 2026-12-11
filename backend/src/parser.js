import * as XLSX from 'xlsx';

/* ---------- dates & times ---------- */
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const pad = (n) => String(n).padStart(2, '0');

export function findDate(s = '') {
  let m = s.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\.?,?\\s+(\\d{4})`, 'i'));
  if (m) return `${m[3]}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(m[1])}`;
  m = s.match(/\b(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4})\b/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = s.match(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, 'i'));
  if (m) return `${m[3]}-${pad(MONTHS[m[1].toLowerCase()])}-${pad(m[2])}`;
  return null;
}

export function findTime(s = '') {
  let m = s.match(/\b(\d{1,2})\s*[:.]\s*(\d{2})\s*(am|pm)\b/i);
  if (m) return `${+m[1]}:${m[2]} ${m[3].toUpperCase()}`;
  m = s.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (m) return `${+m[1]}:00 ${m[2].toUpperCase()}`;
  if (/12\s*[.:]\s*00\s*noon/i.test(s)) return '12:00 PM';
  return null;
}

function to24(t) {
  const m = t.match(/(\d+):(\d+)\s*(AM|PM)/);
  let h = +m[1] % 12;
  if (m[3] === 'PM') h += 12;
  return `${pad(h)}:${m[2]}`;
}

/* ---------- subject -> company ---------- */
function cleanSubject(s = '') {
  let prev;
  s = s.trim();
  do {
    prev = s;
    s = s
      .replace(/^(re|fwd?|fw)\s*:\s*/i, '')
      .replace(/^(update(d)?|reminder|urgent|important)\s*[:!-]*\s*/i, '')
      .replace(/^kind attention\s*!*\s*/i, '')
      .trim();
  } while (s !== prev);
  return s;
}

export function companyFromSubject(subject = '') {
  const s = cleanSubject(subject);
  const cut = s.search(
    /\s+[-–:|]|\b(super dream|dream|core offer|registration|shortlist\w*|pre-placement|internship|hiring|placement|drive|test|interview|offer)\b/i
  );
  const name = (cut > 0 ? s.slice(0, cut) : s).replace(/[\s.:!-]+$/, '').trim();
  return name || s.split(/\s+/).slice(0, 3).join(' ');
}

/* ---------- label -> value extraction for the CDC table format ---------- */
const LABELS = [
  'Name of the Company', 'Category', 'Date of Visit', 'Eligible Branches', 'Eligibility Criteria',
  'Eligibility', 'CTC', 'Stipend', 'Last date for Registration', 'Website', 'Job Location',
  'Job Description', 'Designation', 'Company Link', 'Role', 'Compensation',
  'Internship & Full-Time Compensation', 'Internship', 'Location', 'Qualification', 'YOP',
  'Evaluation Process',
].sort((a, b) => b.length - a.length);

function extractFields(text) {
  const out = {};
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const lab = LABELS.find(
      (l) => line.toLowerCase().startsWith(l.toLowerCase()) && !/\w/.test(line[l.length] || ' ')
    );
    if (lab && !(lab in out)) {
      cur = lab;
      out[cur] = line.slice(lab.length).replace(/^[\s:\-–|]+/, '');
    } else if (cur) {
      out[cur] += ' ' + line;
    }
  }
  return out;
}

function parseCtc(...sources) {
  for (const s of sources) {
    if (!s) continue;
    const nums = [];
    const rx = /(\d+(?:\.\d+)?)(?:\s*(?:[-–]|to)\s*₹?\s*(\d+(?:\.\d+)?))?\s*(?:LPA|lakhs?)/gi;
    let m;
    while ((m = rx.exec(s))) {
      nums.push(+m[1]);
      if (m[2]) nums.push(+m[2]);
    }
    if (nums.length) return { min: Math.min(...nums), max: Math.max(...nums) };
  }
  return { min: null, max: null };
}

function urlNear(text, marker) {
  const i = text.search(new RegExp(marker, 'i'));
  if (i < 0) return null;
  return (text.slice(i, i + 300).match(/https?:\/\/[^\s)\]>]+/) || [])[0] || null;
}

/* ---------- mail type detection ---------- */
export const isRegistration = (t = '') =>
  /last date for registration|eligible branches|name of the company|link to apply/i.test(t);

/* ---------- registration (company announcement) ---------- */
export function parseRegistration({ subject, text }) {
  const f = extractFields(text);
  const get = (...keys) => keys.map((k) => f[k]).find(Boolean) || '';

  const company = get('Name of the Company').split(/\s{2,}/)[0].trim() || companyFromSubject(subject);
  const category = get('Category').slice(0, 120);
  const degreeText = [get('Eligible Branches'), get('Qualification')].join(' ').trim() || text.slice(0, 2500);
  const btech = /\bB\.?\s?Tech\b/i.test(degreeText) || /\bB\.\s?E\b/i.test(degreeText);
  const isInternship = /intern/i.test(`${subject} ${category}`);

  const { min, max } = parseCtc(get('CTC'), get('Compensation'), text);
  let ctcText = max == null ? null : min === max ? `${max} LPA` : `${min}–${max} LPA`;
  if (ctcText && /converted/i.test(get('CTC'))) ctcText += ' (if converted)';

  const dl = get('Last date for Registration');
  const dlDate = findDate(dl);
  const dlTime = findTime(dl);
  const deadline = dlDate ? `${dlDate}T${dlTime ? to24(dlTime) : '23:59'}` : null;

  const applyLink =
    (get('Company Link').match(/https?:\/\/[^\s)\]>]+/) || [])[0] || urlNear(text, 'link to apply');

  return {
    company,
    category,
    branches: degreeText.slice(0, 200),
    btech,
    isInternship,
    ctcMin: min,
    ctcMax: max,
    ctcText,
    stipend: get('Stipend').slice(0, 60),
    deadline,
    visit: get('Date of Visit').slice(0, 200),
    location: get('Job Location', 'Location').slice(0, 80),
    role: get('Designation', 'Role').slice(0, 120),
    criteria: get('Eligibility Criteria', 'Eligibility').slice(0, 300),
    website: (get('Website').match(/\S+/) || [''])[0],
    applyLink,
  };
}

/* ---------- shortlist ---------- */
const canon = (s) =>
  [...s.toUpperCase()]
    .map((c, i) =>
      i % 2 === 0 ? (c === '0' ? 'O' : c === '1' ? 'I' : c) : c === 'O' ? '0' : c === 'I' ? '1' : c
    )
    .join('');

// Neo IDs alternate letter/digit, so O/0 and I/1 mix-ups are normalised by position
export function containsNeo(hay, neo) {
  const mine = canon(neo);
  const toks = hay.toUpperCase().match(new RegExp(`\\b[A-Z0-9]{${neo.length}}\\b`, 'g')) || [];
  return toks.some((t) => canon(t) === mine);
}

export function excelToText(buf) {
  const wb = XLSX.read(buf, { type: 'buffer' });
  const out = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
    for (const r of rows) out.push(r.join(' '));
  }
  return out.join('\n');
}

const tidy = (s) => s.replace(/\s+/g, ' ').replace(/[\s.,;:-]+$/, '').trim();

export function parseShortlist({ subject, text, excelText = '', neo }) {
  const matched = containsNeo(`${subject}\n${text}\n${excelText}`, neo);
  const head = `${subject}\n${text}`.slice(0, 4000);

  let venue = null, m;
  if ((m = head.match(/venue\s*[:\-–]\s*([^\n]+)/i))) venue = tidy(m[1]);
  else if ((m = head.match(/\d\s*(?:am|pm)\s*(?:onwards)?,?\s*(?:at|@)\s+([^\n]+)/i))) venue = tidy(m[1]);
  else if ((m = head.match(/\b(?:physically|offline|in[- ]person)\s+(?:at|in)\s+([A-Za-z][A-Za-z .&-]{2,60})/i)))
    venue = tidy(m[1]);
  if (venue) venue = venue[0].toUpperCase() + venue.slice(1);

  const mode = /\b(physically|offline|in[- ]person|on[- ]campus)\b/i.test(head)
    ? 'Offline'
    : /\b(online|virtual(?:ly)?|remote)\b/i.test(head)
    ? 'Online'
    : null;

  const r = head.match(/\bfor\s+(?:the\s+)?([A-Za-z0-9.& ]{2,30}?\s(?:test|assessment|interview|round|process|talk))\b/i);

  return {
    company: companyFromSubject(subject),
    round: r ? r[1].trim() : null,
    date: findDate(head),
    time: findTime(head),
    venue,
    mode,
    matched,
  };
}