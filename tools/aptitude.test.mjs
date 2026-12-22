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
const { AREAS, ORDER, PER_AREA, turn, flip, normal } =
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

test('numerical answers are right', () => {
  const want = [
    ['shirt marked', 800 * 0.75 * 1.05], ['12 workers', 12 * 15 / 20], ['150 m long', 150 / 9 * 3.6],
    ['average of five', 5 * 18 - 4 * 16], ['trader', (600 - 480) / 480 * 100],
    ['compounded', 10000 * 1.1 ** 2 - 10000], ['72, 65 and 80', 4 * 75 - 72 - 65 - 80],
  ];
  for (const [text, value] of want) {
    const q = bank('numerical').find(x => x.q.includes(text));
    assert.ok(Math.abs(num(q.o[0]) - value) < 1e-6, `${text}: ${q.o[0]} vs ${value}`);
  }
  const ratio = bank('numerical').find(x => x.q.includes('3 : 2'));
  assert.equal(ratio.o[0], `${45 * 3 / 5} : ${45 * 2 / 5 + 5}`);
});

test('number series continue by their second difference', () => {
  const series = bank('logical').filter(q => q.q.startsWith('What comes next'));
  assert.equal(series.length, 2);
  for (const q of series) {
    const s = q.q.match(/\d+/g).map(Number), n = s.length;
    assert.equal(num(q.o[0]), s[n - 1] + (s[n - 1] - s[n - 2]) + (s[2] - 2 * s[1] + s[0]));
  }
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
