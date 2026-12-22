/* ==================================================================
   Lume Live — Free Aptitude Test, PDF report
   ------------------------------------------------------------------
   Builds the A4 report offered at the end of free-aptitude-test.html, in
   the same paper-and-ink style as the Full Clarity Report. It is made in
   the browser with jsPDF, so the name and the answers go nowhere.

     LumeAptitudeReport.download(result)  -> Promise
     LumeAptitudeReport.build(jsPDF, result) -> jsPDF document
   ================================================================== */
(function (root) {
  "use strict";

  var JSPDF = "https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js";
  var W = 210, L = 14, R = 196, BOTTOM = 266;
  var INK = [26, 31, 46], BODY = [58, 66, 84], MUTED = [98, 105, 122], PAPER = [251, 247, 238];
  var TRACK = [232, 223, 202], RULE = [216, 205, 180], WHITE = [255, 255, 255];
  var MARKS = { Right: [27, 122, 78], Wrong: [178, 52, 43], Blank: [98, 105, 122] };

  function rgb(hex) { return [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16); }); }
  // The built-in PDF fonts have no rupee sign and no true minus.
  function plain(t) { return String(t).replace(/₹/g, "Rs ").replace(/−/g, "-"); }

  function build(JsPDF, d) {
    var doc = new JsPDF({ unit: "mm", format: "a4", compress: true }), y;

    function paper() { doc.setFillColor.apply(doc, PAPER); doc.rect(0, 0, W, 297, "F"); }
    function room(h) { if (y + h > BOTTOM) { doc.addPage(); paper(); y = 31; } }
    function font(size, style, family) { doc.setFont(family || "helvetica", style || "normal"); doc.setFontSize(size); }
    function text(t, x, ty, size, color, style, family, opt) {
      font(size, style, family); doc.setTextColor.apply(doc, color); doc.text(plain(t), x, ty, opt || {});
    }
    function wrap(t, width, size, style, family) { font(size, style, family); return doc.splitTextToSize(plain(t), width); }
    function lines(list, x, ty, step, size, color, style, family) {
      list.forEach(function (l, i) { text(l, x, ty + i * step, size, color, style, family); });
    }
    function box(x, by, w, h, fill, stroke) {
      doc.setFillColor.apply(doc, fill);
      if (stroke) { doc.setDrawColor.apply(doc, stroke); doc.setLineWidth(.25); }
      doc.roundedRect(x, by, w, h, 2.4, 2.4, stroke ? "FD" : "F");
    }
    function poly(pts, mode) {
      doc.lines(pts.slice(1).map(function (p, i) { return [p[0] - pts[i][0], p[1] - pts[i][1]]; }), pts[0][0], pts[0][1], [1, 1], mode, true);
    }
    function heading(t) {
      room(30); y += 4;
      text(t, L, y, 17, INK, "bold", "times");
      doc.setDrawColor.apply(doc, RULE); doc.setLineWidth(.35); doc.line(L, y + 3.5, R, y + 3.5);
      y += 11;
    }
    // Same drawing instructions the page turns into SVG.
    function figure(f, x, fy, h) {
      var k = h / f.h;
      f.items.forEach(function (it) {
        doc.setFillColor.apply(doc, rgb(it.fill));
        doc.setDrawColor.apply(doc, rgb(it.stroke)); doc.setLineWidth(it.line * k);
        poly(it.pts.map(function (p) { return [x + p[0] * k, fy + p[1] * k]; }), "FD");
        if (it.text) text(it.text, x + it.at[0] * k, fy + it.at[1] * k, 17 * k * 2.83, INK, "bold", "helvetica", { align: "center" });
      });
      return f.w * k;
    }
    function ring(cx, cy, r) {
      var from = 0;
      function arc(a, b, color) { // a filled band, so the edges stay smooth in print
        var out = [], inn = [], n = Math.max(2, Math.ceil((b - a) * 120));
        for (var k = 0; k <= n; k++) {
          var q = (a + (b - a) * k / n) * 2 * Math.PI - Math.PI / 2;
          out.push([cx + (r + 2.8) * Math.cos(q), cy + (r + 2.8) * Math.sin(q)]);
          inn.unshift([cx + (r - 2.8) * Math.cos(q), cy + (r - 2.8) * Math.sin(q)]);
        }
        doc.setFillColor.apply(doc, color); poly(out.concat(inn), "F");
      }
      arc(0, 1, TRACK);
      d.areas.forEach(function (a) { if (a.right) arc(from, from + a.right / d.of, rgb(a.color)); from += a.right / d.of; });
      text(String(d.total), cx, cy + 2.5, 30, INK, "bold", "times", { align: "center" });
      text("out of " + d.of, cx, cy + 9, 8.5, MUTED, "normal", "helvetica", { align: "center" });
    }
    function radar(cx, cy, r) {
      var dir = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      function at(i, v) { return [cx + dir[i][0] * r * v, cy + dir[i][1] * r * v]; }
      doc.setLineWidth(.25); doc.setDrawColor.apply(doc, RULE);
      [1, .8, .6, .4, .2].forEach(function (v) { poly([0, 1, 2, 3].map(function (i) { return at(i, v); }), "S"); });
      doc.line(cx - r, cy, cx + r, cy); doc.line(cx, cy - r, cx, cy + r);
      doc.setFillColor(205, 207, 242); doc.setDrawColor(75, 79, 196); doc.setLineWidth(.7);
      poly(d.areas.map(function (a, i) { return at(i, Math.max(.06, a.right / a.of)); }), "FD");
      d.areas.forEach(function (a, i) {
        var p = at(i, Math.max(.06, a.right / a.of));
        doc.setFillColor.apply(doc, rgb(a.color)); doc.circle(p[0], p[1], 1.5, "F");
        var q = at(i, 1);
        text(a.name, q[0] + [0, 3, 0, -3][i], q[1] + [-3, 1, 5.5, 1][i], 8.2, rgb(a.ink), "bold", "helvetica", { align: ["center", "left", "center", "right"][i] });
      });
    }

    /* ---- page 1: the result ---- */
    paper();
    text("YOUR APTITUDE REPORT", L, 34, 8.2, [150, 88, 24], "bold");
    var name = (d.name || "").trim();
    if (!name) text("Aptitude Report", L, 47, 30, INK, "bold", "times");
    else if (/^[\x20-\x7e\u00a0-\u00ff]*$/.test(name)) {
      var size = 30; font(size, "bold", "times");
      while (size > 14 && doc.getTextWidth(name) > R - L) doc.setFontSize(--size);
      text(name, L, 47, size, INK, "bold", "times");
    } else { // e.g. a name in Hindi, which the PDF fonts cannot draw
      var cv = document.createElement("canvas"), cx = cv.getContext("2d"), f = "700 120px Georgia,'Noto Serif Devanagari','Nirmala UI',serif";
      cx.font = f; cv.width = Math.ceil(cx.measureText(name).width) + 20; cv.height = 190;
      cx.font = f; cx.fillStyle = "#1a1f2e"; cx.fillText(name, 4, 130);
      var hh = 15, ww = Math.min(R - L, cv.width / cv.height * hh);
      doc.addImage(cv.toDataURL("image/png"), "PNG", L, 37, ww, hh);
    }
    text(d.of + " questions  |  numerical, logical, verbal and spatial reasoning" + (d.took ? "  |  finished in " + d.took : ""), L, 56, 8.8, MUTED);

    box(L, 63, 88, 66, WHITE, RULE); box(108, 63, 88, 66, WHITE, RULE);
    text("Score", L + 5, 71, 9, MUTED, "bold"); text("Shape of your result", 113, 71, 9, MUTED, "bold");
    ring(58, 99, 20); radar(152, 98.5, 20);

    d.areas.forEach(function (a, i) {
      var x = i % 2 ? 108 : L, by = 135 + 37 * Math.floor(i / 2), c = rgb(a.color);
      box(x, by, 88, 32, WHITE, RULE);
      doc.setFillColor.apply(doc, c); doc.rect(x, by + 3, 1.6, 26, "F");
      text(a.name, x + 6, by + 9, 13, INK, "bold", "times");
      text(a.right + " / " + a.of, x + 83, by + 9, 13, INK, "bold", "times", { align: "right" });
      doc.setFillColor.apply(doc, TRACK); doc.roundedRect(x + 6, by + 13, 77, 3, 1.5, 1.5, "F");
      if (a.right) { doc.setFillColor.apply(doc, c); doc.roundedRect(x + 6, by + 13, 77 * a.right / a.of, 3, 1.5, 1.5, "F"); }
      text(a.verdict, x + 6, by + 22, 8.4, rgb(a.ink), "bold");
      text(a.hint, x + 6, by + 27, 7.8, MUTED);
    });

    y = 211;
    var sum = wrap(d.summary, 166, 13, "normal", "times"), jobs = d.careers.length ? wrap(d.careers.join(", "), 166, 9, "bold") : [];
    var h = 13 + sum.length * 6 + (jobs.length ? 10 + jobs.length * 5 : 0);
    box(L, y, R - L, h, [32, 32, 90]);
    lines(sum, 22, y + 11, 6, 13, WHITE, "normal", "times");
    if (jobs.length) {
      var jy = y + 11 + sum.length * 6 + 3;
      text("Careers that lean on this", 22, jy, 8, [246, 200, 90], "bold");
      lines(jobs, 22, jy + 6, 5, 9, WHITE, "bold");
    }

    /* ---- what to practise ---- */
    doc.addPage(); paper(); y = 28;
    heading("What to practise next");
    d.areas.slice().sort(function (a, b) { return a.right - b.right; }).forEach(function (a) {
      var tip = wrap(a.tip, 140, 9.4); room(tip.length * 4.8 + 6);
      doc.setFillColor.apply(doc, rgb(a.color)); doc.circle(L + 1.8, y - 1.2, 1.6, "F");
      text(a.name, L + 7, y, 9.8, INK, "bold"); lines(tip, 52, y, 4.8, 9.4, BODY);
      y += tip.length * 4.8 + 4;
    });

    /* ---- every answer ---- */
    heading("Your answers, explained");
    d.answers.forEach(function (a, i) {
      var q = wrap((i + 1) + ". " + a.q, 158, 10, "bold"), why = wrap(a.why, 158, 9.2), fig = a.figure ? 30 : 0, pick = a.rightFig ? 22 : 6;
      room(q.length * 5 + fig + pick + why.length * 4.7 + 9);
      var from = y - 3.6;
      text(a.mark, R, y, 8.4, MARKS[a.mark], "bold", "helvetica", { align: "right" });
      lines(q, L + 5, y, 5, 10, INK, "bold"); y += q.length * 5 + .5;
      if (a.figure) { figure(a.figure, L + 5, y - 1, 26); y += fig; }
      var x = L + 5;
      [["Your answer: ", a.yours, a.yoursFig, a.mark === "Wrong"], ["Correct answer: ", a.right, a.rightFig, true]].forEach(function (o) {
        if (!o[3]) return;
        text(o[0], x, y, 9.2, MUTED); var w = doc.getTextWidth(o[0]) + .8;
        if (o[2]) { figure(o[2], x + w, y - 5, 18); w += 20; }
        else { text(o[1], x + w, y, 9.2, INK, "bold"); w += doc.getTextWidth(plain(o[1])); }
        x += w + 8;
        if (!o[2] && o[0][0] === "Y" && x + 26 + doc.getTextWidth(plain(a.right)) > R) { x = L + 5; y += 5; }
      });
      y += pick; lines(why, L + 5, y, 4.7, 9.2, BODY); y += why.length * 4.7;
      doc.setFillColor.apply(doc, rgb(a.color)); doc.rect(L, from, 1.2, y - 3.2 - from, "F");
      y += 6;
    });

    /* ---- close ---- */
    var steps = wrap("Aptitude is one part of a career decision. Take the free Career Snapshot at lumelive.co.in/assessment.html to look at your interests, then bring both results to a counselling session if you would like help putting them together.", 168, 9.4);
    var note = wrap("This is a practice test. Five questions per area is a small sample and it has not been standardised on a large group of students, so it gives no percentile or IQ. It is not a psychological assessment or a selection decision, and it should not decide a stream or career on its own.", 168, 9.2);
    room(steps.length * 4.8 + note.length * 4.7 + 44);
    heading("Where to go from here");
    lines(steps, L, y, 4.8, 9.4, BODY); y += steps.length * 4.8 + 4;
    box(L, y, R - L, note.length * 4.7 + 15, [255, 247, 233], [240, 223, 186]);
    text("Please read this with your result", 20, y + 8, 9.4, [138, 84, 18], "bold"); lines(note, 20, y + 14, 4.7, 9.2, [104, 74, 28]);

    /* ---- header and footer on every page ---- */
    for (var p = 1, n = doc.getNumberOfPages(); p <= n; p++) {
      doc.setPage(p);
      doc.setFillColor(224, 168, 56); doc.circle(16, 12, 1.5, "F");
      text("LUME LIVE", 20.5, 13, 8.4, INK, "bold");
      text("Mental Health and Career Guidance", 20.5, 17, 6.6, MUTED);
      text(d.date, R, 13, 7.4, MUTED, "bold", "helvetica", { align: "right" });
      text("Free Aptitude Test", R, 17, 6.6, MUTED, "normal", "helvetica", { align: "right" });
      doc.setDrawColor.apply(doc, RULE); doc.setLineWidth(.25); doc.line(L, 20.5, R, 20.5); doc.line(L, 275, R, 275);
      text("WhatsApp +91 70156 71280  |  hello@lumelive.co.in  |  lumelive.co.in", L, 281, 7.2, MUTED);
      text("Page " + p + " of " + n, R, 281, 7.2, MUTED, "normal", "helvetica", { align: "right" });
    }
    return doc;
  }

  var loading;
  function load() {
    if (root.jspdf) return Promise.resolve();
    return loading || (loading = new Promise(function (ok, fail) {
      var s = document.createElement("script"); s.src = JSPDF; s.onload = ok;
      s.onerror = function () { loading = null; s.remove(); fail(new Error("jspdf")); };
      document.head.appendChild(s);
    }));
  }
  root.LumeAptitudeReport = {
    build: build, load: load,
    download: function (d) {
      return load().then(function () {
        var who = (d.name || "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        build(root.jspdf.jsPDF, d).save("Lume-Live-Aptitude-Report" + (who ? "-" + who : "") + ".pdf");
      });
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
