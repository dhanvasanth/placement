import { isRegistration, parseRegistration, parseShortlist } from '../src/parser.js';
import { eligibility } from '../src/rules.js';

const regs = [
  { subject: 'MAILMODO : Registration : Dream Internship 2027', text: `DREAM INTERNSHIP - 2027 Batch
Name of the Company MAILMODO
Category Dream Internship
Date of Visit: Direct telephonic & virtual interviews on 12th December 2026 (9 AM onwards)
Eligible Branches All B. Tech (CSE/IT) related branches
Eligibility Criteria % in X and XII – 60% or 6.0 CGPA
No Standing Arrears
CTC 7 LPA (If converted)
Stipend 15000
Last date for Registration 09-12-2026 (2:00 PM)
Website www.mailmodo.com
Job Location: Pan India
Company Link : https://forms.gle/SqEvpfypttgHY6p56` },

  { subject: 'Ashok Leyland Super Dream Core Offer Registration - 2027 Batch', text: `Name of the Company Ashok Leyland
Category Super Dream Core Offer Registration - 2027 Batch
Eligible Branches M. Tech ( MECH / EEE) related branches
CTC 14 LPA
Stipend NA
Last date for Registration 09th December 2026 (12.00 Noon)
Website https://www.ashokleyland.com` },

  { subject: 'Revature super dream internship registration 2027 Batch', text: `Greetings from Revature!
Link to Apply: Click here [https://example.com/apply]
Role Applied Research Engineer
Compensation Full-Time: ₹15–25 LPA
Internship ₹40,000 per month | 3–6 months based on evaluation outcome
Location Chennai
Eligibility 10th 12th / Diploma UG PG Minimum 60% throughout academics
Qualification B.E. / B. Tech; M. Tech and MS candidates – All branches
YOP 2027` },

  { subject: 'update: QSC -Super Dream Internship - 2027 Batch', text: `Name of the Company QSC
Category Super Dream Internship
Eligible Branches B.Tech in CSE, IT, EEE, ECE(related branches)
CTC 10 LPA (If converted)
Stipend 30000 per month
Last date for Registration 10-12-2026 (4.00 pm)
Website www.qsc.com
Job location: Bengaluru` },
];

console.log('=== Registration mails (expect: MAILMODO, Revature, QSC eligible; Ashok Leyland not) ===');
console.table(
  regs.map((m) => {
    if (!isRegistration(m.text)) return { company: '(not detected as registration)' };
    const r = parseRegistration(m);
    return {
      company: r.company, btech: r.btech, intern: r.isInternship, ctc: r.ctcText,
      deadline: r.deadline, eligible: eligibility(r).ok, reason: eligibility(r).reason,
    };
  })
);

const TEST_NEO = 'Z6G3X5C3';
const shortlists = [
  { subject: 'Kind Attention!! Capgemini Shortlisted Students.', text: `Kind Attention!!
The following students from Vellore are shortlisted for the Aon Test on 14.12.2026 , Physically at vellore
NEOID
Y2X3W9T3
Z6G3X5C3
Q1J1R1I9`, excelText: '' },
  { subject: 'Lyric.ai Pre-placement talk, test & entire interview process is scheduled on 16th December 2026 by 9.00 AM at Chann Reddy Auditorium, Main Building - VIT Vellore campus',
    text: 'Find the below attached shortlist.', excelText: 'S.No NeoID\n1 Z6G3X5C3' },
];

console.log(`=== Shortlist mails (NEO_ID=${TEST_NEO}, both should match) ===`);
console.table(shortlists.map((m) => parseShortlist({ ...m, neo: TEST_NEO })));