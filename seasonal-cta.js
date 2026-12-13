/* ──────────────────────────────────────────────────────────────────────────
   Lume Live — shared sticky "Book a session" CTA for seasonal landing pages
   (board results, stream selection, admission counselling, etc.)

   Honest conversion helper: a slim, dismissible action bar that slides up
   AFTER the reader has scrolled past the hero, giving every page a persistent
   low-friction path to book — without blocking the hero CTA, and with no
   countdowns, fake scarcity or other manipulation. Dismissal is remembered
   for the visit. Load with a single <script src="seasonal-cta.js" defer>.

   Customise per page (optional) with data attributes on the <script> tag:
     data-wa-text="…"   WhatsApp prefilled message (defaults to a page-aware line)
     data-label="…"     short line shown beside the buttons on wider screens
────────────────────────────────────────────────────────────────────────── */
(function () {
  "use strict";
  if (window.__lumeSeasonalCta) return;           // guard against double-load
  window.__lumeSeasonalCta = true;

  var WA_NUMBER = "917015671280";
  var cfg = (document.currentScript && document.currentScript.dataset) || {};
  var STORE_KEY = "lumeSeasonalCtaDismissed";

  // Respect a prior dismissal for this browsing session.
  try { if (sessionStorage.getItem(STORE_KEY) === "1") return; } catch (e) {}

  // Page-aware WhatsApp message (used if none supplied).
  var pageName = (document.title || "").split("|")[0].trim() || "your page";
  var waText = cfg.waText ||
    ("Hello Lume Live! I was reading \"" + pageName +
     "\" and would like guidance on the next step. Please help me book a session.");
  var waHref = "https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(waText);
  var label = cfg.label || "Talk to a qualified counsellor";

  var css = '' +
    '.lsc-bar{position:fixed;left:0;right:0;bottom:0;z-index:60;' +
      'background:rgba(255,255,255,.97);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);' +
      'border-top:1px solid rgba(13,27,64,.1);box-shadow:0 -6px 24px rgba(13,27,64,.1);' +
      'padding:10px env(safe-area-inset-right,12px) calc(10px + env(safe-area-inset-bottom,0)) env(safe-area-inset-left,12px);' +
      'display:flex;align-items:center;gap:10px;justify-content:center;flex-wrap:nowrap;' +
      'transform:translateY(120%);transition:transform .35s cubic-bezier(.2,.7,.2,1)}' +
    '.lsc-bar.lsc-show{transform:translateY(0)}' +
    '.lsc-txt{font:700 .86rem/1.3 Inter,system-ui,sans-serif;color:#16213E;margin-right:auto;display:none}' +
    '.lsc-btn{display:inline-flex;align-items:center;gap:7px;border-radius:999px;' +
      'font:800 .9rem/1 Inter,system-ui,sans-serif;text-decoration:none;padding:12px 18px;white-space:nowrap;' +
      'transition:filter .2s,transform .2s}' +
    '.lsc-btn:hover{filter:brightness(1.06);transform:translateY(-1px)}' +
    '.lsc-book{background:linear-gradient(135deg,#E0A838,#F6C85A);color:#20205A;box-shadow:0 8px 20px rgba(224,168,56,.34)}' +
    '.lsc-wa{background:#1EAE5C;color:#fff}' +
    '.lsc-x{flex:0 0 auto;border:0;background:transparent;color:#8792a6;font-size:1.25rem;line-height:1;' +
      'cursor:pointer;padding:6px 4px;margin-left:2px}' +
    '.lsc-x:hover{color:#16213E}' +
    'body.lsc-pad{padding-bottom:72px}' +
    '@media(min-width:620px){.lsc-bar{justify-content:center}.lsc-txt{display:block}' +
      '.lsc-bar{padding-left:20px;padding-right:20px}body.lsc-pad{padding-bottom:0}}' +
    '@media(prefers-reduced-motion:reduce){.lsc-bar{transition:none}}';

  function build() {
    var style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);

    var bar = document.createElement("div");
    bar.className = "lsc-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Book a counselling session");
    bar.innerHTML =
      '<span class="lsc-txt">' + escapeHtml(label) + '</span>' +
      '<a class="lsc-btn lsc-book" href="book-session.html">📅 Book a session</a>' +
      '<a class="lsc-btn lsc-wa" href="' + waHref + '" target="_blank" rel="noopener">💬 WhatsApp</a>' +
      '<button class="lsc-x" type="button" aria-label="Dismiss">×</button>';
    document.body.appendChild(bar);

    bar.querySelector(".lsc-x").addEventListener("click", function () {
      bar.classList.remove("lsc-show");
      document.body.classList.remove("lsc-pad");
      try { sessionStorage.setItem(STORE_KEY, "1"); } catch (e) {}
      setTimeout(function () { bar.remove(); }, 400);
    });

    // Light analytics hook (no-op if gtag absent).
    bar.addEventListener("click", function (e) {
      var a = e.target.closest("a");
      if (a && window.gtag) {
        window.gtag("event", "seasonal_cta_click",
          { event_category: "conversion", event_label: a.classList.contains("lsc-wa") ? "whatsapp" : "book" });
      }
    });

    var shown = false;
    function maybeShow() {
      if (shown) return;
      if (window.scrollY > 420 || (window.innerHeight + window.scrollY) >= document.body.scrollHeight - 600) {
        shown = true;
        bar.classList.add("lsc-show");
        document.body.classList.add("lsc-pad");
        window.removeEventListener("scroll", maybeShow);
      }
    }
    window.addEventListener("scroll", maybeShow, { passive: true });
    maybeShow();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", build);
  } else {
    build();
  }
})();
