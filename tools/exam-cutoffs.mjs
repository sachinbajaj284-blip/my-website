#!/usr/bin/env node
/**
 * exam-cutoffs.mjs — build the NEET / CUET cutoff datasets the predictors read.
 *
 * Unlike JoSAA (one government query form — see josaa-ingest.mjs), NEET and CUET
 * cutoffs have no single machine-readable source: MCC publishes closing ranks as
 * per-round PDFs, and state counselling bodies and universities each publish their
 * own lists. So the source of truth here is a human-authored CSV, transcribed and
 * double-checked from those official documents by someone who can verify them.
 *
 * This script does NOT invent numbers. It reads data/<exam>/cutoffs.csv, validates
 * it strictly, and writes the compact data/<exam>/manifest.json the engine loads.
 * Until a real manifest.json exists, the live tool shows an honest "cutoffs aren't
 * loaded yet" notice and the paywall never fires — so an empty or broken CSV can
 * never put a guess behind a ₹199 charge.
 *
 *   node tools/exam-cutoffs.mjs neet            # build data/neet/manifest.json
 *   node tools/exam-cutoffs.mjs cuet            # build data/cuet/manifest.json
 *   node tools/exam-cutoffs.mjs neet --check    # validate only, write nothing
 *   node tools/exam-cutoffs.mjs all             # build both
 *
 * CSV rules: first line is the header (must match exactly). Blank lines and lines
 * whose first cell starts with "#" are skipped, so example rows can be left in the
 * template commented out. Standard CSV quoting is supported for names with commas.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------------------ config -- */

const CATEGORIES = ['UR', 'EWS', 'OBC-NCL', 'SC', 'ST'];
const YEAR_MIN = 2015;
const YEAR_MAX = new Date().getFullYear() + 1;

const EXAMS = {
  neet: {
    out: 'data/neet/manifest.json',
    csv: 'data/neet/cutoffs.csv',
    exam: 'NEET',
    header: ['college_name', 'college_type', 'state', 'course', 'quota', 'category', 'year', 'opening_rank', 'closing_rank'],
    types: ['AIIMS', 'JIPMER', 'GOVT', 'CENTRAL', 'DEEMED', 'PRIVATE'],
    quotas: ['AIQ', 'STATE', 'DEEMED'],
    courses: ['MBBS', 'BDS'],
    source: 'Medical Counselling Committee (MCC) All India Quota / deemed / central closing ranks, and state counselling authorities for the 85% state quota.',
    cols: ['college', 'course', 'quota', 'cat', 'year', 'open', 'close'],
    // How a CSV row maps to an entity + a compact row. `metric` is the rank column.
    entityKey: (r) => `${r.college_name}||${r.college_type}||${r.state}`,
    entity: (r) => ({ n: r.college_name, t: r.college_type, st: r.state || '' }),
    rowKey: (r) => `${r.college_name}||${r.course}||${r.quota}||${r.category}||${r.year}`,
    build: (r, idx) => [idx, r.course, r.quota, r.category, r.year, r.opening_rank, r.closing_rank],
    metricName: 'closing_rank'
  },
  cuet: {
    out: 'data/cuet/manifest.json',
    csv: 'data/cuet/cutoffs.csv',
    exam: 'CUET-UG',
    header: ['university_name', 'university_type', 'state', 'state_only', 'program', 'stream', 'category', 'year', 'closing_score'],
    types: ['CENTRAL', 'STATE', 'DEEMED', 'PRIVATE'],
    streams: ['Humanities', 'Commerce', 'Science'],
    source: 'CSAS (University of Delhi) and individual central / state university admission lists.',
    cols: ['uni', 'program', 'stream', 'cat', 'year', 'close'],
    entityKey: (r) => `${r.university_name}||${r.university_type}||${r.state}`,
    entity: (r) => {
      const e = { n: r.university_name, t: r.university_type, st: r.state || '' };
      if (String(r.state_only).toLowerCase() === 'yes') e.stateOnly = true;
      return e;
    },
    rowKey: (r) => `${r.university_name}||${r.program}||${r.category}||${r.year}`,
    build: (r, idx) => [idx, r.program, r.stream, r.category, r.year, r.closing_score],
    metricName: 'closing_score'
  }
};

/* --------------------------------------------------------------- csv parse -- */

/* Minimal RFC-4180 parser: handles quoted fields, embedded commas and "" escapes.
   Enough for hand-authored data; not a general CSV library. */
function parseCsv(text) {
  const rows = [];
  let field = '', row = [], inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); field = ''; row = []; }
    else if (c === '\r') { /* ignore, handle \r\n */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/* ------------------------------------------------------------- validation -- */

function fail(errors) {
  console.error('\n✖ ' + errors.length + ' problem(s) found — nothing was written:\n');
  errors.slice(0, 40).forEach((e) => console.error('  • ' + e));
  if (errors.length > 40) console.error('  … and ' + (errors.length - 40) + ' more.');
  console.error('\nFix the CSV and run again. The live tool keeps showing "cutoffs not loaded yet" until this passes.\n');
  process.exit(1);
}

function isPosInt(v) { return /^\d+$/.test(String(v).trim()) && Number(v) >= 1; }

async function buildExam(key, { check }) {
  const cfg = EXAMS[key];
  const csvPath = path.join(ROOT, cfg.csv);
  let raw;
  try { raw = await fs.readFile(csvPath, 'utf8'); }
  catch { fail([`Source file not found: ${cfg.csv}. Start from the template committed there.`]); }

  const parsed = parseCsv(raw).filter((r) => r.length && !(r.length === 1 && r[0].trim() === ''));
  if (!parsed.length) fail([`${cfg.csv} is empty.`]);

  const header = parsed[0].map((h) => h.trim());
  const errors = [];
  if (header.join(',') !== cfg.header.join(',')) {
    fail([`Header mismatch in ${cfg.csv}.`,
      `  expected: ${cfg.header.join(',')}`,
      `  found:    ${header.join(',')}`]);
  }

  // Data lines: skip blanks and "#"-commented rows (so template examples can stay).
  const dataLines = parsed.slice(1).filter((cells) => {
    const first = (cells[0] || '').trim();
    if (!first && cells.every((c) => !c.trim())) return false;
    if (first.startsWith('#')) return false;
    return true;
  });

  if (!dataLines.length) {
    fail([`No data rows in ${cfg.csv} — only the header and/or commented examples.`,
      `Add verified rows from: ${cfg.source}`]);
  }

  const records = [];
  const seen = new Map();
  dataLines.forEach((cells, i) => {
    const ln = i + 2; // human line number (1-based + header)
    if (cells.length !== cfg.header.length) {
      errors.push(`Line ${ln}: has ${cells.length} columns, expected ${cfg.header.length}.`);
      return;
    }
    const r = {};
    cfg.header.forEach((h, idx) => { r[h] = (cells[idx] || '').trim(); });

    // Shared checks
    if (!isPosInt(r.year) || Number(r.year) < YEAR_MIN || Number(r.year) > YEAR_MAX) {
      errors.push(`Line ${ln}: year "${r.year}" is not a plausible year (${YEAR_MIN}–${YEAR_MAX}).`);
    }
    if (!CATEGORIES.includes(r.category)) {
      errors.push(`Line ${ln}: category "${r.category}" not one of ${CATEGORIES.join(', ')}.`);
    }

    if (key === 'neet') {
      if (!cfg.types.includes(r.college_type)) errors.push(`Line ${ln}: college_type "${r.college_type}" not one of ${cfg.types.join(', ')}.`);
      if (!cfg.quotas.includes(r.quota)) errors.push(`Line ${ln}: quota "${r.quota}" not one of ${cfg.quotas.join(', ')}.`);
      if (!cfg.courses.includes(r.course)) errors.push(`Line ${ln}: course "${r.course}" not one of ${cfg.courses.join(', ')}.`);
      if (!r.college_name) errors.push(`Line ${ln}: college_name is blank.`);
      if (r.quota === 'STATE' && !r.state) errors.push(`Line ${ln}: STATE-quota row needs a state code (e.g. HR).`);
      if (r.opening_rank && !isPosInt(r.opening_rank)) errors.push(`Line ${ln}: opening_rank "${r.opening_rank}" is not a whole number.`);
      if (!isPosInt(r.closing_rank)) errors.push(`Line ${ln}: closing_rank "${r.closing_rank}" is required and must be a whole number.`);
      else { r.closing_rank = Number(r.closing_rank); r.opening_rank = r.opening_rank ? Number(r.opening_rank) : null; r.year = Number(r.year); }
      if (r.opening_rank && r.closing_rank && r.opening_rank > r.closing_rank) {
        errors.push(`Line ${ln}: opening_rank (${r.opening_rank}) is worse than closing_rank (${r.closing_rank}) — check the order.`);
      }
    } else {
      if (!cfg.types.includes(r.university_type)) errors.push(`Line ${ln}: university_type "${r.university_type}" not one of ${cfg.types.join(', ')}.`);
      if (!cfg.streams.includes(r.stream)) errors.push(`Line ${ln}: stream "${r.stream}" not one of ${cfg.streams.join(', ')}.`);
      if (!r.university_name) errors.push(`Line ${ln}: university_name is blank.`);
      if (!r.program) errors.push(`Line ${ln}: program is blank.`);
      if (r.state_only && !['yes', 'no', ''].includes(String(r.state_only).toLowerCase())) errors.push(`Line ${ln}: state_only "${r.state_only}" must be yes or no.`);
      if (!isPosInt(r.closing_score)) errors.push(`Line ${ln}: closing_score "${r.closing_score}" is required and must be a whole number.`);
      else { r.closing_score = Number(r.closing_score); r.year = Number(r.year); }
    }

    const dupKey = cfg.rowKey(r);
    if (seen.has(dupKey)) errors.push(`Line ${ln}: duplicate of line ${seen.get(dupKey)} (same college/programme, course/category, year).`);
    else seen.set(dupKey, ln);

    records.push(r);
  });

  if (errors.length) fail(errors);

  // Assemble the compact manifest the engine reads.
  const entities = [];
  const entityIndex = new Map();
  const rows = records.map((r) => {
    const ek = cfg.entityKey(r);
    let idx = entityIndex.get(ek);
    if (idx == null) { idx = entities.length; entityIndex.set(ek, idx); entities.push(cfg.entity(r)); }
    return cfg.build(r, idx);
  });

  const years = [...new Set(records.map((r) => r.year))].sort((a, b) => a - b);
  const manifest = {
    exam: cfg.exam,
    sample: false,
    generatedAt: new Date().toISOString().slice(0, 10),
    source: cfg.source,
    years,
    cols: cfg.cols,
    [key === 'neet' ? 'colleges' : 'universities']: entities,
    rows
  };

  const label = key === 'neet' ? 'colleges' : 'universities';
  console.log(`\n✔ ${cfg.exam}: ${records.length} rows · ${entities.length} ${label} · years ${years.join(', ')}`);
  if (check) { console.log(`  (--check) valid. Not written.\n`); return; }

  await fs.writeFile(path.join(ROOT, cfg.out), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`  → wrote ${cfg.out}. The live predictor now answers real queries and the ₹199 unlock is active.\n`);
}

/* -------------------------------------------------------------------- main -- */

const args = process.argv.slice(2);
const check = args.includes('--check');
const target = args.find((a) => !a.startsWith('--')) || '';

if (!['neet', 'cuet', 'all'].includes(target)) {
  console.error('Usage: node tools/exam-cutoffs.mjs <neet|cuet|all> [--check]');
  process.exit(2);
}

const keys = target === 'all' ? ['neet', 'cuet'] : [target];
for (const k of keys) await buildExam(k, { check });
