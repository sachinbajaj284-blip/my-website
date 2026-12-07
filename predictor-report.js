/* Lume Live — printable predictor report.
 *
 * Reads a prediction the NEET or CUET predictor handed over in localStorage and renders a
 * clean, print-to-PDF report. The full list is paid, so this page re-checks the same
 * predictor-unlock entitlement server-side before showing anything; an unpaid or direct
 * visitor sees a locked notice, never the colleges.
 */
(function () {
  'use strict';

  var SKU = 'predictor-unlock';
  var KEY = 'lume.predictor.report';
  var WA = '917015671280';
  var SAMPLE = /[?&]sample=1\b/.test(location.search);
  var previewUnlock = SAMPLE && /[?&]unlock=1\b/.test(location.search);

  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return Number(n).toLocaleString('en-IN'); }

  function readPayload() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); }
    catch (e) { return null; }
  }

  function trendText(trend, metricWord) {
    if (!trend || trend.length < 2) return '';
    return metricWord + ': ' + trend.map(function (t) { return t.year + ' · ' + fmt(t.close); }).join('   ');
  }

  function render(p) {
    var isNeet = p.exam === 'NEET';
    var metricWord = isNeet ? 'Closing rank' : 'Closing score';
    var metricCol = isNeet ? 'Closing AIR' : 'Closing score';

    document.title = p.exam + ' College Shortlist — Lume Live';
    $('rExam').textContent = p.exam + ' College Shortlist';
    $('rDate').textContent = 'Prepared ' + (p.generatedAt || new Date().toISOString().slice(0, 10));

    // Student inputs line
    var bits = [];
    if (isNeet) {
      bits.push('All India Rank <b>' + fmt(p.input.rank) + '</b>');
      bits.push(esc(p.input.category));
      bits.push(p.input.quota === 'AIQ' ? 'All India Quota' : 'State Quota' + (p.input.domicile ? ' · ' + esc(p.input.domicile) : ''));
      if (p.input.course) bits.push(esc(p.input.course));
    } else {
      bits.push('CUET score <b>' + fmt(p.input.score) + '</b>');
      bits.push(esc(p.input.category));
      if (p.input.stream && p.input.stream !== 'Any') bits.push(esc(p.input.stream));
      if (p.input.domicile) bits.push('Domicile ' + esc(p.input.domicile));
    }
    $('rInputs').innerHTML = bits.join(' &nbsp;·&nbsp; ');

    var BANDS = [
      ['safe', 'Safe', 'Comfortably within last year’s ' + (isNeet ? 'closing rank' : 'closing score')],
      ['target', 'Target', 'Around last year’s ' + (isNeet ? 'closing rank' : 'closing score')],
      ['reach', 'Reach', 'Just beyond last year’s ' + (isNeet ? 'closing rank' : 'closing score')]
    ];

    var total = (p.bands.safe || []).length + (p.bands.target || []).length + (p.bands.reach || []).length;
    $('rSummary').innerHTML = '<b>' + total + '</b> ' + (isNeet ? 'colleges' : 'programmes') +
      ' matched for ' + p.latestYear + ': <b>' + (p.bands.safe || []).length + '</b> safe, <b>' +
      (p.bands.target || []).length + '</b> target, <b>' + (p.bands.reach || []).length + '</b> reach.';

    var html = BANDS.map(function (b) {
      var items = p.bands[b[0]] || [];
      if (!items.length) return '';
      var rows = items.map(function (i, n) {
        return '<tr>' +
          '<td class="rn">' + (n + 1) + '</td>' +
          '<td><div class="ci">' + esc(i.name) + '</div>' +
          '<div class="cs">' + esc(i.sub) + (i.tags ? ' · ' + esc(i.tags) : '') + '</div>' +
          (i.trend && i.trend.length > 1 ? '<div class="ct">' + esc(trendText(i.trend, metricWord)) + '</div>' : '') +
          '</td>' +
          '<td class="cv">' + fmt(i.close) + '</td>' +
          '</tr>';
      }).join('');
      return '<section class="rband b-' + b[0] + '">' +
        '<h2><span class="dot"></span>' + b[1] + ' <em>' + items.length + '</em></h2>' +
        '<p class="bh">' + b[2] + '</p>' +
        '<table><thead><tr><th class="rn">#</th><th>' + (isNeet ? 'College & course' : 'University & programme') +
        '</th><th class="cv">' + metricCol + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '</section>';
    }).join('');
    $('rBody').innerHTML = html;

    var waText = 'Hi, I used the Lume Live ' + p.exam + ' predictor and have my shortlist report. I would like help choosing.';
    $('rWa').href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent(waText);

    $('report').hidden = false;
    $('locked').hidden = true;
  }

  function showLocked(kind) {
    $('report').hidden = true;
    $('locked').hidden = false;
    var msg = $('lockMsg');
    if (kind === 'nodata') {
      msg.innerHTML = 'Open the <a href="neet-college-predictor.html">NEET</a> or ' +
        '<a href="cuet-college-predictor.html">CUET</a> predictor, run your rank or score, and ' +
        'choose <b>Download report</b> — your shortlist will open here, ready to save as a PDF.';
    } else {
      msg.innerHTML = 'This report is part of the ₹199 unlock. Open the ' +
        '<a href="neet-college-predictor.html">NEET</a> or <a href="cuet-college-predictor.html">CUET</a> ' +
        'predictor, unlock your list, then choose <b>Download report</b>.';
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('rPrint').addEventListener('click', function () { window.print(); });

    var payload = readPayload();
    if (!payload || !payload.bands) { showLocked('nodata'); return; }

    if (previewUnlock) { render(payload); return; }

    if (typeof window.lumeCashfreeVerifyAccess === 'function') {
      window.lumeCashfreeVerifyAccess(SKU).then(function (ok) {
        if (ok) render(payload); else showLocked('locked');
      }).catch(function () { showLocked('locked'); });
    } else if (window.lumeCashfreeHasAccess && window.lumeCashfreeHasAccess(SKU)) {
      render(payload);
    } else {
      showLocked('locked');
    }
  });
})();
