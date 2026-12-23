/*
  Lume Live — coupon codes and discounts.

  ───────────────────────────────────────────────────────────────────────
  Where a coupon lives
  ───────────────────────────────────────────────────────────────────────
  Firestore collection `coupons`, one document per code, document id =
  the uppercased code. Written by tools/seed-coupons.mjs (or by hand in
  the Firebase console); read here with the Admin SDK, which bypasses
  security rules, so the browser can never read or write this collection
  directly.

    coupons/{CODE} = {
      code             string   uppercase, unique (== document id)
      discount_type    string   'percentage' | 'flat'
      discount_value   number   50 (= 50%)  |  200 (= ₹200 off)
      applicable_packs string[] SKU ids this code works on.
                                EMPTY ARRAY means "every pack" — see
                                appliesToPack() below.
      is_active        boolean  default true
      expiration_date  string?  ISO date; optional, null = never expires
      usage_limit      number?  optional, null = unlimited
      times_used       number   default 0, incremented on CONFIRMED payment
      -- optional extras, all safe to omit --
      min_amount       number?  order must be at least this much
      description      string?  shown in the hero banner
      headline         string?  shown in the hero banner
      promote          boolean  surface this code in the hero banner

      -- per-person rules; both need a phone or email to evaluate --
      per_customer_limit number?  how many times ONE person may use it
      max_recipients   number?  how many accounts may hold the code at
                                once. null = no cap. Enforced by
                                issueCoupon, not at checkout
      first_time_only    boolean  refuse if they have bought before
      first_time_skus    string[] what "bought before" means; defaults to
                                  applicable_packs
      requires_referral  boolean  only for someone a friend referred —
                                  needs the account uid, see below
    }

  usage_limit is a global cap; per_customer_limit is per person. A code
  meant as "your first session" needs the second — without it the same
  client claims it every month, which is exactly what FIRST50 did before
  these two fields existed.

  DEFAULT_COUPONS below is the same data in code form. It is the fallback
  when Firestore is unreachable or not yet seeded, so the offer keeps
  working on a fresh deploy instead of erroring at checkout. A Firestore
  document of the same code fully replaces its default.

  ───────────────────────────────────────────────────────────────────────
  Why the maths lives here and not in the browser
  ───────────────────────────────────────────────────────────────────────
  /api/coupons/validate exists so the client can SHOW a discount. It is
  not what makes the discount real. create-order.js calls quote() again,
  from the same code path, and charges what quote() returns — so editing
  the price in devtools changes what the page displays and nothing else.
*/

const { getProduct } = require("./catalog");
const crypto = require("crypto");
const { normalizePhone, normalizeEmail } = require("./identity");
// Just the collection name. referrals.js keeps its Firestore handle lazy,
// so this does not drag firebase-admin in at load time.
const { ATTRIBUTIONS: REFERRAL_ATTRIBUTIONS } = require("./referrals");

const COLLECTION = "coupons";
const REDEMPTIONS = "couponRedemptions";
// One document per (code, person), holding how many times that person has
// redeemed that code. See identityKeys() for what "person" means.
const CUSTOMER_USES = "couponCustomers";

// Cashfree will not create an order for ₹0, and a free session should be
// a deliberate act (a free-slot link), not something a 100%-off code can
// produce by accident. Every discount leaves at least this much payable.
const MIN_CHARGE = 1;

/* ============================================================
   The live offer catalogue (fallback + seed source)
   ============================================================ */
const DEFAULT_COUPONS = [
  {
    /*
      LIVE acquisition offer. FIRST50 takes a first-time client's first
      mental-health session from ₹499 to ₹249 (50% off wellness-session
      only — career-session is full price). It is a deliberate, promoted
      front door: bookings fell after this offer was retired, so it is
      back on to lower the trust barrier for cold traffic. The client still
      pays before booking — just ₹249 instead of ₹499 — so the no-ghosting
      rule is unaffected. first_time_only + per_customer_limit keep it to a
      genuine first session, once per person.

      If the catalogue has been seeded into Firestore, the live on/off flag
      lives there: this code default only takes effect where FIRST50 is
      unseeded, so re-seed (tools/seed-coupons.mjs) or flip is_active in the
      Firebase console to make the change live without a redeploy.
    */
    code: "FIRST50",
    discount_type: "percentage",
    discount_value: 50,
    applicable_packs: ["wellness-session"],
    is_active: true,
    expiration_date: null,
    usage_limit: null,
    times_used: 0,
    // One per person, and only if they have never bought a session before.
    // first_time_skus names the retired ₹49 SKU too, so someone who took
    // the old introductory session does not get a "first" session twice.
    per_customer_limit: 1,
    first_time_only: true,
    first_time_skus: ["wellness-session", "intro-session"],
    headline: "50% off your first mental-health session",
    // No prices in here — the badge renders base/final from the catalogue
    // right beside the headline, so repeating them reads as a stutter.
    description: "A 45-minute 1:1 with a qualified counsellor (M.Sc Clinical Psychology). Tap the code, use it at checkout.",
    promote: true
  },
  {
    /*
      RESULTS300 — board-results season offer: ₹300 off the Stream Clarity
      Session (₹999 → ₹699), for parents choosing a stream after results.

      Live but NOT advertised (promote:false): it never appears on a badge
      or in /api/coupons/active. The owner hands it out directly — the code
      string, or a ?coupon=RESULTS300 link that pre-fills it at checkout.
      Anyone who has it can use it; it is simply not displayed on the site.

      Seasonal: the catalogue has an end date but no start date, so a
      seasonal code is switched on by hand when its season opens and
      retires itself on expiration_date. Pausing or re-opening it next year
      is a single is_active flag in the Firebase console — no deploy. A flat
      code (not a percentage) so it can never scale onto a dearer SKU.
    */
    code: "RESULTS300",
    discount_type: "flat",
    discount_value: 300,
    applicable_packs: ["stream-clarity-session"],
    is_active: true,
    expiration_date: "2027-08-01",
    usage_limit: null,
    times_used: 0,
    headline: "₹300 off a Stream Clarity Session",
    description: "Board results are out — book a Stream Clarity Session and take ₹300 off.",
    promote: false,
    first_time_only: false
  },
  {
    /*
      SEATS100 — a capped offer: 40% off the Full Clarity Report
      (₹999 → ₹599) for the first 100 students. The "100" is the seat
      count, not the discount.

      Live but NOT advertised (promote:false): it never appears on a badge
      or in /api/coupons/active. The owner hands it out directly — the code
      string, or a ?coupon=SEATS100 link that pre-fills it at checkout.

      usage_limit is a GLOBAL cap, counted in Firestore only on confirmed
      payment, so "first 100 students" stays honest: the code is refused at
      checkout (limit_reached) the moment the 100th report is paid for,
      rather than quietly over-selling.

      No per_customer_limit and not first_time_only: the cap is the whole
      mechanism and it is global, so there is nothing per-person to add.
      It names its pack, because a percentage code with an empty
      applicable_packs would also take 40% off the ₹11,999 track.
    */
    code: "SEATS100",
    discount_type: "percentage",
    discount_value: 40,
    applicable_packs: ["student-full-report"],
    is_active: true,
    expiration_date: null,
    usage_limit: 100,
    times_used: 0,
    headline: "40% off the Full Clarity Report — first 100 students",
    description: "Limited to the first 100 students: 40% off the ₹999 Full Clarity Report.",
    promote: false,
    first_time_only: false
  },
  {
    code: "MIND50",
    discount_type: "percentage",
    discount_value: 50,
    applicable_packs: ["wellness-session"],
    is_active: false,   // switched off — no promotional session discounts are live
    expiration_date: null,
    usage_limit: 200,
    times_used: 0,
    headline: "50% off a counselling session",
    description: "Mental-health awareness offer on any 1:1 counselling session.",
    promote: false,
    first_time_only: false
  },
  {
    code: "CAREER30",
    discount_type: "percentage",
    discount_value: 30,
    applicable_packs: ["student-full-report", "career-intelligence-roadmap"],
    is_active: false,   // switched off — no promotional session discounts are live
    expiration_date: null,
    usage_limit: null,
    times_used: 0,
    headline: "30% off the Full Clarity Report",
    description: "For students booking a psychometric assessment pack.",
    promote: false,
    first_time_only: false
  },
  {
    code: "PARENT200",
    discount_type: "flat",
    discount_value: 200,
    applicable_packs: ["student-full-report", "stream-clarity-session"],
    is_active: false,   // switched off — no promotional session discounts are live
    expiration_date: null,
    usage_limit: null,
    times_used: 0,
    headline: "₹200 off for parents",
    description: "₹200 off a Full Clarity Report or a Stream Clarity session.",
    promote: false,
    first_time_only: false
  },
  {
    /*
      The friend's half of the referral programme.

      Scoped to the reports and the premium career sessions rather than the
      base ₹499 mental-health session: the referral reward is meant to pull
      people toward the fuller products, and the base session is already
      priced as low as it goes.

      promote:false keeps it out of the hero badge. It is gated on
      requires_referral, so advertising it to everybody would mostly
      generate refusals at checkout from people who never had a link.
    */
    code: "FRIEND100",
    discount_type: "flat",
    discount_value: 100,
    applicable_packs: [
      "student-full-report",
      "stream-clarity-session",
      "career-direction-session",
      "career-intelligence-roadmap"
    ],
    is_active: true,
    expiration_date: null,
    usage_limit: null,
    times_used: 0,
    requires_referral: true,
    per_customer_limit: 1,
    first_time_only: true,
    headline: "₹100 off because a friend invited you",
    description: "Your friend sent you here. This takes ₹100 off your first report or counselling session.",
    promote: false
  },
  {
    /*
      Superseded by FRIEND100 and the referral ledger. Left parked rather
      than deleted so an old order that carries the code still resolves;
      the ₹200 it refers to was the REFERRER's discount under the manual
      WhatsApp scheme that book-session.html used to run, which is not
      how any of this works now.
    */
    code: "REFER200",
    discount_type: "flat",
    discount_value: 200,
    applicable_packs: ["student-full-report"],
    is_active: false,   // switched off — no promotional session discounts are live
    expiration_date: null,
    usage_limit: null,
    times_used: 0,
    headline: "₹200 off when a friend refers you",
    description: "Matches the ₹200 referral credit promised on the booking page.",
    promote: false,
    first_time_only: false
  },
  {
    code: "INTERN500",
    discount_type: "flat",
    discount_value: 500,
    applicable_packs: ["internship-1-month", "internship-2-month", "internship-240-hour"],
    is_active: false,   // switched off — no promotional session discounts are live
    expiration_date: null,
    usage_limit: 50,
    times_used: 0,
    headline: "₹500 off an internship track",
    description: "Early-cohort pricing for psychology students.",
    promote: false,
    first_time_only: false
  },
  {
    /*
      A single free Full Clarity Report, to be handed to one person.

      Two things about this code are deliberate and worth knowing before
      anyone edits it:

      - It charges ₹1, not ₹0. Cashfree will not create a zero-value
        order, so discountFor() caps every discount at base - MIN_CHARGE.
        100% here means "as free as this gateway allows"; the client sees
        ₹999 struck through and ₹1 payable. Raising discount_value above
        100 changes nothing — the cap decides.

      - promote:false keeps it out of /api/coupons/active, which is what
        draws the offer badges on the site. A one-use 100%-off code shown
        publicly would be claimed by the first stranger to see it, not by
        the person it was meant for. Do not set this true.

      usage_limit:1 is counted in Firestore by recordRedemption, and only
      once Cashfree confirms payment — so the code stays claimable until
      someone actually completes checkout with it, rather than being
      burned by anyone who merely types it in.
    */
    code: "CLARITY100",
    discount_type: "percentage",
    discount_value: 100,
    applicable_packs: ["student-full-report"],
    /*
      OFF here on purpose, and issued from Firestore instead.

      The recipient's email address is personal data and this repository
      is public, so it is not written down here — `npm run coupons:issue`
      puts it on the `coupons/CLARITY100` document, which Firestore
      layers over this definition (see loadCoupon).

      That makes this pair the fail-safe: if the document is missing, or
      Firestore is unreachable, the code falls back to inactive and
      unrestricted — off for everybody — rather than to a live 100%-off
      code with no named recipient, which would belong to whoever typed
      the string first. Do not switch this to true; issue it instead.
    */
    is_active: false,
    restricted_to_emails: [],
    expiration_date: null,
    // One use, in total, across everybody, for ever. There is no reset
    // short of clearing the counter in Firestore by hand.
    usage_limit: 1,
    times_used: 0,
    per_customer_limit: 1,
    headline: "Full Clarity Report on us",
    description: "A one-time invitation code for the ₹999 Full Clarity Report.",
    promote: false,
    first_time_only: false
  },
  {
    /*
      FAMILY101 — a free Full Clarity Report, for people the owner chooses.

      This is the student assessment on us. It behaves exactly like
      CLARITY100: 100% off `student-full-report`, which discountFor() caps
      at base - MIN_CHARGE, so the recipient sees ₹999 struck through and
      pays ₹1. Cashfree will not create a ₹0 order, so ₹1 is "as free as
      the gateway allows"; raising discount_value above 100 changes
      nothing, the cap decides.

      "Don't show it publicly, I'll choose who gets it" is implemented the
      only way that is actually safe for a 100%-off code on this site:

      - promote:false keeps it out of /api/coupons/active, so it never
        appears on a badge. But that alone is not enough — the report
        checkout carries data-always-show, so its coupon box is on screen
        for every visitor, and an ACTIVE 100%-off code with an empty
        recipient list would be a free report for whoever types the string.

      - So it ships PARKED, is_active:false with an empty
        restricted_to_emails, and is issued to named accounts from
        Firestore with `npm run coupons:issue` (see issueCoupon + docs).
        loadCoupon layers that document over this default; issueCoupon
        refuses to activate a code with no named recipient, and refuses to
        report success if the read-back comes back active-but-open. The
        recipients' email addresses are personal data and this repo is
        public, so they are never committed here.

      - The parked default is the fail-safe: with no document, or Firestore
        unreachable, it reads back inactive — off for everybody — rather
        than a live 100%-off code belonging to whoever typed "FAMILY101".
        Do not set is_active true or promote here; issue it instead.

      Unlike CLARITY100 it is NOT a single-use code: it is meant to be
      handed to several chosen people, so usage_limit and max_recipients
      are both null. per_customer_limit:1 still stops any one recipient
      from taking more than one free report.
    */
    code: "FAMILY101",
    discount_type: "percentage",
    discount_value: 100,
    applicable_packs: ["student-full-report"],
    is_active: false,
    restricted_to_emails: [],
    expiration_date: null,
    usage_limit: null,
    times_used: 0,
    per_customer_limit: 1,
    headline: "Full Clarity Report, on us",
    description: "A private invitation for a free Lume Live Full Clarity Report — the ₹999 student assessment.",
    promote: false,
    first_time_only: false
  },
  {
    /*
      LUME50 — a private 50%-off code for the Full Clarity Report.

      Takes the ₹999 student assessment to ₹499 (50% rounds to the rupee:
      ₹500 off). Given only to people the owner chooses.

      It is unadvertised (promote:false), so it never reaches a badge or
      /api/coupons/active. And, like FAMILY101 and the other invitation
      codes, it ships PARKED (is_active:false, empty restricted_to_emails)
      and is issued to named accounts from Firestore with
      `npm run coupons:issue`. That is what makes "I choose who gets it"
      enforced rather than merely "not shown": a code that is only
      unadvertised can still be used by anyone who learns the string.
      The recipients' addresses are personal data and this repo is public,
      so they are not committed here.

      per_customer_limit:1 keeps one recipient from reusing it; usage_limit
      is null (no global cap). Not first_time_only — it is a chosen gift,
      not an acquisition offer like FIRST50.
    */
    code: "LUME50",
    discount_type: "percentage",
    discount_value: 50,
    applicable_packs: ["student-full-report"],
    is_active: false,
    restricted_to_emails: [],
    expiration_date: null,
    usage_limit: null,
    times_used: 0,
    per_customer_limit: 1,
    headline: "50% off the Full Clarity Report",
    description: "A private invitation for 50% off the Lume Live Full Clarity Report — the ₹999 student assessment.",
    promote: false,
    first_time_only: false
  },
  {
    /*
      The demonstration account's code.

      Lume Live is sold by showing it. A counsellor sitting with a school
      or a corporate client needs to walk the whole route in front of
      them — take the assessment, pay, land on the report, open a
      session booking — without the demo costing a fee every time and
      without anybody having to trust a screenshot. This code is how
      that account pays.

      It is the widest code in the catalogue, so every one of its limits
      is set deliberately:

      - applicable_packs is EMPTY, which appliesToPack() reads as "every
        pack". That is the point: a demo has to be able to reach the
        report, the sessions, the handbook and the internship tracks, and
        a SKU added to the catalogue next month should be demonstrable
        the day it ships without anyone remembering to edit this list.

      - usage_limit and per_customer_limit are both null — unlimited.
        Every other code here is a promotion, where a cap is the whole
        mechanism; this one is a tool the owner uses repeatedly, and a
        cap on it would mean a demo failing in front of a client, which
        is the one moment it must not. Nothing caps it but the recipient
        list.

      - which makes restricted_to_emails the only thing standing between
        this code and a free shop. The demo account's address is personal
        data and this repository is public, so it is not written here:
        the account is named by a hash in restricted_to_email_hashes.

        The hash is the only recipient. Addresses on the Firestore
        document are ignored, so moving the code means changing the hash;
        `npm run coupons:issue -- --code LUMEDEMO --revoke` still
        switches it off without a deploy. Do not put an address in
        restricted_to_emails here, and do not set promote — a badge
        advertising this code would be a giveaway.

      It charges ₹1 per order, not ₹0, for the reason discountFor()
      caps every discount at base - MIN_CHARGE: Cashfree will not create
      a zero-value order. For a demo that is the better number anyway —
      the client watches a real payment go through a real gateway and a
      real entitlement appear, which is the part they are being asked to
      believe.
    */
    code: "LUMEDEMO",
    discount_type: "percentage",
    discount_value: 100,
    applicable_packs: [],
    /*
      What keeps ₹1 demonstration orders out of the revenue figures. It
      rides onto the order as a tag, so fulfilment marks the entitlement
      `source: "demo"` and the owner's notification says so in as many
      words. Nothing about the client's experience changes.
    */
    is_demo: true,
    /*
      One account, and the tool enforces it.

      This is the demonstration account's code, not a second discount to
      hand around: the owner and anyone demoing with them share the one
      login. Capping it here means `coupons:issue` refuses to put a second
      address on it rather than quietly widening an unlimited 100%-off
      code on every SKU — the thing whose whole safety rests on the
      recipient list being short and known.

      Moving the code to a replacement account is still one command: a
      plain re-issue replaces the list, so swapping the address is
      allowed. It is only *adding* to it that is refused.
    */
    max_recipients: 1,
    /*
      Live, and locked to one account by the SHA-256 of its lower-cased
      email. See hasRecipientLock(). Removing the hash means setting
      is_active back to false in the same edit: active with no lock is a
      free shop for whoever types the code.
    */
    is_active: true,
    restricted_to_email_hashes: ["ea937cc6801a056f49a27c6e9f01e1662232b977f2de7e79ba167cce8ebc809d"],
    restricted_to_emails: [],
    expiration_date: null,
    usage_limit: null,
    times_used: 0,
    per_customer_limit: null,
    headline: "Demonstration account",
    description: "Internal code for the Lume Live demo account. Not an offer.",
    promote: false,
    first_time_only: false
  }
];

/* ============================================================
   Normalising
   ============================================================ */

// Codes are matched uppercase with spaces and dashes stripped, so
// "first 50", "First-50" and "FIRST50" are the same coupon. Bounded
// length because this string reaches a Firestore document id.
function normalizeCode(code){
  return String(code == null ? "" : code)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 32);
}

function toNumberOrNull(value){
  if(value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// expiration_date can arrive as an ISO string (seed script, JSON import)
// or as a Firestore Timestamp (edited in the console). Anything we can't
// read as a date is treated as "no expiry" rather than "expired" — a
// malformed field should not silently kill a live offer.
function toDateOrNull(value){
  if(value == null || value === "") return null;
  if(value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if(typeof value.toDate === "function"){
    try{
      const d = value.toDate();
      return isNaN(d.getTime()) ? null : d;
    }catch(err){ return null; }
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

// Shapes whatever came out of Firestore (or the defaults) into the exact
// field set the rest of this file relies on.
function normalizeCoupon(raw, fallbackCode){
  if(!raw || typeof raw !== "object") return null;
  const code = normalizeCode(raw.code || fallbackCode);
  if(!code) return null;

  const type = String(raw.discount_type || "").toLowerCase() === "flat" ? "flat" : "percentage";
  const packs = Array.isArray(raw.applicable_packs)
    ? raw.applicable_packs.map(function(p){ return String(p || "").trim(); }).filter(Boolean)
    : [];

  return {
    code: code,
    discount_type: type,
    discount_value: Math.max(0, Number(raw.discount_value) || 0),
    applicable_packs: packs,
    is_active: raw.is_active !== false,
    expiration_date: toDateOrNull(raw.expiration_date),
    usage_limit: toNumberOrNull(raw.usage_limit),
    times_used: Math.max(0, Number(raw.times_used) || 0),
    min_amount: toNumberOrNull(raw.min_amount),
    headline: raw.headline ? String(raw.headline).slice(0, 120) : "",
    description: raw.description ? String(raw.description).slice(0, 240) : "",
    promote: raw.promote === true,
    per_customer_limit: toNumberOrNull(raw.per_customer_limit),
    /*
      How many accounts may hold this code at once. null means no cap,
      which is the right default — almost every offer is open to everybody,
      and restricted_to_emails is the thing that narrows it.

      A cap is a guard on the issuing tool, not a security boundary:
      anyone who can write to Firestore can set restricted_to_emails
      directly and skip issueCoupon entirely. What it prevents is an
      operator mistake — a second address added to a code that is only
      supposed to belong to one account.

      Floored at 1, because a cap of 0 would mean a code that can never be
      issued, and issuing with no recipient is already refused for a
      better-stated reason.
    */
    max_recipients: (function(){
      const n = toNumberOrNull(raw.max_recipients);
      return n == null ? null : Math.max(1, Math.floor(n));
    })(),
    first_time_only: raw.first_time_only === true,
    /*
      Only usable by someone who actually arrived on a referral link and
      qualified. Evaluated against the referral ledger, not against
      anything the browser says — see checkCustomerRules.
    */
    requires_referral: raw.requires_referral === true,
    // "Bought before" defaults to the packs the code itself applies to —
    // the useful reading of "first", and the one that doesn't accidentally
    // disqualify someone for having bought an unrelated PDF.
    first_time_skus: Array.isArray(raw.first_time_skus) && raw.first_time_skus.length
      ? raw.first_time_skus.map(function(s){ return String(s || "").trim(); }).filter(Boolean)
      : packs,
    /*
      Marks a code as a demonstration code rather than a sale.

      Defaults to false and is only ever true where the catalogue says so
      — `raw.is_demo === true` rather than anything truthy, because this
      field travels onto an order tag and decides whether money counts,
      and "1" or "false" arriving from a Firestore document should not
      silently turn a real sale into a demo.

      It does not change what anyone is charged or what they get; it is
      provenance, the same idea as `source: "manual"` on a manual grant.
      See create-order.js, which stamps it onto the order.
    */
    is_demo: raw.is_demo === true,
    /*
      Addressed to specific people, by account email.

      An empty list means "anyone may use it" — the same permissive
      reading as applicable_packs, and the right default, since almost
      every offer is open. A non-empty list is checked in
      checkCustomerRules, which fails closed: no email means no match.
    */
    restricted_to_emails: Array.isArray(raw.restricted_to_emails)
      ? raw.restricted_to_emails.map(normalizeEmail).filter(Boolean)
      : [],
    /*
      The same lock, for a recipient named in this public repository: the
      SHA-256 of the lower-cased address instead of the address.

      Malformed entries are kept, not filtered out. One that matches
      nobody locks everybody out; dropping it would empty the list, and an
      empty list means "anyone".
    */
    restricted_to_email_hashes: Array.isArray(raw.restricted_to_email_hashes)
      ? raw.restricted_to_email_hashes.map(function(h){ return String(h || "").trim().toLowerCase(); })
      : []
  };
}

function hashEmail(email){
  return crypto.createHash("sha256").update(normalizeEmail(email)).digest("hex");
}

// Whether a code is addressed to named accounts, by address or by hash.
function hasRecipientLock(coupon){
  return coupon.restricted_to_emails.length > 0 || coupon.restricted_to_email_hashes.length > 0;
}

/*
  A Firestore document layered over the built-in definition.

  Where the built-in definition names its recipient by hash, that is the
  whole recipient list and the document's addresses are ignored. A stale or
  mistyped address there would otherwise lock out the real account, and
  honouring both would give a one-account code to two.
*/
function layerCoupon(code, data){
  const builtIn = DEFAULTS_BY_CODE[code];
  const merged = Object.assign({}, builtIn, data);
  if(builtIn && builtIn.restricted_to_email_hashes.length){
    merged.restricted_to_email_hashes = builtIn.restricted_to_email_hashes;
    merged.restricted_to_emails = [];
  }
  return normalizeCoupon(merged, code);
}

const DEFAULTS_BY_CODE = DEFAULT_COUPONS.reduce(function(map, raw){
  const c = normalizeCoupon(raw);
  if(c) map[c.code] = c;
  return map;
}, {});

/* ============================================================
   Loading
   ============================================================ */

/*
  Firestore is optional here on purpose: without it the built-in
  catalogue still serves every offer, so a deploy with no FIREBASE_*
  variables sells at the right price instead of erroring at checkout.

  Returns the Firestore handle, or null when it isn't available. "Not
  configured" is an expected state and is logged once; a genuine failure
  is logged by the caller.
*/
let firestoreUnavailable = false;
function firestoreOrNull(){
  if(firestoreUnavailable) return null;
  try{
    const { db } = require("./firebaseAdmin");
    return db();
  }catch(err){
    firestoreUnavailable = true;
    console.warn("[lume coupons] Firestore unavailable, serving the built-in catalogue:", String(err && err.message || err));
    return null;
  }
}

async function loadCoupon(code){
  const key = normalizeCode(code);
  if(!key) return null;

  try{
    const firestore = firestoreOrNull();
    if(!firestore) return DEFAULTS_BY_CODE[key] || null;

    const snap = await firestore.collection(COLLECTION).doc(key).get();
    if(snap.exists){
      /*
        Firestore fields are layered OVER the built-in definition rather
        than replacing it.

        This matters because not every `coupons/{CODE}` document is a
        full definition. recordRedemption writes { code, times_used } with
        merge:true, so on a deployment that was never seeded the first
        redemption creates a document containing only a counter. Treating
        that as the whole coupon would leave it with no discount_value, no
        applicable_packs (which reads as "every pack") and none of its
        per-customer limits — the code would silently become 0% off
        everything, unrestricted, the moment somebody used it.
      */
      const found = layerCoupon(key, snap.data());
      if(found) return found;
    }
    // A code that exists in Firestore is authoritative; a code that
    // doesn't may still be one of the built-in offers below.
  }catch(err){
    console.error("[lume coupons] lookup failed for " + key + ", using built-in catalogue:", String(err && err.message || err));
  }

  return DEFAULTS_BY_CODE[key] || null;
}

// Every coupon that is currently usable — active, unexpired, not fully
// claimed — whether or not it is advertised.
async function listUsableCoupons(){
  const byCode = {};
  Object.keys(DEFAULTS_BY_CODE).forEach(function(code){
    byCode[code] = DEFAULTS_BY_CODE[code];
  });

  try{
    const firestore = firestoreOrNull();
    if(firestore){
      const snap = await firestore.collection(COLLECTION).get();
      snap.forEach(function(doc){
        const c = layerCoupon(normalizeCode(doc.id), doc.data());
        if(c) byCode[c.code] = c;
      });
    }
  }catch(err){
    console.error("[lume coupons] listing failed, using built-in catalogue:", String(err && err.message || err));
  }

  const now = new Date();
  return Object.keys(byCode).map(function(code){ return byCode[code]; }).filter(function(c){
    if(!c.is_active) return false;
    if(c.expiration_date && c.expiration_date.getTime() <= now.getTime()) return false;
    if(c.usage_limit != null && c.times_used >= c.usage_limit) return false;
    return true;
  });
}

// Every coupon flagged `promote`, for the hero banner. Firestore documents
// win over the built-ins of the same code.
async function listPromotedCoupons(){
  const usable = await listUsableCoupons();
  return usable.filter(function(c){ return c.promote; });
}

/* ============================================================
   Who is asking — per-person rules
   ============================================================ */

/*
  A person is their phone number and their email, and we count against
  BOTH. Checking only one would make the limit trivial to sidestep: same
  phone, different email, discount again.

  Returns the document ids used as counters in `couponCustomers`. A
  deterministic id means the check is a direct get() rather than a query,
  so there is no composite index to create and no chance of the limit
  silently failing open because an index was missing in production.
*/
function identityKeys(customer){
  const c = customer || {};
  const phone = normalizePhone(c.phone);
  const email = normalizeEmail(c.email);
  const keys = [];
  if(phone) keys.push("p_" + phone);
  // "/" is the one character a Firestore document id cannot contain.
  if(email) keys.push("e_" + email.replace(/\//g, "_"));
  return keys;
}

function customerDocId(code, key){
  return code + "__" + key;
}

/*
  How many times this person has already redeemed this code.

  Fails OPEN (returns 0) exactly like rateLimit and the entitlement
  writes: a Firestore hiccup must not tell a genuine first-time client
  that their advertised discount is unavailable. The cost of the other
  choice — a repeat client occasionally slipping through during an
  outage — is much smaller than a broken checkout.
*/
async function customerRedemptionCount(code, customer){
  const keys = identityKeys(customer);
  if(!keys.length) return 0;

  try{
    const firestore = firestoreOrNull();
    if(!firestore) return 0;
    const snaps = await Promise.all(keys.map(function(key){
      return firestore.collection(CUSTOMER_USES).doc(customerDocId(code, key)).get();
    }));
    return snaps.reduce(function(max, snap){
      const n = snap.exists ? Number(snap.data().count) || 0 : 0;
      return n > max ? n : max;
    }, 0);
  }catch(err){
    console.error("[lume coupons] per-customer count failed, allowing:", String(err && err.message || err));
    return 0;
  }
}

/*
  Has this person already bought one of these packs?

  Reads the entitlement records — the server-side "who paid for what"
  written only after Cashfree confirms a payment — so it sees purchases
  made with or without a coupon. That distinction matters: someone who
  paid ₹499 for a session with no code has still had their first session,
  and per_customer_limit alone would happily give them FIRST50 next time.

  Fails OPEN for the same reason as above.
*/
async function hasPriorPurchase(skus, customer){
  const wanted = (skus || []).filter(Boolean);
  const c = customer || {};
  if(!wanted.length) return false;
  if(!normalizePhone(c.phone) && !normalizeEmail(c.email)) return false;

  try{
    const { findPaidEntitlements } = require("./entitlements");
    const prior = await findPaidEntitlements({ phone: c.phone, email: c.email });
    return prior.some(function(p){ return wanted.indexOf(p.sku) !== -1; });
  }catch(err){
    console.error("[lume coupons] first-time check failed, allowing:", String(err && err.message || err));
    return false;
  }
}

/*
  The per-person half of validation, split out because it needs Firestore
  and checkCoupon is deliberately synchronous and pure.

  Returns null when the coupon is still fine. When the caller has no
  phone or email yet — the checkout shows a price before it asks for
  contact details — these rules cannot be evaluated and are skipped;
  create-order re-runs them with the real customer before charging, and
  that is the gate that actually counts.
*/
/*
  Did a friend refer this account?

  One keyed read of the referral ledger's attribution document, which is
  written only when a referral actually qualified — so this is the same
  fact the ₹50 was paid for, not a claim the browser is making.

  The collection name is imported rather than repeated: requiring
  referrals.js does not pull in firebase-admin (its own Firestore handle
  is lazy), so this file stays loadable when Firebase is not configured,
  which is the whole reason the built-in catalogue fallback works.

  Fails CLOSED. If the ledger cannot be read we refuse the discount
  rather than grant it — an unreadable ledger is not evidence of a
  referral, and the client can still pay full price.
*/
async function wasReferred(uid){
  const firestore = firestoreOrNull();
  if(!firestore) return false;
  try{
    const snap = await firestore.collection(REFERRAL_ATTRIBUTIONS).doc(String(uid)).get();
    return snap.exists;
  }catch(err){
    return false;
  }
}

async function checkCustomerRules(coupon, customer){
  const c = customer || {};
  const email = normalizeEmail(c.email);

  /*
    A code addressed to named people.

    Deliberately checked BEFORE the "do we know who this is?" shortcut
    below, and it fails closed: an anonymous request is precisely the
    case this restriction exists to refuse, so treating a missing email
    as "no objection" would hand an invitation code to anyone who left
    the field empty.

    The email compared here is the account's, not a typed one.
    create-order passes the address out of the verified Firebase token,
    so this cannot be satisfied by typing somebody else's address into a
    form.
  */
  const invited = Boolean(email) &&
    (coupon.restricted_to_emails.indexOf(email) !== -1 ||
     coupon.restricted_to_email_hashes.indexOf(hashEmail(email)) !== -1);
  if(hasRecipientLock(coupon) && !invited){
    return {
      ok: false,
      reason: "not_invited",
      message: "This code was issued to a specific Lume Live account. Sign in with the email it was sent to, or continue without the code."
    };
  }

  /*
    An account can be created with an address nobody has proved they own,
    so the right email alone does not make somebody the invited person.
    create-order always says whether the token's email is verified. The
    display-only validate endpoint may not know, and leaves it undefined.
  */
  if(hasRecipientLock(coupon) && c.email_verified === false){
    return {
      ok: false,
      reason: "email_not_verified",
      message: "Please verify your account email first, then use this code again."
    };
  }

  /*
    The friend's half of the referral programme.

    Checked here, before the "do we know who this is?" shortcut, and it
    fails closed for the same reason restricted_to_emails does: a request
    we cannot tie to an account is exactly the case this rule exists to
    refuse. Handing ₹100 off to anyone who is signed out would make the
    code a public discount that happens to be undocumented.

    The uid comes from the verified Firebase token (create-order reads
    it off the token, never off the body), so this cannot be satisfied by
    typing somebody else's details into the checkout form.
  */
  if(coupon.requires_referral){
    const uid = String(c.uid || "").trim();
    if(!uid || !(await wasReferred(uid))){
      return {
        ok: false,
        reason: "not_referred",
        message: "This code is for students a friend invited. Ask them for their link, or continue without the code."
      };
    }
  }

  const known = Boolean(normalizePhone(c.phone) || email);
  if(!known) return null;

  if(coupon.per_customer_limit != null){
    const used = await customerRedemptionCount(coupon.code, c);
    if(used >= coupon.per_customer_limit){
      return {
        ok: false,
        reason: "per_customer_limit",
        message: coupon.per_customer_limit === 1
          ? "You've already used this code."
          : "You've used this code the maximum number of times."
      };
    }
  }

  if(coupon.first_time_only && await hasPriorPurchase(coupon.first_time_skus, c)){
    return {
      ok: false,
      reason: "not_first_time",
      message: "This code is only for your first session."
    };
  }

  return null;
}

/* ============================================================
   Validating
   ============================================================ */

// An empty applicable_packs list means "works on anything". That is the
// permissive reading, so it is only ever reached when someone has
// deliberately left the list empty — every seeded coupon names its packs.
function appliesToPack(coupon, packId){
  if(!coupon.applicable_packs.length) return true;
  return coupon.applicable_packs.indexOf(String(packId || "")) !== -1;
}

function inr(n){
  return "₹" + Number(n || 0).toLocaleString("en-IN");
}

/*
  Returns { ok:true, coupon } or { ok:false, reason, message }.

  `reason` is a stable machine-readable slug for logs and analytics;
  `message` is the exact sentence shown to the client, written so they
  know what to do next rather than just that something went wrong.
*/
function checkCoupon(coupon, product, packId, now){
  const at = now || new Date();

  if(!coupon){
    return { ok: false, reason: "not_found", message: "That code isn't valid. Please check the spelling and try again." };
  }
  if(!coupon.is_active){
    return { ok: false, reason: "inactive", message: "This code is no longer active." };
  }
  if(coupon.expiration_date && coupon.expiration_date.getTime() <= at.getTime()){
    return { ok: false, reason: "expired", message: "This code has expired." };
  }
  if(coupon.usage_limit != null && coupon.times_used >= coupon.usage_limit){
    return { ok: false, reason: "limit_reached", message: "This code has been fully claimed." };
  }
  if(!appliesToPack(coupon, packId)){
    return {
      ok: false,
      reason: "not_applicable",
      message: "This code isn't valid for " + (product ? product.label : "this item") + "."
    };
  }
  if(coupon.min_amount != null && product && product.amount < coupon.min_amount){
    return {
      ok: false,
      reason: "below_minimum",
      message: "This code applies on orders of " + inr(coupon.min_amount) + " or more."
    };
  }
  return { ok: true, reason: "valid", coupon: coupon };
}

/* ============================================================
   Pricing
   ============================================================ */

// Percentages round to the nearest rupee (₹499 at 50% => ₹250 off, ₹249
// payable). Every discount is capped so at least MIN_CHARGE is left.
function discountFor(coupon, baseAmount){
  const base = Math.max(0, Number(baseAmount) || 0);
  if(!coupon) return 0;

  const raw = coupon.discount_type === "flat"
    ? Number(coupon.discount_value) || 0
    : Math.round(base * (Number(coupon.discount_value) || 0) / 100);

  const ceiling = Math.max(0, base - MIN_CHARGE);
  return Math.max(0, Math.min(Math.round(raw), ceiling));
}

/*
  The single source of truth for "what does this cost with this code".

  Used by /api/coupons/validate to show a price and by create-order.js to
  charge one. Both call it with the same arguments, so the number the
  client sees is the number they pay — there is no second code path where
  the two could drift apart.

  Returns:
    { ok, sku, label, base_amount, discount_amount, final_amount,
      coupon: {...} | null, reason, message }
*/
async function quote({ code, packId, now, customer }){
  const product = getProduct(packId);
  if(!product){
    return {
      ok: false,
      reason: "unknown_pack",
      message: "We couldn't find that item. Please refresh the page and try again.",
      sku: String(packId || ""),
      base_amount: null,
      discount_amount: 0,
      final_amount: null,
      coupon: null
    };
  }

  const base = {
    sku: String(packId),
    label: product.label,
    base_amount: product.amount,
    discount_amount: 0,
    final_amount: product.amount,
    coupon: null
  };

  const normalized = normalizeCode(code);
  if(!normalized){
    return Object.assign({ ok: true, reason: "no_coupon", message: "" }, base);
  }

  const coupon = await loadCoupon(normalized);
  const verdict = checkCoupon(coupon, product, packId, now);
  if(!verdict.ok){
    return Object.assign({ ok: false, reason: verdict.reason, message: verdict.message }, base);
  }

  // Per-person rules run second: they cost a Firestore read, so there is
  // no point paying for them on a code that is expired or wrong anyway.
  const personal = await checkCustomerRules(coupon, customer);
  if(personal){
    return Object.assign({ ok: false, reason: personal.reason, message: personal.message }, base);
  }

  const discount = discountFor(coupon, product.amount);
  return Object.assign({}, base, {
    ok: true,
    reason: "applied",
    message: coupon.discount_type === "percentage"
      ? coupon.discount_value + "% off applied — you save " + inr(discount) + "."
      : inr(discount) + " off applied.",
    discount_amount: discount,
    final_amount: product.amount - discount,
    coupon: {
      code: coupon.code,
      discount_type: coupon.discount_type,
      discount_value: coupon.discount_value,
      headline: coupon.headline,
      description: coupon.description,
      // So create-order can tag the order without loading the coupon a
      // second time. Whether an order counts as revenue is decided by the
      // same verdict that decided its price.
      is_demo: coupon.is_demo
    }
  });
}

/* ============================================================
   Redemption
   ============================================================ */

/*
  Counts one use of a coupon, once, when Cashfree has confirmed the money
  arrived — not when the code is typed, and not when the order is created.
  An abandoned checkout must not burn a limited code.

  order-status.js is polled (return page, modal, refreshes), so this has
  to survive being called repeatedly for the same order. The redemption
  document is the claim: whoever creates it first is the one that
  increments the counter, inside the same transaction.

  Never throws. A failed count is a reporting inaccuracy; a thrown error
  here would break the page that tells a paying client their booking went
  through.
*/
async function recordRedemption({ code, orderId, sku, amount, discount, customer }){
  const key = normalizeCode(code);
  const order = String(orderId || "");
  if(!key || !order) return false;
  // Whose redemption this was. Written in the same transaction as the
  // global counter so per_customer_limit has something to count next time.
  const keys = identityKeys(customer);

  try{
    // No Firestore means no durable counter. The discount was still
    // applied correctly — only the tally is lost — so this stays a
    // warning rather than anything the client ever sees.
    const firestore = firestoreOrNull();
    if(!firestore) return false;

    const couponRef = firestore.collection(COLLECTION).doc(key);
    const claimRef = firestore.collection(REDEMPTIONS).doc(order);

    const customerRefs = keys.map(function(k){
      return firestore.collection(CUSTOMER_USES).doc(customerDocId(key, k));
    });

    return await firestore.runTransaction(async function(tx){
      // Firestore requires every read before any write in a transaction.
      const claim = await tx.get(claimRef);
      if(claim.exists) return false;

      const couponSnap = await tx.get(couponRef);
      const customerSnaps = await Promise.all(customerRefs.map(function(ref){ return tx.get(ref); }));
      const current = couponSnap.exists ? Math.max(0, Number(couponSnap.data().times_used) || 0) : 0;
      const at = new Date().toISOString();

      tx.set(claimRef, {
        code: key,
        orderId: order,
        sku: String(sku || ""),
        amount: amount != null ? Number(amount) : null,
        discount: discount != null ? Number(discount) : null,
        phone: normalizePhone(customer && customer.phone) || null,
        email: normalizeEmail(customer && customer.email) || null,
        redeemedAt: at
      });

      // merge:true so a code that only exists in DEFAULT_COUPONS still
      // gets a counter document rather than the write being dropped.
      tx.set(couponRef, { code: key, times_used: current + 1, updatedAt: at }, { merge: true });

      customerRefs.forEach(function(ref, i){
        const prev = customerSnaps[i].exists ? Math.max(0, Number(customerSnaps[i].data().count) || 0) : 0;
        tx.set(ref, { code: key, count: prev + 1, lastOrderId: order, updatedAt: at }, { merge: true });
      });

      return true;
    });
  }catch(err){
    console.error("[lume coupons] redemption count failed:", String(err && err.message || err));
    return false;
  }
}

/* ============================================================
   Seeding
   ============================================================ */

/*
  Writes DEFAULT_COUPONS into Firestore and reads it back to check.

  Lives here rather than in the CLI because two things now seed — the
  script and the admin endpoint — and a second copy of "what a coupon
  document should contain" is precisely the drift that would let the two
  disagree about a price.

  Re-running is safe: times_used is read first and carried forward, so a
  re-seed can never hand a used-up code back out, and never resets the
  counter a live redemption has already incremented.

  Returns a structured result; never throws for an expected condition
  (no Firestore, a mismatch) so both callers can report it their own way.
*/
async function seedCoupons({ dryRun = false } = {}){
  const live = DEFAULT_COUPONS.filter(function(c){ return c.is_active !== false; })
    .map(function(c){ return c.code; });

  const firestore = firestoreOrNull();
  if(!firestore){
    return { ok: false, configured: false, dryRun: Boolean(dryRun), written: [], problems: [],
             live: live, message: "Firebase Admin is not configured (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY)." };
  }

  const written = [];
  try{
    for(const coupon of DEFAULT_COUPONS){
      const ref = firestore.collection(COLLECTION).doc(coupon.code);
      const existing = await ref.get();
      const prev = existing.exists ? existing.data() : {};
      const timesUsed = Math.max(0, Number(prev.times_used) || 0);

      /*
        An issued invitation code is not seedable state.

        Codes like CLARITY100 ship parked with an empty recipient list
        precisely so the address never enters the repository — the
        issuing happens on the Firestore document. Writing the defaults
        straight over that would set is_active:false and wipe the
        recipient, silently revoking a code somebody had already been
        given, on a routine `npm run coupons:seed`. So an existing
        issuance wins over the defaults, the same way times_used does.
      */
      const issued = Array.isArray(prev.restricted_to_emails) && prev.restricted_to_emails.length > 0;
      const keep = issued
        ? { restricted_to_emails: prev.restricted_to_emails, is_active: prev.is_active !== false }
        : {};

      written.push({
        code: coupon.code,
        action: existing.exists ? "updated" : "created",
        times_used: timesUsed,
        issued_to: issued ? prev.restricted_to_emails.length : 0
      });
      if(dryRun) continue;

      const doc = Object.assign({}, coupon, keep, {
        times_used: timesUsed,
        updatedAt: new Date().toISOString()
      });
      /*
        A code locked by a hash in this file is switched on and off here,
        so neither field is copied out. A copied is_active:true would keep
        it live after being parked in code, and would undo a --revoke.
      */
      if(coupon.restricted_to_email_hashes){
        delete doc.restricted_to_email_hashes;
        delete doc.is_active;
      }
      await ref.set(doc, { merge: true });
    }
  }catch(err){
    return { ok: false, configured: true, dryRun: Boolean(dryRun), written: written, problems: [],
             live: live, message: "Write failed: " + String(err && err.message || err) };
  }

  if(dryRun){
    return { ok: true, configured: true, dryRun: true, written: written, problems: [], live: live,
             message: "Dry run — nothing written." };
  }

  /*
    Read back and compare the fields that decide money. "The writes did
    not throw" is a weaker claim than it looks: a rule silently missing
    from Firestore is the kind of thing nobody notices until a coupon
    behaves wrongly for a paying client.
  */
  const problems = [];
  const MUST_MATCH = ["discount_type", "discount_value", "is_active", "usage_limit",
                      "per_customer_limit", "first_time_only", "max_recipients"];
  try{
    for(const coupon of DEFAULT_COUPONS){
      const snap = await firestore.collection(COLLECTION).doc(coupon.code).get();
      if(!snap.exists){ problems.push(coupon.code + ": document missing after write"); continue; }
      const got = snap.data();
      /*
        An issued invitation code is expected to read back ACTIVE even
        though the built-in definition is parked — that is what the
        `keep` above deliberately preserves. Comparing it against the
        parked default would report a mismatch on every seed for as long
        as the code stays issued, and a check that always fails is a
        check nobody reads. So where an issuance is present, the expected
        value for is_active is the issued one.

        The recipient list is what makes that safe, so it is verified
        here rather than taken on trust: a document with is_active true
        and no recipient is the giveaway this whole arrangement exists to
        prevent, and it is reported as a problem whichever way the
        defaults are written.
      */
      const issuedTo = Array.isArray(got.restricted_to_emails) ? got.restricted_to_emails.filter(Boolean) : [];
      for(const field of MUST_MATCH){
        if(field === "is_active" && coupon.restricted_to_email_hashes) continue; // not seeded, see above
        const want = field === "is_active" && issuedTo.length
          ? true
          : (coupon[field] === undefined ? null : coupon[field]);
        const have = got[field] === undefined ? null : got[field];
        if(JSON.stringify(want) !== JSON.stringify(have)){
          problems.push(coupon.code + "." + field + ": expected " + JSON.stringify(want) + ", found " + JSON.stringify(have));
        }
      }
      if(got.is_active === true && !issuedTo.length &&
         Array.isArray(coupon.restricted_to_emails) && coupon.restricted_to_emails.length === 0 &&
         coupon.is_active === false){
        problems.push(coupon.code + ": active in Firestore with an empty restricted_to_emails — it ships parked as an invitation code, so this is a discount for whoever types the code. Revoke it (coupons:issue --revoke) or re-issue it to a named account.");
      }
      const wantPacks = JSON.stringify(coupon.applicable_packs || []);
      const havePacks = JSON.stringify(got.applicable_packs || []);
      if(wantPacks !== havePacks){
        problems.push(coupon.code + ".applicable_packs: expected " + wantPacks + ", found " + havePacks);
      }
    }
  }catch(err){
    return { ok: false, configured: true, dryRun: false, written: written, problems: problems,
             live: live, message: "Verification read failed: " + String(err && err.message || err) };
  }

  return {
    ok: problems.length === 0,
    configured: true,
    dryRun: false,
    written: written,
    problems: problems,
    live: live,
    message: problems.length
      ? "The catalogue in Firestore does not match the code."
      : "Seeded and verified " + written.length + " coupon documents."
  };
}

/*
  Issues an invitation code to named accounts.

  An invitation code is one addressed to specific people rather than
  offered to everybody. The recipients' email addresses are personal
  data, and this repository is public, so they are not committed: the
  code ships parked (is_active:false, empty recipient list) and is
  issued here, onto its Firestore document, which loadCoupon layers over
  the built-in definition.

  Lives beside seedCoupons rather than in the CLI for the same reason
  that does — writing "what a coupon is" in two places is how the two
  drift apart.

  `add` is the difference between "these are the recipients" and "this
  person too". The recipient list is a single Firestore field, so writing
  it replaces it: issuing to one address revokes everybody already on the
  code. That is the right default for a code handed to one person, and a
  trap the second time you reach for the command — the symptom is a demo
  that fails in front of a client, because the counsellor was added and
  the owner was quietly dropped. With `add` the new addresses are merged
  into the list already there.

  Either way, anyone about to be REMOVED is named in `removed` and in the
  message, so a --dry-run says so before the write happens.

  Three things it will not do:

  - issue with an empty recipient list. That combination — active, no
    recipient — is a 100%-off code belonging to whoever types the string
    first, and is exactly what parking the code in the repo avoids.
  - report success without reading back the *effective* coupon through
    loadCoupon. A write that lands under a misspelled field name throws
    nothing and leaves the code live and open; the read-back is what
    turns that into a visible failure.
  - add to a list it could not read. `add` means "keep the others", and a
    failed read would make it mean "replace them" — the exact accident the
    flag exists to prevent. It fails instead.

  Returns { ok, configured, dryRun, code, emails, removed, effective, message }.
*/
async function issueCoupon({ code, emails, add = false, revoke = false, dryRun = false } = {}){
  const key = normalizeCode(code);
  if(!key){
    return { ok: false, code: "", message: "A coupon code is required." };
  }
  if(!DEFAULTS_BY_CODE[key]){
    return { ok: false, code: key, message: "No coupon called " + key + " exists in the catalogue." };
  }

  if(!revoke && DEFAULTS_BY_CODE[key].restricted_to_email_hashes.length){
    return {
      ok: false, code: key,
      message: key + " is locked to one account by restricted_to_email_hashes in api/_lib/coupons.js, and addresses in Firestore are ignored. Change the hash there to move it. Nothing was written."
    };
  }

  const list = Array.from(new Set((emails || []).map(normalizeEmail).filter(Boolean)));
  if(!revoke && !list.length){
    return {
      ok: false, code: key,
      message: "Issuing " + key + " needs at least one account email. Without one it would be a discount for whoever types the code first."
    };
  }

  const firestore = firestoreOrNull();
  if(!firestore){
    return {
      ok: false, configured: false, code: key, emails: list,
      message: "Firebase Admin is not configured (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY)."
    };
  }

  /*
    Who is on the code right now. Read from the document rather than
    through loadCoupon so a built-in default can never be mistaken for a
    real issuance, and read even when `add` was not asked for — naming the
    addresses a write is about to drop is the whole difference between a
    deliberate re-issue and an accident.
  */
  let current = [];
  if(!revoke){
    try{
      const snap = await firestore.collection(COLLECTION).doc(key).get();
      const raw = snap.exists ? snap.data().restricted_to_emails : [];
      current = Array.isArray(raw) ? raw.map(normalizeEmail).filter(Boolean) : [];
    }catch(err){
      return {
        ok: false, configured: true, code: key, emails: list,
        message: "Could not read the current recipients of " + key + ": " +
                 String(err && err.message || err) +
                 (add ? " — refusing to add, because adding to a list this could not read would replace it." : "")
      };
    }
  }

  const finalEmails = add
    ? Array.from(new Set(current.concat(list)))
    : list;
  // Anyone losing the code. Empty on an --add, by definition.
  const removed = current.filter(function(e){ return finalEmails.indexOf(e) === -1; });

  /*
    A code that is only supposed to belong to so many accounts.

    Checked against the final list and before the write, so neither a
    real run nor a --dry-run can report a widening that the cap forbids.
    The cap comes from the built-in definition rather than the effective
    coupon: it is the repository's statement of intent about the code, and
    reading it from the document would let the cap be raised by the same
    write it is meant to restrain.

    Refusing names the swap, because that is almost always what was meant
    — "also give it to X" on a one-account code usually means "move it to
    X", and the difference is a flag.
  */
  const cap = DEFAULTS_BY_CODE[key] ? DEFAULTS_BY_CODE[key].max_recipients : null;
  if(!revoke && cap != null && finalEmails.length > cap){
    return {
      ok: false, configured: true, code: key, emails: finalEmails, removed: [],
      message: key + " is for " + (cap === 1 ? "one account only" : cap + " accounts at most") +
               ", and this would give it to " + finalEmails.length + ": " + finalEmails.join(", ") +
               ". Nothing was written." +
               (add
                 ? " Drop --add to MOVE the code to " + list.join(", ") + " instead of adding to the " +
                   current.length + " already on it."
                 : " Issue it to a single address instead.")
    };
  }

  const patch = revoke
    ? { code: key, is_active: false, updatedAt: new Date().toISOString() }
    : { code: key, is_active: true, restricted_to_emails: finalEmails, updatedAt: new Date().toISOString() };

  if(dryRun){
    return {
      ok: true, configured: true, dryRun: true, code: key, emails: finalEmails, removed: removed, effective: null,
      message: "Dry run — nothing written. Would " + (revoke ? "revoke " : "issue ") + key +
               (revoke ? "" : " to " + finalEmails.join(", ")) + "." +
               (removed.length ? " This REMOVES " + removed.join(", ") + " — pass --add to keep them." : "")
    };
  }

  try{
    await firestore.collection(COLLECTION).doc(key).set(patch, { merge: true });
  }catch(err){
    return { ok: false, configured: true, code: key, emails: finalEmails, removed: removed,
             message: "Write failed: " + String(err && err.message || err) };
  }

  // What checkout will actually see, defaults and document combined.
  const effective = await loadCoupon(key);
  if(!effective){
    return { ok: false, configured: true, code: key, emails: finalEmails, removed: removed, effective: null,
             message: "Wrote the document but could not read " + key + " back." };
  }

  const summary = {
    is_active: effective.is_active,
    restricted_to_emails: effective.restricted_to_emails,
    usage_limit: effective.usage_limit,
    times_used: effective.times_used,
    applicable_packs: effective.applicable_packs,
    promote: effective.promote,
    max_recipients: cap
  };

  if(effective.is_active && !effective.restricted_to_emails.length){
    return {
      ok: false, configured: true, code: key, emails: finalEmails, removed: removed, effective: summary,
      message: "REFUSING TO REPORT SUCCESS: " + key + " is now live with no recipient — anyone who types it gets the discount. Revoke it (--revoke) and try again."
    };
  }
  if(!revoke && !effective.is_active){
    return {
      ok: false, configured: true, code: key, emails: finalEmails, removed: removed, effective: summary,
      message: key + " was written but reads back as inactive. Check the document in Firestore."
    };
  }

  return {
    ok: true, configured: true, dryRun: false, code: key, emails: finalEmails, removed: removed, effective: summary,
    message: revoke
      ? key + " is revoked — it is no longer accepted at checkout."
      : key + " is issued to " + effective.restricted_to_emails.join(", ") +
        ". Nobody else can use it, and it is good for " +
        (effective.usage_limit == null ? "unlimited uses" : (effective.usage_limit - effective.times_used) + " more use(s)") + "." +
        (removed.length ? " " + removed.join(", ") + " no longer has it." : "")
  };
}

/*
  The friend's offer, as it stands right now.

  One place asks this — the claim endpoint, so a newly referred student
  can be told what they have. It reads the live catalogue rather than
  repeating "₹100" in a second file, so switching FRIEND100 off or
  changing its value silently stops the promise too. Returns null when
  there is nothing to promise.
*/
const FRIEND_CODE = "FRIEND100";

async function friendOffer(){
  try{
    const coupon = await loadCoupon(FRIEND_CODE);
    if(!coupon || !coupon.is_active || coupon.discount_type !== "flat") return null;
    if(!(coupon.discount_value > 0)) return null;
    return {
      code: coupon.code,
      amount: coupon.discount_value,
      headline: coupon.headline || ""
    };
  }catch(err){
    // A promise we cannot verify is one we do not make.
    return null;
  }
}

module.exports = {
  COLLECTION,
  FRIEND_CODE,
  friendOffer,
  REDEMPTIONS,
  CUSTOMER_USES,
  MIN_CHARGE,
  DEFAULT_COUPONS,
  normalizeCode,
  normalizeCoupon,
  loadCoupon,
  listPromotedCoupons,
  appliesToPack,
  listUsableCoupons,
  hasRecipientLock,
  hashEmail,
  checkCoupon,
  checkCustomerRules,
  identityKeys,
  discountFor,
  quote,
  recordRedemption,
  seedCoupons,
  issueCoupon
};
