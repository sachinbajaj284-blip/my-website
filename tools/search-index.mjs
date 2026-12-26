#!/usr/bin/env node
/**
 * Builds site-search-index.json, the data behind the site-wide search
 * (site-search.js), from the HTML actually present in the repo.
 *
 *   node tools/search-index.mjs           # write site-search-index.json
 *   node tools/search-index.mjs --check   # exit 1 if it is stale (CI)
 *
 * A page is searchable iff it belongs in the sitemap: not noindex, and
 * canonical to itself. EXTRAS adds the few useful places that are not pages.
 *
 * Each entry is an array, to keep the download small:
 *   [url, title, category, description, extra keywords, weight]
 * weight: 2 = main guide on its subject, 1 = key page, 0 = normal, -1 = city variant (ranked lower unless
 * the visitor names the city).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://lumelive.co.in/';
const OUT = path.join(ROOT, 'site-search-index.json');

// First match wins.
const CATEGORY = [
  [/^(privacy-policy|terms|refund-policy|internship-ethics)\.html$/, 'page'],
  [/^(college-predictor|neet-college-predictor|cuet-college-predictor|choice-list|colleges|scholarship-finder|stream-selector(-hi)?|which-entrance-exam|which-career-are-you|assessment|free-aptitude-test|wellbeing-check|parents-stream-checklist|career-worksheets|class-10-(science|maths|social-science|english|hindi)-notes|class-1[12]-psychology-notes|class-1[12]-physics-notes|class-1[12]-(chemistry|biology)-notes|digital-products)\.html$/, 'tool'],
  [/^(?!how-to-|psychometric-).*-test\.html$/, 'tool'],
  [/^(career-as-|career-in-|is-.*-right-for-you|career-options-after-|government-(ranks|posts)-|navy-air-force-capf-|career-explorer|career-library|career-intelligence)/, 'career'],
  [/-vs-|^compare-careers/, 'compare'],
  [/-exam-guide\.html$|^how-to-(prepare-for|crack)|^(what-is-cuet|upsc-preparation|nursing-entrance)/, 'exam'],
  [/^(career-counselling|online-career-counselling|online-therapy|therapy-for-|mental-health-counselling|book-session|start|services-pricing|full-clarity-report|for-|school-|corporate-|partner-with-us|psychology-tuition|internships|refer)/, 'service'],
  [/^understanding-|mental-health|anxiety|stress|burnout|mindful|sleep|lonel|self-(?!study)|boundar|comparing|struggling|panic|overthink/, 'mind'],
  [/^index/, 'page'],
];

const KEY_PAGES = new Set(['book-session.html', 'services-pricing.html', 'assessment.html',
  'career-explorer.html', 'career-library.html', 'compare-careers.html', 'mental-health-counselling.html',
  'online-career-counselling-india.html', 'online-therapy-india.html', 'college-predictor.html',
  'neet-college-predictor.html', 'cuet-college-predictor.html', 'scholarship-finder.html',
  'stream-selector.html', 'which-entrance-exam.html', 'wellbeing-check.html', 'free-aptitude-test.html',
  'full-clarity-report.html', 'internships.html', 'psychology-tuition.html']);

// The page most people mean by a short query such as "neet" or "doctor".
const MAIN_GUIDES = new Set(['neet-ug-exam-guide.html', 'cuet-ug-exam-guide.html', 'jee-main-exam-guide.html',
  'upsc-cse-exam-guide.html', 'clat-exam-guide.html', 'career-as-doctor-mbbs.html',
  'career-as-chartered-accountant.html', 'career-as-psychologist.html', 'career-as-software-engineer.html',
  'career-as-civil-services-ias.html', 'career-as-lawyer.html', 'career-as-commercial-pilot.html']);

const EXTRAS = [
  ['index.html#contact', 'Contact Lume Live', 'page', 'Phone, WhatsApp, email and address.', 'call phone number whatsapp email address help support reach', 1],
  ['index.html#faq', 'Frequently asked questions', 'page', 'Answers about sessions, confidentiality and pricing.', 'faq questions help confidential', 0],
  ['index.html#testimonials', 'Client reviews', 'page', 'What students and parents say about their sessions.', 'reviews testimonials ratings feedback', 0],
  ['index.html#about', 'About Lume Live', 'page', 'Who we are and who you will speak to.', 'about team counsellor psychologist founder', 0],
  ['dashboard.html', 'My dashboard', 'page', 'Your purchases, saved results and sessions.', 'login account sign in orders purchases my results', 0],
];

const ENTITIES = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ', rsquo:'’', lsquo:'‘',
  ldquo:'“', rdquo:'”', mdash:'—', ndash:'–', hellip:'…', middot:'·', rarr:'→', eacute:'é', times:'×' };
const unknown = new Set();
const text = s => (s || '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n] ?? (unknown.add(m), m))
  .replace(/\s+/g, ' ').trim();
const pick = (h, re) => text((h.match(re) || [, ''])[1]);

for (const f of [...KEY_PAGES, ...MAIN_GUIDES])
  if (!fs.existsSync(path.join(ROOT, f))) { console.error('Listed page does not exist:', f); process.exit(1); }
const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.html')).sort();
const CITIES = files.map(f => (f.match(/^online-therapy-(.+)\.html$/) || [])[1])
  .filter(c => c && c !== 'india').concat(['panipat', 'rohtak', 'haryana']);
const isCity = f => CITIES.some(c => f.endsWith(`-${c}.html`));

const entries = [];
for (const f of files) {
  const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (/<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(h)) continue;
  const canon = (h.match(/<link[^>]+rel="canonical"[^>]+href="([^"]*)"/i) || [, ''])[1];
  if (canon && canon !== (f === 'index.html' ? ORIGIN : ORIGIN + f)) continue;

  const cat = (CATEGORY.find(([re]) => re.test(f)) || [, 'study'])[1];
  const h1 = pick(h, /<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const full = pick(h, /<title>([\s\S]*?)<\/title>/i).replace(/\s*\|\s*Lume Live\s*$/i, '');
  const desc = pick(h, /<meta[^>]+name="description"[^>]+content="([^"]*)"/i);
  // Guides carry a plain, descriptive h1. Service pages and tools use a
  // slogan there, so their <title> is the clearer label.
  const guide = ['career', 'compare', 'exam', 'study', 'mind'].includes(cat) && !KEY_PAGES.has(f);
  const title = f === 'index.html' ? 'Lume Live home' : (guide && h1) || full || h1;
  // Words from the other heading and the file name that the title lacks.
  const seen = new Set(title.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu));
  const extra = [...new Set(`${full} ${h1} ${f.replace('.html', '').replace(/-/g, ' ')}`
    .toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu))].filter(w => w.length > 1 && !seen.has(w));
  entries.push([f, title, cat, desc, extra.join(' '), isCity(f) ? -1 : MAIN_GUIDES.has(f) ? 2 : KEY_PAGES.has(f) ? 1 : 0]);
}
if (unknown.size) { console.error('Unknown HTML entities, add to ENTITIES:', [...unknown].join(' ')); process.exit(1); }
const json = '[\n' + [...EXTRAS, ...entries].map(e => JSON.stringify(e)).join(',\n') + '\n]\n';

if (process.argv.includes('--check')) {
  if (!fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== json) {
    console.error('site-search-index.json is stale. Run: npm run search:index');
    process.exit(1);
  }
  console.log(`site-search-index.json is up to date (${entries.length} pages)`);
} else {
  fs.writeFileSync(OUT, json);
  console.log(`wrote site-search-index.json: ${entries.length} pages, ${(json.length / 1024).toFixed(0)} KB`);
}
