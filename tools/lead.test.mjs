/*
  Tests for /api/lead — run with:  npm run lead:test

  Every guide page now asks for an email in exchange for a free worksheet,
  so where that email ends up matters. The rules:
  - LEAD_WEBHOOK_URL set: the lead goes there, in the original flat shape.
  - only OWNER_WEBHOOK_URL set: the lead goes to the owner's enquiries
    Sheet as a row of type "lead" (it used to be only logged and lost).
  - neither set: the visitor still gets success; nothing is fetched.
  - a bad email is refused.

  Firestore (rate limiting) is the in-memory stub; fetch is stubbed.
*/

import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { install } from "./firestore-stub.mjs";

install();
const require = createRequire(import.meta.url);
const handler = require("../api/lead.js");

let calls = [];
globalThis.fetch = async (url, opts) => {
  calls.push({ url, body: JSON.parse(opts.body) });
  return { ok: true, status: 200 };
};

function run(body, ip) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 0, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      end(s) { resolve({ status: this.statusCode, body: JSON.parse(s || "{}") }); }
    };
    handler({ method: "POST", headers: { origin: "https://lumelive.co.in", "x-forwarded-for": ip, referer: "https://lumelive.co.in/ca-vs-cfa.html" }, body }, res);
  });
}

let passed = 0, n = 0;
async function test(name, fn) {
  calls = [];
  delete process.env.LEAD_WEBHOOK_URL;
  delete process.env.OWNER_WEBHOOK_URL;
  await fn("10.0.0." + (++n));
  passed++;
  console.log(`ok - ${name}`);
}

const silence = console.log;

await test("a dedicated lead webhook gets the lead in its original shape", async (ip) => {
  process.env.LEAD_WEBHOOK_URL = "https://lead.example/hook";
  process.env.OWNER_WEBHOOK_URL = "https://owner.example/hook";
  const r = await run({ email: "Student@Example.com", source: "guide:compare:ca-vs-cfa" }, ip);
  assert.equal(r.status, 200);
  assert.equal(r.body.stored, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://lead.example/hook");
  assert.equal(calls[0].body.email, "student@example.com");
  assert.equal(calls[0].body.source, "guide:compare:ca-vs-cfa");
});

await test("with only the owner webhook, the lead becomes a 'lead' row in the Sheet", async (ip) => {
  process.env.OWNER_WEBHOOK_URL = "https://owner.example/hook";
  const r = await run({ email: "reader@example.com", source: "guide:career:career-as-oncologist" }, ip);
  assert.equal(r.status, 200);
  assert.equal(r.body.stored, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://owner.example/hook");
  assert.equal(calls[0].body.type, "lead");
  assert.equal(calls[0].body.email, "reader@example.com");
  assert.equal(calls[0].body.details.source, "guide:career:career-as-oncologist");
});

await test("with no webhook at all the visitor still gets success and nothing is sent", async (ip) => {
  console.log = () => {};
  const r = await run({ email: "reader@example.com", source: "guide:exam:jee-main-exam-guide" }, ip);
  console.log = silence;
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.stored, false);
  assert.equal(calls.length, 0);
});

await test("an invalid email is refused", async (ip) => {
  process.env.OWNER_WEBHOOK_URL = "https://owner.example/hook";
  const r = await run({ email: "not-an-email", source: "guide:study:x" }, ip);
  assert.equal(r.status, 400);
  assert.equal(calls.length, 0);
});

console.log(`${passed} passed, 0 failed`);
