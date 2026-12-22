#!/usr/bin/env node
/*
  Checks the free aptitude test's answer key (free-aptitude-test.js).

  A wrong key tells a student they got a right answer wrong, so everything
  that can be recomputed is: sums and series from first principles, shapes
  by geometry, cube nets by folding them.

    npm run aptitude:test
*/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { AREAS, ORDER, PER_AREA, LEVELS, pickPaper, whatsappText, turn, flip, normal } =
  createRequire(import.meta.url)(path.join(ROOT, 'free-aptitude-test.js'));

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok - ' + name); };
const bank = a => AREAS[a].bank;
const key = c => JSON.stringify(normal(c));
const num = s => parseFloat(String(s).replace(/[^\d.]/g, ''));

test('every question has four different options and an explanation', () => {
  for (const a of ORDER) {
    assert.ok(bank(a).length >= PER_AREA, a);
    for (const q of bank(a)) {
      const o = q.cells ? q.cells.map(key) : q.o.map(String);
      assert.equal(new Set(o).size, 4, q.q);
      assert.ok(q.why, q.q);
    }
  }
});

// "3/28" or "₹1,200" or "4.5 hours" -> a number
const value = s => /^\d+\/\d+$/.test(s) ? s.split('/').reduce((a, b) => a / b) : num(s);
const find = (area, text) => {
  const hits = bank(area).filter(x => x.q.includes(text));
  assert.equal(hits.length, 1, `${text}: ${hits.length} matches`);
  return hits[0];
};

test('the WhatsApp message holds the level and scores, and a name only if given', () => {
  const scores = ORDER.map((area, i) => ({ area, right: i + 1, of: 5 }));
  const msg = whatsappText('  Asha & Ravi ', 'Class 9–10', scores, 10, 20);
  assert.match(msg, /\nName: Asha & Ravi\nLevel: Class 9–10\nScore: 10 out of 20\n/);
  for (const s of scores) assert.ok(msg.includes(`${AREAS[s.area].name}: ${s.right} out of 5`));
  assert.ok(!whatsappText('  ', 'Class 9–10', scores, 10, 20).includes('Name'));
});

test('the bank has 10 easy, 10 medium and 10 hard questions per area, none repeated', () => {
  for (const a of ORDER) {
    assert.deepEqual([1, 2, 3].map(l => bank(a).filter(q => q.lv === l).length), [10, 10, 10], a);
    const ids = bank(a).map(q => q.q + JSON.stringify(q.cells || q.rows || q.faces || ''));
    assert.equal(new Set(ids).size, ids.length, a);
  }
});

test('each level has its own mix, and three tests in a row share no question', () => {
  for (const [level, { mix }] of Object.entries(LEVELS)) for (let run = 0; run < 20; run++) {
  assert.equal(mix[1] + mix[2] + mix[3], PER_AREA, level);
  const seen = [], shown = new Set();
  for (let n = 0; n < 3; n++) {
    const paper = pickPaper(seen, mix);
    assert.equal(paper.length, ORDER.length * PER_AREA);
    for (const a of ORDER) for (const l of [1, 2, 3])
      assert.equal(paper.filter(p => p.area === a && p.q.lv === l).length, mix[l]);
    for (const p of paper) { assert.ok(!shown.has(p.q), 'repeat: ' + p.q.q); shown.add(p.q); }
  }
  }
  for (let n = 0, seen = []; n < 40; n++) assert.equal(pickPaper(seen, LEVELS[n % 2 ? 'junior' : 'senior'].mix).length, 20);
});

test('numerical answers are right', () => {
  const want = [
    ['12 workers', 12 * 15 / 20], ['trader', (600 - 480) / 480 * 100], ['72, 65 and 80', 4 * 75 - 72 - 65 - 80],
    ['15% of 240', .15 * 240], ['180 km', 180 / 3 * 5], ['Three-quarters', .75 * 64], ['6 notebooks', 150 / 6 * 10],
    ['recipe', 2 / 5 * 20], ['12, 18 and 30', (12 + 18 + 30) / 3], ['jacket', (2000 - 1700) / 2000 * 100],
    ['shirt marked', 800 * .75 * 1.05], ['150 m long', 150 / 9 * 3.6], ['average of five', 5 * 18 - 4 * 16],
    ['compounded', 10000 * 1.1 ** 2 - 10000], ['simple interest', 5000 * .08 * 3], ['12 m long', Math.hypot(12, 5)],
    ['₹500 item', 500 * 1.2 * .8], ['One tap', 1 / (1 / 6 + 1 / 3)], ['Two trains', 240 / ((48 + 60) / 3.6)],
    ['red and 5 blue', 3 / 8 * 2 / 7], ['Bala in 18 days', 1 - 6 * (1 / 12 + 1 / 18)], ['40% above cost', (1.4 * .85 - 1) * 100],
    ['play neither', 25 + 20 - (40 - 5)], ['earns 20% less', (1 / .8 - 1) * 100], ['5 people stand', 2 * 24],
    ['downstream', (24 / 2 - 24 / 3) / 2], ['power 2026', Number(7n ** 2026n % 10n)],
    ['mother is 4 times', [...Array(99).keys()].find(d => d && 4 * d + 20 === 2 * (d + 20))],
    ['milk and water', [...Array(99).keys()].find(x => Math.abs((4 + x) / (40 + x) - .2) < 1e-9)],
  ];
  for (const [text, v] of want) {
    const q = find('numerical', text);
    assert.ok(Math.abs(value(q.o[0]) - v) < 1e-6, `${text}: ${q.o[0]} vs ${v}`);
    for (const o of q.o.slice(1)) assert.ok(Math.abs(value(o) - v) > 1e-6, `${text}: ${o} is right too`);
  }
  assert.equal(find('numerical', '3 : 2').o[0], `${45 * 3 / 5} : ${45 * 2 / 5 + 5}`);
  assert.equal(want.length + 1, bank('numerical').length, 'a numerical question is not checked');
});

test('series, codes and dates are right', () => {
  const next = {
    '3, 6, 11': s => s.at(-1) + 11, '2, 6, 12': s => s.at(-1) + 12, '81, 27': s => s.at(-1) / 3,
    '5, 11, 23': s => s.at(-1) * 2 + 1, '4, 6, 12, 14': s => s.at(-1) * 2,
  };
  for (const [text, f] of Object.entries(next)) {
    const q = find('logical', text);
    assert.equal(num(q.o[0]), f(q.q.match(/\d+/g).map(Number)));
  }
  const s = [4, 9, 16, 20, 25];
  assert.equal(num(find('logical', 'does not belong').o[0]), s.find(n => !Number.isInteger(Math.sqrt(n))));
  assert.equal(find('logical', 'as DBU').o[0], [...'DOG'].map(c => String.fromCharCode(c.charCodeAt(0) + 1)).join(''));
  assert.equal(find('logical', 'as 214').o[0], [...'FACE'].map(c => c.charCodeAt(0) - 64).join(''));
  assert.equal(find('logical', 'A, C, E, G').o[0], 'I');
  assert.equal(num(find('logical', '7th from the front').o[0]), 7 + 14 - 1);
  assert.equal(find('logical', 'as SKYIW').o[0], [...'LAKE'].map((c, i) => String.fromCharCode(c.charCodeAt(0) + i + 1)).join(''));
  assert.equal([...'RIVER'].map((c, i) => String.fromCharCode(c.charCodeAt(0) + i + 1)).join(''), 'SKYIW');
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  assert.equal(find('logical', '1 March').o[0], days[(1 + 31) % 7]);
  assert.equal(find('logical', '100 days').o[0], days[(6 + 100) % 7]);
  assert.equal(find('logical', 'yesterday was Tuesday').o[0], days[2 + 3]);
});

test('the row and truth-teller puzzles have exactly one solution', () => {
  const orders = a => a.length < 2 ? [a] : a.flatMap((x, i) => orders(a.filter((_, j) => j !== i)).map(r => [x, ...r]));
  const rows = orders([...'PQRST']).filter(r => r[0] === 'P' && r[2] === 'R' &&
    Math.abs(r.indexOf('S') - r.indexOf('P')) === 1 && ![0, 4].includes(r.indexOf('T')));
  assert.deepEqual([...new Set(rows.map(r => r[4]))], [find('logical', 'sit in a row').o[0]]);
  const near = (r, a, b, d) => [d, 6 - d].includes(Math.abs(r.indexOf(a) - r.indexOf(b)));
  const table = orders([...'ABCDEF']).filter(r => near(r, 'A', 'D', 3) && near(r, 'A', 'B', 1) && near(r, 'B', 'C', 1) && near(r, 'E', 'D', 1));
  assert.deepEqual([...new Set(table.map(r => r[(r.indexOf('B') + 3) % 6]))], [find('logical', 'round table').o[0]]);
  const truth = [];
  for (let n = 0; n < 8; n++) {
    const [a, b, c] = [n & 1, n & 2, n & 4].map(Boolean);
    if (a === !b && b === !c && c === (!a && !b)) truth.push([a && 'Anu', b && 'Biju', c && 'Chitra'].filter(Boolean).join());
  }
  assert.deepEqual(truth, ['Biju']);
  assert.equal(find('logical', 'always lies').o[0], 'Only Biju');
});

test('only the first rotation option is a turn of the shape', () => {
  for (const q of bank('spatial').filter(q => q.kind === 'rotation')) {
    const turns = [0, 1, 2, 3].map(t => key(turn(q.shape, t)));
    assert.deepEqual(q.cells.map(c => turns.includes(key(c))), [true, false, false, false]);
  }
});

test('only the first mirror option is the left-right reflection', () => {
  for (const q of bank('spatial').filter(q => q.kind === 'mirror'))
    assert.deepEqual(q.cells.map(c => key(c) === key(flip(q.shape))), [true, false, false, false]);
});

test('only the first water option is the top-bottom reflection', () => {
  for (const q of bank('spatial').filter(q => q.kind === 'water'))
    assert.deepEqual(q.cells.map(c => key(c) === key(q.shape.map(([x, y]) => [x, -y]))), [true, false, false, false]);
});

test('the painted cube answer is right', () => {
  let two = 0;
  for (let i = 0; i < 27; i++) if ([i % 3, Math.floor(i / 3) % 3, Math.floor(i / 9)].filter(v => v !== 1).length === 2) two++;
  assert.equal(num(find('spatial', '27 small cubes').o[0]), two);
});

test('cube stacks add up and hide nothing', () => {
  for (const q of bank('spatial').filter(q => q.kind === 'cubes')) {
    assert.equal(q.o[0], q.rows.flat().reduce((a, b) => a + b, 0));
    // The column diagonally in front must be short enough to leave each top visible.
    q.rows.forEach((r, i) => r.forEach((h, j) => {
      for (let d = 1; q.rows[i + d]?.[j + d] !== undefined; d++) assert.ok(q.rows[i + d][j + d] < h + d, 'hidden column');
    }));
  }
});

test('nets fold so the answer really is opposite', () => {
  for (const q of bank('spatial').filter(q => q.kind === 'net')) {
    const at = new Map(q.faces.map(([x, y, l]) => [x + ',' + y, l]));
    const neg = v => v.map(n => -n || 0), normals = {};
    // Walk the net; stepping over an edge rolls the cube's frame a quarter turn.
    const walk = (x, y, n, r, d) => { // face normal, right, down
      const l = at.get(x + ',' + y);
      if (!l || normals[l]) return;
      normals[l] = n.map(v => v || 0);
      walk(x + 1, y, r, neg(n), d); walk(x - 1, y, neg(r), n, d);
      walk(x, y + 1, d, r, neg(n)); walk(x, y - 1, neg(d), r, n);
    };
    walk(q.faces[0][0], q.faces[0][1], [0, 0, 1], [1, 0, 0], [0, 1, 0]);
    assert.equal(new Set(Object.values(normals).map(String)).size, 6, 'not a cube net');
    const opposite = Object.keys(normals).find(l => String(normals[l]) === String(neg(normals[q.ask])));
    assert.equal(q.o[0], opposite);
  }
});

test('every suggested career guide exists', () => {
  for (const a of ORDER) for (const [, href] of AREAS[a].careers) assert.ok(fs.existsSync(path.join(ROOT, href)), href);
});

console.log(`\n${passed} aptitude test checks passed.`);
