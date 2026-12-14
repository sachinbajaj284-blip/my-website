#!/usr/bin/env node
/**
 * Builds the Career Discovery Worksheets PDFs with headless Chromium.
 *
 *   node tools/build-worksheets-pdf.mjs [--src FILE] [--png DIR]
 *
 * Outputs:
 *   work/Lume-Live-Career-Discovery-Worksheets.pdf      PAID product, full pack.
 *       work/ is gitignored. Upload this file to the private Firebase Storage
 *       bucket at products/Lume-Live-Career-Discovery-Worksheets.pdf (or the
 *       path in WORKSHEETS_STORAGE_PATH). Never commit it: this repo is public.
 *   Lume-Live-Career-Worksheets-Free-Sample.pdf         FREE sample (repo root):
 *       cover + the Interest Map worksheet + the back page.
 *
 * The print source is a paid asset too, so it also lives outside the repo,
 * by default at work/worksheets/career-discovery-worksheets.html. Keep your
 * own copy somewhere safe; the cloud workspace is not permanent.
 *
 * Fails if any A4 page's content overflows its box.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const SRC = path.resolve(arg('--src') || path.join(ROOT, 'work/worksheets/career-discovery-worksheets.html'));
const OUT_FULL = path.join(ROOT, 'work/Lume-Live-Career-Discovery-Worksheets.pdf');
const OUT_SAMPLE = path.join(ROOT, 'Lume-Live-Career-Worksheets-Free-Sample.pdf');
const pngDir = arg('--png');

// 1-based page numbers in the full pack that make up the free sample.
// 1 = cover, 4 = worksheet 3 (My interest map); the back page is added last.
const SAMPLE_PAGES = [1, 4];

if (!fs.existsSync(SRC)) {
  console.error('Worksheet source not found:', SRC, '\nPass --src with the path to your private copy.');
  process.exit(1);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
// The source references ../../logo.png, so it must sit two folders below the
// repo root (work/worksheets/) or be passed from an equivalent location.
await page.goto(pathToFileURL(SRC).href, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.emulateMedia({ media: 'print' });

const overflow = await page.$$eval('.page', pages => pages.map((p, i) => {
  const ft = p.querySelector('.ft');
  const limit = (ft ? ft.getBoundingClientRect().top : p.getBoundingClientRect().bottom);
  let max = 0;
  for (const c of p.children) {
    if (c.classList.contains('hd') || c.classList.contains('ft') || c.classList.contains('glow')) continue;
    max = Math.max(max, c.getBoundingClientRect().bottom);
  }
  return max > limit + 1 ? { page: i + 1, by: Math.round(max - limit) } : null;
}).filter(Boolean));
if (overflow.length) {
  console.error('Pages overflow their A4 box (px):', overflow);
  await browser.close();
  process.exit(1);
}

if (pngDir) {
  fs.mkdirSync(pngDir, { recursive: true });
  const els = await page.$$('.page');
  for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(pngDir, `ws-${String(i + 1).padStart(2, '0')}.png`) });
}

const pdfOpts = { format: 'A4', printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 }, tagged: true };
fs.mkdirSync(path.dirname(OUT_FULL), { recursive: true });
await page.pdf({ ...pdfOpts, path: OUT_FULL });

// Sample: hide every page except the chosen ones and the back page, and mark
// the sample so it is never mistaken for the full pack.
await page.evaluate((keep) => {
  const pages = [...document.querySelectorAll('.page')];
  pages.forEach((p, i) => { if (!keep.includes(i + 1) && i !== pages.length - 1) p.style.display = 'none'; });
  const cover = pages[0].querySelector('.sub');
  if (cover) cover.insertAdjacentHTML('afterend', '<p class="sub" style="color:#F6C85A;font-weight:800">Free sample: worksheet 3 of 16. Get the full pack at lumelive.co.in/career-worksheets.html</p>');
}, SAMPLE_PAGES);
await page.pdf({ ...pdfOpts, path: OUT_SAMPLE });
await browser.close();

for (const f of [OUT_FULL, OUT_SAMPLE]) console.log('Wrote', path.relative(ROOT, f), (fs.statSync(f).size / 1024).toFixed(0) + ' KB');
