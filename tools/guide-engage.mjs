#!/usr/bin/env node
/*
  Lume Live — keep guide readers, and turn them into customers.

  Every guide page that carries a paid offer (<div class="offer-box">) gets:

  1. A free-worksheet email box, half-way through the article, before
     most readers leave. It gives away the "My interest map" worksheet
     (Lume-Live-Career-Worksheets-Free-Sample.pdf), whose last page leads
     to sessions and the full worksheet pack. The email goes to /api/lead
     (the owner's Sheet) tagged guide:<kind>:<slug>, so follow-up can be
     about the exact topic the reader was on. The box is the existing
     lume-leadmagnet.js component.
  2. lume-guide.js: a dismissible next-step bar that repeats the page's
     own offer, and on-device reading history.

  Pages without an offer box — wellbeing pages, self-tests, and the
  school-admission exam pages for younger children — get neither, and
  --check fails if they do. So the rule that keeps sales pitches off
  mental-health pages lives in one place, the offer box itself: a page
  without one never gets this either.

    node tools/guide-engage.mjs           update pages in place
    node tools/guide-engage.mjs --check   fail if any page is out of line (CI)
*/

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARK = '<!-- guide-engage -->';
const ANCHOR = '<script src="site-anim.js" defer></script>';
export const TAGS = '<script src="lume-leadmagnet.js" defer></script>\n<script src="lume-guide.js" defer></script>';
const PDF = 'Lume-Live-Career-Worksheets-Free-Sample.pdf';

const COPY = {
  career:  ['Not sure this career fits you? Find out what you actually enjoy.',
            'Get our free “My interest map” worksheet: tick what you like and see which of the six interest types counsellors use is strongest for you.'],
  decide:  ['Still deciding? Start with what you enjoy.',
            'Get our free “My interest map” worksheet: a 10-minute activity that maps your interests to the six types counsellors use to match careers.'],
  compare: ['Torn between the two? Check which fits your interests.',
            'Get our free “My interest map” worksheet: tick what you enjoy and see which interest type is strongest, then compare it with both options.'],
  exam:    ['Preparing hard? Make sure it leads somewhere you’ll enjoy.',
            'Get our free “My interest map” worksheet: check that the careers this exam opens up match what you actually like doing.'],
  admit:   ['Before you lock your choices, check your interests.',
            'Get our free “My interest map” worksheet: a quick activity to see which kinds of courses and careers suit you best.'],
  study:   ['Working hard? Make sure it’s towards the right goal.',
            'Get our free “My interest map” worksheet: a 10-minute activity to see which kinds of careers match what you enjoy.'],
  job:     ['Planning your next move? Start with what you enjoy.',
            'Get our free “My interest map” worksheet: see which of the six interest types counsellors use is strongest for you.'],
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function block(kind, slug) {
  const [title, sub] = COPY[kind] || COPY.study;
  return `${MARK}
    <div class="lume-lm lm-guide" data-source="guide:${kind}:${slug}"
      data-eyebrow="Free worksheet &middot; emailed to you"
      data-title="${esc(title)}"
      data-sub="${esc(sub)}"
      data-resource="free My Interest Map worksheet"
      data-download="${PDF}"
      data-cta="Email me the worksheet"></div>

`;
}

/* Half-way through the article: before the middle section heading,
   counting only the article's own sections (not the FAQ or anything after
   the offer). Short pages put it just before the FAQ. */
export function insertAt(html) {
  const start = html.indexOf('<article');
  const offer = html.indexOf('<div class="offer-box"');
  if (start < 0 || offer < 0 || offer < start) return -1;
  let end = html.indexOf('<h2>Frequently asked questions</h2>', start);
  if (end < 0 || end > offer) end = offer;
  const heads = [];
  const re = /<h2[\s>]/g;
  re.lastIndex = start;
  let m;
  while ((m = re.exec(html)) && m.index < end) heads.push(m.index);
  // Always at the start of the heading's line, so indentation stays intact.
  const at = heads.length >= 3 ? heads[Math.floor(heads.length / 2)] : end;
  return html.lastIndexOf('\n', at - 1) + 1;
}

export function engage(html, slug) {
  const m = html.match(/<div class="offer-box" data-offer="([a-z]+)"/);
  const has = html.includes(MARK);
  const tagged = html.includes('<script src="lume-guide.js" defer></script>');
  if (!m) return { html, want: false, ok: !has && !tagged };
  let out = html;
  if (!has && !out.includes('class="lume-lm')) {
    const at = insertAt(out);
    if (at < 0) return { html, want: true, ok: false, error: 'no insertion point' };
    out = out.slice(0, at) + block(m[1], slug) + out.slice(at);
  }
  if (!tagged) {
    if (!out.includes(ANCHOR)) return { html, want: true, ok: false, error: 'no site-anim.js tag' };
    const lm = out.includes('<script src="lume-leadmagnet.js" defer></script>');
    out = out.replace(ANCHOR, ANCHOR + '\n' + (lm ? '<script src="lume-guide.js" defer></script>' : TAGS));
  }
  return { html: out, want: true, ok: out === html };
}

function main() {
  const check = process.argv.includes('--check');
  const files = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();
  let changed = 0, carry = 0;
  const bad = [];
  for (const f of files) {
    const p = path.join(ROOT, f);
    const html = fs.readFileSync(p, 'utf8');
    const r = engage(html, f.replace(/\.html$/, ''));
    if (r.error) { bad.push(`${f}: ${r.error}`); continue; }
    if (r.want) carry++;
    if (r.ok) continue;
    if (!r.want) { bad.push(`${f}: has guide-engage pieces but no offer box`); continue; }
    if (check) bad.push(`${f}: missing guide-engage pieces (run node tools/guide-engage.mjs)`);
    else { fs.writeFileSync(p, r.html); changed++; }
  }
  if (bad.length) {
    console.error(bad.slice(0, 30).join('\n') + (bad.length > 30 ? `\n…and ${bad.length - 30} more` : ''));
    process.exitCode = 1;
    return;
  }
  console.log(check ? `Guide engagement OK: ${carry} offer pages carry it, no other page does.`
                    : `${changed} page(s) updated; ${carry} offer pages carry it.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
