/* Lume Live — NEET medical-college dataset access and eligibility rules.
 *
 * Mirrors josaa-data.js in spirit: all the "which seat can this student claim" logic lives
 * here, in one place, because this page gives admission advice and a second copy of the rules
 * would eventually disagree with the first.
 *
 * NEET counselling runs on a single All India Rank. 15% of government seats are filled through
 * the All India Quota (AIQ, open to every domicile) and the remaining 85% through each state's
 * own counselling (State Quota, open only to that state's domicile). Deemed and central
 * universities are All India. We band a college on its category closing rank, exactly as a
 * counsellor reads the MCC / state archives.
 *
 * Exposes window.NeetData. No cutoff numbers live in this file — they are fetched at runtime
 * from data/neet/ so the figures can be refreshed without touching the engine, and so the tool
 * degrades to an honest "not loaded yet" notice rather than a guess when they are absent.
 */
(function (global) {
  'use strict';

  var DATA = 'data/neet/';

  /* Bands, as a fraction of last year's closing rank. Lower rank is better, so a rank
     comfortably inside the closing rank is safe; one just past it is still worth listing. */
  var SAFE = 0.80;
  var REACH = 1.20;

  var cache = { manifest: null };

  function getJSON(url) {
    return fetch(url, { credentials: 'omit' }).then(function (r) {
      if (!r.ok) {
        var err = new Error(url + ' -> HTTP ' + r.status);
        err.status = r.status;
        throw err;
      }
      return r.json();
    });
  }

  /* The dataset ships as one manifest file. When it 404s we flag NO_DATASET so the page can
     tell "we have not published this year's cutoffs" apart from "the network dropped" — only
     the second is worth a retry. `sample` loads an illustrative, clearly-marked dataset used
     for previews (via ?sample=1); it never stands in for official data on the live tool. */
  function loadManifest(opts) {
    if (cache.manifest) return Promise.resolve(cache.manifest);
    var file = (opts && opts.sample) ? 'manifest.sample.json' : 'manifest.json';
    return getJSON(DATA + file).then(function (m) {
      cache.manifest = m;
      return m;
    }).catch(function (e) {
      if (e && e.status === 404) e.code = 'NO_DATASET';
      throw e;
    });
  }

  function manifest() { return cache.manifest; }

  /* The quota selector chooses the counselling pool the student is asking about. Deemed and
     central seats (quota "DEEMED") are counselled All-India and are an option in either pool,
     so they always pass here — the "Deemed" college-type checkbox is what includes or excludes
     them. The 15% All India Quota is open to every domicile; the 85% State Quota belongs only
     to the state the college sits in, matched against the student's domicile. */
  function quotaAllowed(rowQuota, college, input) {
    if (rowQuota === 'DEEMED') return true;
    if (input.quota === 'AIQ') return rowQuota === 'AIQ';
    if (input.quota === 'STATE') {
      return rowQuota === 'STATE' && !!input.domicile && college.st === input.domicile;
    }
    return true;
  }

  function bandFor(rank, closingRank) {
    if (rank == null || closingRank == null) return null;
    if (rank <= closingRank * SAFE) return 'safe';
    if (rank <= closingRank) return 'target';
    if (rank <= closingRank * REACH) return 'reach';
    return 'out';
  }

  /* Collapse rows into one entry per (college, course, quota), keeping every year's closing
     rank for the trend line. Rows are compact arrays described by manifest.cols. */
  function buildOptions(input, opts) {
    opts = opts || {};
    var m = cache.manifest;
    var cols = {};
    m.cols.forEach(function (c, i) { cols[c] = i; });

    var groups = Object.create(null);
    m.rows.forEach(function (row) {
      var college = m.colleges[row[cols.college]];
      if (!college) return;
      var quota = row[cols.quota];
      var category = row[cols.cat];
      var course = row[cols.course];

      if (input.category && category !== input.category) return;
      if (input.course && course !== input.course) return;
      if (!quotaAllowed(quota, college, input)) return;
      if (opts.types && opts.types.length && opts.types.indexOf(college.t) === -1) return;

      var key = row[cols.college] + ':' + course + ':' + quota;
      var g = groups[key] || (groups[key] = {
        key: key,
        college: college,
        course: course,
        quota: quota,
        category: category,
        byYear: {}
      });
      g.byYear[row[cols.year]] = { open: row[cols.open], close: row[cols.close] };
    });

    var latestYear = Math.max.apply(null, m.years);
    var out = [];
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      var latest = g.byYear[latestYear];
      if (!latest) return;
      g.close = latest.close;
      g.open = latest.open;
      g.band = bandFor(input.rank, latest.close);
      g.trend = m.years.map(function (y) {
        return g.byYear[y] ? { year: y, close: g.byYear[y].close } : null;
      }).filter(Boolean);
      out.push(g);
    });
    out.sort(function (a, b) { return a.close - b.close; });
    return { latestYear: latestYear, options: out };
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmt(n) { return Number(n).toLocaleString('en-IN'); }

  var QUOTA_LABEL = { AIQ: 'All India Quota (15%)', STATE: 'State Quota (85%)', DEEMED: 'Deemed/Central' };
  function quotaLabel(q) { return QUOTA_LABEL[q] || q; }

  var TYPE_LABEL = {
    AIIMS: 'AIIMS', JIPMER: 'JIPMER', GOVT: 'Government', CENTRAL: 'Central University',
    DEEMED: 'Deemed University', PRIVATE: 'Private'
  };
  function typeLabel(t) { return TYPE_LABEL[t] || t; }

  function parseRankInput(raw) {
    var s = String(raw == null ? '' : raw).replace(/[,\s]/g, '');
    if (!s) return { value: null };
    var n = parseInt(s, 10);
    if (!/^\d+$/.test(s) || !isFinite(n) || n < 1) return { error: true };
    return { value: n };
  }

  global.NeetData = {
    SAFE: SAFE,
    REACH: REACH,
    loadManifest: loadManifest,
    manifest: manifest,
    quotaAllowed: quotaAllowed,
    bandFor: bandFor,
    buildOptions: buildOptions,
    parseRankInput: parseRankInput,
    esc: esc,
    fmt: fmt,
    quotaLabel: quotaLabel,
    typeLabel: typeLabel
  };
})(window);
