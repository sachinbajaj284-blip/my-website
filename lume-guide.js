/* ==================================================================
   Lume Live — guide-page engagement (lume-guide.js)
   ------------------------------------------------------------------
   Loaded on every guide page that carries a paid offer (.offer-box).
   tools/guide-engage.mjs adds the tag; this file does three things:

   1. Reading history, kept on this device only. The slugs of guides
      this browser has opened are stored in localStorage (no names, no
      emails, nothing sent anywhere). "Related guides" links the reader
      has already opened get a small "Read" tick, so the next unread
      guide is easy to spot.

   2. A slim next-step bar. Once the reader is about a third of the way
      down, a dismissible bar offers the same paid next step as the
      page's own offer box — never a different product, a countdown or
      fake scarcity. It hides while the offer box or the free-worksheet
      form is on screen (no double pitch), waits for the cookie-consent
      prompt to be answered, and stays away for the rest of the visit
      once closed. Readers who have opened three or more guides see a
      line that says so, because one plan for everything they are
      reading is exactly what a session gives them.

   3. Measurement. GA4 events: guide_sticky_view, guide_sticky_click
      (label kind:slug, with guides_read), and guide_sticky_dismiss.
      Clicks also arrive at the booking page as src=sticky-<kind>, so
      sales from the bar are told apart from the in-page offer.
   ================================================================== */
(function () {
  "use strict";
  if (window.__lumeGuide) return;
  window.__lumeGuide = true;

  var READ_KEY = "lume_guides_read";
  var BAR_KEY = "lume_guide_bar_off";
  var MAX_HISTORY = 60;

  function slugOf(href) {
    var p = String(href || "").split("#")[0].split("?")[0].split("/").pop() || "";
    return p.replace(/\.html$/, "");
  }
  function ga(name, params) {
    try { if (window.gtag) window.gtag("event", name, params); } catch (e) {}
  }

  var slug = slugOf(location.pathname) || "index";

  // ---- 1. reading history (this device only) -------------------------
  var read = [];
  try {
    read = JSON.parse(localStorage.getItem(READ_KEY) || "[]");
    if (!Array.isArray(read)) read = [];
  } catch (e) { read = []; }
  read = read.filter(function (s) { return typeof s === "string" && s !== slug; });
  var before = read.slice();
  read.push(slug);
  if (read.length > MAX_HISTORY) read = read.slice(-MAX_HISTORY);
  try { localStorage.setItem(READ_KEY, JSON.stringify(read)); } catch (e) {}
  var guidesRead = read.length;

  function markRelated() {
    var links = document.querySelectorAll(".related a[href]");
    Array.prototype.forEach.call(links, function (a) {
      if (before.indexOf(slugOf(a.getAttribute("href"))) === -1) return;
      a.classList.add("lg-read");
      var tick = document.createElement("span");
      tick.className = "lg-tick";
      tick.textContent = "\u2713 Read";
      a.appendChild(tick);
    });
  }

  // ---- 2. next-step bar ----------------------------------------------
  function css() {
    var s = document.createElement("style");
    s.textContent =
      ".related a.lg-read{opacity:.72}" +
      ".related a .lg-tick{display:inline-block;margin-left:8px;font-size:.72rem;font-weight:800;letter-spacing:.02em;" +
        "color:var(--t-ink,#0A6E6E);background:var(--t-soft,#E7F7F3);border-radius:999px;padding:2px 8px;vertical-align:middle}" +
      ".lg-bar{position:fixed;left:0;right:0;bottom:0;z-index:60;display:flex;align-items:center;justify-content:center;gap:12px;" +
        "background:rgba(255,255,255,.97);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);" +
        "border-top:3px solid var(--t-a,#E0A838);box-shadow:0 -8px 26px rgba(13,27,64,.12);" +
        "padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));" +
        "transform:translateY(130%);transition:transform .35s cubic-bezier(.2,.7,.2,1)}" +
      ".lg-bar.lg-show{transform:translateY(0)}" +
      ".lg-txt{display:none;font:700 .9rem/1.3 Inter,system-ui,sans-serif;color:var(--t-deep,#16213E);max-width:520px}" +
      ".lg-go{display:inline-flex;align-items:center;border-radius:999px;text-decoration:none;white-space:nowrap;" +
        "font:800 .9rem/1 Inter,system-ui,sans-serif;padding:13px 20px;color:#20205A;" +
        "background:linear-gradient(135deg,#E0A838,#F6C85A);box-shadow:0 8px 20px rgba(224,168,56,.34)}" +
      ".lg-go:hover{filter:brightness(1.05)}" +
      ".lg-x{border:0;background:transparent;color:#8792a6;font-size:1.35rem;line-height:1;cursor:pointer;padding:8px 6px}" +
      ".lg-x:hover{color:#16213E}" +
      "body.lg-pad{padding-bottom:76px}" +
      "@media(min-width:700px){.lg-txt{display:block}}" +
      "@media(max-width:380px){.lg-go{padding:12px 14px;font-size:.84rem}}" +
      "@media(prefers-reduced-motion:reduce){.lg-bar{transition:none}}" +
      "@media print{.lg-bar{display:none}}";
    document.head.appendChild(s);
  }

  function text(el) { return el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : ""; }

  function buildBar() {
    var offer = document.querySelector(".offer-box");
    if (!offer) return;
    var main = offer.querySelector(".offer-ctas a");
    if (!main || !main.getAttribute("href")) return;
    try { if (sessionStorage.getItem(BAR_KEY) === "1") return; } catch (e) {}

    var kind = offer.getAttribute("data-offer") || "guide";
    var label = kind + ":" + slug;
    var href = main.getAttribute("href");
    href = /[?&]src=/.test(href)
      ? href.replace(/([?&]src=)[^&#]*/, "$1sticky-" + encodeURIComponent(kind))
      : href + (href.indexOf("?") === -1 ? "?" : "&") + "src=sticky-" + encodeURIComponent(kind);

    var line = guidesRead >= 3
      ? "You\u2019ve read " + guidesRead + " of our guides. Want one plan that ties it all together?"
      : text(offer.querySelector("h3"));

    var bar = document.createElement("div");
    bar.className = "lg-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Next step");
    var t = document.createElement("span");
    t.className = "lg-txt";
    t.textContent = line;
    var go = document.createElement("a");
    go.className = "lg-go";
    go.href = href;
    go.textContent = text(main);
    var x = document.createElement("button");
    x.className = "lg-x";
    x.type = "button";
    x.setAttribute("aria-label", "Dismiss");
    x.textContent = "\u00d7";
    bar.appendChild(t); bar.appendChild(go); bar.appendChild(x);
    document.body.appendChild(bar);

    var dismissed = false, viewed = false, shown = false, blockers = 0;

    function set(on) {
      if (dismissed || on === shown) return;
      shown = on;
      bar.classList.toggle("lg-show", on);
      document.body.classList.toggle("lg-pad", on);
      if (on && !viewed) { viewed = true; ga("guide_sticky_view", { event_category: "guide_offer", event_label: label, guides_read: guidesRead }); }
    }
    function update() {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var deepEnough = h > 0 && window.scrollY / h > 0.33;
      var consentOpen = !!document.querySelector(".lume-consent");
      set(deepEnough && !consentOpen && blockers === 0);
    }

    // Stand aside while the in-page offer or the email form is visible.
    if ("IntersectionObserver" in window) {
      var seen = typeof WeakSet === "function" ? new WeakSet() : null;
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          var was = seen && seen.has(en.target);
          if (en.isIntersecting && !was) { blockers++; if (seen) seen.add(en.target); }
          else if (!en.isIntersecting && was) { blockers--; seen.delete(en.target); }
        });
        update();
      });
      io.observe(offer);
      Array.prototype.forEach.call(document.querySelectorAll(".lume-lm"), function (el) { io.observe(el); });
    }

    var ticking = false;
    window.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { ticking = false; update(); });
    }, { passive: true });
    // The consent prompt is closed by a click; re-check after any click.
    document.addEventListener("click", function () { setTimeout(update, 50); });

    go.addEventListener("click", function () {
      ga("guide_sticky_click", { event_category: "guide_offer", event_label: label, guides_read: guidesRead });
    });
    x.addEventListener("click", function () {
      set(false);
      document.body.classList.remove("lg-pad");
      dismissed = true;
      try { sessionStorage.setItem(BAR_KEY, "1"); } catch (e) {}
      ga("guide_sticky_dismiss", { event_category: "guide_offer", event_label: label });
      setTimeout(function () { if (bar.parentNode) bar.parentNode.removeChild(bar); }, 400);
    });
    update();
  }

  function init() {
    css();
    markRelated();
    buildBar();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
