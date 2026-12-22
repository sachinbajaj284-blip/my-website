/* ==================================================================
   Lume Live — Free Aptitude Test
   ------------------------------------------------------------------
   Twenty questions with right answers: five each of numerical, logical,
   verbal and spatial, drawn at random from a bank of eight per area so a
   retake is not the same paper.

   It is a practice test, not a normed one. The result reports raw scores
   and never a percentile, an IQ or a "you should become X", because no
   Indian norm group has sat these questions. Answers never leave the
   browser: analytics gets "started" and "finished", not a score.

   tools/aptitude.test.mjs checks the answer key. Run it after editing
   the bank:  npm run aptitude:test
   ================================================================== */
(function () {
  "use strict";

  var PER_AREA = 5;
  var MINUTES = 15;
  var TEST_URL = "https://lumelive.co.in/free-aptitude-test.html";

  /* ---- figures for the spatial questions ---- */
  // Every shape is a list of [x, y] cells with no symmetry at all, so its
  // mirror image can never be turned to match it.
  var F_SHAPE = [[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]];
  var P_SHAPE = [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [0, 3]];
  var L_SHAPE = [[0, 0], [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [2, 2]];
  var Y_SHAPE = [[1, 0], [0, 1], [1, 1], [1, 2], [1, 3], [2, 3]];

  function normal(cells) {
    var mx = Math.min.apply(null, cells.map(function (c) { return c[0]; }));
    var my = Math.min.apply(null, cells.map(function (c) { return c[1]; }));
    return cells.map(function (c) { return [c[0] - mx, c[1] - my]; })
      .sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
  }
  function turn(cells, times) { // quarter turns clockwise
    for (var i = 0; i < times; i++) cells = cells.map(function (c) { return [-c[1], c[0]]; });
    return normal(cells);
  }
  function flip(cells) { return normal(cells.map(function (c) { return [-c[0], c[1]]; })); }

  // A figure is { w, h, items: [{ pts, fill, stroke, line, text?, at? }] }. The
  // page draws it as SVG and free-aptitude-report.js draws it into the PDF.
  function square(x, y, s, fill, stroke, line) {
    return { pts: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], fill: fill, stroke: stroke, line: line };
  }
  function drawShape(cells) {
    var S = 20, box = 4 * S + 8, n = normal(cells);
    var w = Math.max.apply(null, n.map(function (c) { return c[0]; })) + 1;
    var h = Math.max.apply(null, n.map(function (c) { return c[1]; })) + 1;
    var ox = (box - w * S) / 2, oy = (box - h * S) / 2;
    return { w: box, h: box, items: n.map(function (c) { return square(ox + c[0] * S, oy + c[1] * S, S, "#2A9488", "#ffffff", 1.5); }) };
  }
  function drawCubes(rows) { // rows[back..front][left..right] = height
    var U = 24, X = U * 0.87, Y = U * 0.5, items = [];
    var nr = rows.length, nc = rows[0].length, top = 3 * U + 6, left = nr * X + 6;
    function pt(c, r, z) { return [left + (c - r) * X, top + (c + r) * Y - z * U]; }
    function face(fill, pts) { items.push({ pts: pts, fill: fill, stroke: "#20205A", line: 1.4 }); }
    for (var r = 0; r < nr; r++) for (var c = 0; c < nc; c++) for (var z = 0; z < rows[r][c]; z++) {
      face("#5DBDB1", [pt(c, r + 1, z), pt(c + 1, r + 1, z), pt(c + 1, r + 1, z + 1), pt(c, r + 1, z + 1)]);
      face("#2A9488", [pt(c + 1, r, z), pt(c + 1, r + 1, z), pt(c + 1, r + 1, z + 1), pt(c + 1, r, z + 1)]);
      face("#F6C85A", [pt(c, r, z + 1), pt(c + 1, r, z + 1), pt(c + 1, r + 1, z + 1), pt(c, r + 1, z + 1)]);
    }
    return { w: Math.ceil((nr + nc) * X + 12), h: Math.ceil(top + (nr + nc) * Y + 6), items: items };
  }
  function drawNet(faces) { // [[x, y, letter], ...]
    var S = 38;
    var w = Math.max.apply(null, faces.map(function (f) { return f[0]; })) + 1;
    var h = Math.max.apply(null, faces.map(function (f) { return f[1]; })) + 1;
    return { w: w * S + 4, h: h * S + 4, items: faces.map(function (f) {
      var it = square(2 + f[0] * S, 2 + f[1] * S, S, "#E2F3F0", "#20205A", 2);
      it.text = f[2]; it.at = [it.pts[0][0] + S / 2, it.pts[0][1] + S / 2 + 6];
      return it;
    }) };
  }
  function toSvg(f) {
    return '<svg viewBox="0 0 ' + f.w + " " + f.h + '" aria-hidden="true" focusable="false">' + f.items.map(function (it) {
      return '<polygon points="' + it.pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ") +
        '" fill="' + it.fill + '" stroke="' + it.stroke + '" stroke-width="' + it.line + '" stroke-linejoin="round"/>' +
        (it.text ? '<text x="' + it.at[0] + '" y="' + it.at[1] + '" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="17" font-weight="800" fill="#20205A">' + it.text + "</text>" : "");
    }).join("") + "</svg>";
  }

  function rotation(shape, right, wrong) {
    return {
      q: "Which option is the same shape, only turned? The others have been flipped over.",
      shape: shape, kind: "rotation",
      cells: [turn(shape, right)].concat(wrong.map(function (t) { return turn(flip(shape), t); })),
      why: "Turning a shape never swaps its left and right sides. The other three are mirror images, so no amount of turning makes them match."
    };
  }
  function mirror(shape) {
    return {
      q: "A mirror stands upright to the right of this shape. What does the reflection look like?",
      shape: shape, kind: "mirror",
      cells: [flip(shape), shape, turn(shape, 2), turn(flip(shape), 2)],
      why: "An upright mirror swaps left and right but keeps top and bottom where they are."
    };
  }
  function cubes(rows, total, wrong, why) {
    return {
      q: "How many cubes are in this stack? Every raised cube has cubes beneath it, and nothing is hidden behind the stack.",
      kind: "cubes", rows: rows, o: [total].concat(wrong), num: true, why: why
    };
  }
  function net(faces, ask, o, why) {
    return { q: "This net folds into a cube. Which face ends up opposite " + ask + "?", kind: "net", faces: faces, ask: ask, o: o, why: why };
  }

  /* ---- the bank. The FIRST option is always the right one; options are
          shuffled on screen, or sorted when `num` is set. ---- */
  var AREAS = {
    numerical: {
      name: "Numerical", hint: "Working with quantities, ratios and percentages",
      color: "#4B4FC4", ink: "#3A3DAA", icon: "num",
      tip: "Learn the common percentage and fraction pairs by heart, then do ten short ratio, average and percentage questions a day.",
      careers: [["Data Analyst", "career-as-data-analyst.html"], ["Chartered Accountant", "career-as-chartered-accountant.html"], ["Actuary", "career-as-actuary.html"], ["Economist", "career-as-economist.html"]],
      bank: [
        { q: "A shirt marked ₹800 is sold at 25% off. 5% GST is then added to the discounted price. What do you pay?", o: ["₹630", "₹600", "₹640", "₹672"], num: true,
          why: "25% off ₹800 leaves ₹600. 5% of ₹600 is ₹30, so you pay ₹630." },
        { q: "12 workers finish a job in 15 days. At the same pace, how many days would 20 workers take?", o: ["9", "8", "10", "25"], num: true,
          why: "The job is 12 × 15 = 180 worker-days. 180 ÷ 20 = 9 days." },
        { q: "A 150 m long train passes a pole in 9 seconds. What is its speed in km/h?", o: ["60", "54", "72", "90"], num: true,
          why: "It covers its own length: 150 ÷ 9 metres per second. Multiply by 3.6 to get 60 km/h." },
        { q: "A class of 45 has boys and girls in the ratio 3 : 2. Five more girls join. What is the new ratio of boys to girls?", o: ["27 : 23", "3 : 7", "9 : 8", "27 : 18"],
          why: "45 splits into 27 boys and 18 girls. With five more girls it is 27 : 23." },
        { q: "The average of five numbers is 18. One number is removed and the average of the rest becomes 16. Which number was removed?", o: ["26", "2", "20", "34"], num: true,
          why: "The five add up to 90 and the remaining four add up to 64. 90 − 64 = 26." },
        { q: "A trader buys an item for ₹480 and sells it for ₹600. What is the profit percentage?", o: ["25%", "20%", "12%", "30%"], num: true,
          why: "Profit is ₹120. Profit percentage is measured on the cost price: 120 ÷ 480 = 25%." },
        { q: "₹10,000 is invested at 10% a year, compounded yearly. How much interest is earned in two years?", o: ["₹2,100", "₹1,000", "₹2,000", "₹2,200"], num: true,
          why: "₹1,000 in year one, then 10% of ₹11,000, which is ₹1,100, in year two. Together that is ₹2,100." },
        { q: "You scored 72, 65 and 80 in three tests. What do you need in the fourth to average exactly 75?", o: ["83", "75", "78", "85"], num: true,
          why: "Four tests averaging 75 add up to 300. You already have 217, so you need 83." }
      ]
    },
    logical: {
      name: "Logical", hint: "Spotting patterns and reasoning step by step",
      color: "#E0A838", ink: "#845600", icon: "log",
      tip: "Write down every step instead of holding it in your head. Practise number series, codes and seating or ranking puzzles.",
      careers: [["Software Engineer", "career-as-software-engineer.html"], ["Lawyer", "career-as-lawyer.html"], ["Data Scientist", "career-as-data-scientist.html"], ["Management Consultant", "career-as-management-consultant.html"]],
      bank: [
        { q: "What comes next?  3, 6, 11, 18, 27, …", o: ["38", "36", "37", "40"], num: true,
          why: "The gaps are 3, 5, 7, 9, so the next gap is 11. 27 + 11 = 38." },
        { q: "What comes next?  2, 6, 12, 20, 30, …", o: ["42", "36", "40", "44"], num: true,
          why: "The gaps grow by 2 each time: 4, 6, 8, 10, then 12. 30 + 12 = 42." },
        { q: "If CAT is written as DBU, how is DOG written in the same code?", o: ["EPH", "CNF", "EPG", "FQI"],
          why: "Each letter moves one place forward: D to E, O to P, G to H." },
        { q: "All doctors at a hospital are graduates. Some graduates are singers. Which statement must be true?", o: ["Some singers are graduates", "Some doctors are singers", "All graduates are doctors", "No doctor is a singer"],
          why: "If some graduates are singers, those same people are singers who are graduates. Nothing tells us whether any of them are doctors." },
        { q: "You face north. You turn right, right again, then left. Which way are you facing?", o: ["East", "West", "South", "North"],
          why: "North, right to east, right to south, left back to east." },
        { q: "A woman points to a boy’s photo and says, “His mother is my mother’s only daughter.” How is the boy related to her?", o: ["Her son", "Her brother", "Her nephew", "Her cousin"],
          why: "Her mother’s only daughter is the woman herself. So she is the boy’s mother." },
        { q: "Aman is taller than Bela. Charu is taller than Aman. Dev is shorter than Bela. Esha is taller than Charu. Who is in the middle by height?", o: ["Aman", "Bela", "Charu", "Dev"],
          why: "From tallest: Esha, Charu, Aman, Bela, Dev. Aman is third of five." },
        { q: "If it rains, the match is always cancelled. The match was not cancelled. What must be true?", o: ["It did not rain", "It rained a little", "It will rain later", "Nothing can be concluded"],
          why: "Rain always means a cancelled match. The match went ahead, so it cannot have rained." }
      ]
    },
    verbal: {
      name: "Verbal", hint: "Understanding words, sentences and meaning",
      color: "#D65C87", ink: "#A8325F", icon: "ver",
      tip: "Read one good article a day and note the new words. For passages, choose only what the text actually says.",
      careers: [["Journalist", "career-as-journalist.html"], ["Lawyer", "career-as-lawyer.html"], ["Content Writer", "career-as-content-writer.html"], ["Teacher", "career-as-teacher.html"]],
      bank: [
        { q: "Which word is closest in meaning to “meticulous”?", o: ["Very careful", "Very fast", "Very cheerful", "Very strict"],
          why: "A meticulous person pays close attention to every detail." },
        { q: "Which word is the opposite of “scarce”?", o: ["Abundant", "Rare", "Expensive", "Fragile"],
          why: "Scarce means in short supply. Abundant means plentiful." },
        { q: "Author is to novel as composer is to …", o: ["Symphony", "Orchestra", "Piano", "Audience"],
          why: "An author creates a novel, and a composer creates a symphony. The orchestra only performs it." },
        { q: "Choose the correct word: “Neither of the two answers ___ correct.”", o: ["is", "are", "were", "have"],
          why: "“Neither” is singular here, so it takes “is”." },
        { q: "Choose the best word: “Although the plan looked simple on paper, carrying it out proved ___.”", o: ["difficult", "effortless", "easy", "straightforward"],
          why: "“Although” signals a contrast with “simple”, so the missing word must mean the opposite." },
        { q: "“A school replaced printed notices with an app. Fewer parents missed deadlines, but some parents without smartphones stopped getting updates.” Which statement does this support?", o: ["The change helped some parents and left others out", "Most parents did not have smartphones", "Printed notices worked better for everyone", "The school went back to printed notices"],
          why: "The passage gives one benefit and one drawback. The other statements go beyond what it says." },
        { q: "Which spelling is correct?", o: ["Accommodation", "Accomodation", "Acommodation", "Acomodation"],
          why: "It has a double c and a double m: accommodation." },
        { q: "What does it mean to “read between the lines”?", o: ["To notice a meaning that is not stated directly", "To read very quickly", "To skip the difficult parts", "To check for spelling mistakes"],
          why: "It means working out what someone is implying but has not said." }
      ]
    },
    spatial: {
      name: "Spatial", hint: "Picturing shapes and turning them in your mind",
      color: "#2A9488", ink: "#1B6E65", icon: "spa",
      tip: "Fold real paper nets, sketch objects from different sides, and try puzzles that need shapes turned or fitted together.",
      careers: [["Architect", "career-as-architect.html"], ["Mechanical Engineer", "career-as-mechanical-engineer.html"], ["Interior Designer", "career-as-interior-designer.html"], ["Civil Engineer", "career-as-civil-engineer.html"]],
      bank: [
        rotation(F_SHAPE, 1, [0, 1, 2]),
        rotation(P_SHAPE, 3, [0, 1, 3]),
        mirror(L_SHAPE),
        mirror(Y_SHAPE),
        cubes([[3, 2, 1], [2, 1, 1]], 10, [8, 9, 11], "Count column by column. Back row: 3 + 2 + 1 = 6. Front row: 2 + 1 + 1 = 4. Together, 10."),
        cubes([[3, 3, 1], [2, 1, 1], [1, 1, 1]], 14, [12, 13, 16], "Count column by column. Back row: 3 + 3 + 1 = 7. Middle row: 2 + 1 + 1 = 4. Front row: 3. Together, 14."),
        net([[1, 0, "A"], [0, 1, "B"], [1, 1, "C"], [2, 1, "D"], [1, 2, "E"], [1, 3, "F"]], "A", ["E", "C", "D", "F"],
          "A, C, E and F form a strip that wraps around the cube. Faces two steps apart in the strip end up opposite, so A faces E."),
        net([[0, 0, "P"], [0, 1, "Q"], [1, 1, "R"], [2, 1, "S"], [3, 1, "T"], [3, 2, "U"]], "Q", ["S", "P", "T", "U"],
          "Q, R, S and T form a strip that wraps around the cube. Faces two steps apart in the strip end up opposite, so Q faces S.")
      ]
    }
  };
  var ORDER = ["numerical", "logical", "verbal", "spatial"];

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { AREAS: AREAS, ORDER: ORDER, PER_AREA: PER_AREA, turn: turn, flip: flip, normal: normal };
    return;
  }

  /* ---- helpers ---- */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fig(cls, markup) { var e = el("div", cls); e.innerHTML = markup; return e; }
  function icon(area) { return fig("apt-ic", '<svg aria-hidden="true"><use href="#i-' + AREAS[area].icon + '"/></svg>'); }
  function tint(node, area) { node.style.setProperty("--ac", AREAS[area].color); node.style.setProperty("--ai", AREAS[area].ink); return node; }
  var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function button(cls, text, fn) { var b = el("button", cls, text); b.type = "button"; b.addEventListener("click", fn); return b; }
  function track(name) { try { if (window.gtag) gtag("event", name, { event_category: "aptitude_test" }); } catch (e) {} }
  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function figureFor(q) {
    return q.shape ? drawShape(q.shape) : q.rows ? drawCubes(q.rows) : q.faces ? drawNet(q.faces) : null;
  }
  // Fills an element with option i, whether it is words or a drawing.
  function putOption(node, q, i) {
    if (q.cells) node.appendChild(fig("apt-optfig", toSvg(drawShape(q.cells[i]))));
    else node.appendChild(el("span", "", String(q.o[i])));
    return node;
  }

  var root, state, ticker;

  function newPaper() {
    var paper = [];
    ORDER.forEach(function (area) {
      shuffle(AREAS[area].bank).slice(0, PER_AREA).forEach(function (q) {
        var order = [0, 1, 2, 3];
        if (q.num) order.sort(function (a, b) {
          return parseFloat(String(q.o[a]).replace(/[^\d.]/g, "")) - parseFloat(String(q.o[b]).replace(/[^\d.]/g, ""));
        });
        else order = shuffle(order);
        paper.push({ area: area, q: q, order: order, pick: null });
      });
    });
    return paper;
  }

  function start(timed) {
    clearInterval(ticker);
    state = { paper: newPaper(), i: 0, deadline: timed ? Date.now() + MINUTES * 60000 : 0, timed: timed, late: false, began: Date.now(), seen: -1 };
    document.body.classList.add("apt-on", "apt-began"); // hides the booking bar mid-test, and folds the hero away
    track("aptitude_start");
    if (timed) ticker = setInterval(tick, 500);
    renderQuestion();
  }
  function clock() {
    var s = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
    return Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2);
  }
  function tick() {
    if (Date.now() >= state.deadline) { state.late = true; finish(); return; }
    var c = document.getElementById("aptClock");
    if (!c) return;
    c.lastChild.textContent = clock();
    c.style.setProperty("--left", (state.deadline - Date.now()) / (MINUTES * 60000));
    c.classList.toggle("low", state.deadline - Date.now() < 60000);
  }
  function go(i) { state.i = i; renderQuestion(); }
  function show(card, focusOn) {
    root.innerHTML = ""; root.appendChild(card);
    focusOn.tabIndex = -1;
    try { focusOn.focus({ preventScroll: true }); } catch (e) {}
    if (card.getBoundingClientRect().top < 60) card.scrollIntoView({ block: "start", behavior: "instant" });
  }

  function renderQuestion() {
    var total = state.paper.length, n = state.i, item = state.paper[n], q = item.q, last = n === total - 1;
    var card = tint(el("div", "apt-card apt-ask" + (n < state.seen ? " rev" : "")), item.area);
    state.seen = n;

    var prog = el("div", "apt-prog"); prog.setAttribute("aria-hidden", "true");
    ORDER.forEach(function (area) { prog.appendChild(tint(el("span"), area)).appendChild(el("i")); });
    function fillProgress() {
      ORDER.forEach(function (area, i) {
        var done = state.paper.filter(function (p) { return p.area === area && p.pick !== null; }).length;
        prog.children[i].firstChild.style.transform = "scaleX(" + done / PER_AREA + ")";
      });
    }
    fillProgress();
    card.appendChild(prog);

    var head = el("div", "apt-head");
    var tag = el("span", "apt-area"); tag.appendChild(icon(item.area)); tag.appendChild(el("span", "", AREAS[item.area].name));
    head.appendChild(tag);
    var step = el("span", "apt-step"); step.appendChild(el("span", "", "Question ")); step.append((n + 1) + " of " + total);
    head.appendChild(step);
    if (state.timed) {
      var t = el("span", "apt-clock"); t.appendChild(fig("apt-dial", '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle class="run" cx="12" cy="12" r="9" pathLength="1"/></svg>'));
      t.appendChild(el("span", "", clock())); t.style.setProperty("--left", (state.deadline - Date.now()) / (MINUTES * 60000)); t.id = "aptClock"; t.setAttribute("role", "timer"); t.setAttribute("aria-label", "Time left");
      head.appendChild(t);
    }
    card.appendChild(head);

    var h = el("h2", "apt-q", q.q); h.id = "aptQ"; card.appendChild(h);
    var f = figureFor(q); if (f) card.appendChild(fig("apt-fig", toSvg(f)));

    var opts = el("div", "apt-opts" + (q.cells ? " figs" : ""));
    opts.setAttribute("role", "group"); opts.setAttribute("aria-labelledby", "aptQ");
    var next;
    item.order.forEach(function (orig, pos) {
      var b = button("apt-opt", null, function () {
        item.pick = orig;
        Array.prototype.forEach.call(opts.children, function (o) { o.setAttribute("aria-pressed", String(o === b)); });
        if (!last) next.textContent = "Next →";
        nav.children[n].classList.add("done");
        fillProgress();
      });
      b.setAttribute("aria-pressed", String(item.pick === orig));
      if (q.cells) b.setAttribute("aria-label", "Figure " + "ABCD"[pos]);
      b.appendChild(el("b", "", "ABCD"[pos]));
      putOption(b, q, orig);
      opts.appendChild(b);
    });
    card.appendChild(opts);

    var row = el("div", "apt-row");
    var back = button("apt-ghost", "← Back", function () { go(n - 1); });
    if (!n) back.style.visibility = "hidden";
    next = button("apt-next", last ? "Finish" : (item.pick === null ? "Skip →" : "Next →"), function () { if (last) confirmFinish(); else go(n + 1); });
    row.appendChild(back); row.appendChild(next);
    card.appendChild(row);

    var nav = el("div", "apt-nav"); nav.setAttribute("role", "group"); nav.setAttribute("aria-label", "Jump to a question");
    state.paper.forEach(function (p, i) {
      var d = tint(button("apt-dot" + (p.pick !== null ? " done" : "") + (i === n ? " now" : ""), String(i + 1), function () { go(i); }), p.area);
      d.setAttribute("aria-label", "Question " + (i + 1) + (p.pick !== null ? ", answered" : ", not answered"));
      if (i === n) d.setAttribute("aria-current", "step");
      nav.appendChild(d);
    });
    card.appendChild(nav);
    show(card, h);
  }

  function confirmFinish() {
    var blank = state.paper.filter(function (p) { return p.pick === null; }).length;
    if (!blank) { finish(); return; }
    var card = el("div", "apt-card apt-center");
    var h = el("h2", "apt-q", blank === 1 ? "You left 1 question blank" : "You left " + blank + " questions blank");
    card.appendChild(h);
    card.appendChild(el("p", "apt-sub", "There is no negative marking, so a best guess costs nothing."));
    var row = el("div", "apt-row center");
    row.appendChild(button("apt-ghost", "See my result", finish));
    row.appendChild(button("apt-next", "Go back to them", function () {
      for (var i = 0; i < state.paper.length; i++) if (state.paper[i].pick === null) { go(i); return; }
    }));
    card.appendChild(row);
    show(card, h);
  }

  function verdict(s) {
    if (!s.tried) return "Not attempted";
    return s.right >= 4 ? "Strong today" : s.right === 3 ? "Steady" : "Worth practising";
  }

  function finish() {
    clearInterval(ticker);
    document.body.classList.remove("apt-on");
    track("aptitude_complete");
    var scores = ORDER.map(function (area) {
      var mine = state.paper.filter(function (p) { return p.area === area; });
      return { area: area, of: mine.length,
        tried: mine.filter(function (p) { return p.pick !== null; }).length,
        right: mine.filter(function (p) { return p.pick === 0; }).length };
    });
    var total = scores.reduce(function (n, s) { return n + s.right; }, 0);
    var best = Math.max.apply(null, scores.map(function (s) { return s.right; }));
    var top = best >= 3 ? scores.filter(function (s) { return s.right === best; }) : [];

    var took = Math.max(1, Math.round((Math.min(Date.now(), state.deadline || Infinity) - state.began) / 60000));
    var card = el("div", "apt-card apt-done");
    var h = el("h2", "apt-score", state.late ? "Time’s up. Here is your result" : "Your result");
    card.appendChild(h);
    var summary = !top.length
      ? "A first attempt is a starting point, not a limit. These skills improve quickly with practice, and the explanations below are the best place to begin."
      : top.length === ORDER.length
        ? "You scored evenly across all four areas."
        : (top.length > 1 ? "Your best areas today: " : "Your best area today: ") +
          top.map(function (s) { return AREAS[s.area].name.toLowerCase(); }).join(", ").replace(/, ([^,]*)$/, " and $1") + ".";
    card.appendChild(el("p", "apt-sub", summary));

    var charts = el("div", "apt-charts");
    charts.appendChild(fig("apt-ring", ringSvg(scores, total, state.paper.length)));
    charts.appendChild(fig("apt-radar", radarSvg(scores)));
    card.appendChild(charts);

    var bars = el("div", "apt-bars");
    scores.forEach(function (s) {
      var r = tint(el("div", "apt-bar"), s.area);
      r.appendChild(icon(s.area));
      r.appendChild(el("b", "", AREAS[s.area].name));
      r.appendChild(el("span", "apt-num", s.right + " / " + s.of));
      r.appendChild(el("span", "apt-verdict", verdict(s)));
      var tr = el("div", "apt-track"), fill = el("i"); fill.style.width = s.right / s.of * 100 + "%"; tr.appendChild(fill);
      r.appendChild(tr);
      r.appendChild(el("small", "", s.right < 3 ? AREAS[s.area].tip : AREAS[s.area].hint));
      bars.appendChild(r);
    });
    card.appendChild(bars);
    card.appendChild(reportBox(scores, total, top, summary, state.late || !state.timed ? "" : took + (took === 1 ? " minute" : " minutes")));

    if (top.length && top.length < ORDER.length) {
      card.appendChild(el("h3", "apt-h3", top.length > 1 ? "Careers that use these skills" : "Careers that use this skill"));
      var seen = {}, chips = el("div", "apt-chips");
      top.forEach(function (s) {
        AREAS[s.area].careers.forEach(function (c) {
          if (seen[c[1]]) return; seen[c[1]] = 1;
          var a = el("a", "", c[0]); a.href = c[1]; chips.appendChild(a);
        });
      });
      card.appendChild(chips);
    }
    card.appendChild(el("p", "apt-note", "Five questions per area is a small sample, so read this as a snapshot of today and not a measure of intelligence. Aptitude is also only half the picture: what you enjoy matters as much."));

    var row = el("div", "apt-row center");
    var snap = el("a", "apt-next", "Now check your interests, free"); snap.href = "assessment.html#free-test";
    var book = el("a", "apt-ghost", "Talk it through with a counsellor"); book.href = "book-session.html";
    row.appendChild(snap); row.appendChild(book); card.appendChild(row);

    card.appendChild(el("h3", "apt-h3", "Check your answers"));
    state.paper.forEach(function (p, i) {
      var ok = p.pick === 0, d = el("details", "apt-rev");
      var sum = el("summary");
      sum.appendChild(el("span", "apt-mark " + (ok ? "ok" : p.pick === null ? "blank" : "no"), ok ? "Right" : p.pick === null ? "Blank" : "Wrong"));
      sum.appendChild(el("span", "", (i + 1) + ". " + p.q.q));
      d.appendChild(sum);
      var f = figureFor(p.q); if (f) d.appendChild(fig("apt-fig small", toSvg(f)));
      var ans = el("div", "apt-ans");
      if (!ok && p.pick !== null) ans.appendChild(putOption(el("div", "", "Your answer: "), p.q, p.pick));
      ans.appendChild(putOption(el("div", "", "Correct answer: "), p.q, 0));
      d.appendChild(ans);
      d.appendChild(el("p", "", p.q.why));
      card.appendChild(d);
    });

    var end = el("div", "apt-row center");
    end.appendChild(button("apt-ghost", "Take it again", function () { start(state.timed); }));
    var share = button("apt-ghost", "Share this test", function () {
      var text = "A free aptitude test: numbers, logic, words and shapes. No sign-up.";
      if (navigator.share) { navigator.share({ title: "Free Aptitude Test", text: text, url: TEST_URL }).catch(function () {}); return; }
      if (navigator.clipboard) navigator.clipboard.writeText(TEST_URL).then(function () { share.textContent = "Link copied"; }, function () {});
    });
    end.appendChild(share);
    card.appendChild(end);
    show(card, h);
    if (total >= 12 && !still) confetti(card);
    countUp(card.querySelector(".apt-ring text"), total);
    if (window.LumeAptitudeReport) window.LumeAptitudeReport.load().catch(function () {}); // so the button responds at once
  }

  /* ---- result graphics ---- */
  function ringSvg(scores, total, of) {
    var from = 0, arcs = scores.map(function (s, i) {
      var len = s.right / of, out = !len ? "" : '<circle class="arc" pathLength="1" cx="100" cy="100" r="78" stroke="' + AREAS[s.area].color +
        '" style="--len:' + len + ";animation-delay:" + i * 0.25 + 's" transform="rotate(' + (from * 360 - 90) + ' 100 100)"/>';
      from += len; return out;
    }).join("");
    return '<svg viewBox="0 0 200 200" role="img" aria-label="' + total + " out of " + of + '"><circle class="base" cx="100" cy="100" r="78"/>' + arcs +
      '<text x="100" y="112" text-anchor="middle" class="big">' + total + '</text><text x="100" y="136" text-anchor="middle" class="of">out of ' + of + "</text></svg>";
  }
  function radarSvg(scores) {
    var dir = [[0, -1], [1, 0], [0, 1], [-1, 0]], R = 70;
    function at(i, v) { return (150 + dir[i][0] * R * v) + "," + (100 + dir[i][1] * R * v); }
    function diamond(v) { return [0, 1, 2, 3].map(function (i) { return at(i, typeof v === "number" ? v : v[i]); }).join(" "); }
    var vals = scores.map(function (s) { return Math.max(0.06, s.right / s.of); });
    return '<svg viewBox="0 0 300 200" role="img" aria-label="Chart of your four area scores">' +
      [1, 0.8, 0.6, 0.4, 0.2].map(function (v) { return '<polygon class="web" points="' + diamond(v) + '"/>'; }).join("") +
      '<g class="grow"><polygon class="you" points="' + diamond(vals) + '"/>' + scores.map(function (s, i) {
        return '<circle r="5.5" cx="' + at(i, vals[i]).split(",")[0] + '" cy="' + at(i, vals[i]).split(",")[1] + '" fill="' + AREAS[s.area].color + '"/>';
      }).join("") + "</g>" + scores.map(function (s, i) {
        return '<text x="' + [150, 228, 150, 72][i] + '" y="' + [20, 105, 190, 105][i] + '" text-anchor="' + ["middle", "start", "middle", "end"][i] + '" fill="' + AREAS[s.area].ink + '">' + AREAS[s.area].name + "</text>";
      }).join("") + "</svg>";
  }
  function countUp(node, to) {
    if (still || !to) return;
    var t0 = performance.now();
    (function step(now) {
      var k = Math.min(1, Math.max(0, (now - t0) / 1100));
      node.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }
  function confetti(card) {
    var c = el("div", "apt-confetti"); c.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 36; i++) {
      var p = el("i");
      p.style.cssText = "left:" + (4 + Math.random() * 92) + "%;background:" + AREAS[ORDER[i % 4]].color + ";animation-delay:" + Math.random() * 0.7 +
        "s;--x:" + (Math.random() * 120 - 60) + "px;--r:" + (Math.random() * 900 - 450) + "deg";
      c.appendChild(p);
    }
    card.appendChild(c);
    setTimeout(function () { c.remove(); }, 4000);
  }

  /* ---- PDF ---- */
  function reportBox(scores, total, top, summary, took) {
    var paper = state.paper, box = el("div", "apt-pdf");
    box.appendChild(fig("apt-sheet", '<svg viewBox="0 0 120 140" aria-hidden="true"><use href="#i-report"/></svg>'));
    var body = el("div"); box.appendChild(body);
    body.appendChild(el("h3", "", "Your PDF report"));
    body.appendChild(el("p", "", "Your scores, what to practise next, and all 20 answers explained. Good to print or share with your parents and teachers."));
    var label = el("label", "", "Name on the report (optional)"), input = el("input");
    input.type = "text"; input.maxLength = 60; input.autocomplete = "name"; label.appendChild(input); body.appendChild(label);
    var msg = el("p", "apt-msg"); msg.setAttribute("role", "status");
    var b = button("apt-dl", "Download PDF report", function () {
      if (b.disabled) return;
      b.disabled = true; msg.textContent = "Preparing your report…";
      track("aptitude_pdf");
      var careers = [];
      if (top.length < ORDER.length) top.forEach(function (s) {
        AREAS[s.area].careers.forEach(function (c) { if (careers.indexOf(c[0]) < 0) careers.push(c[0]); });
      });
      Promise.resolve().then(function () { return window.LumeAptitudeReport.download({
        name: input.value, total: total, of: paper.length, took: took, summary: summary, careers: careers,
        date: new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }),
        areas: scores.map(function (s) {
          var a = AREAS[s.area];
          return { name: a.name, color: a.color, ink: a.ink, hint: a.hint, tip: a.tip, right: s.right, of: s.of, verdict: verdict(s) };
        }),
        answers: paper.map(function (p) {
          var q = p.q, wrong = p.pick !== null && p.pick !== 0;
          return { q: q.q, why: q.why, color: AREAS[p.area].color, mark: p.pick === null ? "Blank" : wrong ? "Wrong" : "Right", figure: figureFor(q),
            right: q.cells ? "" : q.o[0], rightFig: q.cells ? drawShape(q.cells[0]) : null,
            yours: wrong && !q.cells ? q.o[p.pick] : "", yoursFig: wrong && q.cells ? drawShape(q.cells[p.pick]) : null };
        })
      }); }).then(function () { msg.textContent = "Your report has been downloaded."; },
        function () { msg.textContent = "The report could not be made. Please check your internet connection and try again."; })
        .then(function () { b.disabled = false; });
    });
    body.appendChild(b); body.appendChild(msg);
    return box;
  }

  function init() {
    root = document.getElementById("aptApp");
    var go = document.getElementById("aptStart");
    if (!root || !go) return;
    go.addEventListener("click", function () {
      var timed = !document.getElementById("aptUntimed").checked;
      document.getElementById("aptIntro").hidden = true;
      root.hidden = false;
      start(timed);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
