/** Starting points for new documents and spreadsheets. Plain local strings; nothing leaves the browser. */

/** Miniature layout blocks for the template gallery thumbnails. */
export type DocPreviewBlock =
  | { k: "title"; t: string }
  | { k: "meta"; n: number }
  | { k: "head"; t: string }
  | { k: "para"; n: number }
  | { k: "list"; n: number; check?: boolean }
  | { k: "table"; c: number; r: number }
  | { k: "sign" }
  | { k: "gap" };

export type DocTemplate = { id: string; name: string; blurb: string; body: string; preview: DocPreviewBlock[] };
export type SheetTemplate = { id: string; name: string; blurb: string; csv: string };

export const DOC_TEMPLATES: DocTemplate[] = [
  {
    id: "proposal",
    name: "Proposal",
    blurb: "A clear case for a project, with scope and next steps.",
    body: `# Project proposal

**Prepared for:**
**Prepared by:**
**Date:**

## The problem
Describe what is not working and why it matters now.

## Proposed approach
- What we will do
- Why this approach
- What success looks like

## Scope and timeline
| Phase | Work | When |
| --- | --- | --- |
| 1 | Discovery | Week 1 |
| 2 | Build | Weeks 2–4 |
| 3 | Launch | Week 5 |

## Investment
Outline the budget, people and tools needed.

## Next steps
1. Review this proposal
2. Agree on the scope
3. Confirm dates
`,
    preview: [{ k: "title", t: "Project proposal" }, { k: "meta", n: 2 }, { k: "gap" }, { k: "head", t: "The problem" }, { k: "para", n: 2 }, { k: "head", t: "Approach" }, { k: "list", n: 3 }, { k: "table", c: 3, r: 3 }],
  },
  {
    id: "meeting",
    name: "Meeting notes",
    blurb: "Agenda, decisions and action items in one page.",
    body: `# Meeting notes

**Date:**
**Attendees:**

## Agenda
1. First topic
2. Second topic

## Notes
- 

## Decisions
- 

## Action items
- [ ] Owner — task — due date
- [ ] Owner — task — due date

## Next meeting
`,
    preview: [{ k: "title", t: "Meeting notes" }, { k: "meta", n: 2 }, { k: "gap" }, { k: "head", t: "Agenda" }, { k: "list", n: 2 }, { k: "gap" }, { k: "head", t: "Action items" }, { k: "list", n: 3, check: true }],
  },
  {
    id: "report",
    name: "Report",
    blurb: "Summary, highlights, metrics and next steps.",
    body: `# Monthly report

## Summary
One short paragraph on the month.

## Highlights
- 

## Metrics
| Metric | Last month | This month | Change |
| --- | --- | --- | --- |
|  |  |  |  |

## Risks and blockers
- 

## Next steps
- 
`,
    preview: [{ k: "title", t: "Monthly report" }, { k: "para", n: 2 }, { k: "gap" }, { k: "table", c: 4, r: 3 }, { k: "gap" }, { k: "head", t: "Highlights" }, { k: "list", n: 2 }],
  },
  {
    id: "invoice",
    name: "Invoice",
    blurb: "A simple invoice with items and a total.",
    body: `# Invoice

**From:**
**Bill to:**
**Invoice number:**
**Due date:**

| Description | Quantity | Rate | Amount |
| --- | --- | --- | --- |
| Work item | 1 | 0.00 | 0.00 |
| Work item | 1 | 0.00 | 0.00 |

**Total:**

Payment details:
`,
    preview: [{ k: "title", t: "Invoice" }, { k: "meta", n: 2 }, { k: "gap" }, { k: "table", c: 4, r: 3 }, { k: "gap" }, { k: "para", n: 1 }, { k: "sign" }],
  },
  {
    id: "letter",
    name: "Letter",
    blurb: "A warm personal letter on a clean page.",
    body: `Dear ,

I wanted to write to you about

With love,

`,
    preview: [{ k: "title", t: "Dear friend," }, { k: "gap" }, { k: "para", n: 3 }, { k: "gap" }, { k: "para", n: 2 }, { k: "gap" }, { k: "para", n: 1 }, { k: "sign" }],
  },
  {
    id: "brief",
    name: "Project brief",
    blurb: "Goal, audience, scope and team on one page.",
    body: `# Project brief

**Project:**
**Owner:**
**Status:** Draft

## Goal
What outcome are we aiming for?

## Audience
Who is this for and what do they need?

## Scope
In scope:
- 

Out of scope:
- 

## Timeline
| Milestone | Date |
| --- | --- |
| Kick-off |  |
| First draft |  |
| Launch |  |

## Team
- 
`,
    preview: [{ k: "title", t: "Project brief" }, { k: "meta", n: 3 }, { k: "gap" }, { k: "head", t: "Goal" }, { k: "para", n: 2 }, { k: "head", t: "Timeline" }, { k: "table", c: 2, r: 3 }],
  },
];

export const SHEET_TEMPLATES: SheetTemplate[] = [
  {
    id: "budget",
    name: "Monthly budget",
    blurb: "Planned vs actual spending by category.",
    csv: `Category,Planned,Actual,Difference
Housing,1200,1200,=B2-C2
Groceries,450,512,=B3-C3
Transport,120,96,=B4-C4
Fun,150,138,=B5-C5
Savings,400,400,=B6-C6
Total,=SUM(B2:B6),=SUM(C2:C6),=SUM(D2:D6)`,
  },
  {
    id: "subscriptions",
    name: "Subscriptions",
    blurb: "Every recurring payment and its renewal date.",
    csv: `Service,Plan,Monthly,Renewal,Status
Storage,Plus,2.99,1 Jan,Active
Notes,Free,0,,Active
Music,Family,16.99,14 Jan,Active
News,Monthly,5,22 Jan,Review
Total,,=SUM(C2:C5),,`,
  },
  {
    id: "expenses",
    name: "Expense tracker",
    blurb: "A running list of what was spent and why.",
    csv: `Date,Category,Description,Amount,Payment
2026-12-01,Home,Paper and pens,12.40,Card
2026-12-03,Food,Coffee with Sam,8.50,Cash
2026-12-05,Travel,Train ticket,24.00,Card
Total,,,=SUM(D2:D4),`,
  },
  {
    id: "savings",
    name: "Savings goals",
    blurb: "Targets, what is saved and what remains.",
    csv: `Goal,Target,Saved,Remaining,Progress
Emergency fund,3000,1200,=B2-C2,=C2/B2
Trip to Lisbon,1500,450,=B3-C3,=C3/B3
New laptop,1800,900,=B4-C4,=C4/B4
Total,=SUM(B2:B4),=SUM(C2:C4),=SUM(D2:D4),`,
  },
  {
    id: "planner",
    name: "Weekly planner",
    blurb: "One row per day, with a focus and top task.",
    csv: `Day,Focus,Top task,Done
Monday,Deep work,,No
Tuesday,Meetings,,No
Wednesday,Writing,,No
Thursday,Admin,,No
Friday,Review and plan,,No`,
  },
  {
    id: "invoices",
    name: "Invoice tracker",
    blurb: "Who owes what, and when it is due.",
    csv: `Invoice,Client,Issued,Due,Amount,Status
INV-001,Acme,2026-12-01,2026-12-15,1200,Sent
INV-002,Northwind,2026-12-08,2026-12-22,850,Draft
INV-003,Bluebird,2026-12-12,2026-12-26,640,Paid`,
  },
];
