#!/usr/bin/env node
/**
 * Site search tests, against the real index. Run: node tools/site-search.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { prepare, rank, isCrisis } = createRequire(import.meta.url)('../site-search.js');
const rows = JSON.parse(fs.readFileSync(path.join(ROOT, 'site-search-index.json'), 'utf8'));
const entries = prepare(rows);
const top = (q, n = 5) => rank(entries, q).slice(0, n).map(e => e.url);
if (process.argv[2]) { console.log(top(process.argv.slice(2).join(' '), 8).join('\n')); process.exit(); }

let passed = 0;
function test(name, fn){ fn(); passed++; console.log(`ok - ${name}`); }

for (const [q, want] of [
  ['doctor', 'career-as-doctor-mbbs.html'],
  ['how to become a pilot', 'career-as-commercial-pilot.html'],
  ['ca vs cs', 'ca-vs-cs.html'],
  ['nda', 'nda-exam-guide.html'],
  ['ias', 'career-as-civil-services-ias.html'],
  ['anxiety', 'understanding-anxiety.html'],
  ['anxiety test', 'free-anxiety-test.html'],
  ['cant sleep', 'understanding-insomnia.html'],
  ['fees', 'services-pricing.html'],
  ['book a session', 'book-session.html'],
  ['contact', 'index.html#contact'],
  ['scholarships', 'scholarship-finder.html'],
  ['therapy in pune', 'online-therapy-pune.html'],
  ['b.tech vs bca', 'bca-vs-btech.html'],
  ['stream', 'stream-selector.html'],
  ['ca', 'career-as-chartered-accountant.html'],
]) test(`"${q}" finds ${want}`, () => assert.ok(top(q).includes(want), top(q).join(', ')));

test('typos still find the page', () => {
  assert.ok(top('psycologist').includes('career-as-psychologist.html'), top('psycologist').join());
  assert.ok(top('enginer').some(u => /engineer/.test(u)), top('enginer').join());
});
test('"ca" is not treated as the start of "career"', () =>
  assert.ok(top('ca', 8).every(u => /(^|-)ca-|chartered/.test(u)), top('ca', 8).join()));
test('city pages stay out of the way until a city is named', () =>
  assert.ok(!top('therapy', 8).some(u => /-(pune|delhi|mumbai)\.html/.test(u))));
test('nonsense and empty queries return nothing', () => {
  assert.equal(rank(entries, 'zzqxxqzz').length, 0);
  assert.equal(rank(entries, ' ?! ').length, 0);
});
test('a crisis query is recognised, ordinary ones are not', () => {
  for (const q of ['suicide', 'i want to die', 'self harm', 'khudkushi', 'आत्महत्या', 'खुदकुशी', 'ख़ुदकुशी']) assert.ok(isCrisis(q), q);
  for (const q of ['diet', 'self study', 'exam stress', 'dietician']) assert.ok(!isCrisis(q), q);
});
test('the obvious page comes first', () => {
  for (const [q, u] of [['doctor', 'career-as-doctor-mbbs.html'], ['neet', 'neet-ug-exam-guide.html'],
    ['ca', 'career-as-chartered-accountant.html'], ['ca vs cs', 'ca-vs-cs.html']]) assert.equal(top(q)[0], u, `${q}: ${top(q)}`);
});
test('a crisis query only lists supportive pages', () => {
  const r = top('i want to die', 20);
  assert.equal(r.length, 3, r.join());
  assert.ok(!r.some(u => /diet/.test(u)));
});
test('every indexed page exists', () => {
  for (const [u] of rows) assert.ok(fs.existsSync(path.join(ROOT, u.split('#')[0])), u);
  const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const [u] of rows) if (u.includes('#')) assert.ok(home.includes(`id="${u.split('#')[1]}"`), u);
});
test('queries never leave the browser', () => {
  const js = fs.readFileSync(path.join(ROOT, 'site-search.js'), 'utf8');
  assert.ok(!/gtag|dataLayer|fbq|localStorage|sessionStorage|sendBeacon|XMLHttpRequest/.test(js));
  assert.equal((js.match(/\bfetch\(/g) || []).length, 1);
});
console.log(`\n${passed} passed`);
