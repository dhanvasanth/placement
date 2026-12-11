import { askJson } from './llm.js';
import { companyFromSubject } from './parser.js';

const SYSTEM = `You read placement mails sent to engineering students of an Indian university (VIT). Return ONLY one JSON object, no extra text. Never invent facts: use null or "" when something is not in the mail.

Choose "type":
- "registration": a company announces a drive / internship / offer and asks students to register or apply.
- "shortlist": announces students shortlisted for a test, interview or pre-placement talk, with schedule details (the ID list itself has been removed). If the mail says a shortlist spreadsheet is attached and talks about a test/interview/talk schedule, it is a shortlist.
- "other": anything else.

If type is "registration" return exactly these keys:
{"type":"registration","company":"","category":"","offerType":"internship|fte|both|unknown","allowsBTech":true,"branches":"","ctcMinLPA":null,"ctcMaxLPA":null,"ctcNote":"","stipend":"","deadline":null,"visit":"","location":"","role":"","criteria":"","website":"","applyLink":"","howToApply":"","summary":""}

Rules for registration:
- offerType: "internship" if ONLY an internship is offered (even when the mail says "CTC X LPA if converted"); "fte" if only full-time; "both" if internship AND full-time are both offered.
- allowsBTech: true if B.Tech / B.E. students are among the eligible degrees (including "all branches" for B.E./B.Tech). false if only M.Tech / MCA / MBA / MS etc.
- ctcMinLPA / ctcMaxLPA: numbers in lakhs per annum. A single CTC fills both. ctcNote: short note like "if converted". Do not treat monthly stipend as CTC.
- stipend: monthly stipend as short text, e.g. "30000 per month".
- deadline: last date to register, as "YYYY-MM-DD HH:mm" in 24-hour time (12.00 Noon = 12:00). null if absent.
- branches: eligible degrees/branches, short. criteria: eligibility percentages / arrears, one short line.
- visit: date or mode of the selection process, short.
- howToApply: one or two short sentences, only if the mail gives special steps (e.g. fill a form, record a video). Otherwise "".
- summary: ONE neat sentence, max 25 words.

If type is "shortlist" return exactly these keys:
{"type":"shortlist","company":"","round":"","date":null,"time":null,"venue":"","mode":null,"instructions":"","summary":""}

Rules for shortlist:
- company: the hiring company's name (never words like "Placement" or "Shortlist").
- round: what the event is, e.g. "Pre-Placement Talk & Online Test", "Aon Test", "Interview".
- date: "YYYY-MM-DD". time: reporting/start time like "9:00 AM". venue: place name (building, hall, campus).
- mode: "Offline" if students must physically go to a venue (even if the test itself is computer-based), "Online" only if it is fully remote.
- instructions: max 25 words of the most important instructions. summary: ONE neat sentence.

If type is "other" return {"type":"other"}.`;

const WORTH_READING = /regist|shortlist|test|interview|internship|placement|drive|ctc|lpa|recruit|pre-?placement/i;

function clean(text, neoLen) {
  const idRx = new RegExp(`\\b(?=[A-Z0-9]*\\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{${neoLen}}\\b`, 'gi');
  return text
    .split(/warm regards|disclaimer:/i)[0]
    .replace(idRx, '')
    .replace(/#N\/A/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
    .slice(0, 5000);
}

const n = (v) => {
  const x = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(x) ? x : null;
};
const s = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function extractWithLLM({ subject, text, mailDate, neoLen, hasSheet }) {
  const body = clean(text, neoLen);
  if (!WORTH_READING.test(`${subject} ${body}`) && !hasSheet) return { type: 'other' };

  const user =
    `Mail received on: ${mailDate.slice(0, 10)}\n` +
    `Spreadsheet attached: ${hasSheet ? 'yes (shortlist ids are inside it)' : 'no'}\n` +
    `Subject: ${subject}\n\nBody:\n${body}`;

  const d = await askJson(SYSTEM, user);

  if (d.type === 'registration') {
    const min = n(d.ctcMinLPA);
    const max = n(d.ctcMaxLPA) ?? min;
    let ctcText = max == null ? null : min == null || min === max ? `${max} LPA` : `${min}–${max} LPA`;
    if (ctcText && /convert/i.test(s(d.ctcNote))) ctcText += ' (if converted)';
    const offerType = ['internship', 'fte', 'both'].includes(d.offerType) ? d.offerType : 'unknown';
    const dl = s(d.deadline, 20);

    return {
      type: 'registration',
      company: s(d.company, 80) || companyFromSubject(subject),
      category: s(d.category, 120),
      offerType,
      isInternship: offerType === 'internship',
      btech: d.allowsBTech === true,
      branches: s(d.branches, 200),
      ctcMin: min ?? max,
      ctcMax: max,
      ctcText,
      stipend: s(d.stipend, 60),
      deadline: /^\d{4}-\d{2}-\d{2}/.test(dl) ? dl.replace(' ', 'T').slice(0, 16) : null,
      visit: s(d.visit, 200),
      location: s(d.location, 80),
      role: s(d.role, 120),
      criteria: s(d.criteria, 300),
      website: s(d.website, 120),
      applyLink: s(d.applyLink, 300) || null,
      howToApply: s(d.howToApply, 300),
      summary: s(d.summary, 200),
    };
  }

  if (d.type === 'shortlist') {
    const date = s(d.date, 12);
    return {
      type: 'shortlist',
      company: s(d.company, 80) || companyFromSubject(subject),
      round: s(d.round, 80) || null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
      time: s(d.time, 20) || null,
      venue: s(d.venue, 150) || null,
      mode: ['Online', 'Offline'].includes(d.mode) ? d.mode : null,
      instructions: s(d.instructions, 250),
      summary: s(d.summary, 200),
    };
  }

  return { type: 'other' };
}