#!/usr/bin/env node
/**
 * Builds Lume-Live-Career-Discovery-Worksheets.pdf (repo root) from
 * tools/worksheets/career-discovery-worksheets.html with headless Chromium.
 *
 *   node tools/build-worksheets-pdf.mjs            # write the PDF
 *   node tools/build-worksheets-pdf.mjs --png DIR  # also write page PNGs for review
 *
 * Fails if any A4 page's content overflows its box, so a long edit can't
 * silently clip text off the printed page.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'tools/worksheets/career-discovery-worksheets.html');
const OUT = path.join(ROOT, 'Lume-Live-Career-Discovery-Worksheets.pdf');
const pngIdx = process.argv.indexOf('--png');
const pngDir = pngIdx > -1 ? process.argv[pngIdx + 1] : null;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
await page.goto(pathToFileURL(SRC).href, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.emulateMedia({ media: 'print' });

const overflow = await page.$$eval('.page', pages => pages.map((p, i) => {
  // The footer is absolutely positioned; compare the last flowing child
  // against the top of the footer band.
  const ft = p.querySelector('.ft');
  const limit = (ft ? ft.getBoundingClientRect().top : p.getBoundingClientRect().bottom);
  let max = 0;
  for (const c of p.children) {
    if (c.classList.contains('hd') || c.classList.contains('ft') || c.classList.contains('glow')) continue;
    max = Math.max(max, c.getBoundingClientRect().bottom);
  }
  return max > limit + 1 ? { page: i + 1, by: Math.round(max - limit) } : null;
}).filter(Boolean));

if (pngDir) {
  fs.mkdirSync(pngDir, { recursive: true });
  const els = await page.$$('.page');
  for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(pngDir, `ws-${String(i + 1).padStart(2, '0')}.png`) });
}

if (overflow.length) {
  console.error('Pages overflow their A4 box (px):', overflow);
  await browser.close();
  process.exit(1);
}

await page.pdf({
  path: OUT, format: 'A4', printBackground: true, preferCSSPageSize: true,
  margin: { top: 0, right: 0, bottom: 0, left: 0 },
  tagged: true, outline: false,
});
await browser.close();
console.log('Wrote', path.relative(ROOT, OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB');
