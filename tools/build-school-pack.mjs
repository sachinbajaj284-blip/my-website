#!/usr/bin/env node
/**
 * Builds a School Licence Pack for one school with headless Chromium.
 *
 *   node tools/build-school-pack.mjs --school "Delhi Public School" \
 *     [--city "Gurugram"] [--year 2027–28] [--students 1200] \
 *     [--licence-id LL-SCH-2027-014] [--logo path/to/school-logo.png] \
 *     [--png]
 *
 * Writes into work/school-pack/out/<school-slug>/:
 *   01-Licence-Certificate.pdf
 *   02-Career-Discovery-Worksheets-<School>.pdf   co-branded worksheets
 *   03-Facilitator-Guide.pdf
 *   04-Guidance-Calendar.pdf
 *   05-Resource-Corner-Posters.pdf
 *
 * All sources and outputs are PAID assets and live in work/, which is
 * gitignored. Never commit them: this repository is public. Keep your own
 * copy of work/school-pack/ and work/worksheets/ outside the cloud workspace.
 *
 * Fails if any page's content overflows its box.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK_DIR = path.join(ROOT, 'work/school-pack');
const WORKSHEETS = path.join(ROOT, 'work/worksheets/career-discovery-worksheets.html');
const arg = (name, def = '') => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : def; };

const school = arg('--school');
if (!school) { console.error('Usage: --school "School Name" [--city] [--year] [--students] [--licence-id] [--logo FILE] [--png]'); process.exit(1); }
const year = arg('--year', '2027–28');
const slug = school.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'school';
const fileSafe = school.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

let logo = '';
const logoPath = arg('--logo');
if (logoPath) {
  const ext = path.extname(logoPath).slice(1).toLowerCase();
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[ext];
  if (!mime) { console.error('Logo must be png, jpg, webp or svg'); process.exit(1); }
  logo = `data:${mime};base64,${fs.readFileSync(logoPath).toString('base64')}`;
}

const PACK = {
  school, city: arg('--city'), year, students: arg('--students'),
  licenceId: arg('--licence-id', `LL-SCH-${year.slice(0, 4)}-${slug.slice(0, 6).toUpperCase()}`),
  issued: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
  logo,
};

const OUT = path.join(PACK_DIR, 'out', slug);
fs.mkdirSync(OUT, { recursive: true });
const pngDir = process.argv.includes('--png') ? path.join(OUT, 'png') : null;

const DOCS = [
  { src: path.join(PACK_DIR, 'licence-certificate.html'), out: '01-Licence-Certificate.pdf', land: true },
  { src: WORKSHEETS, out: `02-Career-Discovery-Worksheets-${fileSafe}.pdf`, cobrand: true },
  { src: path.join(PACK_DIR, 'facilitator-guide.html'), out: '03-Facilitator-Guide.pdf' },
  { src: path.join(PACK_DIR, 'guidance-calendar.html'), out: '04-Guidance-Calendar.pdf', land: true },
  { src: path.join(PACK_DIR, 'posters.html'), out: '05-Resource-Corner-Posters.pdf' },
];
for (const d of DOCS) if (!fs.existsSync(d.src)) { console.error('Source not found:', d.src); process.exit(1); }

// Turns the personal-use worksheets into the school's edition: school name and
// logo in every header, a licence line on the cover, school-use terms.
function cobrand(K) {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = esc(K.school);
  for (const b of document.querySelectorAll('.hd .b')) {
    b.innerHTML = (K.logo ? `<img src="${K.logo}" alt="" style="background:#fff;border-radius:1mm;padding:.4mm">` : '')
      + `<img src="../../logo.png" alt="">${S} · Career Discovery Worksheets · with Lume Live`;
  }
  for (const ft of document.querySelectorAll('.ft')) {
    const first = ft.firstElementChild;
    if (first) first.innerHTML = `<b>${S}</b> · Career guidance with Lume Live`;
    const last = ft.lastElementChild;
    if (last && /buyer/i.test(last.textContent)) last.textContent = `Licensed to ${K.school} · ${K.year}`;
  }
  const cover = document.querySelector('.page.cover .in');
  if (cover) {
    const lume = cover.querySelector('img.logo');
    if (K.logo && lume) {
      // School logo and Lume Live logo side by side.
      lume.insertAdjacentHTML('beforebegin', `<div class="cologo" style="display:flex;align-items:center;gap:8mm;margin-bottom:10mm"><img src="${K.logo}" alt="" style="max-height:30mm;max-width:80mm;background:#fff;border-radius:2mm;padding:2mm"></div>`);
      const row = cover.querySelector('.cologo');
      lume.style.cssText = 'width:42mm;margin:0';
      row.appendChild(lume);
    }
    cover.querySelector('.sub')?.insertAdjacentHTML('afterend', `<p style="color:#F6C85A;font-weight:800;font-size:11pt;margin:-5mm 0 8mm">${S} edition · ${esc(K.year)}</p>`);
  }
  const small = document.querySelector('.page.back small');
  if (small) small.textContent = `These worksheets are reflection activities, not psychometric tests, and do not by themselves diagnose aptitude or suitability. © Lume Live. Licensed to ${K.school} (licence ${K.licenceId}) for use with its own students, teachers and parents during ${K.year}: print as many copies as the school needs. Not for use by other schools, coaching centres or for resale.`;
}

const browser = await chromium.launch();
let failed = false;
for (const d of DOCS) {
  const vp = d.land ? { width: 1200, height: 900 } : { width: 900, height: 1200 };
  const page = await browser.newPage({ viewport: vp });
  await page.addInitScript(p => { window.PACK = p; }, PACK);
  await page.goto(pathToFileURL(d.src).href, { waitUntil: 'networkidle' });
  if (d.cobrand) await page.evaluate(cobrand, PACK);
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({ media: 'print' });

  const overflow = await page.$$eval('.page', pages => pages.map((p, i) => {
    const ft = p.querySelector('.ft, .pf');
    const limit = ft && !ft.classList.contains('pf') ? ft.getBoundingClientRect().top : p.getBoundingClientRect().bottom;
    let max = 0;
    const walk = el => { for (const c of el.children) {
      if (c.matches('.hd, .ft, .pf, .glow')) continue;
      max = Math.max(max, c.getBoundingClientRect().bottom);
    } };
    walk(p);
    // Flex children can shrink instead of overflowing, so also check their content.
    for (const box of p.querySelectorAll('.body, .frame, .in')) if (box.scrollHeight > box.clientHeight + 1) max = Math.max(max, limit + (box.scrollHeight - box.clientHeight));
    return max > limit + 1 ? { page: i + 1, by: Math.round(max - limit) } : null;
  }).filter(Boolean));
  if (overflow.length) { console.error(`${d.out}: pages overflow (px):`, overflow); failed = true; }

  if (pngDir) {
    fs.mkdirSync(pngDir, { recursive: true });
    const els = await page.$$('.page');
    for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(pngDir, `${d.out.slice(0, 2)}-${String(i + 1).padStart(2, '0')}.png`) });
  }
  const n = await page.$$eval('.page', p => p.length);
  await page.pdf({ path: path.join(OUT, d.out), printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 }, tagged: true });
  console.log(`${d.out}: ${n} pages`);
  await page.close();
}
await browser.close();
if (failed) process.exit(1);
console.log('Pack written to', path.relative(ROOT, OUT));
