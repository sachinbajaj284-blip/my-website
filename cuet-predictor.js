/* Lume Live — CUET college predictor page controller.
 *
 * Reads the form, asks CuetData to band the programmes by score, and renders safe / target /
 * reach. All the scoring logic lives in cuet-data.js.
 */
(function () {
  'use strict';

  var C = window.CuetData;
  var WA = '917015671280';
  var SAMPLE = /[?&]sample=1\b/.test(location.search);

  var $ = function (id) { return document.getElementById(id); };

  var BANDS = {
    safe: { label: 'Safe', hi: 'Your score is comfortably above last year’s closing score' },
    target: { label: 'Target', hi: 'Your score clears last year’s closing score' },
    reach: { label: 'Reach', hi: 'Your score is just below last year’s closing score' }
  };

  function renderTrend(trend) {
    if (trend.length < 2) return '';
    return '<div class="trend">Closing score: ' + trend.map(function (t) {
      return '<span class="ty">' + t.year + '</span> ' + C.fmt(t.close);
    }).join(' · ') + '</div>';
  }

  function render(result, input) {
    var host = $('results');
    var shown = result.options.filter(function (o) { return o.band && o.band !== 'out'; });

    if (!shown.length) {
      host.innerHTML = '<div class="card empty"><h3>No matches in this range</h3>' +
        '<p>Nothing in the published data falls within reach of that score for the filters you chose. ' +
        'Try widening the university types or stream, or re-check the score and category you entered.</p></div>';
      $('resultsWrap').hidden = false;
      return;
    }

    host.innerHTML = ['safe', 'target', 'reach'].map(function (band) {
      var items = shown.filter(function (i) { return i.band === band; });
      if (!items.length) return '';
      var rows = items.slice(0, 60).map(function (i) {
        return '<li class="row">' +
          '<div class="rmain"><div class="rinst">' + C.esc(i.uni.n) + '</div>' +
          '<div class="rbranch">' + C.esc(i.program) + '</div>' +
          '<div class="rmeta"><span class="tag t-' + i.uni.t + '">' + C.esc(C.typeLabel(i.uni.t)) + '</span>' +
          (i.stream ? '<span class="tag">' + C.esc(i.stream) + '</span>' : '') +
          (i.uni.st ? '<span class="tag">' + C.esc(i.uni.st) + '</span>' : '') + '</div>' +
          renderTrend(i.trend) + '</div>' +
          '<div class="rrank"><b>' + C.fmt(i.close) + '</b><small>' + result.latestYear + ' closing score</small></div>' +
          '</li>';
      }).join('');
      var more = items.length > 60 ? '<p class="more">+ ' + (items.length - 60) + ' more in this band</p>' : '';
      return '<section class="band b-' + band + '"><h3><span class="bdot"></span>' + BANDS[band].label +
        ' <em>' + items.length + '</em></h3><p class="bhint">' + BANDS[band].hi + '</p>' +
        '<ul class="rows">' + rows + '</ul>' + more + '</section>';
    }).join('');

    var counts = ['safe', 'target', 'reach'].map(function (b) {
      return shown.filter(function (i) { return i.band === b; }).length;
    });
    $('summary').innerHTML = 'Based on <b>' + result.latestYear + '</b> closing scores: ' +
      '<b>' + counts[0] + '</b> safe, <b>' + counts[1] + '</b> target, <b>' + counts[2] + '</b> reach.';

    var waText = 'Hi, I used the Lume Live CUET college predictor. My CUET score is ' +
      C.fmt(input.score) + ' (' + input.category +
      (input.stream && input.stream !== 'Any' ? ', ' + input.stream : '') + '). I would like help choosing programmes.';
    $('waCta').href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent(waText);

    $('resultsWrap').hidden = false;
    if (window.gtag) {
      gtag('event', 'cuet_predictor_result', { safe: counts[0], target: counts[1], reach: counts[2] });
    }
    $('resultsWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function setStatus(msg, kind) {
    var el = $('status');
    el.textContent = msg || '';
    el.className = 'status' + (kind ? ' ' + kind : '');
    el.hidden = !msg;
  }

  var FALLBACK = {
    pending: {
      head: 'This year’s CUET cutoffs aren’t loaded yet',
      body: 'Central universities release their CUET closing scores after the CSAS / university ' +
            'counselling rounds, and we only put them here once we have checked them against each ' +
            'university’s own published list. Rather than show you a guess, we’d rather look at ' +
            'your score with you directly.'
    },
    network: {
      head: 'We couldn’t load the cutoff data',
      body: 'This is usually a connection problem and clears on a retry. If it keeps happening, ' +
            'send us your score and we’ll work through the options with you.'
    }
  };

  function showFallback(kind) {
    var copy = FALLBACK[kind] || FALLBACK.network;
    var el = $('status');
    el.className = 'status notice';
    el.hidden = false;
    el.innerHTML =
      '<strong class="notice-head"></strong>' +
      '<span class="notice-body"></span>' +
      '<span class="notice-actions">' +
        '<a class="notice-btn" href="https://wa.me/' + WA + '?text=' +
          encodeURIComponent('Hi, I used the CUET college predictor on your site. My score is ') +
        '" rel="noopener">Ask about my score on WhatsApp</a>' +
        '<a class="notice-link" href="cuet-admission-process.html">How CUET admission works</a>' +
      '</span>';
    el.querySelector('.notice-head').textContent = copy.head;
    el.querySelector('.notice-body').textContent = copy.body;
  }

  function readInput() {
    var score = C.parseScoreInput($('score').value);
    if (score.error) return { error: 'That CUET score does not look right. Enter it as a number, e.g. 650.' };
    if (score.value == null) return { error: 'Enter your CUET score to see your options.' };

    var types = [];
    ['CENTRAL', 'STATE', 'DEEMED', 'PRIVATE'].forEach(function (t) {
      var box = $('t' + t);
      if (box && box.checked) types.push(t);
    });

    return {
      score: score.value,
      category: $('category').value,
      stream: $('stream').value || 'Any',
      domicile: $('domicile').value || null,
      types: types
    };
  }

  function run() {
    var input = readInput();
    if (input.error) { setStatus(input.error, 'err'); return; }

    setStatus('Loading published cutoffs…');
    C.loadManifest({ sample: SAMPLE })
      .then(function () {
        setStatus('');
        var result = C.buildOptions(input, { types: input.types });
        render(result, input);
      })
      .catch(function (e) {
        if (window.console && console.warn) console.warn('[cuet-predictor]', e && e.message);
        showFallback(e && e.code === 'NO_DATASET' ? 'pending' : 'network');
        $('resultsWrap').hidden = true;
      });
  }

  function populateStates() {
    var sel = $('domicile');
    var states = {
      AN: 'Andaman and Nicobar', AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam',
      BR: 'Bihar', CH: 'Chandigarh', CT: 'Chhattisgarh', DL: 'Delhi', GA: 'Goa', GJ: 'Gujarat',
      HR: 'Haryana', HP: 'Himachal Pradesh', JK: 'Jammu and Kashmir', JH: 'Jharkhand',
      KA: 'Karnataka', KL: 'Kerala', MP: 'Madhya Pradesh', MH: 'Maharashtra', MN: 'Manipur',
      ML: 'Meghalaya', MZ: 'Mizoram', NL: 'Nagaland', OD: 'Odisha', PB: 'Punjab', PY: 'Puducherry',
      RJ: 'Rajasthan', SK: 'Sikkim', TN: 'Tamil Nadu', TG: 'Telangana', TR: 'Tripura',
      UP: 'Uttar Pradesh', UT: 'Uttarakhand', WB: 'West Bengal'
    };
    Object.keys(states)
      .map(function (code) { return { code: code, name: states[code] }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); })
      .forEach(function (e) {
        var opt = document.createElement('option');
        opt.value = e.code;
        opt.textContent = e.name;
        sel.appendChild(opt);
      });
  }

  document.addEventListener('DOMContentLoaded', function () {
    populateStates();
    $('predictForm').addEventListener('submit', function (e) { e.preventDefault(); run(); });

    if (SAMPLE) {
      var b = document.createElement('div');
      b.className = 'sample-banner';
      b.textContent = 'Preview mode — showing sample, non-official cutoff data for layout testing only.';
      document.body.insertBefore(b, document.body.firstChild);
    }
  });
})();
