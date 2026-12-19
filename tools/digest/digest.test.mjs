/*
  Tests for the weekly business digest — run with:  npm run digest:test

  Plain Node, no install, no network: the Claude call is checked against a
  fake client, so this runs in CI alongside the other money-path tests.
*/

import assert from "node:assert/strict";
import { toMs, lastWeek, buildReport, renderText, summaryForClaude, change, inr } from "./report.mjs";
import { claudeCommentary } from "./digest.mjs";

let passed = 0;
let failed = 0;

async function test(name, fn){
  try{ await fn(); passed++; console.log("  ✓ " + name); }
  catch(err){ failed++; console.log("  ✗ " + name + "\n    " + (err && err.message || err)); }
}

// Monday 15 Dec 2025, 08:30 IST = 03:00 UTC.
const NOW = Date.parse("2025-12-15T03:00:00Z");
// Last week: Mon 8 Dec 00:00 IST to Mon 15 Dec 00:00 IST.
const IN_WEEK = "2025-12-10T06:00:00Z";
const PREV_WEEK = "2025-12-03T06:00:00Z";
const OLD = "2025-11-01T06:00:00Z";

const data = {
  entitlements: [
    { orderId: "a", sku: "student-full-report", amount: 999, source: null, grantedAt: IN_WEEK, uid: "u1", email: "x@example.com", phone: "9876543210", name: "Asha" },
    { orderId: "b", sku: "stream-unlock", amount: 49, source: null, grantedAt: IN_WEEK, uid: "u1" },
    { orderId: "c", sku: "student-full-report", amount: 999, source: null, grantedAt: IN_WEEK, uid: "u2" },
    { orderId: "d", sku: "student-full-report", amount: 999, source: "manual", grantedAt: IN_WEEK, uid: "u3" },
    { orderId: "e", sku: "student-full-report", amount: 1, source: "demo", grantedAt: IN_WEEK, uid: "u4" },
    { orderId: "f", sku: "student-full-report", amount: 999, source: null, grantedAt: PREV_WEEK, uid: "u5" },
    { orderId: "g", sku: "student-full-report", amount: 999, source: null, grantedAt: OLD, uid: "u6" }
  ],
  couponRedemptions: [
    { code: "FIRST50", discount: 500, redeemedAt: IN_WEEK, email: "x@example.com" },
    { code: "FIRST50", discount: 500, redeemedAt: PREV_WEEK }
  ],
  referrers: [{ created_at: Date.parse(IN_WEEK), name: "Ravi" }],
  referralAttributions: [{ created_at: Date.parse(IN_WEEK), amount: 100 }],
  referralPayouts: [{ status: "pending", amount: 500, upi: "ravi@upi" }, { status: "paid", amount: 300 }],
  partners: [{ joined_at: Date.parse(IN_WEEK), name: "Partner Co", email: "p@example.com" }],
  partnerEarnings: [
    { created_at: Date.parse(IN_WEEK), status: "owed", amount_paid: 999, commission: 300 },
    { created_at: Date.parse(IN_WEEK), status: "void", amount_paid: 999, commission: 300 }
  ]
};

const report = buildReport(data, { now: NOW });

console.log("\nweekly digest");

await test("toMs reads epoch ms, ISO strings and Timestamps", () => {
  assert.equal(toMs(1000), 1000);
  assert.equal(toMs("1000"), 1000);
  assert.equal(toMs("1970-01-01T00:00:01Z"), 1000);
  assert.equal(toMs({ toMillis: () => 5 }), 5);
  assert.equal(toMs({ _seconds: 2 }), 2000);
  assert.equal(toMs(null), null);
  assert.equal(toMs("not a date"), null);
});

await test("the week is the last full Monday–Monday in IST", () => {
  const w = lastWeek(NOW);
  assert.equal(new Date(w.start).toISOString(), "2025-12-07T18:30:00.000Z");
  assert.equal(new Date(w.end).toISOString(), "2025-12-14T18:30:00.000Z");
  // Sunday 23:00 IST still belongs to the week before.
  const sundayNight = Date.parse("2025-12-14T17:30:00Z");
  assert.equal(new Date(lastWeek(sundayNight).end).toISOString(), "2025-12-07T18:30:00.000Z");
});

await test("revenue counts gateway sales only, not manual or demo orders", () => {
  const s = report.current.sales;
  assert.equal(s.orders, 3);
  assert.equal(s.revenue, 999 + 49 + 999);
  assert.equal(s.customers, 2);
  assert.equal(s.manualOrders, 1);
  assert.equal(s.manualRevenue, 999);
  assert.equal(s.demoOrders, 1);
  assert.equal(report.previous.sales.revenue, 999);
});

await test("coupons, referrals and partners are counted for the week", () => {
  assert.equal(report.current.coupons.uses, 1);
  assert.equal(report.current.coupons.discount, 500);
  assert.equal(report.current.referrals.newReferrers, 1);
  assert.equal(report.current.referrals.earned, 100);
  assert.equal(report.current.partners.newPartners, 1);
  assert.equal(report.current.partners.reports, 1, "void earnings are left out");
  assert.equal(report.todo.referralPayouts, 1);
  assert.equal(report.todo.referralPayoutAmount, 500);
  assert.equal(report.todo.partnerOwed, 300);
});

await test("an empty database still makes a digest", () => {
  const text = renderText(buildReport({}, { now: NOW }));
  assert.match(text, /Revenue: ₹0/);
  assert.match(text, /No coupons used/);
});

await test("the text shows the numbers and the comparison", () => {
  const text = renderText(report, "Sales doubled.");
  assert.match(text, /Sales doubled\./);
  assert.match(text, /Revenue: ₹2,047 \(up 105% on last week\)/);
  assert.match(text, /Referral payout requests: 1, ₹500/);
  assert.equal(change(0, 0), "same as last week");
  assert.equal(change(5, 0), "new this week");
  assert.equal(inr(150000), "₹1,50,000");
});

await test("nothing that names a person is sent to Claude", () => {
  const payload = JSON.stringify(summaryForClaude(report));
  for(const secret of ["Asha", "x@example.com", "9876543210", "Ravi", "ravi@upi", "Partner Co", "p@example.com", "u1"]){
    assert.ok(!payload.includes(secret), "payload contains " + secret);
  }
  assert.ok(payload.includes("2047"));
});

await test("Claude's summary is used, and a failure or refusal never stops the digest", async () => {
  let sent = null;
  const ok = { beta: { messages: { create: async req => { sent = req; return { stop_reason: "end_turn", content: [{ type: "text", text: " Good week. " }] }; } } } };
  assert.equal(await claudeCommentary(report, { client: ok }), "Good week.");
  assert.equal(sent.model, "claude-opus-5-5");
  assert.ok(!sent.messages[0].content.includes("x@example.com"));

  const refused = { beta: { messages: { create: async () => ({ stop_reason: "refusal", content: [] }) } } };
  assert.equal(await claudeCommentary(report, { client: refused }), null);

  const broken = { beta: { messages: { create: async () => { throw new Error("down"); } } } };
  assert.equal(await claudeCommentary(report, { client: broken }), null);
});

console.log("\n" + passed + " passed, " + failed + " failed\n");
if(failed) process.exit(1);
