/* Lume Live — CUET (UG) college dataset access and matching rules.
 *
 * CUET is scored, not ranked: a higher score is better, so the bands here are the mirror of
 * the rank-based ones in neet-data.js / josaa-data.js. A programme is "safe" when the student's
 * score is comfortably above last year's closing score, "target" when it clears it, and "reach"
 * when it sits just below.
 *
 * Important honesty note baked into the UI copy: CUET closing scores are only comparable within
 * the same programme and year, because universities use different subject combinations and
 * totals (DU's CUET score is out of 800 on a best-of-subjects basis, others differ). We compare
 * the student's entered score to each programme on that programme's own scale, and say so.
 *
 * No scores live in this file — they are fetched at runtime from data/cuet/ so figures can be
 * refreshed without touching the engine, and so the tool degrades to an honest "not loaded yet"
 * notice rather than a guess when they are absent.
 *
 * Exposes window.CuetData.
 */
(function (global) {
  'use strict';

  var DATA = 'data/cuet/';

  /* Bands as a fraction of last year's closing score. Higher is better, so safe is above the
     line, reach is just below it. */
  var SAFE = 1.10;
  var REACH = 0.90;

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

  /* Most central universities admit on an All-India basis. A university that reserves seats for
     its home state carries st; we only apply a domicile filter when the student asked to and the
     university is state-restricted (flag `stateOnly`). */
  function uniAllowed(uni, input) {
    if (!input.domicile) return true;
    if (!uni.stateOnly) return true;
    return uni.st === input.domicile;
  }

  function bandFor(score, closingScore) {
    if (score == null || closingScore == null) return null;
    if (score >= closingScore * SAFE) return 'safe';
    if (score >= closingScore) return 'target';
    if (score >= closingScore * REACH) return 'reach';
    return 'out';
  }

  /* Collapse rows into one entry per (university, programme, category), keeping each year's
     closing score for the trend line. Rows are compact arrays described by manifest.cols. */
  function buildOptions(input, opts) {
    opts = opts || {};
    var m = cache.manifest;
    var cols = {};
    m.cols.forEach(function (c, i) { cols[c] = i; });

    var groups = Object.create(null);
    m.rows.forEach(function (row) {
      var uni = m.universities[row[cols.uni]];
      if (!uni) return;
      var category = row[cols.cat];
      var stream = row[cols.stream];

      if (input.category && category !== input.category) return;
      if (input.stream && input.stream !== 'Any' && stream !== input.stream) return;
      if (!uniAllowed(uni, input)) return;
      if (opts.types && opts.types.length && opts.types.indexOf(uni.t) === -1) return;

      var program = row[cols.program];
      var key = row[cols.uni] + ':' + program + ':' + category;
      var g = groups[key] || (groups[key] = {
        key: key,
        uni: uni,
        program: program,
        stream: stream,
        category: category,
        byYear: {}
      });
      g.byYear[row[cols.year]] = { close: row[cols.close] };
    });

    var latestYear = Math.max.apply(null, m.years);
    var out = [];
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      var latest = g.byYear[latestYear];
      if (!latest) return;
      g.close = latest.close;
      g.band = bandFor(input.score, latest.close);
      g.trend = m.years.map(function (y) {
        return g.byYear[y] ? { year: y, close: g.byYear[y].close } : null;
      }).filter(Boolean);
      out.push(g);
    });
    /* Highest closing score first — the most competitive programmes at the top. */
    out.sort(function (a, b) { return b.close - a.close; });
    return { latestYear: latestYear, options: out };
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmt(n) { return Number(n).toLocaleString('en-IN'); }

  var TYPE_LABEL = {
    CENTRAL: 'Central University', STATE: 'State University',
    DEEMED: 'Deemed University', PRIVATE: 'Private University'
  };
  function typeLabel(t) { return TYPE_LABEL[t] || t; }

  /* CUET scores are whole numbers on each programme's own scale; accept a plain integer. */
  function parseScoreInput(raw) {
    var s = String(raw == null ? '' : raw).replace(/[,\s]/g, '');
    if (!s) return { value: null };
    var n = parseInt(s, 10);
    if (!/^\d+$/.test(s) || !isFinite(n) || n < 0) return { error: true };
    return { value: n };
  }

  global.CuetData = {
    SAFE: SAFE,
    REACH: REACH,
    loadManifest: loadManifest,
    manifest: manifest,
    uniAllowed: uniAllowed,
    bandFor: bandFor,
    buildOptions: buildOptions,
    parseScoreInput: parseScoreInput,
    esc: esc,
    fmt: fmt,
    typeLabel: typeLabel
  };
})(window);
