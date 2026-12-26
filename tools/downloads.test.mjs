/*
  Tests for the paid-PDF download route — run with:  npm run downloads:test

  /api/cashfree/workbook serves every downloadable product (the Clarity
  Workbook and the Career Discovery Worksheets). The rules that matter:
  an unpaid order gets nothing, a paid order gets exactly the file for the
  product it paid for (never another product's file), and an order for a
  non-download product (a session, say) gets nothing.

  Firestore and Storage are the in-memory stub; Cashfree is a stubbed fetch.
*/

import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { install } from "./firestore-stub.mjs";

install();
const require = createRequire(import.meta.url);

// Fake private bucket: object path -> bytes.
const bucketFiles = new Map();
const admin = require("firebase-admin");
const origInit = admin.initializeApp;
admin.initializeApp = function(){
  const app = origInit.apply(this, arguments);
  app.storage = () => ({
    bucket: () => ({
      file: (p) => ({
        exists: async () => [bucketFiles.has(p)],
        download: async () => [bucketFiles.get(p)]
      })
    })
  });
  return app;
};

// Fake Cashfree order lookup.
process.env.CASHFREE_CLIENT_ID = "test";
process.env.CASHFREE_CLIENT_SECRET = "test";
const orders = new Map();
globalThis.fetch = async (url) => {
  const id = decodeURIComponent(String(url).split("/orders/")[1] || "");
  const data = orders.get(id);
  return { ok: Boolean(data), status: data ? 200 : 404, json: async () => data || {} };
};

const handler = require("../api/_lib/routes/cashfree/workbook.js");
const { DOWNLOADS } = handler;

function call(orderId){
  return new Promise((resolve) => {
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader: (k, v) => { headers[k.toLowerCase()] = v; },
      end: (body) => resolve({ status: res.statusCode, headers, body })
    };
    const req = { method: "GET", url: "/api/cashfree/workbook?order_id=" + encodeURIComponent(orderId), headers: {}, socket: { remoteAddress: "1.2.3.4" } };
    handler(req, res);
  });
}

function order(id, sku, status){
  orders.set(id, { order_id: id, order_status: status || "PAID", order_amount: 149, order_tags: { sku } });
}

const pdf = (tag) => Buffer.from("%PDF-1.7 " + tag);
bucketFiles.set(DOWNLOADS["stream-career-workbook"].defaultPath, pdf("workbook"));
bucketFiles.set(DOWNLOADS["career-discovery-worksheets"].defaultPath, pdf("worksheets"));

bucketFiles.set(DOWNLOADS["class-12-psychology-notes"].defaultPath, pdf("psychology-notes"));
bucketFiles.set(DOWNLOADS["class-11-psychology-notes"].defaultPath, pdf("psych-eleven"));
bucketFiles.set(DOWNLOADS["class-12-physics-notes"].defaultPath, pdf("physics-twelve"));
bucketFiles.set(DOWNLOADS["class-11-physics-notes"].defaultPath, pdf("physics-eleven"));
bucketFiles.set(DOWNLOADS["class-12-chemistry-notes"].defaultPath, pdf("chemistry-twelve"));
bucketFiles.set(DOWNLOADS["class-11-chemistry-notes"].defaultPath, pdf("chemistry-eleven"));
bucketFiles.set(DOWNLOADS["class-12-biology-notes"].defaultPath, pdf("biology-twelve"));
bucketFiles.set(DOWNLOADS["class-11-biology-notes"].defaultPath, pdf("biology-eleven"));
bucketFiles.set(DOWNLOADS["class-10-science-notes"].defaultPath, pdf("science-ten"));
bucketFiles.set(DOWNLOADS["class-10-maths-notes"].defaultPath, pdf("maths-ten"));
bucketFiles.set(DOWNLOADS["class-10-social-science-notes"].defaultPath, pdf("social-science-ten"));
bucketFiles.set(DOWNLOADS["class-10-english-notes"].defaultPath, pdf("english-ten"));
bucketFiles.set(DOWNLOADS["class-10-hindi-notes"].defaultPath, pdf("hindi-ten"));

let passed = 0, failed = 0;
async function test(name, fn){
  try{ await fn(); passed++; console.log("  ✓ " + name); }
  catch(err){ failed++; console.log("  ✗ " + name + "\n      " + (err && err.message || err)); }
}

console.log("\npaid PDF downloads");

await test("a paid worksheets order gets the worksheets PDF, under its own filename", async () => {
  order("ws_paid_1", "career-discovery-worksheets");
  const r = await call("ws_paid_1");
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-type"], "application/pdf");
  assert.match(r.headers["content-disposition"], /Lume-Live-Career-Discovery-Worksheets\.pdf/);
  assert.match(String(r.body), /worksheets/);
});

await test("a paid workbook order still gets the workbook, not the worksheets", async () => {
  order("wb_paid_1", "stream-career-workbook");
  const r = await call("wb_paid_1");
  assert.equal(r.status, 200);
  assert.match(String(r.body), /workbook/);
  assert.match(r.headers["content-disposition"], /Stream-Career-Clarity-Workbook\.pdf/);
});

await test("a paid psychology notes order gets the notes, under its own filename", async () => {
  order("pn_paid_1", "class-12-psychology-notes");
  const r = await call("pn_paid_1");
  assert.equal(r.status, 200);
  assert.match(String(r.body), /psychology-notes/);
  assert.match(r.headers["content-disposition"], /Class-12-Psychology-Notes\.pdf/);
});

await test("a paid Class 11 notes order gets the Class 11 notes", async () => {
  order("pn11_paid_1", "class-11-psychology-notes");
  const r = await call("pn11_paid_1");
  assert.equal(r.status, 200);
  assert.match(String(r.body), /psych-eleven/);
  assert.match(r.headers["content-disposition"], /Class-11-Psychology-Notes\.pdf/);
});

await test("a paid physics notes order gets the physics notes", async () => {
  order("phy12_paid_1", "class-12-physics-notes");
  const r = await call("phy12_paid_1");
  assert.equal(r.status, 200);
  assert.match(String(r.body), /physics-twelve/);
  assert.match(r.headers["content-disposition"], /Class-12-Physics-Notes\.pdf/);
});

await test("a paid Class 11 physics notes order gets the Class 11 physics notes", async () => {
  order("phy11_paid_1", "class-11-physics-notes");
  const r = await call("phy11_paid_1");
  assert.equal(r.status, 200);
  assert.match(String(r.body), /physics-eleven/);
  assert.match(r.headers["content-disposition"], /Class-11-Physics-Notes\.pdf/);
});

await test("a paid Class 12 chemistry notes order gets the Class 12 chemistry notes", async () => {
  order("chem12_paid_1", "class-12-chemistry-notes");
  const r = await call("chem12_paid_1");
  assert.equal(r.status, 200);
  assert.match(String(r.body), /chemistry-twelve/);
  assert.match(r.headers["content-disposition"], /Class-12-Chemistry-Notes\.pdf/);
});

await test("a paid Class 11 chemistry notes order gets the Class 11 chemistry notes", async () => {
  order("chem11_paid_1", "class-11-chemistry-notes");
  const r = await call("chem11_paid_1");
  assert.equal(r.status, 200);
  assert.match(String(r.body), /chemistry-eleven/);
  assert.match(r.headers["content-disposition"], /Class-11-Chemistry-Notes\.pdf/);
});

await test("a paid Class 12 biology notes order gets the Class 12 biology notes", async () => {
  order("bio_paid_1", "class-12-biology-notes");
  const r = await call("bio_paid_1");
  assert.equal(r.status, 200);
  assert.match(String(r.body), /biology-twelve/);
  assert.match(r.headers["content-disposition"], /Class-12-Biology-Notes\.pdf/);
});

await test("a paid Class 11 biology notes order gets the Class 11 biology notes", async () => {
  order("bio11_paid_1", "class-11-biology-notes");
  const r = await call("bio11_paid_1");
  assert.equal(r.status, 200);
  assert.match(String(r.body), /biology-eleven/);
  assert.match(r.headers["content-disposition"], /Class-11-Biology-Notes\.pdf/);
});

for(const [subject, file] of [["science", "Science"], ["maths", "Maths"], ["social-science", "Social-Science"], ["english", "English"], ["hindi", "Hindi"]]){
  await test("a paid Class 10 " + subject + " notes order gets the Class 10 " + subject + " notes", async () => {
    order("ten_" + subject, "class-10-" + subject + "-notes");
    const r = await call("ten_" + subject);
    assert.equal(r.status, 200);
    assert.ok(String(r.body).endsWith(" " + subject + "-ten"));
    assert.ok(r.headers["content-disposition"].includes("Lume-Live-Class-10-" + file + "-Notes.pdf"));
  });
}

await test("an unpaid psychology notes order is refused", async () => {
  order("pn_unpaid_1", "class-12-psychology-notes", "ACTIVE");
  const r = await call("pn_unpaid_1");
  assert.equal(r.status, 402);
});

await test("no paid PDF is committed to this public repo", async () => {
  const { execFileSync } = await import("node:child_process");
  const names = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*.pdf"], { encoding: "utf8" }).split("\n").map((f) => f.split("/").pop());
  for(const dl of Object.values(DOWNLOADS)){
    assert.ok(!names.includes(dl.filename), dl.filename + " must live only in the private bucket");
    assert.ok(!names.includes(dl.defaultPath.split("/").pop()), dl.defaultPath + " must live only in the private bucket");
  }
});

await test("an unpaid worksheets order is refused", async () => {
  order("ws_unpaid_1", "career-discovery-worksheets", "ACTIVE");
  const r = await call("ws_unpaid_1");
  assert.equal(r.status, 402);
});

await test("a paid order for a non-download product gets no file", async () => {
  order("sess_paid_1", "career-session");
  const r = await call("sess_paid_1");
  assert.equal(r.status, 403);
  assert.notEqual(r.headers["content-type"], "application/pdf");
});

await test("a prototype-name sku is not treated as a product", async () => {
  order("proto_1", "__proto__");
  const r = await call("proto_1");
  assert.equal(r.status, 403);
});

await test("paid but file missing from the bucket falls back to WhatsApp", async () => {
  bucketFiles.delete(DOWNLOADS["career-discovery-worksheets"].defaultPath);
  order("ws_paid_2", "career-discovery-worksheets");
  const r = await call("ws_paid_2");
  assert.equal(r.status, 503);
  assert.equal(JSON.parse(r.body).fallback, "whatsapp");
});

console.log(`\n${passed} passed, ${failed} failed`);
if(failed) process.exit(1);
