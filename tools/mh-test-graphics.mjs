// Graphics for the free self-test pages that use mh-page.css.
//
// addTestGraphics(html) is idempotent. It:
//   • turns a plain "What your score means" bullet list into colour-coded
//     band rows (the layout the generated screeners already use),
//   • draws a proportional score scale above those rows,
//   • turns the "What actually helps" list into numbered step cards,
//   • turns the exam-stress warning signs into flag cards,
//   • turns the "Explore next" link list into icon tiles.
//
// build-mh-pages.mjs applies it to the generated screeners and to the
// hand-authored tests (HAND_TESTS), so `--check` covers all of them.

import { tileLinks } from './mh-guide-graphics.mjs';

export const HAND_TESTS = [
  'adhd-test.html',
  'alcohol-use-test.html',
  'bipolar-test.html',
  'deaddiction-self-test.html',
  'exam-stress-test.html',
  'free-anxiety-test.html',
  'insomnia-test.html',
  'nicotine-dependence-test.html',
  'ocd-test.html',
  'panic-attack-test.html',
  'perceived-stress-test.html',
  'ptsd-test.html',
  'screen-addiction-test.html',
  'social-anxiety-test.html',
];

// Low → high concern. Two-band (threshold) screens use the ends of a softer
// range so "above the threshold" reads as "worth checking", not alarm.
const TONES = {
  2: ['t1', 't4'],
  3: ['t1', 't3', 't5'],
  4: ['t1', 't2', 't3', 't5'],
  5: ['t1', 't2', 't3', 't4', 't5'],
};

// Concern rank of each colour class (b* are the generated screeners' own).
const RANK = { t1: 1, t2: 2, t3: 3, t4: 4, t5: 5, b1: 1, b2: 2, b3: 3, b4: 5 };

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13 };

function bandRange(label, max) {
  const nums = (label.match(/\d+/g) || []).map(Number);
  const lo = nums[0];
  const hi = nums.length > 1 ? nums[1] : /or more/.test(label) ? max : lo;
  return [lo, hi];
}

function scoreMax(intro, rows) {
  const m = intro.match(/out of (\d+|[a-z]+)|for (\d+) in total|(\d+) in total/);
  if (m) {
    const v = m[1] || m[2] || m[3];
    if (/^\d+$/.test(v)) return +v;
    if (WORDS[v]) return WORDS[v];
  }
  return Math.max(...rows.map(r => (r.label.match(/\d+/g) || [0]).map(Number).pop()));
}

function scale(rows, max) {
  const segs = rows
    .map(r => ({ ...r, range: bandRange(r.label, max) }))
    .sort((a, b) => a.range[0] - b.range[0]);
  const bar = segs.map(s => {
    const w = s.range[1] - s.range[0] + 1;
    return `        <span class="${s.tone}" style="flex:${w}"><em>${s.range[0] === s.range[1] ? s.range[0] : `${s.range[0]}&ndash;${s.range[1]}`}</em><small>${s.name}</small></span>`;
  }).join('\n');
  return `<figure class="score-scale" aria-hidden="true">
      <div class="ss-bar">
${bar}
      </div>
      <div class="ss-ends"><span>0</span><span>${RANK[segs[0].tone] > RANK[segs[segs.length - 1].tone] ? 'higher concern &rarr; lower concern' : 'lower concern &rarr; higher concern'}</span><span>${max}</span></div>
    </figure>
    `;
}

export function addTestGraphics(html) {
  let out = html;
  const start = out.indexOf('<h2>What your score means</h2>');

  if (start !== -1) {
    const end = out.indexOf('<div class="note"', start);
    let sec = out.slice(start, end);

    // 1. Plain list → band rows.
    sec = sec.replace(/<ul>\s*([\s\S]*?)<\/ul>/, (_, items) => {
      const lis = [...items.matchAll(/<li><strong>([\s\S]*?)\s*(?:—|&mdash;)\s*([\s\S]*?)\.<\/strong>\s*([\s\S]*?)<\/li>/g)];
      const tones = TONES[lis.length];
      const rows = lis.map(([, range, name, text], i) =>
        `      <div class="bandrow ${tones[i]}"><i></i><div><b>${range} &middot; ${name}</b><span>${text}</span></div></div>`);
      return `<div class="bands">\n${rows.join('\n')}\n    </div>\n    `;
    });

    // 2. Scale above the rows (rebuilt each time).
    sec = sec.replace(/<figure class="score-scale"[\s\S]*?<\/figure>\n    /, '');
    const rows = [...sec.matchAll(/<div class="bandrow (\w+)"><i><\/i><div><b>([\s\S]*?) &middot; ([\s\S]*?)<\/b>/g)]
      .map(([, tone, label, name]) => ({ tone, label, name }));
    if (rows.length) {
      const intro = (sec.match(/<p>([\s\S]*?)<\/p>/) || ['', ''])[1];
      sec = sec.replace('<div class="bands">', scale(rows, scoreMax(intro, rows)) + '<div class="bands">');
    }
    out = out.slice(0, start) + sec + out.slice(end);
  }

  // 3. Helps list → numbered step cards.
  out = out.replace(
    /(<h2[^>]*>(?:What actually helps|How to build it)[^<]*<\/h2>\s*(?:<p>[\s\S]*?<\/p>\s*)?)<ul>/,
    '$1<ul class="steps">');

  // 4. Exam stress: "the kind worth acting on" signs → flag cards.
  out = out.replace(
    /(<h2>Normal exam stress, and the kind worth acting on<\/h2>[\s\S]*?)<ul>/,
    '$1<ul class="flags">');

  // 5. Explore next → tiles.
  out = out.replace(
    /<div class="related(?: explore)?">(\s*<h2>Explore next<\/h2>[\s\S]*?)<\/div>/,
    (_, inner) => `<div class="related explore">${tileLinks(inner)}</div>`);

  return out;
}
