/*
  The one place the price of a thing lives.

  create-order.js used to hold this map privately, which was fine while it
  was the only endpoint that needed to know what something costs. The
  coupon endpoints need the same numbers, and two copies of a price list
  is exactly the bug you don't want: a discount validated against ₹499
  and then charged against ₹999.

  Every amount here is in whole rupees and is server-side only. Nothing
  the browser sends is ever used as a price — the browser sends a `sku`,
  and the number comes from this file.
*/

const SKU_PRICES = {
  "student-full-report": { amount: 999, label: "Lume Live Full Clarity Report", alias: "student999" },
  "lume-lens-working-profile": { amount: 1999, label: "Lume Lens Working Profile", alias: "lens1999" },
  "parents-handbook": { amount: 199, label: "Parents Career Handbook", alias: "parents199" },
  /*
    A standalone downloadable PDF product — the 13-page Stream & Career
    Clarity Workbook sold from digital-products.html. A pure deliverable,
    not a booking or an on-site entitlement, so it needs no SKU_FLOW entry:
    generic fulfilment records the entitlement and notifies the owner.
    Delivery is automatic: the success screen and payment-return page offer
    a download that goes through routes/cashfree/workbook.js, which
    re-verifies the paid order, then reads the PDF from the project's
    private Firebase Storage bucket (object path WORKBOOK_STORAGE_PATH) and
    streams it. The file is NOT in this (public) repo and is never exposed
    to the browser, so it is never downloadable for free.
  */
  "stream-career-workbook": { amount: 249, label: "Stream & Career Clarity Workbook", alias: "workbook249" },
  /*
    The 19-page Career Discovery Worksheets (16 worksheets + quiz), sold from
    career-worksheets.html and digital-products.html. Delivered exactly like
    the workbook: routes/cashfree/workbook.js re-verifies the paid order and
    streams the PDF from private Firebase Storage (WORKSHEETS_STORAGE_PATH).
    The PDF and its print source are NOT in this public repo.
  */
  "career-discovery-worksheets": { amount: 149, label: "Career Discovery Worksheets", alias: "worksheets149" },
  /*
    Class 12 Psychology notes: all 7 NCERT chapters in one 132-page PDF, sold
    from class-12-psychology-notes.html. Chapter 1 is free in
    samples/psychology/. The owner sends the PDF on WhatsApp for now (whatsapp:true
    in cashfree-payments.js and payment-return.html). routes/cashfree/workbook.js
    can already serve it once the file is in private Firebase Storage
    (PSYCHOLOGY_NOTES_STORAGE_PATH). Chapters 2-7 are NOT in this public repo
    and must never be added to it.
  */
  "class-12-psychology-notes": { amount: 399, label: "Class 12 Psychology Notes (All 7 Chapters)", alias: "psynotes399" },
  // Class 11 set: all 8 NCERT chapters, 120 pages, sold from
  // class-11-psychology-notes.html. Same delivery and same rule as above: only
  // Chapter 1 may be in this public repo.
  "class-11-psychology-notes": { amount: 399, label: "Class 11 Psychology Notes (All 8 Chapters)", alias: "psynotes11" },
  /*
    Class 12 and Class 11 Physics notes: all 14 NCERT chapters of each class
    in one PDF, sold from class-12-physics-notes.html and
    class-11-physics-notes.html. Same delivery and same rule as the
    psychology notes: only Chapter 1 (samples/physics/) may be in this repo.
  */
  "class-12-physics-notes": { amount: 499, label: "Class 12 Physics Notes (All 14 Chapters)", alias: "phynotes499" },
  "class-11-physics-notes": { amount: 499, label: "Class 11 Physics Notes (All 14 Chapters)", alias: "phynotes11" },
  // Class 12 (10 chapters) and Class 11 (9 chapters) Chemistry notes, sold from
  // class-12-chemistry-notes.html and class-11-chemistry-notes.html. Same rule: only samples/chemistry/ in this repo.
  "class-12-chemistry-notes": { amount: 499, label: "Class 12 Chemistry Notes (All 10 Chapters)", alias: "chemnotes12" },
  "class-11-chemistry-notes": { amount: 499, label: "Class 11 Chemistry Notes (All 9 Chapters)", alias: "chemnotes11" },
  /*
    Class 12 (13 chapters) and Class 11 (19 chapters) Biology notes, sold from
    class-12-biology-notes.html and class-11-biology-notes.html. Same delivery and same rule: only
    Chapter 1 (samples/biology/) may be in this repo.
  */
  "class-12-biology-notes": { amount: 499, label: "Class 12 Biology Notes (All 13 Chapters)", alias: "bionotes499" },
  "class-11-biology-notes": { amount: 499, label: "Class 11 Biology Notes (All 19 Chapters)", alias: "bionotes11" },
  /*
    Class 10 notes: Science, Maths, Social Science, English and Hindi. One PDF
    per subject, each sold from its own class-10-<subject>-notes.html page.
    Same delivery and same rule: only Chapter 1 (samples/<subject>/) may be in
    this repo.
  */
  "class-10-science-notes": { amount: 499, label: "Class 10 Science Notes (All 13 Chapters)", alias: "scinotes10" },
  "class-10-maths-notes": { amount: 499, label: "Class 10 Maths Notes (All 14 Chapters)", alias: "mathnotes10" },
  "class-10-social-science-notes": { amount: 499, label: "Class 10 Social Science Notes (All 22 Chapters)", alias: "sstnotes10" },
  "class-10-english-notes": { amount: 499, label: "Class 10 English Notes (All 23 Chapters)", alias: "engnotes10" },
  "class-10-hindi-notes": { amount: 499, label: "Class 10 Hindi Notes (All 32 Chapters)", alias: "hinnotes10" },
  // Class 12 Commerce notes (Accountancy, Business Studies, Economics), one ₹499 PDF per subject, sold from class-12-commerce-notes.html.
  "class-12-accountancy-notes": { amount: 499, label: "Class 12 Accountancy Notes (All 9 Chapters)", alias: "accnotes12" },
  "class-12-business-studies-notes": { amount: 499, label: "Class 12 Business Studies Notes (All 12 Chapters)", alias: "bstnotes12" },
  "class-12-economics-notes": { amount: 499, label: "Class 12 Economics Notes (All 8 Units and Project Guide)", alias: "econotes12" },
  // Class 12 Humanities notes (History, Political Science, Geography, Sociology), one ₹499 PDF per subject, sold from class-12-humanities-notes.html.
  "class-12-history-notes": { amount: 499, label: "Class 12 History Notes (All 12 Chapters)", alias: "histnotes12" },
  "class-12-political-science-notes": { amount: 499, label: "Class 12 Political Science Notes (All 15 Chapters)", alias: "polnotes12" },
  "class-12-geography-notes": { amount: 499, label: "Class 12 Geography Notes (All 21 Chapters)", alias: "geonotes12" },
  "class-12-sociology-notes": { amount: 499, label: "Class 12 Sociology Notes (All 11 Chapters)", alias: "socnotes12" },
  /*
    One-time ₹199 unlock for the NEET and CUET college predictors. A pure
    on-site entitlement — no PDF or booking to deliver — so it needs no entry
    in any SKU flow map; generic fulfilment records the entitlement, and the
    predictor pages gate the full college list behind lumeCashfreeVerifyAccess.
    Shared across both predictors on purpose: one payment unlocks both.
  */
  "predictor-unlock": { amount: 199, label: "NEET & CUET College Predictor — Full List Unlock", alias: "predictor199" },
  /*
    One-time ₹49 unlock for the Stream Selector quiz. Like predictor-unlock,
    this is a pure on-site entitlement — no PDF or booking to deliver — so it
    needs no SKU-flow entry; generic fulfilment records the entitlement and
    the quiz page gates the full result behind lumeCashfreeVerifyAccess. The
    quiz itself stays free to take; only the full scored result is paid.
  */
  "stream-unlock": { amount: 49, label: "Stream Selector — Full Result Unlock", alias: "stream49" },
  "career-intelligence-roadmap": { amount: 1499, label: "Career Intelligence Detailed Roadmap", alias: "roadmap1499" },
  "stream-clarity-session": { amount: 999, label: "Stream Clarity Counselling Session", alias: "stream999" },
  "career-direction-session": { amount: 1499, label: "Career Direction Counselling Session", alias: "careerdir1499" },
  /*
    The one 1:1 session. Career guidance and emotional wellness are the
    same 45 minutes with the same counsellor, so they are one product
    priced once; the framing that suits a given visitor lives in the page
    copy, not in a second SKU.

    This replaced the ₹49 "intro-session". Sessions are now charged in full
    before booking — there is no discounted "first session" any more (the
    old FIRST50 ₹499 → ₹249 offer has been retired). The old ₹49 SKU is gone
    from this catalogue so no new order can be created at ₹49, but it is
    deliberately still recognised by order-status.js, the payment-return
    page and the SKU_FLOW map — clients who bought one still have an
    entitlement, and those paths must keep resolving it.
  */
  "wellness-session": { amount: 499, label: "1:1 Mental Health Session", alias: "session499" },
  /*
    The base career 1:1. Same 45 minutes and the same self-booked-slot flow
    as wellness-session, but a distinct product priced at ₹699 — career
    guidance (stream, course and career direction) is charged above the
    ₹499 mental-health session. Clients pay first, then pick their own slot,
    exactly like every other booking SKU.
  */
  "career-session": { amount: 699, label: "Career Counselling Session", alias: "career699" },
  /*
    Optional senior-clinician 1:1 — the same 45 minutes as wellness-session
    but with a senior counsellor, priced higher so visitors who read price
    as a quality signal have a tier to choose. Still a booking SKU: the
    client picks their own slot after paying.
  */
  "senior-clinician-session": { amount: 1099, label: "Senior Clinician 1:1 Session", alias: "senior1099" },
  /*
    Bundled offers — "The Clarity Ladder". These are sold once at a single
    price here; what a visitor sees as the "regular / separate" number is
    page copy only (the anchor), never a second charge. Fulfilment treats
    the session-bearing packs as booking SKUs so the client picks their own
    slots and the owner is told to expect the bundled number of sessions.
  */
  "career-clarity-pack": { amount: 2499, label: "Career Clarity Pack (Full Report + 2 Sessions + Roadmap)", alias: "claritypack2499" },
  "complete-clarity-program": { amount: 4499, label: "Complete Clarity Program (Report + 4 Sessions + Roadmap + 30-day Follow-up)", alias: "complete4499" },
  "mental-health-support-plan": { amount: 1799, label: "Mental Health 4-Session Support Plan", alias: "mhplan1799" },
  // Internship tracks are sold in supervised hours. The SKU keys are kept as-is
  // so orders placed before the hours-based relaunch still resolve.
  "internship-1-month": { amount: 3499, label: "Practitioner Foundations (60 supervised hours)", alias: "intern60h3499" },
  "internship-2-month": { amount: 5999, label: "Advanced Fellowship (120 supervised hours)", alias: "intern120h5999" },
  "internship-240-hour": { amount: 11999, label: "University Credit Track (240 supervised hours)", alias: "intern240h11999" },
  // Optional low-cost entry to the internship ladder: an observership plus a
  // certificate, priced to compete with ₹2,000–2,500 rivals and funnel up to
  // the supervised tracks. Seat confirmed after a screening call, like the
  // other internship SKUs — not a self-booking calendar product.
  "internship-observership": { amount: 1999, label: "Observership + Certificate", alias: "observe1999" },
  /*
    Premium upgrade offered on the assessment checkout: a 1:1 hour with
    Dheeraj Ghughtyal (Founder's Office Head, CoverYou) on top of the
    Full Clarity Report. Priced once here, like everything else.
  */
  "industry-expert-session": { amount: 7500, label: "Talk to Industry Expert - Dheeraj Ghughtyal", alias: "expert7500" },
  "internship-lume-lens": { amount: 500, label: "Lume Lens Report (Intern Add-On)", alias: "internlens500" },
  /*
    One month of online psychology tuition (CBSE Class 11 or 12), notes,
    PYQs and PPTs included. A one-time payment per month, not a mandate:
    the student pays again to continue. Class timings are fixed with the
    tutor after payment, so this is not a calendar-booking SKU.
  */
  "psychology-tuition-monthly": { amount: 7999, label: "Psychology Tuition - 1 Month (Class 11/12)", alias: "psytuition7999" },
  /*
    College-level psychology tuition (BA / BSc) — one month, priced above
    the Class 11/12 tuition because it covers university semester papers,
    research methods, statistics and practicals. Same one-time-per-month
    model as psychology-tuition-monthly; timings fixed with the tutor after
    payment, so not a calendar-booking SKU.
  */
  "psychology-tuition-college-monthly": { amount: 9999, label: "Psychology Tuition - 1 Month (BA/BSc)", alias: "psytuitioncollege9999" },
  /*
    The one-time fee a counsellor pays to become a Lume Live partner.
    Only sold to accounts the owner has approved after the vetting call —
    create-order.js asks api/_lib/partners.js before pricing it.
  */
  "partner-joining-fee": { amount: 1999, label: "Lume Live Partner Joining Fee", alias: "partner1999" }
};

function getProduct(sku){
  const key = String(sku || "");
  return Object.prototype.hasOwnProperty.call(SKU_PRICES, key) ? SKU_PRICES[key] : null;
}

module.exports = { SKU_PRICES, getProduct };
