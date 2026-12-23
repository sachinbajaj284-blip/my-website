/*
  Tests for the coupon rules — run with:  npm run coupons:test

  These cover the logic that decides money: which codes apply to which
  packs, when a code stops working, and exactly what the client is
  charged. Everything here runs against the built-in catalogue with no
  Firestore, which is also the path a fresh deploy takes.
*/

import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
import { install } from "./firestore-stub.mjs";

// Must happen before coupons.js is loaded: it caches "Firestore is
// unavailable" the first time the module fails to load.
const store = install();

const require = createRequire(import.meta.url);
const coupons = require("../api/_lib/coupons.js");
const { getProduct, SKU_PRICES } = require("../api/_lib/catalog.js");

const { normalizeCode, normalizeCoupon, checkCoupon, checkCustomerRules, discountFor, quote,
        appliesToPack, identityKeys, recordRedemption, issueCoupon, DEFAULT_COUPONS } = coupons;

let passed = 0;
let failed = 0;

async function test(name, fn){
  try{
    await fn();
    passed += 1;
    console.log("  ✓ " + name);
  }catch(err){
    failed += 1;
    console.log("  ✗ " + name + "\n      " + (err && err.message || err));
  }
}

function coupon(overrides){
  return normalizeCoupon(Object.assign({
    code: "TEST50",
    discount_type: "percentage",
    discount_value: 50,
    applicable_packs: ["wellness-session"],
    is_active: true,
    expiration_date: null,
    usage_limit: null,
    times_used: 0
  }, overrides));
}

const wellness = getProduct("wellness-session");

// FIRST50 is LIVE in the catalogue (is_active:true, promote:true): a new
// client's first mental-health session is ₹499 → ₹249. It was retired for a
// spell and is deliberately back on as an acquisition offer. Some engine tests
// still seed it explicitly (harmless now the default is active) to keep the
// first-time / per-customer machinery covered independently of the shipped
// flag; the inactive code-path is covered by other switched-off codes.
function activateFirst50(){ store.seed("coupons", "FIRST50", { code: "FIRST50", is_active: true }); }

console.log("\ncode normalisation");

await test("uppercases and strips punctuation", () => {
  assert.equal(normalizeCode(" first-50 "), "FIRST50");
  assert.equal(normalizeCode("First 50"), "FIRST50");
});

await test("survives junk input without throwing", () => {
  assert.equal(normalizeCode(null), "");
  assert.equal(normalizeCode(undefined), "");
  assert.equal(normalizeCode(12345), "12345");
  assert.equal(normalizeCode("!!!"), "");
});

await test("caps length so it can't overflow a document id", () => {
  assert.equal(normalizeCode("A".repeat(200)).length, 32);
});

console.log("\nvalidation rules");

await test("a good code on the right pack passes", () => {
  const v = checkCoupon(coupon(), wellness, "wellness-session");
  assert.equal(v.ok, true);
});

await test("an unknown code is rejected with a spelling hint", () => {
  const v = checkCoupon(null, wellness, "wellness-session");
  assert.equal(v.ok, false);
  assert.equal(v.reason, "not_found");
  assert.match(v.message, /check the spelling/i);
});

await test("a switched-off code is rejected", () => {
  const v = checkCoupon(coupon({ is_active: false }), wellness, "wellness-session");
  assert.equal(v.reason, "inactive");
});

await test("a past expiry date is rejected", () => {
  const v = checkCoupon(coupon({ expiration_date: "2020-01-01T00:00:00Z" }), wellness, "wellness-session");
  assert.equal(v.reason, "expired");
  assert.equal(v.message, "This code has expired.");
});

await test("a future expiry date still passes", () => {
  const v = checkCoupon(coupon({ expiration_date: "2099-01-01T00:00:00Z" }), wellness, "wellness-session");
  assert.equal(v.ok, true);
});

await test("expiry is evaluated at the moment of the check, not at load", () => {
  const c = coupon({ expiration_date: "2026-06-01T00:00:00Z" });
  assert.equal(checkCoupon(c, wellness, "wellness-session", new Date("2026-05-31T00:00:00Z")).ok, true);
  assert.equal(checkCoupon(c, wellness, "wellness-session", new Date("2026-06-02T00:00:00Z")).reason, "expired");
});

await test("an unreadable expiry date does not kill the offer", () => {
  const v = checkCoupon(coupon({ expiration_date: "not a date" }), wellness, "wellness-session");
  assert.equal(v.ok, true);
});

await test("a fully claimed code is rejected", () => {
  const v = checkCoupon(coupon({ usage_limit: 10, times_used: 10 }), wellness, "wellness-session");
  assert.equal(v.reason, "limit_reached");
});

await test("one use left still passes", () => {
  const v = checkCoupon(coupon({ usage_limit: 10, times_used: 9 }), wellness, "wellness-session");
  assert.equal(v.ok, true);
});

await test("the wrong pack is rejected, and the message names the item", () => {
  const report = getProduct("student-full-report");
  const v = checkCoupon(coupon(), report, "student-full-report");
  assert.equal(v.reason, "not_applicable");
  assert.match(v.message, /Full Clarity Report/);
});

await test("an empty pack list means every pack", () => {
  assert.equal(appliesToPack(coupon({ applicable_packs: [] }), "internship-1-month"), true);
  assert.equal(appliesToPack(coupon(), "internship-1-month"), false);
});

await test("a minimum spend is enforced", () => {
  const v = checkCoupon(coupon({ min_amount: 1000 }), wellness, "wellness-session");
  assert.equal(v.reason, "below_minimum");
  assert.match(v.message, /1,000/);
});

console.log("\ndiscount maths");

await test("50% of ₹499 is ₹250 off, ₹249 payable", () => {
  assert.equal(discountFor(coupon(), 499), 250);
});

await test("a flat discount comes off at face value", () => {
  assert.equal(discountFor(coupon({ discount_type: "flat", discount_value: 200 }), 999), 200);
});

await test("a flat discount larger than the price leaves ₹1 payable", () => {
  assert.equal(discountFor(coupon({ discount_type: "flat", discount_value: 5000 }), 499), 498);
});

await test("100% off still leaves ₹1 payable — nothing reaches ₹0", () => {
  assert.equal(discountFor(coupon({ discount_value: 100 }), 499), 498);
});

await test("a negative discount value cannot become a surcharge", () => {
  assert.equal(discountFor(coupon({ discount_value: -50 }), 499), 0);
  assert.equal(discountFor(coupon({ discount_type: "flat", discount_value: -200 }), 499), 0);
});

await test("no coupon means no discount", () => {
  assert.equal(discountFor(null, 499), 0);
});

console.log("\nend-to-end quotes (built-in catalogue, no Firestore)");

await test("FIRST50 is live — the first wellness session is ₹249", async () => {
  // The acquisition offer is back on the built-in catalogue: a first-time
  // client's first mental-health session is ₹499 → ₹249, paid before booking.
  const q = await quote({ code: "FIRST50", packId: "wellness-session" });
  assert.equal(q.ok, true);
  assert.equal(q.reason, "applied");
  assert.equal(q.base_amount, 499);
  assert.equal(q.discount_amount, 250);
  assert.equal(q.final_amount, 249);
  assert.equal(q.coupon.code, "FIRST50");
});

await test("FIRST50 applies even typed sloppily", async () => {
  const q = await quote({ code: " first50 ", packId: "wellness-session" });
  assert.equal(q.reason, "applied");
  assert.equal(q.final_amount, 249);
});

await test("the engine still gives 50% off a session when a code is active", async () => {
  // Coverage for the discount machinery itself, decoupled from whether any
  // offer is live: re-activate FIRST50 in Firestore and confirm ₹499 → ₹249.
  store.clear();
  activateFirst50();
  const q = await quote({ code: "FIRST50", packId: "wellness-session" });
  assert.equal(q.ok, true);
  assert.equal(q.reason, "applied");
  assert.equal(q.discount_amount, 250);
  assert.equal(q.final_amount, 249);
  assert.equal(q.coupon.code, "FIRST50");
  store.clear();
});

await test("FIRST50 on the ₹999 report is refused, price unchanged", async () => {
  const q = await quote({ code: "FIRST50", packId: "student-full-report" });
  assert.equal(q.ok, false);
  // FIRST50 only names wellness-session, so on any other pack it reads as
  // not_applicable and the price is left untouched.
  assert.equal(q.reason, "not_applicable");
  assert.equal(q.final_amount, 999);
  assert.equal(q.discount_amount, 0);
});

await test("only the intended codes are live", () => {
  const live = DEFAULT_COUPONS.filter(c => c.is_active !== false).map(c => c.code);
  // CLARITY100 ships parked and is issued from Firestore, so the recipient's
  // address never enters this public repo. See issueCoupon().
  // FRIEND100 is live but gated on requires_referral, so it is only usable
  // by someone the referral ledger says a friend actually referred.
  // RESULTS300 is a seasonal advertised offer (retires on expiration_date);
  // SEATS100 is an advertised offer capped at 100 uses.
  // FIRST50 is the live, promoted first-session acquisition offer.
  assert.deepEqual(live, ["FIRST50", "RESULTS300", "SEATS100", "FRIEND100", "LUMEDEMO"]);
});

await test("CLARITY100 cannot go live without the account it was issued to", () => {
  const clarity = DEFAULT_COUPONS.find(c => c.code === "CLARITY100");
  const restricted = Array.isArray(clarity.restricted_to_emails) && clarity.restricted_to_emails.length > 0;
  // The report checkout shows its coupon box to everyone, so an active
  // 100%-off code with no named recipient is claimable by whoever types
  // the string first. One of the two has to be true.
  assert.ok(clarity.is_active === false || restricted,
    "CLARITY100 is active with an empty restricted_to_emails — it would be free to whoever guesses the code");
});

console.log("\nRESULTS300 and SEATS100 — the public offers");

await test("RESULTS300 takes a ₹999 Stream Clarity Session to ₹699", async () => {
  const q = await quote({ code: "RESULTS300", packId: "stream-clarity-session" });
  assert.equal(q.ok, true);
  assert.equal(q.reason, "applied");
  assert.equal(q.base_amount, 999);
  assert.equal(q.discount_amount, 300);
  assert.equal(q.final_amount, 699);
});

await test("RESULTS300 is a flat code tied to one SKU, not every pack", async () => {
  // A flat ₹300 must not wander onto other sessions or the report.
  const results = DEFAULT_COUPONS.find(c => c.code === "RESULTS300");
  assert.deepEqual(results.applicable_packs, ["stream-clarity-session"]);
  assert.equal(results.discount_type, "flat");
  const q = await quote({ code: "RESULTS300", packId: "student-full-report" });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "not_applicable");
  assert.equal(q.final_amount, 999);
});

await test("RESULTS300 retires itself on its expiration date", async () => {
  const results = DEFAULT_COUPONS.find(c => c.code === "RESULTS300");
  assert.ok(results.expiration_date, "a seasonal offer must carry an end date");
  const after = new Date(new Date(results.expiration_date).getTime() + 24 * 3600 * 1000);
  const q = await quote({ code: "RESULTS300", packId: "stream-clarity-session", now: after });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "expired");
  assert.equal(q.final_amount, 999);
});

await test("SEATS100 takes a ₹999 Full Clarity Report to ₹599 (40% off)", async () => {
  const q = await quote({ code: "SEATS100", packId: "student-full-report" });
  assert.equal(q.ok, true);
  assert.equal(q.reason, "applied");
  assert.equal(q.base_amount, 999);
  assert.equal(q.discount_amount, 400);
  assert.equal(q.final_amount, 599);
});

await test("SEATS100 is capped at 100 uses, globally", async () => {
  const seats = DEFAULT_COUPONS.find(c => c.code === "SEATS100");
  assert.equal(seats.usage_limit, 100);
  // The cap is what makes "first 100 students" honest: once the counter
  // reaches it the code is refused rather than quietly over-selling.
  // checkCoupon reads times_used, so a code at the cap is limit_reached.
  const atCap = { ...seats, times_used: 100 };
  const v = checkCoupon(atCap, { label: "Full Clarity Report", amount: 999 }, "student-full-report");
  assert.equal(v.ok, false);
  assert.equal(v.reason, "limit_reached");
});

await test("SEATS100 is a percentage code that names its pack", async () => {
  // A percentage with an empty applicable_packs would also take 40% off
  // the ₹11,999 University Credit Track.
  const seats = DEFAULT_COUPONS.find(c => c.code === "SEATS100");
  assert.equal(seats.discount_type, "percentage");
  assert.deepEqual(seats.applicable_packs, ["student-full-report"]);
  assert.ok(seats.applicable_packs.length > 0, "a percentage code must name its packs");
});

await test("RESULTS300 and SEATS100 are live but never shown on the site", () => {
  // The owner hands these out directly (code string or ?coupon= link).
  // They work at checkout but must not be advertised on a badge or listed
  // in /api/coupons/active.
  for(const code of ["RESULTS300", "SEATS100"]){
    const c = DEFAULT_COUPONS.find(x => x.code === code);
    assert.equal(c.is_active, true, code + " stays usable");
    assert.equal(c.promote, false, code + " must not be advertised");
  }
});

console.log("\nFRIEND100 — the friend's half of the referral programme");

const ATTRIBUTIONS = "referralAttributions";

// A qualified referral, as api/_lib/referrals.js writes it.
function seedReferral(uid){
  store.seed(ATTRIBUTIONS, uid, {
    code: "AARA7K2P", referrer_uid: "u1", event: "snapshot",
    amount: 50, created_at: Date.now(), phone_key: "deadbeef"
  });
}

await test("a signed-out visitor cannot use it", async () => {
  store.clear();
  // Fails closed: an anonymous request is exactly what the gate exists to
  // refuse, so "we don't know who you are" must not read as "no objection".
  const q = await quote({ code: "FRIEND100", packId: "student-full-report" });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "not_referred");
  assert.equal(q.final_amount, 999, "and the price is unchanged");
});

await test("an account nobody referred cannot use it", async () => {
  store.clear();
  const q = await quote({
    code: "FRIEND100", packId: "student-full-report",
    customer: { uid: "stranger", email: "a@x.com" }
  });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "not_referred");
});

await test("an account a friend referred gets ₹100 off", async () => {
  store.clear();
  seedReferral("friend");
  const q = await quote({
    code: "FRIEND100", packId: "student-full-report",
    customer: { uid: "friend", email: "friend@x.com" }
  });
  assert.equal(q.ok, true);
  assert.equal(q.reason, "applied");
  assert.equal(q.base_amount, 999);
  assert.equal(q.discount_amount, 100);
  assert.equal(q.final_amount, 899);
});

await test("it works on the sessions it covers too", async () => {
  store.clear();
  seedReferral("friend");
  const q = await quote({
    code: "FRIEND100", packId: "stream-clarity-session",
    customer: { uid: "friend", email: "friend@x.com" }
  });
  assert.equal(q.final_amount, 899);
});

await test("it is refused on the ₹499 session — the base session stays cheapest", async () => {
  store.clear();
  seedReferral("friend");
  const q = await quote({
    code: "FRIEND100", packId: "wellness-session",
    customer: { uid: "friend", email: "friend@x.com" }
  });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "not_applicable");
  assert.equal(q.final_amount, 499, "the base mental-health session is already the lowest-priced product");
});

await test("a referred student who has already bought is refused", async () => {
  // first_time_only still applies — being referred does not make it a
  // standing discount.
  store.clear();
  seedReferral("friend");
  store.seed("entitlements", "lume_prior", {
    orderId: "lume_prior", sku: "student-full-report", status: "PAID",
    phone: null, email: "friend@x.com", updatedAt: "2026-01-01T00:00:00Z"
  });
  const q = await quote({
    code: "FRIEND100", packId: "student-full-report",
    customer: { uid: "friend", email: "friend@x.com" }
  });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "not_first_time");
});

await test("the uid is what is checked, not the email", async () => {
  // The gate is answered by the referral ledger against the uid off the
  // verified token. A matching email on an unreferred account proves
  // nothing.
  store.clear();
  seedReferral("friend");
  const q = await quote({
    code: "FRIEND100", packId: "student-full-report",
    customer: { uid: "someone-else", email: "friend@x.com" }
  });
  assert.equal(q.reason, "not_referred");
});

await test("FRIEND100 cannot go live without the referral gate", () => {
  const friend = DEFAULT_COUPONS.find(c => c.code === "FRIEND100");
  // Without requires_referral this is ₹100 off for anyone who types the
  // string — the same failure mode CLARITY100 is guarded against, just
  // cheaper per use.
  assert.ok(friend.is_active === false || friend.requires_referral === true,
    "FRIEND100 is active without requires_referral — it would be a public discount");
});

await test("FRIEND100 is scoped off the base session", () => {
  // The base mental-health session (₹499) is already the lowest-priced
  // product, so the referral reward is pointed at the reports and the
  // premium career sessions rather than discounting the cheapest item.
  const friend = DEFAULT_COUPONS.find(c => c.code === "FRIEND100");
  assert.equal(friend.applicable_packs.includes("wellness-session"), false);
});

await test("FIRST50 is the only advertised offer", () => {
  // `promote` is what puts a code on a badge / in /api/coupons/active.
  // FIRST50 is the promoted first-session offer. RESULTS300 and SEATS100 are
  // live but unadvertised (handed out directly), and the invitation codes
  // (FAMILY101, LUME50, CLARITY100, LUMEDEMO) must never be advertised at all
  // — a promoted 100%-off or private code would be claimed by the first
  // stranger to read a badge.
  const promoted = DEFAULT_COUPONS.filter(c => c.promote).map(c => c.code);
  assert.deepEqual(promoted, ["FIRST50"]);
});

await test("a switched-off code leaves every other SKU at full price", async () => {
  for(const [code, sku, price] of [
    ["CAREER30", "student-full-report", 999],
    ["PARENT200", "student-full-report", 999],
    ["REFER200", "student-full-report", 999],
    ["INTERN500", "internship-1-month", 3499],
    ["MIND50", "wellness-session", 499]
  ]){
    const q = await quote({ code, packId: sku });
    assert.equal(q.ok, false, code + " should be refused");
    assert.equal(q.reason, "inactive", code + " reason");
    assert.equal(q.final_amount, price, code + " must not discount " + sku);
  }
});

await test("a made-up code leaves the price alone", async () => {
  const q = await quote({ code: "TOTALLYFAKE", packId: "wellness-session" });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "not_found");
  assert.equal(q.final_amount, 499);
});

await test("no code at all quotes the list price", async () => {
  const q = await quote({ code: "", packId: "wellness-session" });
  assert.equal(q.ok, true);
  assert.equal(q.reason, "no_coupon");
  assert.equal(q.final_amount, 499);
  assert.equal(q.coupon, null);
});

await test("an unknown pack never produces a price", async () => {
  const q = await quote({ code: "FIRST50", packId: "not-a-real-pack" });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "unknown_pack");
  assert.equal(q.final_amount, null);
});

await test("the counselling session lists at ₹499", () => {
  assert.equal(getProduct("wellness-session").amount, 499);
});

await test("the retired ₹49 intro session can no longer be ordered", async () => {
  assert.equal(getProduct("intro-session"), null);
  const q = await quote({ code: "", packId: "intro-session" });
  assert.equal(q.reason, "unknown_pack");
  assert.equal(q.final_amount, null);
});

console.log("\nper-customer rules (against the in-memory Firestore)");

const ALICE = { phone: "9876543210", email: "Alice@Example.com" };
const BOB = { phone: "9000000001", email: "bob@example.com" };

await test("identity is phone AND email, normalised", () => {
  assert.deepEqual(identityKeys(ALICE), ["p_9876543210", "e_alice@example.com"]);
  assert.deepEqual(identityKeys({ phone: "+91 90000 00001" }), ["p_9000000001"]);
  assert.deepEqual(identityKeys({}), []);
});

await test("the guest placeholder phone is not a person", () => {
  // create-order sends 9999999999 for phone-less guests. Counting it as an
  // identity would make every guest the same customer and burn the limit.
  assert.deepEqual(identityKeys({ phone: "9999999999" }), []);
});

await test("a first-time customer gets FIRST50", async () => {
  store.clear();
  activateFirst50();
  const q = await quote({ code: "FIRST50", packId: "wellness-session", customer: ALICE });
  assert.equal(q.ok, true);
  assert.equal(q.final_amount, 249);
});

await test("the price is shown before contact details are known", async () => {
  // The checkout draws a price before it asks for a phone number, so the
  // per-person rules cannot run yet. create-order is the real gate.
  store.clear();
  activateFirst50();
  const q = await quote({ code: "FIRST50", packId: "wellness-session", customer: {} });
  assert.equal(q.ok, true);
  assert.equal(q.final_amount, 249);
});

await test("the same person cannot use FIRST50 twice", async () => {
  store.clear();
  activateFirst50();
  await recordRedemption({ code: "FIRST50", orderId: "lume_a1", sku: "wellness-session",
                           amount: 249, discount: 250, customer: ALICE });
  const q = await quote({ code: "FIRST50", packId: "wellness-session", customer: ALICE });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "per_customer_limit");
  assert.equal(q.message, "You've already used this code.");
  assert.equal(q.final_amount, 499);
});

await test("a different person is unaffected by someone else's redemption", async () => {
  const q = await quote({ code: "FIRST50", packId: "wellness-session", customer: BOB });
  assert.equal(q.ok, true);
  assert.equal(q.final_amount, 249);
});

await test("swapping the email but keeping the phone does not reset the limit", async () => {
  const q = await quote({ code: "FIRST50", packId: "wellness-session",
                          customer: { phone: ALICE.phone, email: "alice2@example.com" } });
  assert.equal(q.reason, "per_customer_limit");
});

await test("swapping the phone but keeping the email does not reset the limit", async () => {
  const q = await quote({ code: "FIRST50", packId: "wellness-session",
                          customer: { phone: "9111111111", email: ALICE.email } });
  assert.equal(q.reason, "per_customer_limit");
});

await test("redemption is counted once per order, however often it is polled", async () => {
  store.clear();
  await recordRedemption({ code: "FIRST50", orderId: "lume_dup", sku: "wellness-session", customer: ALICE });
  await recordRedemption({ code: "FIRST50", orderId: "lume_dup", sku: "wellness-session", customer: ALICE });
  await recordRedemption({ code: "FIRST50", orderId: "lume_dup", sku: "wellness-session", customer: ALICE });
  assert.equal(store.read("couponCustomers", "FIRST50__p_9876543210").count, 1);
  assert.equal(store.read("coupons", "FIRST50").times_used, 1);
});

await test("someone who already paid full price for a session is not a first-timer", async () => {
  store.clear();
  activateFirst50();
  // No coupon was ever used — only an entitlement exists. per_customer_limit
  // alone would happily hand them a "first session" discount.
  store.seed("entitlements", "lume_old", {
    orderId: "lume_old", sku: "wellness-session", status: "PAID",
    phone: ALICE.phone, email: null, updatedAt: "2026-01-01T00:00:00Z"
  });
  const q = await quote({ code: "FIRST50", packId: "wellness-session", customer: ALICE });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "not_first_time");
  assert.equal(q.message, "This code is only for your first session.");
  assert.equal(q.final_amount, 499);
});

await test("someone who took the retired ₹49 intro session is not a first-timer", async () => {
  store.clear();
  activateFirst50();
  // Matched on email alone, and stored lowercased the way
  // recordPaidEntitlement writes it.
  store.seed("entitlements", "lume_legacy", {
    orderId: "lume_legacy", sku: "intro-session", status: "PAID",
    phone: null, email: ALICE.email.toLowerCase(), updatedAt: "2025-01-01T00:00:00Z"
  });
  const q = await quote({ code: "FIRST50", packId: "wellness-session", customer: ALICE });
  assert.equal(q.reason, "not_first_time");
});

await test("an unrelated past purchase does not disqualify anyone", async () => {
  store.clear();
  activateFirst50();
  store.seed("entitlements", "lume_pdf", {
    orderId: "lume_pdf", sku: "parents-handbook", status: "PAID",
    phone: ALICE.phone, email: null, updatedAt: "2026-01-01T00:00:00Z"
  });
  const q = await quote({ code: "FIRST50", packId: "wellness-session", customer: ALICE });
  assert.equal(q.ok, true);
  assert.equal(q.final_amount, 249);
});

await test("an unpaid past order does not disqualify anyone", async () => {
  store.clear();
  activateFirst50();
  store.seed("entitlements", "lume_pending", {
    orderId: "lume_pending", sku: "wellness-session", status: "PENDING",
    phone: ALICE.phone, email: null, updatedAt: "2026-01-01T00:00:00Z"
  });
  const q = await quote({ code: "FIRST50", packId: "wellness-session", customer: ALICE });
  assert.equal(q.ok, true);
});

/*
  CLARITY100 ships parked and is issued onto its Firestore document, so
  its recipient's address stays out of this public repo. These use
  issueCoupon() — the same call the operator makes — rather than hand-
  seeding a document, so what is tested is the real issuing path.
*/
const CLARITY = DEFAULT_COUPONS.find(c => c.code === "CLARITY100");
const INVITED = { phone: "9811111111", email: "recipient@example.com" };
const UNINVITED = { phone: "9822222222", email: "someone@example.com" };
async function issueClarity(){
  store.clear();
  const r = await issueCoupon({ code: "CLARITY100", emails: [INVITED.email] });
  assert.equal(r.ok, true, "issuing CLARITY100 should succeed: " + r.message);
  return r;
}

await test("CLARITY100 takes the ₹999 report down to the ₹1 the gateway needs", async () => {
  await issueClarity();
  const q = await quote({ code: "CLARITY100", packId: "student-full-report", customer: INVITED });
  assert.equal(q.ok, true);
  assert.equal(q.reason, "applied");
  assert.equal(q.base_amount, 999);
  // Not ₹0: Cashfree refuses a zero-value order, so MIN_CHARGE stays payable.
  assert.equal(q.final_amount, 1);
  assert.equal(q.discount_amount, 998);
});

await test("CLARITY100 is refused for anyone but the account it was issued to", async () => {
  await issueClarity();
  const q = await quote({ code: "CLARITY100", packId: "student-full-report", customer: UNINVITED });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "not_invited");
  assert.equal(q.final_amount, 999, "and they are quoted the full price");

  // Not signed in at all: the code must not fall open.
  const anon = await quote({ code: "CLARITY100", packId: "student-full-report" });
  assert.equal(anon.ok, false);
  assert.equal(anon.reason, "not_invited");
});

await test("CLARITY100 ships parked, and carries no address in the repo", () => {
  // The fail-safe. With no Firestore document — a fresh deploy, or
  // Firestore unreachable — the code must read as off rather than as a
  // 100%-off discount available to anyone who types it.
  assert.equal(CLARITY.is_active, false);
  assert.deepEqual(CLARITY.restricted_to_emails, [],
    "a recipient's email address must not be committed to a public repo — issue it with issueCoupon()");
});

await test("an unissued CLARITY100 is refused, at full price", async () => {
  store.clear();
  const q = await quote({ code: "CLARITY100", packId: "student-full-report", customer: INVITED });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "inactive");
  assert.equal(q.final_amount, 999);
});

await test("issuing refuses to hand out a code with no recipient", async () => {
  store.clear();
  const r = await issueCoupon({ code: "CLARITY100", emails: [] });
  assert.equal(r.ok, false);
  assert.match(r.message, /at least one account email/i);
  // And nothing was switched on by the attempt.
  const q = await quote({ code: "CLARITY100", packId: "student-full-report", customer: INVITED });
  assert.equal(q.reason, "inactive");
});

await test("issuing normalises and de-duplicates the recipients", async () => {
  store.clear();
  const r = await issueCoupon({ code: "CLARITY100", emails: ["  Recipient@Example.com ", "recipient@example.com", ""] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.effective.restricted_to_emails, ["recipient@example.com"]);
});

await test("an issued code can be revoked", async () => {
  await issueClarity();
  const r = await issueCoupon({ code: "CLARITY100", revoke: true });
  assert.equal(r.ok, true);
  const q = await quote({ code: "CLARITY100", packId: "student-full-report", customer: INVITED });
  assert.equal(q.reason, "inactive");
});

/*
  FAMILY101 and LUME50 — the owner's private invitation codes for the
  student assessment (student-full-report). Both ship parked and are
  issued to named accounts exactly like CLARITY100, so these exercise the
  same real issuing path rather than hand-seeding a document.
*/
const FAMILY = DEFAULT_COUPONS.find(c => c.code === "FAMILY101");
const LUME50C = DEFAULT_COUPONS.find(c => c.code === "LUME50");

await test("FAMILY101 and LUME50 ship parked, carrying no address in the repo", () => {
  for(const c of [FAMILY, LUME50C]){
    assert.ok(c, "coupon is defined");
    assert.equal(c.is_active, false, c.code + " must ship inactive");
    assert.deepEqual(c.restricted_to_emails, [],
      c.code + ": recipients are issued from Firestore, never committed to a public repo");
    assert.equal(c.promote, false, c.code + " must never be advertised");
    assert.deepEqual(c.applicable_packs, ["student-full-report"],
      c.code + " is the student-assessment code");
  }
});

await test("FAMILY101 cannot go live without the accounts it was issued to", () => {
  // Same guard as CLARITY100: an active 100%-off code with no named
  // recipient is a free report for whoever types the string, and the
  // report checkout shows its coupon box to every visitor.
  const restricted = Array.isArray(FAMILY.restricted_to_emails) && FAMILY.restricted_to_emails.length > 0;
  assert.ok(FAMILY.is_active === false || restricted,
    "FAMILY101 is active with an empty restricted_to_emails — it would be free to whoever guesses the code");
});

await test("FAMILY101, once issued, takes the ₹999 report down to the ₹1 the gateway needs", async () => {
  store.clear();
  const r = await issueCoupon({ code: "FAMILY101", emails: [INVITED.email] });
  assert.equal(r.ok, true, "issuing FAMILY101 should succeed: " + r.message);
  const q = await quote({ code: "FAMILY101", packId: "student-full-report", customer: INVITED });
  assert.equal(q.ok, true);
  assert.equal(q.reason, "applied");
  assert.equal(q.base_amount, 999);
  // Not ₹0: Cashfree refuses a zero-value order, so MIN_CHARGE stays payable.
  assert.equal(q.final_amount, 1);
  assert.equal(q.discount_amount, 998);
});

await test("FAMILY101 is refused for anyone it was not issued to, and when signed out", async () => {
  store.clear();
  await issueCoupon({ code: "FAMILY101", emails: [INVITED.email] });
  const other = await quote({ code: "FAMILY101", packId: "student-full-report", customer: UNINVITED });
  assert.equal(other.ok, false);
  assert.equal(other.reason, "not_invited");
  assert.equal(other.final_amount, 999, "they are quoted the full price");
  const anon = await quote({ code: "FAMILY101", packId: "student-full-report" });
  assert.equal(anon.ok, false);
  assert.equal(anon.reason, "not_invited");
});

await test("FAMILY101 can be issued to several people, each good for one free report", async () => {
  // Unlike CLARITY100 it is not single-use: it is meant for a chosen few.
  store.clear();
  await issueCoupon({ code: "FAMILY101", emails: ["a@example.com"] });
  const r = await issueCoupon({ code: "FAMILY101", emails: ["b@example.com"], add: true });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.effective.restricted_to_emails.slice().sort(), ["a@example.com", "b@example.com"]);
  for(const email of ["a@example.com", "b@example.com"]){
    const q = await quote({ code: "FAMILY101", packId: "student-full-report", customer: { phone: "9844444444", email } });
    assert.equal(q.ok, true, email + ": " + q.message);
    assert.equal(q.final_amount, 1);
  }
});

await test("an unissued FAMILY101 is refused, at full price", async () => {
  store.clear();
  const q = await quote({ code: "FAMILY101", packId: "student-full-report", customer: INVITED });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "inactive");
  assert.equal(q.final_amount, 999);
});

await test("LUME50, once issued, takes the ₹999 report to ₹499", async () => {
  store.clear();
  const r = await issueCoupon({ code: "LUME50", emails: [INVITED.email] });
  assert.equal(r.ok, true, "issuing LUME50 should succeed: " + r.message);
  const q = await quote({ code: "LUME50", packId: "student-full-report", customer: INVITED });
  assert.equal(q.ok, true);
  assert.equal(q.reason, "applied");
  assert.equal(q.base_amount, 999);
  // 50% of ₹999 is ₹499.50, which rounds to ₹500 off — ₹499 payable.
  assert.equal(q.discount_amount, 500);
  assert.equal(q.final_amount, 499);
});

await test("LUME50 is refused for anyone it was not issued to, and when signed out", async () => {
  store.clear();
  await issueCoupon({ code: "LUME50", emails: [INVITED.email] });
  const other = await quote({ code: "LUME50", packId: "student-full-report", customer: UNINVITED });
  assert.equal(other.ok, false);
  assert.equal(other.reason, "not_invited");
  assert.equal(other.final_amount, 999);
  const anon = await quote({ code: "LUME50", packId: "student-full-report" });
  assert.equal(anon.ok, false);
  assert.equal(anon.reason, "not_invited");
});

await test("an unissued LUME50 is refused, at full price", async () => {
  store.clear();
  const q = await quote({ code: "LUME50", packId: "student-full-report", customer: INVITED });
  assert.equal(q.ok, false);
  assert.equal(q.reason, "inactive");
  assert.equal(q.final_amount, 999);
});

/*
  These are about --add itself, so they use a code with no recipient cap.
  LUMEDEMO is capped at one account and has its own tests below.
*/
await test("a second recipient can be added without dropping the first", async () => {
  // Issuing without --add replaces the list, so the obvious second command
  // would take the code off whoever already had it.
  store.clear();
  await issueCoupon({ code: "CLARITY100", emails: ["first@example.com"] });
  const r = await issueCoupon({ code: "CLARITY100", emails: ["second@example.com"], add: true });

  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.effective.restricted_to_emails.slice().sort(),
    ["first@example.com", "second@example.com"]);
  assert.deepEqual(r.removed, [], "an --add must never remove anybody");

  // Both can actually buy, which is the thing that matters.
  for(const email of ["first@example.com", "second@example.com"]){
    const q = await quote({ code: "CLARITY100", packId: "student-full-report", customer: { phone: "9833333333", email: email } });
    assert.equal(q.ok, true, email + " should be able to use the code: " + q.message);
    assert.equal(q.final_amount, 1);
  }
});

await test("adding the same address twice changes nothing", async () => {
  store.clear();
  await issueCoupon({ code: "CLARITY100", emails: ["first@example.com"] });
  const r = await issueCoupon({ code: "CLARITY100", emails: [" First@Example.com "], add: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.effective.restricted_to_emails, ["first@example.com"]);
});

await test("issuing without --add says who it is about to remove", async () => {
  // The replace is still the default, but it must never be silent.
  store.clear();
  await issueCoupon({ code: "CLARITY100", emails: ["first@example.com", "second@example.com"] });
  const r = await issueCoupon({ code: "CLARITY100", emails: ["first@example.com"] });

  assert.equal(r.ok, true);
  assert.deepEqual(r.removed, ["second@example.com"]);
  assert.match(r.message, /no longer has it/i);

  const q = await quote({ code: "CLARITY100", packId: "student-full-report", customer: { phone: "9833333333", email: "second@example.com" } });
  assert.equal(q.reason, "not_invited", "and the removal is real");
});

await test("a dry run names the removal before anything is written", async () => {
  store.clear();
  await issueCoupon({ code: "CLARITY100", emails: ["first@example.com", "second@example.com"] });
  const r = await issueCoupon({ code: "CLARITY100", emails: ["first@example.com"], dryRun: true });

  assert.equal(r.dryRun, true);
  assert.deepEqual(r.removed, ["second@example.com"]);
  assert.match(r.message, /--add/, "the dry run should say how to keep them");

  // Nothing was written: the second address still holds the code.
  const q = await quote({ code: "CLARITY100", packId: "student-full-report", customer: { phone: "9833333333", email: "second@example.com" } });
  assert.equal(q.ok, true, "a dry run must not change anything");
});

/*
  The one-account cap is a rule of the issuing tool, and LUMEDEMO is the
  only capped code. It now names its recipient by hash, which the tool
  refuses outright, so these tests lift the hash to reach the cap.
*/
async function issuedByAddress(fn){
  store.clear();
  const builtIn = await coupons.loadCoupon("LUMEDEMO");
  const hashes = builtIn.restricted_to_email_hashes;
  const active = builtIn.is_active;
  builtIn.restricted_to_email_hashes = [];
  builtIn.is_active = false; // parked, as an address-issued code ships
  try{ await fn(); }
  finally{
    builtIn.restricted_to_email_hashes = hashes;
    builtIn.is_active = active;
  }
}

await test("--add onto a code nobody holds yet just issues it", () => issuedByAddress(async () => {
  store.clear();
  const r = await issueCoupon({ code: "LUMEDEMO", emails: ["owner@example.com"], add: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.effective.restricted_to_emails, ["owner@example.com"]);
}));

await test("--add still refuses an empty recipient list", () => issuedByAddress(async () => {
  store.clear();
  await issueCoupon({ code: "LUMEDEMO", emails: ["owner@example.com"] });
  const r = await issueCoupon({ code: "LUMEDEMO", emails: [], add: true });
  assert.equal(r.ok, false);
  assert.match(r.message, /at least one account email/i);
}));

await test("LUMEDEMO refuses a second account, and writes nothing", () => issuedByAddress(async () => {
  /*
    The demo code is for one account. The cap is a guard on this tool
    rather than a security boundary — anyone who can write Firestore can
    set the recipient list directly — so what it protects against is the
    operator mistake: quietly widening an unlimited 100%-off code on every
    SKU, whose whole safety rests on the recipient list being short.
  */
  store.clear();
  await issueCoupon({ code: "LUMEDEMO", emails: ["owner@example.com"] });
  const r = await issueCoupon({ code: "LUMEDEMO", emails: ["someone-else@example.com"], add: true });

  assert.equal(r.ok, false, "a second account must be refused");
  assert.match(r.message, /one account only/i);
  assert.match(r.message, /Drop --add/, "the message should point at the swap, which is usually what was meant");

  // Nothing was written: the original holder still has it, and the second
  // address still cannot use it.
  const owner = await quote({ code: "LUMEDEMO", packId: "student-full-report", customer: { phone: "9833333333", email: "owner@example.com" } });
  assert.equal(owner.ok, true, "the refusal must not disturb the existing recipient");
  const other = await quote({ code: "LUMEDEMO", packId: "student-full-report", customer: { phone: "9844444444", email: "someone-else@example.com" } });
  assert.equal(other.reason, "not_invited");
}));

await test("LUMEDEMO refuses two addresses in one go", () => issuedByAddress(async () => {
  // Not only the --add route into it.
  store.clear();
  const r = await issueCoupon({ code: "LUMEDEMO", emails: ["a@example.com", "b@example.com"] });
  assert.equal(r.ok, false);
  assert.match(r.message, /one account only/i);
  assert.match(r.message, /single address/i);

  // And the code is still unissued, rather than half-issued.
  const q = await quote({ code: "LUMEDEMO", packId: "student-full-report", customer: { phone: "9833333333", email: "a@example.com" } });
  assert.equal(q.reason, "inactive");
}));

await test("a capped code still refuses before a dry run reports success", () => issuedByAddress(async () => {
  store.clear();
  await issueCoupon({ code: "LUMEDEMO", emails: ["owner@example.com"] });
  const r = await issueCoupon({ code: "LUMEDEMO", emails: ["second@example.com"], add: true, dryRun: true });
  assert.equal(r.ok, false, "a dry run must not report a widening the cap forbids");
  assert.match(r.message, /one account only/i);
}));

await test("LUMEDEMO can still be MOVED to a replacement account", () => issuedByAddress(async () => {
  // The cap must not trap the code on a lost or closed account: replacing
  // the list is one address in, one address out.
  store.clear();
  await issueCoupon({ code: "LUMEDEMO", emails: ["old@example.com"] });
  const r = await issueCoupon({ code: "LUMEDEMO", emails: ["new@example.com"] });

  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.effective.restricted_to_emails, ["new@example.com"]);
  assert.deepEqual(r.removed, ["old@example.com"], "and it says who lost it");

  const moved = await quote({ code: "LUMEDEMO", packId: "student-full-report", customer: { phone: "9833333333", email: "new@example.com" } });
  assert.equal(moved.ok, true);
  assert.equal(moved.final_amount, 1);
}));

await test("the one-account rule is on the coupon, not on its name", () => {
  /*
    issueCoupon reads the cap from the catalogue rather than comparing the
    code against "LUMEDEMO", so a second capped code added later is
    enforced without touching the tool.
  */
  const demo = DEFAULT_COUPONS.find(c => c.code === "LUMEDEMO");
  assert.equal(normalizeCoupon(demo).max_recipients, 1);

  const source = fs.readFileSync(new URL("../api/_lib/coupons.js", import.meta.url), "utf8");
  const fn = /async function issueCoupon\(\{[\s\S]*?\n\}/.exec(source);
  assert.ok(fn, "could not find issueCoupon()");
  assert.ok(!/LUMEDEMO/.test(fn[0]),
    "issueCoupon must not hard-code the code's name — the cap belongs on the coupon");
});

await test("an uncapped code is not accidentally capped", () => {
  // null means no cap, and that stays the default for every ordinary offer.
  for(const c of DEFAULT_COUPONS){
    if(c.code === "LUMEDEMO") continue;
    assert.equal(normalizeCoupon(c).max_recipients, null, c.code + " should have no recipient cap");
  }
});

await test("re-seeding does not revoke an issued code", async () => {
  await issueClarity();
  // A routine `npm run coupons:seed` writes the catalogue over Firestore.
  // The parked default must not take back a code somebody has been given.
  await coupons.seedCoupons({});
  const q = await quote({ code: "CLARITY100", packId: "student-full-report", customer: INVITED });
  assert.equal(q.ok, true, "seeding silently revoked an issued invitation code");
  assert.equal(q.final_amount, 1);
});

await test("CLARITY100 is one use in total, and only on the clarity report", async () => {
  const clarity = DEFAULT_COUPONS.find(c => c.code === "CLARITY100");
  assert.equal(clarity.usage_limit, 1, "one use across everybody, for ever");
  assert.equal(clarity.per_customer_limit, 1);
  assert.deepEqual(clarity.applicable_packs, ["student-full-report"]);
  assert.equal(clarity.promote, false, "a free-report code must never be advertised");

  // It buys nothing else, at any price, even switched on.
  for(const sku of ["wellness-session", "career-intelligence-roadmap", "internship-1-month", "parents-handbook"]){
    await issueClarity();
    const q = await quote({ code: "CLARITY100", packId: sku, customer: INVITED });
    assert.equal(q.ok, false, sku + " must not accept CLARITY100");
    assert.equal(q.reason, "not_applicable");
    assert.equal(q.discount_amount, 0);
  }
});

await test("CLARITY100 stops working once it has been claimed", async () => {
  await issueClarity();
  const before = await quote({ code: "CLARITY100", packId: "student-full-report", customer: INVITED });
  assert.equal(before.ok, true);

  // Someone completes checkout with it. recordRedemption is what counts,
  // and it only runs after Cashfree confirms the payment.
  const counted = await recordRedemption({
    code: "CLARITY100", orderId: "lume_student999_free", sku: "student-full-report",
    amount: 1, discount: 998, customer: INVITED
  });
  assert.equal(counted, true);

  // Not even the person it was issued to gets a second one.
  const again = await quote({ code: "CLARITY100", packId: "student-full-report", customer: INVITED });
  assert.equal(again.ok, false);
  assert.equal(again.final_amount, 999);
});

await test("FIRST50 is configured as one-per-customer, first-session-only", () => {
  const first50 = DEFAULT_COUPONS.find(c => c.code === "FIRST50");
  assert.equal(first50.per_customer_limit, 1);
  assert.equal(first50.first_time_only, true);
  assert.ok(first50.first_time_skus.includes("intro-session"),
    "the retired ₹49 SKU must count as a prior session");
});

console.log("\nseeding");

await test("seeding writes every rule that decides money", async () => {
  store.clear();
  const r = await coupons.seedCoupons({});
  assert.equal(r.ok, true, r.message);
  assert.equal(r.problems.length, 0);
  const doc = store.read("coupons", "FIRST50");
  assert.equal(doc.discount_value, 50);
  assert.equal(doc.per_customer_limit, 1);
  assert.equal(doc.first_time_only, true);
  assert.deepEqual(doc.applicable_packs, ["wellness-session"]);
  assert.equal(store.read("coupons", "MIND50").is_active, false);
});

await test("re-seeding never resets a counter a real redemption incremented", async () => {
  store.clear();
  store.seed("coupons", "FIRST50", { code: "FIRST50", times_used: 12 });
  await coupons.seedCoupons({});
  assert.equal(store.read("coupons", "FIRST50").times_used, 12);
});

await test("a dry run reports what would change and writes nothing", async () => {
  store.clear();
  const r = await coupons.seedCoupons({ dryRun: true });
  assert.equal(r.ok, true);
  assert.equal(r.dryRun, true);
  assert.equal(r.written.length, DEFAULT_COUPONS.length);
  assert.equal(store.read("coupons", "FIRST50"), undefined, "nothing should be written");
});

await test("seeding reports which codes are live at checkout", async () => {
  store.clear();
  const r = await coupons.seedCoupons({});
  // Live means usable at checkout, which is not the same as advertised:
  // CLARITY100 is a one-use invitation code and is never promoted, and
  // FRIEND100 is gated on having been referred. RESULTS300 and SEATS100 are
  // handed out directly. FIRST50 is the live, promoted first-session offer.
  assert.deepEqual(r.live, ["FIRST50", "RESULTS300", "SEATS100", "FRIEND100", "LUMEDEMO"]);
});

console.log("\nthe demo account");

// LUMEDEMO as it ships, and LUMEDEMO as it behaves once issued. The
// second is built by hand here rather than written into the catalogue on
// purpose: the catalogue names the recipient by hash only. The address
// must never appear in this repo, tests included.
const demoParked = DEFAULT_COUPONS.find(c => c.code === "LUMEDEMO");
const demoIssued = normalizeCoupon(Object.assign({}, demoParked, {
  is_active: true,
  restricted_to_emails: ["demo@example.com"]
}));

await test("LUMEDEMO is never active without a recipient lock", () => {
  // It is unlimited, 100% off, and applies to every SKU. Active with no
  // lock, it is a free shop for whoever types the string.
  const c = normalizeCoupon(demoParked);
  assert.ok(c.is_active === false || coupons.hasRecipientLock(c),
    "LUMEDEMO is active with no recipient — every SKU would be ₹1 for anyone who types it");
  assert.ok(c.restricted_to_email_hashes.length <= 1, "LUMEDEMO is for one account only");
  c.restricted_to_email_hashes.forEach(h => assert.match(h, /^[0-9a-f]{64}$/));
});

await test("LUMEDEMO as shipped refuses strangers and signed-out visitors", async () => {
  store.clear();
  for(const customer of [undefined, { email: "" }, { phone: "9876543210", email: "stranger@example.com", email_verified: true }]){
    const q = await quote({ code: "LUMEDEMO", packId: "student-full-report", customer });
    assert.equal(q.ok, false);
    assert.equal(q.reason, "not_invited");
    assert.equal(q.final_amount, 999);
  }
});

await test("a hash lock admits its account, only once the email is verified", async () => {
  store.clear();
  const c = normalizeCoupon(Object.assign({}, demoParked, {
    restricted_to_email_hashes: [coupons.hashEmail("demo@example.com")]
  }));
  assert.equal(await checkCustomerRules(c, { email: "Demo@Example.com", email_verified: true }), null);
  const v = await checkCustomerRules(c, { email: "demo@example.com", email_verified: false });
  assert.equal(v.reason, "email_not_verified");
});

await test("a malformed hash locks everyone out rather than opening the code", async () => {
  const c = normalizeCoupon(Object.assign({}, demoParked, { restricted_to_email_hashes: [""] }));
  const v = await checkCustomerRules(c, { email: "a@example.com", email_verified: true });
  assert.equal(v.reason, "not_invited");
});

await test("addresses in Firestore are ignored for a hash-locked code", async () => {
  store.clear();
  store.seed("coupons", "LUMEDEMO", { restricted_to_emails: ["mistyped@example.com"] });
  const c = await coupons.loadCoupon("LUMEDEMO");
  assert.equal(c.is_active, true);
  assert.deepEqual(c.restricted_to_emails, []);
  assert.deepEqual(c.restricted_to_email_hashes, demoParked.restricted_to_email_hashes);
  const v = await checkCustomerRules(c, { email: "mistyped@example.com", email_verified: true });
  assert.equal(v.reason, "not_invited");

  const r = await issueCoupon({ code: "LUMEDEMO", emails: ["new@example.com"] });
  assert.equal(r.ok, false);
  assert.match(r.message, /Nothing was written/);
});

await test("revoking a hash-locked code works and survives a re-seed", async () => {
  store.clear();
  assert.equal((await issueCoupon({ code: "LUMEDEMO", revoke: true })).ok, true);
  const r = await coupons.seedCoupons({});
  assert.deepEqual(r.problems, []);
  assert.equal((await coupons.loadCoupon("LUMEDEMO")).is_active, false);
});

await test("create-order says whether the account's email is verified", () => {
  const source = fs.readFileSync(new URL("../api/_lib/routes/cashfree/create-order.js", import.meta.url), "utf8");
  assert.ok(/email_verified:\s*Boolean\(account && account\.emailVerified\)/.test(source));
});

await test("a code for one account does not reveal coupon boxes across the site", async () => {
  store.clear();
  const active = (await import("../api/_lib/routes/coupons/active.js")).default;
  let body = "";
  await active({ method: "GET", headers: {} }, { setHeader(){}, end(b){ body = b; } });
  const skus = JSON.parse(body).offer_skus;
  assert.ok(skus.includes("student-full-report"));
  assert.ok(!skus.includes("parents-handbook"), "LUMEDEMO must not count as an offer on every SKU");
});

await test("LUMEDEMO's recipient is never committed to this public repo", () => {
  assert.deepEqual(demoParked.restricted_to_emails, [],
    "an address here would publish it, and leave it in the git history for good — issue it with coupons:issue instead");
});

await test("LUMEDEMO works on every SKU, including ones added later", () => {
  // An empty applicable_packs list is what makes a SKU added next month
  // demonstrable on the day it ships, with nobody remembering to edit it.
  assert.deepEqual(demoIssued.applicable_packs, []);
  Object.keys(SKU_PRICES).forEach(function(sku){
    assert.ok(appliesToPack(demoIssued, sku), "LUMEDEMO should cover " + sku);
  });
});

await test("LUMEDEMO leaves exactly ₹1 payable on every SKU", () => {
  // Not ₹0: Cashfree will not create a zero-value order. The demo is
  // meant to run the real gateway, so ₹1 is the number.
  Object.entries(SKU_PRICES).forEach(function([sku, product]){
    const discount = discountFor(demoIssued, product.amount);
    assert.equal(product.amount - discount, 1, sku + " should cost ₹1 with LUMEDEMO");
  });
});

await test("LUMEDEMO cannot run out in front of a client", () => {
  // Every other code here is a promotion, where a cap is the mechanism.
  // This one is a tool used repeatedly, and a cap would mean a demo
  // failing at the one moment it must not.
  assert.equal(demoIssued.usage_limit, null);
  assert.equal(demoIssued.per_customer_limit, null);
  assert.equal(demoIssued.first_time_only, false);
  assert.equal(demoIssued.expiration_date, null);
});

await test("LUMEDEMO is never advertised on the site", () => {
  // A badge offering every SKU for ₹1 would be claimed by the first
  // stranger to read it.
  assert.equal(demoParked.promote, false);
});

await test("an issued LUMEDEMO refuses every account but the one it was issued to", async () => {
  store.clear();
  const verdict = await checkCustomerRules(demoIssued, { phone: "9876543210", email: "someone-else@example.com" });
  assert.ok(verdict && verdict.ok === false);
  assert.equal(verdict.reason, "not_invited");
});

await test("an issued LUMEDEMO refuses a request carrying no account email", async () => {
  /*
    Fails closed. This is the case that matters most: create-order now
    passes the email off the verified Firebase token and nothing else, so
    a caller who is not signed in — or who is signed in to an account
    with no address — arrives here with an empty string. Reading that as
    "no objection" would hand every SKU to anyone for ₹1.
  */
  store.clear();
  for(const customer of [{ phone: "9876543210", email: "" }, { phone: "9876543210" }, {}]){
    const verdict = await checkCustomerRules(demoIssued, customer);
    assert.ok(verdict && verdict.ok === false, "no email must not pass: " + JSON.stringify(customer));
    assert.equal(verdict.reason, "not_invited");
  }
});

await test("the demo account itself is let through, repeatedly", async () => {
  store.clear();
  for(let i = 0; i < 3; i += 1){
    const verdict = await checkCustomerRules(demoIssued, { phone: "9876543210", email: "demo@example.com" });
    assert.equal(verdict, null, "the demo account should pass on attempt " + (i + 1));
  }
});

await test("LUMEDEMO is the only code that marks an order a demo", () => {
  // is_demo is what keeps ₹1 demo orders out of the revenue figures. Any
  // other code carrying it would quietly stop counting as income.
  const demoCodes = DEFAULT_COUPONS.filter(c => normalizeCoupon(c).is_demo).map(c => c.code);
  assert.deepEqual(demoCodes, ["LUMEDEMO"]);
});

await test("is_demo is true only where the catalogue says true", () => {
  /*
    It travels onto an order tag and decides whether money counts, so it
    is read strictly. A Firestore document carrying the string "1" — or
    the string "false", which is truthy — must not turn a real sale into
    a demo.
  */
  assert.equal(normalizeCoupon(Object.assign({}, demoParked, { is_demo: true })).is_demo, true);
  for(const value of ["1", "true", "false", 1, 0, null, undefined, {}]){
    assert.equal(normalizeCoupon(Object.assign({}, demoParked, { is_demo: value })).is_demo, false,
      JSON.stringify(value) + " must not read as a demo code");
  }
});

await test("an ordinary offer is not a demo code", () => {
  assert.equal(coupon({ code: "FIRST50" }).is_demo, false);
});

await test("quote() tells create-order whether the code is a demo code", async () => {
  // create-order stamps the order tag from this, rather than from a list
  // of code names of its own — one place where "which codes are demo
  // codes" is written down.
  store.clear();
  activateFirst50();
  const q = await quote({
    code: "TEST_DEMO_NOT_IN_CATALOGUE",
    packId: "student-full-report",
    customer: {}
  });
  assert.equal(q.ok, false, "an unknown code must not price");

  const applied = await quote({ code: "FIRST50", packId: "wellness-session", customer: {} });
  assert.equal(applied.coupon.is_demo, false, "a real offer must not mark the order a demo");
});

await test("create-order tags the order from the coupon, not from a code name", async () => {
  /*
    Pinned at the source. A string comparison against "LUMEDEMO" here
    would be a second place to edit for every demo code added later, and
    the failure mode of forgetting is a demo counted as revenue.
  */
  const source = fs.readFileSync(new URL("../api/_lib/routes/cashfree/create-order.js", import.meta.url), "utf8");
  assert.ok(/const isDemo = Boolean\(couponApplied && priced\.coupon\.is_demo\)/.test(source),
    "create-order must decide isDemo from the applied coupon's is_demo flag");
  assert.ok(/isDemo \? \{ demo: "1" \} : \{\}/.test(source),
    "the demo flag must be stamped onto order_tags, or it cannot survive the gateway round trip");
  assert.ok(!/===\s*["\']LUMEDEMO["\']/.test(source),
    "create-order must not hard-code the demo code's name");
});

await test("a typed address cannot satisfy an issued LUMEDEMO", async () => {
  /*
    The invariant the restriction rests on, pinned at the one place it
    can be broken. create-order must pass the token's email to quote(),
    not the one typed into the checkout form: the typed one is chosen by
    the person being restricted, which makes the restriction decorative.

    The same now goes for the uid, which answers FRIEND100's referral
    gate. Both are matched by what they are ASSIGNED FROM rather than by
    their position in the object, so adding a third verified field does
    not fail this test for the wrong reason — while a field that starts
    coming from the body still does.
  */
  const source = fs.readFileSync(new URL("../api/_lib/routes/cashfree/create-order.js", import.meta.url), "utf8");
  const call = /const priced = await quote\(\{[\s\S]*?\n  \}\);/.exec(source);
  assert.ok(call, "could not find the quote() call in create-order.js");
  const customerLine = /customer:\s*\{[\s\S]*?\n    \}/.exec(call[0]);
  assert.ok(customerLine, "could not find the customer passed to quote()");

  assert.ok(/email:\s*accountEmail\b/.test(customerLine[0]),
    "create-order must pass the verified account email to quote(), found: " + customerLine[0]);
  assert.ok(/uid:\s*account\s*\?\s*account\.uid/.test(customerLine[0]),
    "create-order must pass the verified account uid to quote(), or FRIEND100's referral gate is satisfiable by anyone: " + customerLine[0]);
  assert.ok(!/body\.customer/.test(customerLine[0]),
    "nothing passed to quote() as the customer may come from the request body: " + customerLine[0]);
});

console.log("\ncatalogue guards");

store.clear();

await test("no pack in the catalogue is priced below ₹199", () => {
  // Guards against a cheap SKU creeping back in by accident: the old ₹49
  // "intro-session" is gone and the first-session offer is FIRST50 now, not
  // a separate product. The deliberate sub-₹199 SKUs are stream-unlock (the
  // on-site Stream Selector full-result unlock) and career-discovery-worksheets
  // (the ₹149 worksheet PDF, priced under the ₹249 workbook on purpose). Each
  // is allow-listed with its own floor so an accidental cheap SKU is still caught.
  const BELOW_199_FLOOR = { "stream-unlock": 49, "career-discovery-worksheets": 149 };
  Object.entries(SKU_PRICES).forEach(function([sku, product]){
    const floor = Object.prototype.hasOwnProperty.call(BELOW_199_FLOOR, sku)
      ? BELOW_199_FLOOR[sku] : 199;
    assert.ok(product.amount >= floor, sku + " is priced at ₹" + product.amount);
  });
});

console.log("\n" + passed + " passed, " + failed + " failed\n");
process.exit(failed ? 1 : 0);
