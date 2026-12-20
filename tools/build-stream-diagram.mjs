#!/usr/bin/env node
/**
 * build-stream-diagram.mjs — draw the "five scores → seven combinations" flow
 * diagram on stream-selector.html and stream-selector-hi.html.
 *
 *   node tools/build-stream-diagram.mjs          # write both pages
 *   node tools/build-stream-diagram.mjs --check  # exit 1 if a page is stale
 *
 * Band widths come from the combination weights (`w:{...}`) in
 * stream-selector.js, so the picture stays true if the scoring changes.
 * The SVG sits between <!-- stream-flow:start --> and <!-- stream-flow:end -->.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const js = fs.readFileSync(path.join(ROOT, 'stream-selector.js'), 'utf8');

const AXES = ['m', 't', 'b', 'c', 'h'];
const AXIS = {
  m: { en: 'Maths & logic', hi: 'Maths और logic', col: '#4B4FC4' },
  t: { en: 'Tech & physical science', hi: 'Tech और भौतिक विज्ञान', col: '#2E86C1' },
  b: { en: 'Life science & health', hi: 'जीव विज्ञान और स्वास्थ्य', col: '#2E9C6A' },
  c: { en: 'Business & money', hi: 'Business और पैसा', col: '#D9962B' },
  h: { en: 'People, words & ideas', hi: 'लोग, शब्द और विचार', col: '#D65F8A' },
};
const COMBOS = [
  ['pcm', 'PCM', 'sci'], ['pcb', 'PCB', 'sci'], ['pcmb', 'PCM + Biology', 'sci'],
  ['com_m', 'Commerce + Maths', 'com'], ['com', 'Commerce', 'com'],
  ['hum', 'Humanities', 'hum'], ['hum_m', 'Humanities + Maths/Eco', 'hum'],
];
const FAMILY = { sci: '#20205A', com: '#8A5A00', hum: '#8E2F55' };

const W = {};
for (const [key] of COMBOS) {
  const m = js.match(new RegExp(`\\n${key}:\\{ w:\\{([^}]*)\\}`));
  if (!m) throw new Error(`no weights for ${key} in stream-selector.js`);
  W[key] = Object.fromEntries(m[1].split(',').map(p => p.split(':')).map(([a, v]) => [a.trim(), +v]));
}

const TEXT = {
  en: { title: 'How the five scores feed the seven subject combinations',
        desc: 'Each band joins one interest score to one subject combination; a thicker band means that score counts for more of the combination’s fit.',
        cap: 'Your five interest scores, blended into seven subject combinations. Thicker bands count for more.' },
  hi: { title: 'पाँच स्कोर सात subject combinations में कैसे मिलते हैं',
        desc: 'हर पट्टी एक रुचि-स्कोर को एक subject combination से जोड़ती है; मोटी पट्टी का मतलब है कि वह स्कोर उस combination में ज़्यादा गिना जाता है।',
        cap: 'आपके पाँच रुचि-स्कोर, सात subject combinations में मिलाए गए। मोटी पट्टी ज़्यादा गिनी जाती है।' },
};

function svg(lang) {
  const U = 40, GAP_R = 8;
  const VW = 660, LX = 205, RX = 430, NW = 12;
  const tot = a => COMBOS.reduce((s, [k]) => s + (W[k][a] || 0), 0);
  const rightH = COMBOS.length * U + (COMBOS.length - 1) * GAP_R;
  const leftSum = AXES.reduce((s, a) => s + tot(a) * U, 0);
  const GAP_L = (rightH - leftSum) / (AXES.length - 1);
  const top = 16;
  // node positions
  const L = {}; let y = top;
  for (const a of AXES) { L[a] = { y, h: tot(a) * U, off: 0 }; y += tot(a) * U + GAP_L; }
  const R = {}; y = top;
  for (const [k] of COMBOS) { R[k] = { y, h: U, off: 0 }; y += U + GAP_R; }
  const VH = top + rightH + 16;
  let bands = '';
  for (const a of AXES) for (const [k] of COMBOS) {
    const w = W[k][a]; if (!w) continue;
    const h = w * U;
    const y0 = L[a].y + L[a].off; L[a].off += h;
    const y1 = R[k].y + R[k].off; R[k].off += h;
    const x0 = LX + NW, x1 = RX, mx = (x0 + x1) / 2;
    bands += `<path d="M${x0} ${y0.toFixed(1)}C${mx} ${y0.toFixed(1)} ${mx} ${y1.toFixed(1)} ${x1} ${y1.toFixed(1)}V${(y1 + h).toFixed(1)}C${mx} ${(y1 + h).toFixed(1)} ${mx} ${(y0 + h).toFixed(1)} ${x0} ${(y0 + h).toFixed(1)}Z" fill="${AXIS[a].col}" fill-opacity=".38"/>`;
  }
  let nodes = '';
  for (const a of AXES) {
    const n = L[a];
    nodes += `<rect x="${LX}" y="${n.y.toFixed(1)}" width="${NW}" height="${n.h.toFixed(1)}" rx="3" fill="${AXIS[a].col}"/>`;
    nodes += `<text x="${LX - 10}" y="${(n.y + n.h / 2 + 5).toFixed(1)}" text-anchor="end" font-size="15" font-weight="700" fill="#20205A">${AXIS[a][lang]}</text>`;
  }
  for (const [k, label, fam] of COMBOS) {
    const n = R[k];
    nodes += `<rect x="${RX}" y="${n.y}" width="${NW}" height="${U}" rx="3" fill="${FAMILY[fam]}"/>`;
    nodes += `<text x="${RX + NW + 10}" y="${n.y + U / 2 + 5}" font-size="15" font-weight="700" fill="${FAMILY[fam]}">${label}</text>`;
  }
  const t = TEXT[lang];
  return `<!-- stream-flow:start -->
    <figure class="stream-flow">
      <svg viewBox="0 0 ${VW} ${VH}" role="img" aria-labelledby="sfT sfD" xmlns="http://www.w3.org/2000/svg" font-family="Inter,Arial,sans-serif"><title id="sfT">${t.title}</title><desc id="sfD">${t.desc}</desc>${bands}${nodes}</svg>
      <figcaption>${t.cap}</figcaption>
    </figure>
    <!-- stream-flow:end -->`;
}

let stale = 0;
for (const [file, lang] of [['stream-selector.html', 'en'], ['stream-selector-hi.html', 'hi']]) {
  const p = path.join(ROOT, file);
  const html = fs.readFileSync(p, 'utf8');
  const block = svg(lang);
  let next;
  if (html.includes('<!-- stream-flow:start -->')) {
    next = html.replace(/<!-- stream-flow:start -->[\s\S]*?<!-- stream-flow:end -->/, block);
  } else {
    // first run: after the second paragraph of the "how it works" section
    const m = html.match(/<section class="seo">\s*<h2>[^<]*<\/h2>\s*<p>[\s\S]*?<\/p>\s*<p>[\s\S]*?<\/p>/);
    if (!m) throw new Error(`no insertion point in ${file}`);
    next = html.replace(m[0], m[0] + '\n    ' + block);
  }
  if (next === html) continue;
  if (CHECK) { console.log(`stale: ${file}`); stale++; continue; }
  fs.writeFileSync(p, next); console.log(`wrote ${file}`);
}
if (CHECK) { if (stale) { console.log(`${stale} page(s) stale — run node tools/build-stream-diagram.mjs`); process.exit(1); } console.log('Stream diagram up to date.'); }
