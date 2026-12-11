import 'dotenv/config';
import { extractWithLLM } from '../src/extract.js';
import { eligibility } from '../src/rules.js';

const samples = [
  {
    subject: 'update: QSC -Super Dream Internship - 2027 Batch',
    text: `Name of the Company QSC
Category Super Dream Internship
Eligible Branches B.Tech in CSE, IT, EEE, ECE(related branches)
CTC 10 LPA (If converted)
Stipend 30000 per month
Last date for Registration 10-12-2026 (4.00 pm)
Job location: Bengaluru`,
  },
  {
    subject: 'Placement Shortlist',
    text: `The Kanini Pre-Placement Talk (PPT) & Online Test is scheduled to be conducted at the VIT Chennai Campus on 29th October 2026 at 9:00 AM.
Reporting Venue: AB-3, Kamaraj Auditorium
After the PPT, the Online Test will be conducted in the CDC Labs.
Students must be dressed in Business Formals.`,
    hasSheet: true,
  },
];

for (const m of samples) {
  const r = await extractWithLLM({ ...m, mailDate: new Date().toISOString(), neoLen: 8, hasSheet: !!m.hasSheet });
  console.log(JSON.stringify(r, null, 2));
  if (r.type === 'registration') console.log('ELIGIBLE?', eligibility(r));
  console.log('-----');
}