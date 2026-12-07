/* Lume Live — CUET college predictor page controller.
 *
 * Reads the form, asks CuetData to band the programmes by score, and renders safe / target /
 * reach. All the scoring logic lives in cuet-data.js.
 */
(function () {
  'use strict';

  var C = window.CuetData;
  var WA = '917015671280';
  var SKU = 'predictor-unlock';
  var PRICE = 199;
  var SAMPLE = /[?&]sample=1\b/.test(location.search);
  /* Dev-only preview bypass, honoured ONLY alongside ?sample=1 (non-official
     data) so it can never unlock the real paid list on the live tool. */
  var previewUnlock = SAMPLE && /[?&]unlock=1\b/.test(location.search);

  var state = { lastResult: null, lastInput: null };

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

  /* ------------------------------------------------------------- gating -- */

  /* The full list is paid. We only reach the paywall once real programmes have
     been computed — an empty result or a missing dataset is shown for free, so
     the unlock can never charge for nothing. */
  function gateAndRender(result, input) {
    state.lastResult = result;
    state.lastInput = input;
    var shown = result.options.filter(function (o) { return o.band && o.band !== 'out'; });

    if (!shown.length) { renderFull(result, input); return; }
    if (previewUnlock) { renderFull(result, input); return; }

    renderLocked(result, input, shown);

    if (typeof window.lumeCashfreeVerifyAccess === 'function') {
      window.lumeCashfreeVerifyAccess(SKU).then(function (ok) {
        if (ok && state.lastResult === result) renderFull(result, input);
      }).catch(function () {});
    } else if (window.lumeCashfreeHasAccess && window.lumeCashfreeHasAccess(SKU)) {
      renderFull(result, input);
    }
  }

  function renderLocked(result, input, shown) {
    var counts = ['safe', 'target', 'reach'].map(function (b) {
      return shown.filter(function (i) { return i.band === b; }).length;
    });
    var total = shown.length;
    $('summary').innerHTML = 'Based on <b>' + result.latestYear + '</b> closing scores, we found <b>' + total +
      '</b> programmes for your score: <b>' + counts[0] + '</b> safe, <b>' + counts[1] + '</b> target, <b>' +
      counts[2] + '</b> reach. Unlock the full list to see which ones.';

    var ghostCount = Math.max(3, Math.min(5, total));
    var ghosts = '';
    for (var i = 0; i < ghostCount; i++) {
      ghosts += '<li class="ghost"><div><div class="gline g1"></div><div class="gline g2"></div></div><div class="gr"></div></li>';
    }

    $('results').innerHTML =
      '<div class="locked">' +
        '<ul class="ghost-list" aria-hidden="true">' + ghosts + '</ul>' +
        '<div class="paywall">' +
          '<span class="pw-tag">Full list locked</span>' +
          '<h3>Unlock your full programme list</h3>' +
          '<p class="pw-sub">You matched <b>' + total + '</b> programmes. See exactly which ones, in the order that matters.</p>' +
          '<ul>' +
            '<li>All ' + total + ' programmes by name, grouped Safe / Target / Reach</li>' +
            '<li>Exact closing scores and year-on-year trend for each</li>' +
            '<li>Guidance on which to place first when you fill preferences</li>' +
            '<li>One payment unlocks the NEET predictor too</li>' +
          '</ul>' +
          '<div class="pw-price"><b>₹' + PRICE + '</b><span>one-time · lifetime access</span></div>' +
          '<div class="pw-fields">' +
            '<input id="pwName" type="text" autocomplete="name" placeholder="Your name">' +
            '<input id="pwPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="Mobile number">' +
            '<input id="pwEmail" class="pw-full" type="email" autocomplete="email" placeholder="Email (for your receipt)">' +
          '</div>' +
          '<div class="pw-err" id="pwErr"></div>' +
          '<button class="btn gold block" id="pwUnlock" type="button">Unlock full list — ₹' + PRICE + '</button>' +
          '<div class="pw-reassure">Secure payment via Cashfree · UPI, cards, net-banking · instant unlock</div>' +
          '<a class="pw-alt" id="pwWa" href="https://wa.me/' + WA + '">Prefer to talk first? Message us on WhatsApp</a>' +
        '</div>' +
      '</div>';

    var waText = 'Hi, I used the Lume Live CUET college predictor. My score is ' + C.fmt(input.score) +
      ' (' + input.category + '). I matched ' + total + ' programmes and want help choosing.';
    $('pwWa').href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent(waText);

    $('pwUnlock').addEventListener('click', function () { startCheckout(input, total); });
    $('resultsWrap').hidden = false;
    if (window.gtag) gtag('event', 'cuet_predictor_locked', { matches: total });
    $('resultsWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function startCheckout(input, total) {
    var phone = ($('pwPhone').value || '').replace(/[\s-]/g, '');
    if (!/^\+?\d{10,13}$/.test(phone)) {
      $('pwErr').textContent = 'Enter a valid mobile number so we can confirm your unlock.';
      return;
    }
    $('pwErr').textContent = '';
    if (typeof window.lumeCashfreePay !== 'function') {
      $('pwErr').textContent = 'Checkout is still loading — please try again in a few seconds.';
      return;
    }
    if (window.gtag) gtag('event', 'cuet_predictor_checkout', { matches: total });
    window.lumeCashfreePay({
      sku: SKU,
      amount: PRICE,
      label: 'NEET & CUET College Predictor — Full List Unlock',
      customerName: $('pwName').value,
      customerPhone: phone,
      customerEmail: $('pwEmail').value
    });
  }

  /* --------------------------------------------------------------- view -- */

  function renderFull(result, input) {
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

    offerReport(result, input, shown);
    $('resultsWrap').hidden = false;
    if (window.gtag) {
      gtag('event', 'cuet_predictor_result', { safe: counts[0], target: counts[1], reach: counts[2] });
    }
    $('resultsWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* Hand the unlocked list to the printable report page via localStorage, and add a
     download button above the results. Preview flags pass through. */
  function reportPayload(result, input, shown) {
    function slim(band) {
      return shown.filter(function (i) { return i.band === band; }).map(function (i) {
        return {
          name: i.uni.n, sub: i.program,
          tags: C.typeLabel(i.uni.t) + (i.stream ? ' · ' + i.stream : '') + (i.uni.st ? ' · ' + i.uni.st : ''),
          close: i.close, trend: i.trend
        };
      });
    }
    return {
      exam: 'CUET-UG', generatedAt: new Date().toISOString().slice(0, 10), latestYear: result.latestYear,
      input: { score: input.score, category: input.category, stream: input.stream, domicile: input.domicile },
      bands: { safe: slim('safe'), target: slim('target'), reach: slim('reach') }
    };
  }

  function offerReport(result, input, shown) {
    var bar = document.createElement('div');
    bar.className = 'report-cta';
    bar.innerHTML = '<button class="btn gold block" id="dlReport" type="button">⬇ Download your shortlist report (PDF)</button>';
    $('results').insertBefore(bar, $('results').firstChild);
    $('dlReport').addEventListener('click', function () {
      try { localStorage.setItem('lume.predictor.report', JSON.stringify(reportPayload(result, input, shown))); } catch (e) {}
      if (window.gtag) gtag('event', 'cuet_report_open');
      var q = SAMPLE ? ('?sample=1' + (previewUnlock ? '&unlock=1' : '')) : '';
      window.open('predictor-report.html' + q, '_blank');
    });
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
        gateAndRender(result, input);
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

    window.addEventListener('lume:access-restored', function () {
      if (state.lastResult) renderFull(state.lastResult, state.lastInput);
    });

    if (SAMPLE) {
      var b = document.createElement('div');
      b.className = 'sample-banner';
      b.textContent = 'Preview mode — showing sample, non-official cutoff data for layout testing only.';
      document.body.insertBefore(b, document.body.firstChild);
    }
  });
})();
