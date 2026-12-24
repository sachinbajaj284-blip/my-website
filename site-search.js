/**
 * Site-wide search. Adds a Search button to the page's nav and opens an
 * overlay that searches every public page as you type.
 *
 * Loaded by site-anim.js on most pages, and by its own <script> tag on the
 * few that do not use site-anim.js. The data is site-search-index.json
 * (npm run search:index), fetched only when someone goes to search.
 *
 * What people type here can be about their mental health, so queries stay in
 * the browser: never sent to analytics, never stored, never put in the URL.
 */
(function(){
  "use strict";

  /* ── Ranking (no DOM; tested by tools/site-search.test.mjs) ── */

  var STOP = "a an the of for to in on is are am i me my we our do does how what which who can become becoming be want need and or with about after vs versus india ka ki ke kaise kya hai".split(" ");
  // What people type -> words the pages actually use.
  var ALSO = {
    doctor:["mbbs"], mbbs:["doctor"], ias:["civil","upsc"], ips:["civil","upsc"], upsc:["civil"],
    ca:["chartered"], iit:["jee","josaa"], nit:["josaa","jee"], engineering:["engineer","btech"],
    coder:["software"], coding:["software","developer"], programmer:["software","developer"], developer:["software"],
    law:["lawyer","clat"], advocate:["lawyer"], judge:["judicial","judiciary"], medical:["neet","mbbs"],
    sad:["sadness","depression"], depressed:["depression"], low:["sadness","depression"], anxious:["anxiety"],
    worry:["anxiety","overthinking"], worried:["anxiety","overthinking"], nervous:["anxiety"], scared:["anxiety","fear"],
    stressed:["stress"], tension:["stress","anxiety"], tired:["fatigue","burnout"], lonely:["loneliness"], alone:["loneliness"],
    angry:["anger"], sleep:["insomnia"], breakup:["heartbreak"], addiction:["screen","substance","addiction"],
    therapist:["therapy","counselling"], counsellor:["counselling"], counselor:["counselling"], counseling:["counselling"],
    psychiatrist:["therapy"], fees:["pricing"], fee:["pricing"], price:["pricing"], cost:["pricing"], charges:["pricing"],
    appointment:["book","session"], login:["dashboard"], account:["dashboard"], quiz:["test"], rank:["predictor"],
    arts:["humanities"], bio:["biology","pcb"], maths:["pcm","mathematics"], loan:["scholarship"], teacher:["teaching","professor"]
  };
  var CRISIS = /suicid|kill (my|him|her|them)self|kill myself|end (my|this) life|want to die|wanna die|better off dead|self[\s-]?harm|hurt(ing)? myself|cut(ting)? myself|khud ?khushi|khudkushi|marna (chahta|chahti)|मरना|आत्महत्या|ख़?ुदकुशी/i;

  var HELP = ["online-therapy-india.html", "understanding-hopelessness.html", "how-to-support-a-friend-who-is-struggling.html"];

  function words(s){ return String(s).toLowerCase().replace(/['’]/g, "").match(/[\p{L}\p{M}\p{N}]+/gu) || []; }

  // Joined forms so "b.tech", "b tech" and "btech" all meet.
  function norm(s){
    return String(s).replace(/\b([BM])\.?\s?(Tech|Sc|Com|Arch|Des|Ed|Pharm|Plan|A|BA|CA)\b\.?/gi, function(m, a, b){
      return /[.]/.test(m) || (/\s/.test(m) && b.length > 2) ? a + b : m;
    });
  }

  function prepare(rows){
    return rows.map(function(r){
      return { url:r[0], title:r[1], cat:r[2], desc:r[3], weight:r[5],
               t:words(norm(r[1])), k:words(norm(r[4] || "")), d:words(norm(r[3])) };
    });
  }

  // Edits between a and b, counting a swapped pair as one; gives up above max.
  function distance(a, b, max){
    if(Math.abs(a.length - b.length) > max) return max + 1;
    var p2, p1 = [], cur, i, j;
    for(j = 0; j <= b.length; j++) p1[j] = j;
    for(i = 1; i <= a.length; i++){
      cur = [i];
      for(j = 1; j <= b.length; j++){
        cur[j] = Math.min(p1[j] + 1, cur[j-1] + 1, p1[j-1] + (a[i-1] === b[j-1] ? 0 : 1));
        if(i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) cur[j] = Math.min(cur[j], p2[j-2] + 1);
      }
      p2 = p1; p1 = cur;
    }
    return p1[b.length];
  }

  function field(list, w, exact, prefix){
    var best = 0;
    for(var i = 0; i < list.length; i++){
      if(list[i] === w) return exact;
      // A one- or two-letter word is too short to match by prefix alongside
      // whole words: "ca" would match every "career".
      if(prefix && list[i].indexOf(w) === 0) best = Math.max(best, prefix * (w.length < 3 ? .2 : 1));
    }
    return best;
  }
  function direct(e, w){
    return Math.max(field(e.t, w, 10, 6), field(e.k, w, 5, 3), field(e.d, w, 2.5, w.length > 2 ? 1.2 : 0));
  }

  function rank(entries, query){
    var all = words(norm(query));
    var toks = all.filter(function(w){ return STOP.indexOf(w) < 0; });
    // Never answer "i want to die" with "Dietitian": only pages that help.
    if(CRISIS.test(query)) return HELP.map(function(u){
      return entries.filter(function(e){ return e.url === u; })[0];
    }).filter(Boolean);
    if(!toks.length) toks = all;
    if(!toks.length) return [];
    var compare = /\b(vs|versus|or|compare)\b/i.test(query);

    // Spelling help only for a word that matches nothing as typed.
    var forms = toks.map(function(w){
      var f = [[w, 1]];
      (ALSO[w] || []).forEach(function(a, i){ f.push([a, i ? .75 : .95]); }); // closest meaning first
      if(w.length > 3 && !entries.some(function(e){ return direct(e, w) > 0; })){
        var max = w.length > 7 ? 2 : 1, found = {}, near = max + 1;
        entries.forEach(function(e){
          e.t.concat(e.k).forEach(function(v){
            if(found[v] || v.length < 4) return;
            var d = Math.min(distance(w, v, max), v.length > w.length ? distance(w, v.slice(0, w.length), max) + .5 : 9);
            if(d <= max){ found[v] = d; near = Math.min(near, d); }
          });
        });
        Object.keys(found).forEach(function(v){ if(found[v] === near) f.push([v, .8]); });
      }
      return f;
    });

    var out = [];
    entries.forEach(function(e){
      var hits = 0, score = 0;
      forms.forEach(function(f){
        var best = 0;
        f.forEach(function(x){ best = Math.max(best, direct(e, x[0]) * x[1]); });
        if(best){ hits++; score += best; }
      });
      if(!hits) return;
      score = score / toks.length + [0, 1.5, 3.5][Math.max(e.weight, 0)] + (e.cat === "career" ? .8 : 0) - e.t.length * .06;
      // "neet" -> neet-exam-guide.html before pages that only mention NEET.
      if(e.url.indexOf(toks[0] + "-") === 0) score += e.cat === "exam" ? 2.5 : .5;
      if(compare && e.cat === "compare") score += 3;
      // City copies of a service page only lead when the city was asked for.
      if(e.weight < 0) score -= toks.some(function(w){ return w.length > 3 && e.t[e.t.length-1].indexOf(w) === 0; }) ? 0 : 4;
      out.push({ e:e, hits:hits, score:score });
    });
    var top = out.reduce(function(m, r){ return Math.max(m, r.hits); }, 0);
    return out.filter(function(r){ return r.hits === top; })
      .sort(function(a, b){ return b.score - a.score || a.e.title.localeCompare(b.e.title); })
      .map(function(r){ return r.e; });
  }

  if(typeof document === "undefined"){
    module.exports = { prepare:prepare, rank:rank, isCrisis:function(q){ return CRISIS.test(q); } };
    return;
  }

  /* ── Interface ── */

  if(window.lumeSiteSearch || /payment-return/.test(location.pathname)) return;
  window.lumeSiteSearch = true;
  if(!window.HTMLDialogElement || !window.fetch) return;

  var me = document.currentScript, base = new URL(".", me && me.src || document.baseURI).href;
  var hindi = /^hi/i.test(document.documentElement.lang);
  var T = hindi ? {
    search:"खोजें", ph:"कुछ भी खोजें…", hint:"करियर, परीक्षा, टेस्ट, काउंसलिंग — जो मन में हो, लिखें", popular:"लोग अक्सर खोजते हैं", browse:"विषय से देखें",
    all:"सभी", more:"और दिखाएँ", close:"बंद करें", loading:"लोड हो रहा है…", none:"इससे मिलता कुछ नहीं मिला", noneSub:"छोटा शब्द आज़माएँ, या सीधे हमसे पूछें।",
    ask:"WhatsApp पर पूछें", fail:"खोज अभी लोड नहीं हुई। इंटरनेट देखकर फिर कोशिश करें।", retry:"फिर कोशिश करें", count:" नतीजे",
    crisis:"आप अकेले नहीं हैं। अभी किसी से बात करें।", crisisSub:"Tele-MANAS मुफ़्त है और 24 घंटे खुला है। तुरंत ख़तरा हो तो 112 पर कॉल करें।", call:"14416 पर कॉल करें"
  } : {
    search:"Search", ph:"Search for anything…", hint:"Careers, exams, free tests, counselling. Type whatever is on your mind.", popular:"Popular searches", browse:"Browse by topic",
    all:"All", more:"Show more", close:"Close search", loading:"Loading…", none:"Nothing matches that yet", noneSub:"Try a shorter word, or ask us directly.",
    ask:"Ask on WhatsApp", fail:"Search could not load. Check your connection and try again.", retry:"Try again", count:" results",
    crisis:"You are not alone. Please talk to someone now.", crisisSub:"Tele-MANAS is free and open 24 hours. In immediate danger, call 112.", call:"Call 14416"
  };
  var CATS = [
    ["career", hindi ? "करियर" : "Careers", '<rect x="3" y="7.5" width="18" height="12" rx="2.5"/><path d="M8.5 7.5V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1.5M3 12.5h18"/>'],
    ["exam", hindi ? "परीक्षाएँ" : "Exams", '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8h5M9 12.5l1.6 1.6 3.4-3.4M9 17.5h6"/>'],
    ["compare", hindi ? "तुलना" : "Compare", '<path d="M12 4v16M8 20h8M5 7h14M5 7l-2.5 6h5zM19 7l-2.5 6h5z"/>'],
    ["mind", hindi ? "मन की सेहत" : "Wellbeing", '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z"/>'],
    ["tool", hindi ? "टेस्ट और टूल" : "Tests & tools", '<path d="M4 19V11M10 19V5M16 19v-6M21 19H3"/>'],
    ["study", hindi ? "पढ़ाई" : "Study tips", '<path d="M12 6.500C10 5 7 4.500 3.500 4.500v13c3.500 0 6.500.5 8.500 2 2-1.500 5-2 8.500-2v-13C17 4.500 14 5 12 6.500zM12 6.500v13"/>'],
    ["service", hindi ? "काउंसलिंग" : "Counselling", '<path d="M4 5h16v11H11l-4.500 4v-4H4z"/><path d="M8 9h8M8 12h5"/>'],
    ["page", hindi ? "पेज" : "Pages", '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5M12 8v.1"/>']
  ];
  var POPULAR = hindi ? ["डॉक्टर|doctor","NEET","CUET","चिंता|anxiety","स्कॉलरशिप|scholarship","IAS"]
    : ["Doctor","NEET","CUET","CA vs CS","Exam stress","Scholarships","Pilot","Book a session"];
  var MAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L20.500 20.500"/></svg>';
  var PAGE = 12;
  var dlg, input, body, status, entries, loading, cat = "all", limit = PAGE, opener;

  function esc(s){ return String(s).replace(/[&<>"]/g, function(c){ return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]; }); }
  function info(id){ return CATS.filter(function(c){ return c[0] === id; })[0]; }
  function icon(id){ return '<svg viewBox="0 0 24 24" aria-hidden="true">' + info(id)[2] + "</svg>"; }

  function load(){
    if(entries || loading) return loading;
    loading = fetch(base + "site-search-index.json").then(function(r){
      if(!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function(rows){ entries = prepare(rows); loading = null; })
      .catch(function(){ loading = null; throw new Error("search index"); });
    return loading;
  }

  function mark(title, query){
    var toks = words(query).filter(function(w){ return w.length > 1 && STOP.indexOf(w) < 0; });
    return title.split(/([\p{L}\p{M}\p{N}]+)/u).map(function(part){
      var p = part.toLowerCase(), hit = toks.filter(function(t){ return p.indexOf(t) === 0; }).sort(function(a, b){ return b.length - a.length; })[0];
      if(!hit || (hit.length < 3 && hit !== p)) return esc(part);
      return "<mark>" + esc(part.slice(0, hit.length)) + "</mark>" + esc(part.slice(hit.length));
    }).join("");
  }

  function welcome(){
    status.textContent = "";
    body.innerHTML = '<p class="lss-hint">' + T.hint + '</p><h2 class="lss-h">' + T.popular + '</h2><div class="lss-pop">' +
      POPULAR.map(function(p){ p = p.split("|"); return '<button type="button" data-q="' + esc(p[1] || p[0]) + '">' + esc(p[0]) + "</button>"; }).join("") +
      '</div><h2 class="lss-h">' + T.browse + '</h2><div class="lss-tiles">' +
      CATS.slice(0, 7).map(function(c){ return '<button type="button" class="lss-tile lss-c-' + c[0] + '" data-cat="' + c[0] + '"><span class="lss-ico">' + icon(c[0]) + "</span>" + esc(c[1]) + "</button>"; }).join("") + "</div>";
  }

  function render(){
    var q = input.value.trim();
    if(!q && cat === "all") return welcome();
    if(!entries){
      status.textContent = T.loading;
      body.innerHTML = '<div class="lss-skel"></div><div class="lss-skel"></div><div class="lss-skel"></div>';
      (load() || Promise.resolve()).then(render, function(){
        status.textContent = T.fail;
        body.innerHTML = '<div class="lss-empty"><b>' + T.fail + '</b><button type="button" class="lss-btn" data-retry>' + T.retry + "</button></div>";
      });
      return;
    }
    var found = q ? rank(entries, q) : entries.filter(function(e){ return e.weight >= 0; }).sort(function(a, b){ return b.weight - a.weight; });
    var counts = {};
    found.forEach(function(e){ counts[e.cat] = (counts[e.cat] || 0) + 1; });
    if(cat !== "all" && !counts[cat]) cat = "all";
    var list = cat === "all" ? found : found.filter(function(e){ return e.cat === cat; });
    var html = "";
    if(CRISIS.test(q)) html += '<div class="lss-crisis" role="alert"><div><b>' + T.crisis + "</b><span>" + T.crisisSub + '</span></div><a href="tel:14416">' + T.call + "</a></div>";
    if(!list.length){
      status.textContent = T.none;
      body.innerHTML = html + '<div class="lss-empty"><span class="lss-ico">' + MAG + "</span><b>" + T.none + "</b><p>" + T.noneSub +
        '</p><a class="lss-btn" href="https://wa.me/917015671280" target="_blank" rel="noopener">' + T.ask + "</a></div>";
      return;
    }
    html += '<div class="lss-filter" role="group" aria-label="' + T.browse + '">' + [["all", T.all]].concat(CATS).filter(function(c){ return c[0] === "all" || counts[c[0]]; }).map(function(c){
      return '<button type="button" data-cat="' + c[0] + '" aria-pressed="' + (c[0] === cat) + '">' + esc(c[1]) + " <i>" + (c[0] === "all" ? found.length : counts[c[0]]) + "</i></button>";
    }).join("") + '</div><ul class="lss-list">' + list.slice(0, limit).map(function(e){
      return '<li><a class="lss-row lss-c-' + e.cat + '" href="' + esc(base + e.url) + '"><span class="lss-ico">' + icon(e.cat) + '</span><span class="lss-txt"><b>' +
        mark(e.title, q) + "</b><span>" + esc(e.desc) + '</span></span><span class="lss-tag">' + esc(info(e.cat)[1]) + "</span></a></li>";
    }).join("") + "</ul>";
    if(list.length > limit) html += '<button type="button" class="lss-btn lss-more" data-more>' + T.more + "</button>";
    status.textContent = list.length + T.count;
    body.innerHTML = html;
  }

  function build(){
    dlg = document.createElement("dialog");
    dlg.className = "lss";
    dlg.setAttribute("aria-label", T.search);
    dlg.innerHTML = '<div class="lss-panel"><form class="lss-bar" role="search">' + MAG +
      '<input type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="80" aria-label="' + T.search + '" placeholder="' + T.ph + '">' +
      '<button type="button" class="lss-x" aria-label="' + T.close + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></form>' +
      '<div class="lss-body"></div><p class="lss-sr" aria-live="polite"></p></div>';
    document.body.appendChild(dlg);
    input = dlg.querySelector("input"); body = dlg.querySelector(".lss-body"); status = dlg.querySelector(".lss-sr");

    input.addEventListener("input", function(){ cat = "all"; limit = PAGE; render(); body.scrollTop = 0; });
    dlg.querySelector("form").addEventListener("submit", function(ev){
      ev.preventDefault();
      var first = input.value.trim() && body.querySelector(".lss-row");
      // Someone in crisis should see the helpline, not be sent past it.
      if(first && !CRISIS.test(input.value)) first.click();
    });
    dlg.addEventListener("click", function(ev){
      if(ev.target === dlg || ev.target.closest(".lss-x")) return dlg.close();
      if(ev.target.closest("a[href]")){ if(!ev.ctrlKey && !ev.metaKey && !ev.shiftKey) dlg.close(); return; }
      var b = ev.target.closest("button");
      if(!b) return;
      if(b.dataset.q){ input.value = b.dataset.q; render(); input.focus(); }
      else if(b.dataset.cat){
        cat = b.dataset.cat; limit = PAGE; render(); body.scrollTop = 0;
        var on = body.querySelector('[data-cat="' + cat + '"]'); if(on) on.focus();
      }
      else if("retry" in b.dataset) render();
      else if("more" in b.dataset){
        var at = limit; limit += PAGE; render();
        var next = body.querySelectorAll(".lss-row")[at]; if(next) next.focus();
      }
    });
    dlg.addEventListener("keydown", function(ev){
      if(ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
      var rows = [].slice.call(body.querySelectorAll(".lss-row")), i = rows.indexOf(document.activeElement);
      if(!rows.length) return;
      ev.preventDefault();
      i += ev.key === "ArrowDown" ? 1 : -1;
      if(i < 0) input.focus(); else if(rows[i]) rows[i].focus();
    });
    dlg.addEventListener("close", function(){
      document.documentElement.style.overflow = "";
      document.documentElement.style.paddingRight = "";
      // Clear it: these are often shared family devices.
      input.value = ""; cat = "all"; limit = PAGE;
      if(opener && opener.focus) opener.focus({ preventScroll:true });
    });
  }

  function open(){
    if(!dlg) build();
    if(dlg.open) return;
    opener = document.activeElement;
    var bar = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.style.overflow = "hidden";
    if(bar > 0) document.documentElement.style.paddingRight = bar + "px";
    var l = load(); if(l) l.catch(function(){});
    render();
    dlg.showModal();
    input.focus();
  }

  function mount(){
    var btn = document.querySelector(".lss-open");
    if(!btn){
      var brand = document.querySelector("nav a.brand, nav a.nav-logo, nav a.ca-logo");
      if(!brand) return;
      btn = document.createElement("button");
      btn.type = "button"; btn.className = "lss-open";
      btn.setAttribute("aria-label", T.search);
      btn.innerHTML = MAG + "<span>" + T.search + "</span><kbd>/</kbd>";
      brand.insertAdjacentElement("afterend", btn);
      var nav = btn.parentNode;
      var stack = function(){
        nav.classList.toggle("lss-stacked", getComputedStyle(nav).flexDirection === "column");
      };
      stack();
      window.addEventListener("resize", stack);
    }
    btn.addEventListener("click", open);
    btn.addEventListener("pointerenter", function(){ var l = load(); if(l) l.catch(function(){}); }, { once:true });
    document.addEventListener("keydown", function(ev){
      var k = (ev.key || "").toLowerCase(), t = ev.target;
      if(ev.defaultPrevented || document.querySelector("dialog[open]")) return;
      if(k === "k" && (ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey){ ev.preventDefault(); open(); }
      else if(k === "/" && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !(t.closest && t.closest("input,textarea,select,[contenteditable]"))){ ev.preventDefault(); open(); }
    });
  }

  function start(){
    var css = document.createElement("link");
    css.rel = "stylesheet"; css.href = base + "site-search.css";
    css.onload = mount; // never show the button or panel unstyled
    document.head.appendChild(css);
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
