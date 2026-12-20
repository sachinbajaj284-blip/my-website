#!/usr/bin/env node
/**
 * Career Library card thumbnails.
 *
 *   node tools/build-library-thumbs.mjs           # write thumbnails + update the cards
 *   node tools/build-library-thumbs.mjs --check   # exit 1 if anything is stale
 *
 * career-library.html is a long index of ~500 text-only cards. Almost every
 * guide it links to already opens with an illustrated banner (the inline
 * <svg> inside <div class="scene-banner">). This copies each banner into its
 * own file, images/library/<slug>.svg, and puts it at the top of the card as
 * a lazy-loaded <img>, so the library shows the same picture the reader will
 * land on. Guides without a banner get images/library/_default.svg.
 *
 * Re-run it after adding cards or changing a guide's banner. It only ever
 * touches the <img class="acard-thumb"> directly after each card's <a>.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const LIB = path.join(ROOT, 'career-library.html');
const OUT = path.join(ROOT, 'images', 'library');

const DEFAULT_SVG = `<svg viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E6E8FA"/><stop offset="1" stop-color="#FFF4E0"/></linearGradient></defs><rect width="1200" height="420" fill="url(#g)"/><circle cx="170" cy="70" r="190" fill="#4B4FC4" opacity=".12"/><circle cx="1050" cy="380" r="210" fill="#E0A838" opacity=".16"/><circle cx="600" cy="210" r="160" fill="#fff" opacity=".75"/><g transform="translate(600 210)"><rect x="-120" y="-80" width="112" height="150" rx="10" fill="#20205A"/><rect x="8" y="-80" width="112" height="150" rx="10" fill="#4B4FC4"/><path d="M-100 -50h72M-100 -28h60M-100 -6h66M28 -50h72M28 -28h60M28 -6h66" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".55"/><path d="M-8 -84v158" stroke="#E0A838" stroke-width="8" stroke-linecap="round"/></g><path d="M300 120l6 14 14 6-14 6-6 14-6-14-14-6 14-6z" fill="#E0A838"/><path d="M900 110l5 11 11 5-11 5-5 11-5-11-11-5 11-5z" fill="#4B4FC4"/></svg>\n`;

const slugOf = href => href.replace(/\.html$/, '');
const imgTag = file =>
  `<img class="acard-thumb" src="images/library/${file}" alt="" width="1200" height="420" loading="lazy" decoding="async">`;

function bannerOf(href) {
  const p = path.join(ROOT, href);
  if (!fs.existsSync(p)) return null;
  const m = fs.readFileSync(p, 'utf8').match(/<div class="scene-banner"[^>]*>\s*(<svg[\s\S]*?<\/svg>)/);
  if (!m) return null;
  let svg = m[1];
  if (!/xmlns=/.test(svg.slice(0, 200))) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg + '\n';
}

const files = new Map([['_default.svg', DEFAULT_SVG]]);
let html = fs.readFileSync(LIB, 'utf8');
let banners = 0, fallbacks = 0;

html = html.replace(
  /(<a class="acard" href="([^"]+)">)(\s*<img class="acard-thumb"[^>]*>)?/g,
  (all, open, href) => {
    const local = href.split('#')[0];
    const svg = local.endsWith('.html') ? bannerOf(local) : null;
    let file = '_default.svg';
    if (svg) { file = `${slugOf(local)}.svg`; files.set(file, svg); banners++; }
    else fallbacks++;
    return `${open}\n      ${imgTag(file)}`;
  }
);

let stale = [];
if (fs.readFileSync(LIB, 'utf8') !== html) stale.push('career-library.html');
for (const [name, body] of files) {
  const p = path.join(OUT, name);
  if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== body) stale.push(`images/library/${name}`);
}
const extra = fs.existsSync(OUT) ? fs.readdirSync(OUT).filter(f => !files.has(f)) : [];
stale.push(...extra.map(f => `images/library/${f} (unused)`));

if (CHECK) {
  if (stale.length) {
    console.error(`${stale.length} library thumbnail file(s) stale — run: node tools/build-library-thumbs.mjs`);
    stale.slice(0, 20).forEach(s => console.error('  ' + s));
    process.exit(1);
  }
  console.log(`Library thumbnails up to date (${banners} banners, ${fallbacks} default).`);
} else {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, body] of files) fs.writeFileSync(path.join(OUT, name), body);
  for (const f of extra) fs.unlinkSync(path.join(OUT, f));
  fs.writeFileSync(LIB, html);
  console.log(`wrote ${files.size} thumbnails (${banners} banners, ${fallbacks} default) and updated career-library.html`);
}
