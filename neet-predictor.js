/* Lume Live — NEET college predictor page controller.
 *
 * Reads the form, asks NeetData to band the colleges, and renders safe / target / reach.
 * Keeps no cutoff logic of its own — that all lives in neet-data.js.
 */
(function () {
  'use strict';

  var N = window.NeetData;
  var WA = '917015671280';
  var SKU = 'predictor-unlock';
  var PRICE = 199;
  var SAMPLE = /[?&]sample=1\b/.test(location.search);
  /* A dev-only bypass to preview the unlocked list. Honoured ONLY alongside
     ?sample=1, which already loads non-official preview data — so it can never
     unlock the real paid list on the live tool. */
  var previewUnlock = SAMPLE && /[?&]unlock=1\b/.test(location.search);

  var state = { lastResult: null, lastInput: null };

  var $ = function (id) { return document.getElementById(id); };

  var BANDS = {
    safe: { label: 'Safe', hi: 'Comfortably within last year’s closing rank' },
    target: { label: 'Target', hi: 'Around last year’s closing rank' },
    reach: { label: 'Reach', hi: 'Just beyond last year’s closing rank' }
  };

  function renderTrend(trend) {
    if (trend.length < 2) return '';
    return '<div class="trend">Closing rank: ' + trend.map(function (t) {
      return '<span class="ty">' + t.year + '</span> ' + N.fmt(t.close);
    }).join(' · ') + '</div>';
  }

  /* ------------------------------------------------------------- gating -- */

  /* The full list is paid. We only ever reach the paywall once real colleges
     have been computed — an empty result or a missing dataset is shown for
     free, so the unlock can never charge for nothing. */
  function gateAndRender(result, input) {
    state.lastResult = result;
    state.lastInput = input;
    var shown = result.options.filter(function (o) { return o.band && o.band !== 'out'; });

    if (!shown.length) { renderFull(result, input); return; }      /* nothing to sell */
    if (previewUnlock) { renderFull(result, input); return; }      /* dev preview only */

    renderLocked(result, input, shown);

    /* Already paid (this session or a past one)? Verify against Cashfree —
       the source of truth — and swap in the full list if it checks out. */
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
    $('summary').innerHTML = 'Based on <b>' + result.latestYear + '</b> closing ranks, we found <b>' + total +
      '</b> colleges for your rank: <b>' + counts[0] + '</b> safe, <b>' + counts[1] + '</b> target, <b>' +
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
          '<h3>Unlock your full college list</h3>' +
          '<p class="pw-sub">You matched <b>' + total + '</b> colleges. See exactly which ones, in the order that matters for counselling.</p>' +
          '<ul>' +
            '<li>All ' + total + ' colleges by name, grouped Safe / Target / Reach</li>' +
            '<li>Exact closing ranks and year-on-year trend for each</li>' +
            '<li>Guidance on which to place first when you fill choices</li>' +
            '<li>One payment unlocks the CUET predictor too</li>' +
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

    var waText = 'Hi, I used the Lume Live NEET college predictor. My rank is ' + N.fmt(input.rank) +
      ' (' + input.category + '). I matched ' + total + ' colleges and want help choosing.';
    $('pwWa').href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent(waText);

    $('pwUnlock').addEventListener('click', function () { startCheckout(input, total); });
    $('resultsWrap').hidden = false;
    if (window.gtag) gtag('event', 'neet_predictor_locked', { matches: total });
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
    if (window.gtag) gtag('event', 'neet_predictor_checkout', { matches: total });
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
        '<p>Nothing in the published data falls within reach of that rank for the filters you chose. ' +
        'Try widening the college types or quota, or re-check the rank and category you entered.</p></div>';
      $('resultsWrap').hidden = false;
      return;
    }

    host.innerHTML = ['safe', 'target', 'reach'].map(function (band) {
      var items = shown.filter(function (i) { return i.band === band; });
      if (!items.length) return '';
      var rows = items.slice(0, 60).map(function (i) {
        return '<li class="row">' +
          '<div class="rmain"><div class="rinst">' + N.esc(i.college.n) + '</div>' +
          '<div class="rbranch">' + N.esc(i.course) + '</div>' +
          '<div class="rmeta"><span class="tag t-' + i.college.t + '">' + N.esc(N.typeLabel(i.college.t)) + '</span>' +
          '<span class="tag">' + N.esc(N.quotaLabel(i.quota)) + '</span>' +
          (i.college.st ? '<span class="tag">' + N.esc(i.college.st) + '</span>' : '') + '</div>' +
          renderTrend(i.trend) + '</div>' +
          '<div class="rrank"><b>' + N.fmt(i.close) + '</b><small>' + result.latestYear + ' closing AIR</small></div>' +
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
    $('summary').innerHTML = 'Based on <b>' + result.latestYear + '</b> closing ranks: ' +
      '<b>' + counts[0] + '</b> safe, <b>' + counts[1] + '</b> target, <b>' + counts[2] + '</b> reach.';

    var waText = 'Hi, I used the Lume Live NEET college predictor. My NEET All India Rank is ' +
      N.fmt(input.rank) + ' (' + input.category +
      (input.domicile ? ', domicile ' + input.domicile : '') + '). I would like help choosing colleges.';
    $('waCta').href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent(waText);

    offerReport(result, input, shown);
    $('resultsWrap').hidden = false;
    if (window.gtag) {
      gtag('event', 'neet_predictor_result', { safe: counts[0], target: counts[1], reach: counts[2] });
    }
    $('resultsWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* Hand the unlocked list to the printable report page via localStorage, and add a
     download button above the results. Preview flags are passed through so a sample
     preview opens a sample report. */
  function reportPayload(result, input, shown) {
    function slim(band) {
      return shown.filter(function (i) { return i.band === band; }).map(function (i) {
        return {
          name: i.college.n, sub: i.course,
          tags: N.typeLabel(i.college.t) + ' · ' + N.quotaLabel(i.quota) + (i.college.st ? ' · ' + i.college.st : ''),
          close: i.close, trend: i.trend
        };
      });
    }
    return {
      exam: 'NEET', generatedAt: new Date().toISOString().slice(0, 10), latestYear: result.latestYear,
      input: { rank: input.rank, category: input.category, quota: input.quota, domicile: input.domicile, course: input.course },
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
      if (window.gtag) gtag('event', 'neet_report_open');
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

  /* The two ways this tool can fail to answer, written for a student and a parent rather
     than for whoever maintains the data. Both keep a way forward on screen. The markup is a
     fixed template — nothing from the page or the error is interpolated into it. */
  var FALLBACK = {
    pending: {
      head: 'This year’s NEET cutoffs aren’t loaded yet',
      body: 'MCC and the state counselling bodies publish their closing ranks in rounds through ' +
            'the season, and we only put them here once we have checked them against the official ' +
            'archives. Rather than show you a guess on something this important, we’d rather look ' +
            'at your rank with you directly.'
    },
    network: {
      head: 'We couldn’t load the cutoff data',
      body: 'This is usually a connection problem and clears on a retry. If it keeps happening, ' +
            'send us your rank and we’ll work through the options with you.'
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
          encodeURIComponent('Hi, I used the NEET college predictor on your site. My rank is ') +
        '" rel="noopener">Ask about my rank on WhatsApp</a>' +
        '<a class="notice-link" href="neet-counselling-process.html">How NEET counselling works</a>' +
      '</span>';
    el.querySelector('.notice-head').textContent = copy.head;
    el.querySelector('.notice-body').textContent = copy.body;
  }

  function readInput() {
    var rank = N.parseRankInput($('rank').value);
    if (rank.error) return { error: 'That NEET rank does not look right. Enter your All India Rank as a number, e.g. 45200.' };
    if (rank.value == null) return { error: 'Enter your NEET All India Rank to see your options.' };

    if ($('quota').value === 'STATE' && !$('domicile').value) {
      return { error: 'State Quota seats depend on your home state — pick your domicile, or switch to All India Quota.' };
    }

    var types = [];
    ['AIIMS', 'GOVT', 'CENTRAL', 'DEEMED', 'PRIVATE'].forEach(function (t) {
      var box = $('t' + t);
      if (box && box.checked) types.push(t);
    });

    return {
      rank: rank.value,
      category: $('category').value,
      quota: $('quota').value,
      domicile: $('domicile').value || null,
      course: $('course').value || null,
      types: types
    };
  }

  function run() {
    var input = readInput();
    if (input.error) { setStatus(input.error, 'err'); return; }

    setStatus('Loading published cutoffs…');
    N.loadManifest({ sample: SAMPLE })
      .then(function () {
        setStatus('');
        var result = N.buildOptions(input, { types: input.types });
        gateAndRender(result, input);
      })
      .catch(function (e) {
        if (window.console && console.warn) console.warn('[neet-predictor]', e && e.message);
        showFallback(e && e.code === 'NO_DATASET' ? 'pending' : 'network');
        $('resultsWrap').hidden = true;
      });
  }

  /* Domicile only matters for the 85% State Quota; dim it when the student is on AIQ. */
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

    var quota = $('quota');
    var domRow = $('domicileRow');
    function syncDom() { domRow.classList.toggle('dim', quota.value === 'AIQ'); }
    quota.addEventListener('change', syncDom);
    syncDom();

    /* When a payment completes in the on-page modal, re-render the list the
       student was looking at — no reload, so we swap the locked view for the
       full one in place. */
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
