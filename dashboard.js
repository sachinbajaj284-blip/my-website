/* ------------------------------------------------------------------------- *
   Lume Live — student dashboard
   A thin, honest view over what the account already knows:
     • sign-in state (lume-auth.js / window.lumeAccount)
     • paid purchases      (server-verified via /api/cashfree/restore-access)
     • the last college prediction the student generated (localStorage)
     • their saved JoSAA choice list (localStorage)
   It invents nothing: every panel either shows real data or a plain
   "nothing here yet" with a link to go make some.
 * ------------------------------------------------------------------------- */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function show(el) { if (el) el.classList.remove('hidden'); }
  function hide(el) { if (el) el.classList.add('hidden'); }

  /* Display-only labels for the SKUs the restore endpoint can return.
     Prices stay server-side; these are just friendly names. Anything not
     listed falls back to a tidied version of the sku itself. */
  var SKU_LABELS = {
    'student-full-report': 'Full Clarity Report',
    'lume-lens-working-profile': 'Lume Lens Working Profile',
    'parents-handbook': 'Parents Career Handbook',
    'predictor-unlock': 'NEET & CUET Predictor — Full List',
    'career-intelligence-roadmap': 'Career Intelligence Roadmap',
    'stream-clarity-session': 'Stream Clarity Session',
    'career-direction-session': 'Career Direction Session',
    'wellness-session': '1:1 Mental Health Session',
    'career-session': 'Career Counselling Session',
    'senior-clinician-session': 'Senior Clinician 1:1 Session',
    'career-clarity-pack': 'Career Clarity Pack',
    'complete-clarity-program': 'Complete Clarity Program',
    'mental-health-support-plan': 'Mental Health Support Plan',
    'industry-expert-session': 'Talk to an Industry Expert'
  };
  /* SKUs that open a tool/report the student can jump straight back into. */
  var SKU_LINKS = {
    'predictor-unlock': { href: 'predictor-report.html', cta: 'Open report' },
    'student-full-report': { href: 'book-session.html', cta: 'View' },
    // These include the Full Clarity Report.
    'career-direction-session': { href: 'full-clarity-report.html', cta: 'Open report' },
    'career-intelligence-roadmap': { href: 'full-clarity-report.html', cta: 'Open report' }
  };
  function skuLabel(sku) {
    if (SKU_LABELS[sku]) return SKU_LABELS[sku];
    return String(sku || 'Purchase').replace(/[-_]+/g, ' ').replace(/\b\w/g, function (m) { return m.toUpperCase(); });
  }
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  /* ----------------------------------------------------------- identity -- */

  function initials(user) {
    var n = (user && user.displayName) || '';
    if (n) {
      var parts = n.trim().split(/\s+/);
      return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
    }
    var id = (user && (user.email || user.phoneNumber)) || 'L';
    return id.replace(/[^A-Za-z0-9]/g, '').slice(0, 1).toUpperCase() || 'L';
  }

  function renderSignedIn(user) {
    hide($('signinCard'));
    show($('whoCard'));
    var btn = $('signOutBtn'); if (btn) btn.hidden = false;

    $('avatar').textContent = initials(user);
    $('whoName').textContent = user.displayName || 'Your account';
    $('whoId').textContent = user.phoneNumber || user.email || '';
    var sub = $('heroSub');
    if (sub) sub.textContent = user.displayName
      ? 'Welcome back, ' + user.displayName.split(/\s+/)[0] + '.'
      : 'Welcome back.';
  }

  function renderSignedOut() {
    hide($('whoCard'));
    show($('signinCard'));
    var btn = $('signOutBtn'); if (btn) btn.hidden = true;
    renderPurchasesSignedOut();
  }

  /* ---------------------------------------------------------- purchases -- */

  function renderPurchasesSignedOut() {
    $('purchBody').innerHTML =
      '<div class="empty"><b>Sign in to see your purchases</b>' +
      'Reports, unlocks and sessions are tied to your account. Sign in with the number or email you paid with.</div>';
    hide($('restoreLink'));
  }

  function renderPurchases(access) {
    var link = $('restoreLink');
    if (link) { show(link); }
    if (!access || !access.length) {
      $('purchBody').innerHTML =
        '<div class="empty"><b>Nothing purchased yet</b>' +
        'When you unlock a predictor or book a session, it will show up here. ' +
        '<a href="neet-college-predictor.html">Try the NEET predictor →</a></div>';
      return;
    }
    var html = '<ul class="plist">';
    access.forEach(function (a) {
      var lnk = SKU_LINKS[a.sku];
      var meta = fmtDate(a.grantedAt);
      html += '<li class="prow"><div class="pl"><b>' + esc(skuLabel(a.sku)) + '</b>' +
        (meta ? '<span>Unlocked ' + esc(meta) + '</span>' : '') + '</div>' +
        (lnk
          ? '<a class="btn teal sm" href="' + lnk.href + '">' + esc(lnk.cta) + '</a>'
          : '<span class="pill">Active</span>') +
        '</li>';
    });
    html += '</ul>';
    $('purchBody').innerHTML = html;
  }

  function loadPurchases() {
    $('purchBody').innerHTML = '<div class="loading">Checking your account…</div>';
    var acct = window.lumeAccount;
    if (!acct || typeof acct.token !== 'function') { renderPurchasesSignedOut(); return; }
    acct.token().then(function (idToken) {
      if (!idToken) { renderPurchasesSignedOut(); return; }
      return fetch('/api/cashfree/restore-access', {
        method: 'POST', headers: { 'Authorization': 'Bearer ' + idToken }
      }).then(function (res) {
        return res.json().then(function (data) { return { res: res, data: data }; });
      }).then(function (r) {
        if (!r.res.ok || !r.data || r.data.ok === false) {
          // 403 with no access is the common "signed in, bought nothing" case.
          renderPurchases([]);
          return;
        }
        renderPurchases(Array.isArray(r.data.access) ? r.data.access : []);
      });
    }).catch(function () {
      $('purchBody').innerHTML =
        '<div class="empty"><b>Could not check right now</b>' +
        'We could not reach the server. Refresh in a moment, or message us on WhatsApp.</div>';
    });
  }

  /* --------------------------------------------------------- prediction -- */

  function renderPrediction() {
    var raw;
    try { raw = JSON.parse(localStorage.getItem('lume.predictor.report') || 'null'); } catch (e) { raw = null; }
    if (!raw || !raw.bands) { hide($('predCard')); return; }

    var b = raw.bands;
    var safe = (b.safe || []).length, target = (b.target || []).length, reach = (b.reach || []).length;
    if (!(safe + target + reach)) { hide($('predCard')); return; }

    var inp = raw.input || {};
    var bits = [];
    if (raw.exam) bits.push(esc(raw.exam));
    if (inp.rank != null) bits.push('Rank ' + esc(inp.rank));
    if (inp.score != null) bits.push('Score ' + esc(inp.score));
    if (inp.category) bits.push(esc(String(inp.category).toUpperCase()));
    if (inp.domicile) bits.push(esc(inp.domicile));
    var when = fmtDate(raw.generatedAt);

    $('predBody').innerHTML =
      '<div class="meta">' + bits.join(' · ') + (when ? ' · generated ' + esc(when) : '') + '</div>' +
      '<div class="bands">' +
        '<div class="band safe"><div class="num">' + safe + '</div><div class="lab">Safe</div></div>' +
        '<div class="band target"><div class="num">' + target + '</div><div class="lab">Target</div></div>' +
        '<div class="band reach"><div class="num">' + reach + '</div><div class="lab">Reach</div></div>' +
      '</div>' +
      '<div class="actions">' +
        '<a class="btn gold sm" href="predictor-report.html">Open full report →</a>' +
        '<a class="btn teal sm" href="' + (raw.exam === 'CUET-UG' ? 'cuet-college-predictor.html' : 'neet-college-predictor.html') + '">Run again</a>' +
      '</div>';

    var reopen = $('predReopen');
    if (reopen) reopen.setAttribute('href', 'predictor-report.html');
    show($('predCard'));
  }

  /* ------------------------------------------------------ josaa choices -- */

  function renderJosaa() {
    var raw;
    try { raw = JSON.parse(localStorage.getItem('lume.josaa.choices') || 'null'); } catch (e) { raw = null; }
    var keys = raw && Array.isArray(raw.keys) ? raw.keys : [];
    if (!keys.length) { hide($('josaaCard')); return; }
    $('josaaBody').innerHTML = '<b style="color:var(--navy)">' + keys.length +
      '</b> college choice' + (keys.length === 1 ? '' : 's') + ' saved and ordered. Open to edit or export your list.';
    show($('josaaCard'));
  }

  /* --------------------------------------------------------------- wire -- */

  function wireButtons() {
    var si = $('signinBtn');
    if (si) si.addEventListener('click', function () {
      var acct = window.lumeAccount;
      if (acct && typeof acct.prompt === 'function') acct.prompt('signin');
      else if (typeof window.openAuth === 'function') window.openAuth('signin');
    });

    var so = $('signOutBtn');
    if (so) so.addEventListener('click', function () {
      if (window.firebaseAuth && typeof window.firebaseAuth.signOut === 'function') {
        window.firebaseAuth.signOut().then(function () { location.reload(); }).catch(function () { location.reload(); });
      } else if (typeof window.openAuth === 'function') {
        window.openAuth('account');
      }
    });

    var rl = $('restoreLink');
    if (rl) rl.addEventListener('click', function (e) {
      e.preventDefault();
      if (typeof window.lumeCashfreeRestoreAccessPrompt === 'function') window.lumeCashfreeRestoreAccessPrompt();
    });
  }

  function hydrateAccount() {
    var acct = window.lumeAccount;
    if (!acct || typeof acct.ready !== 'function') { renderSignedOut(); return; }
    acct.ready().then(function (user) {
      if (user) { renderSignedIn(user); loadPurchases(); }
      else { renderSignedOut(); }
    }).catch(function () { renderSignedOut(); });

    // Re-render once a sign-in completes in the modal.
    if (typeof acct.onSignIn === 'function') {
      acct.onSignIn(function (user) { if (user) { renderSignedIn(user); loadPurchases(); } });
    }
  }

  // A fresh server-side restore (e.g. "paid on another device") re-fires this.
  window.addEventListener('lume:access-restored', function () {
    if (window.lumeAccount && window.lumeAccount.current && window.lumeAccount.current()) loadPurchases();
  });

  function init() {
    wireButtons();
    renderPrediction();
    renderJosaa();
    hydrateAccount();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
