/* ==================================================================
   Lume Live — Free Aptitude Test
   ------------------------------------------------------------------
   Twenty questions with right answers: five each of numerical, logical,
   verbal and spatial, drawn from a bank of 30 per area. There are two levels,
   by class, each with its own time limit and mix of easy, medium and hard.
   This browser remembers which questions it has shown, so at least three
   tests in a row share none.

   It is a practice test, not a normed one. The result reports raw scores
   and never a percentile, an IQ or a "you should become X", because no
   Indian norm group has sat these questions. Answers never leave the
   browser: analytics gets "started" and "finished", not a score.

   tools/aptitude.test.mjs checks the answer key. Run it after editing
   the bank:  npm run aptitude:test
   ================================================================== */
(function () {
  "use strict";

  // mix: how many easy (1), medium (2) and hard (3) questions per area
  var LEVELS = {
    junior: { name: "Class 9–10", minutes: 20, mix: { 1: 3, 2: 2, 3: 0 } },
    senior: { name: "Class 11–12 or above", minutes: 15, mix: { 1: 1, 2: 2, 3: 2 } }
  };
  var PER_AREA = 5;
  var SEEN_KEY = "lumeAptitudeSeen";
  var TEST_URL = "https://lumelive.co.in/free-aptitude-test.html";

  /* ---- figures for the spatial questions ---- */
  // Every shape is a list of [x, y] cells with no symmetry at all, so its
  // mirror image can never be turned to match it.
  var F_SHAPE = [[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]];
  var P_SHAPE = [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [0, 3]];
  var L_SHAPE = [[0, 0], [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [2, 2]];
  var Y_SHAPE = [[1, 0], [0, 1], [1, 1], [1, 2], [1, 3], [2, 3]];

  var C_SHAPE = [[0, 0], [1, 0], [2, 0], [0, 1], [0, 2], [1, 2]];
  var N_SHAPE = [[0, 0], [1, 0], [1, 1], [2, 1], [3, 1]];
  var W_SHAPE = [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2], [3, 2]];
  var S_SHAPE = [[0, 0], [1, 0], [1, 1], [1, 2], [2, 2], [1, 3]];
  var Z_SHAPE = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [2, 3], [3, 3]];
  var H_SHAPE = [[0, 0], [0, 1], [1, 1], [2, 1], [2, 0], [2, 2], [2, 3]];

  var E_SHAPE = [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [2, 1], [2, 2]];
  var T_SHAPE = [[1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [1, 2], [1, 3]];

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
    var nr = rows.length, nc = rows[0].length, top = Math.max.apply(null, [].concat.apply([], rows)) * U + 6, left = nr * X + 6;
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
  function water(shape) {
    return {
      q: "This shape stands at the edge of still water. What does its reflection in the water look like?",
      shape: shape, kind: "water",
      cells: [turn(flip(shape), 2), shape, turn(shape, 2), flip(shape)],
      why: "Water below a shape swaps top and bottom but keeps left and right where they are."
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

  /* ---- the bank: per area, 10 easy (1), 10 medium (2) and 10 hard (3).
          The FIRST option is always the right one; options are shuffled on
          screen, or sorted when `num` is set. ---- */
  function level(n, list) { list.forEach(function (q) { q.lv = n; }); return list; }
  var AREAS = {
    numerical: {
      name: "Numerical", hint: "Working with quantities, ratios and percentages",
      color: "#4B4FC4", ink: "#3A3DAA", icon: "num",
      tip: "Learn the common percentage and fraction pairs by heart, then do ten short ratio, average and percentage questions a day.",
      careers: [["Data Analyst", "career-as-data-analyst.html"], ["Chartered Accountant", "career-as-chartered-accountant.html"], ["Actuary", "career-as-actuary.html"], ["Economist", "career-as-economist.html"]],
      bank: [].concat(level(1, [
        { q: "12 workers finish a job in 15 days. At the same pace, how many days would 20 workers take?", o: ["9", "8", "10", "25"], num: true,
          why: "The job is 12 × 15 = 180 worker-days. 180 ÷ 20 = 9 days." },
        { q: "A trader buys an item for ₹480 and sells it for ₹600. What is the profit percentage?", o: ["25%", "20%", "12%", "30%"], num: true,
          why: "Profit is ₹120. Profit percentage is measured on the cost price: 120 ÷ 480 = 25%." },
        { q: "You scored 72, 65 and 80 in three tests. What do you need in the fourth to average exactly 75?", o: ["83", "75", "78", "85"], num: true,
          why: "Four tests averaging 75 add up to 300. You already have 217, so you need 83." },
        { q: "What is 15% of 240?", o: ["36", "24", "30", "40"], num: true,
          why: "10% of 240 is 24 and 5% is 12. Together that is 36." },
        { q: "A car covers 180 km in 3 hours. At the same speed, how far does it go in 5 hours?", o: ["300 km", "240 km", "270 km", "360 km"], num: true,
          why: "180 ÷ 3 = 60 km an hour. 60 × 5 = 300 km." },
        { q: "Three-quarters of a class of 64 students passed a test. How many passed?", o: ["48", "16", "42", "52"], num: true,
          why: "One quarter of 64 is 16. Three quarters is 16 × 3 = 48." },
        { q: "6 notebooks cost ₹150. How much do 10 of the same notebooks cost?", o: ["₹250", "₹225", "₹240", "₹300"], num: true,
          why: "One notebook costs 150 ÷ 6 = ₹25. Ten cost ₹250." },
        { q: "A recipe uses 2 cups of rice for 5 people. How many cups are needed for 20 people?", o: ["8", "4", "10", "12"], num: true,
          why: "20 people is 4 times as many as 5, so you need 2 × 4 = 8 cups." },
        { q: "What is the average of 12, 18 and 30?", o: ["20", "18", "22", "30"], num: true,
          why: "They add up to 60. 60 ÷ 3 = 20." },
        { q: "The price of a jacket falls from ₹2,000 to ₹1,700. What is the percentage decrease?", o: ["15%", "12%", "17%", "30%"], num: true,
          why: "The price falls by ₹300. 300 ÷ 2,000 = 15%." }
      ]), level(2, [
        { q: "A shirt marked ₹800 is sold at 25% off. 5% GST is then added to the discounted price. What do you pay?", o: ["₹630", "₹600", "₹640", "₹672"], num: true,
          why: "25% off ₹800 leaves ₹600. 5% of ₹600 is ₹30, so you pay ₹630." },
        { q: "A 150 m long train passes a pole in 9 seconds. What is its speed in km/h?", o: ["60", "54", "72", "90"], num: true,
          why: "It covers its own length: 150 ÷ 9 metres per second. Multiply by 3.6 to get 60 km/h." },
        { q: "A class of 45 has boys and girls in the ratio 3 : 2. Five more girls join. What is the new ratio of boys to girls?", o: ["27 : 23", "3 : 7", "9 : 8", "27 : 18"],
          why: "45 splits into 27 boys and 18 girls. With five more girls it is 27 : 23." },
        { q: "The average of five numbers is 18. One number is removed and the average of the rest becomes 16. Which number was removed?", o: ["26", "2", "20", "34"], num: true,
          why: "The five add up to 90 and the remaining four add up to 64. 90 − 64 = 26." },
        { q: "₹10,000 is invested at 10% a year, compounded yearly. How much interest is earned in two years?", o: ["₹2,100", "₹1,000", "₹2,000", "₹2,200"], num: true,
          why: "₹1,000 in year one, then 10% of ₹11,000, which is ₹1,100, in year two. Together that is ₹2,100." },
        { q: "How much simple interest does ₹5,000 earn at 8% a year over 3 years?", o: ["₹1,200", "₹400", "₹1,000", "₹1,240"], num: true,
          why: "8% of ₹5,000 is ₹400 a year. Over three years that is ₹1,200." },
        { q: "A mother is 4 times as old as her daughter. In 20 years she will be twice as old as her daughter. How old is the daughter now?", o: ["10", "8", "12", "20"], num: true,
          why: "If the daughter is d, then 4d + 20 = 2 × (d + 20). That gives 2d = 20, so d = 10." },
        { q: "A rectangular field is 12 m long and 5 m wide. How far is it in a straight line from one corner to the opposite corner?", o: ["13 m", "11 m", "15 m", "17 m"], num: true,
          why: "By Pythagoras, 12² + 5² = 144 + 25 = 169, and the square root of 169 is 13." },
        { q: "A ₹500 item goes up in price by 20%. The new price is then cut by 20%. What does it cost now?", o: ["₹480", "₹490", "₹500", "₹520"], num: true,
          why: "It rises to ₹600. 20% of ₹600 is ₹120, so the price falls to ₹480." },
        { q: "One tap fills a tank in 6 hours and another fills it in 3 hours. How long do they take together?", o: ["2 hours", "3 hours", "4.5 hours", "9 hours"], num: true,
          why: "In one hour they fill 1/6 + 1/3 = 1/2 of the tank, so the whole tank takes 2 hours." }
      ]), level(3, [
        { q: "Two trains, 100 m and 140 m long, run towards each other on parallel tracks at 48 km/h and 60 km/h. How many seconds do they take to pass each other completely?", o: ["8", "6", "10", "20"], num: true,
          why: "Their speeds add up to 108 km/h, which is 30 m/s. Together they cover 240 m, and 240 ÷ 30 = 8 seconds." },
        { q: "40 litres of a milk and water mixture is 10% water. How many litres of water must be added to make it 20% water?", o: ["5", "4", "8", "10"], num: true,
          why: "There are 36 litres of milk, which must become 80% of the total. 36 ÷ 0.8 = 45 litres, so add 5 litres." },
        { q: "A bag holds 3 red and 5 blue balls. Two balls are drawn without putting the first one back. What is the chance that both are red?", o: ["3/28", "9/64", "3/8", "3/32"],
          why: "The chance is 3/8 for the first and 2/7 for the second. 3/8 × 2/7 = 6/56 = 3/28." },
        { q: "Asha can finish a job in 12 days and Bala in 18 days. They work together for 6 days. What fraction of the job is left?", o: ["1/6", "5/6", "1/4", "1/3"],
          why: "Each day they do 1/12 + 1/18 = 5/36 of the job. In 6 days they do 30/36, so 6/36 = 1/6 is left." },
        { q: "A shopkeeper marks goods 40% above cost and then gives a 15% discount. What is the profit percentage?", o: ["19%", "12.5%", "15%", "25%"], num: true,
          why: "If the cost is ₹100, the marked price is ₹140. 15% off ₹140 leaves ₹119, a profit of 19%." },
        { q: "In a group of 40 students, 25 play cricket, 20 play football and 5 play neither. How many play both?", o: ["10", "5", "15", "20"], num: true,
          why: "35 students play at least one game. 25 + 20 = 45 counts the ones who play both twice, so 45 − 35 = 10." },
        { q: "Asha earns 20% less than Bala. By what percentage is Bala’s salary more than Asha’s?", o: ["25%", "20%", "22.5%", "30%"], num: true,
          why: "If Bala earns ₹100, Asha earns ₹80. The ₹20 difference is 25% of ₹80." },
        { q: "In how many ways can 5 people stand in a row if two of them must stand next to each other?", o: ["48", "24", "60", "120"], num: true,
          why: "Treat the pair as one person: 4 units can be arranged in 24 ways, and the pair can swap places. 24 × 2 = 48." },
        { q: "A boat travels 24 km downstream in 2 hours and the same distance back upstream in 3 hours. What is the speed of the stream?", o: ["2 km/h", "1 km/h", "3 km/h", "4 km/h"], num: true,
          why: "The speeds are 12 km/h down and 8 km/h up. The stream is half the difference: 4 ÷ 2 = 2 km/h." },
        { q: "What is the last digit of 7 to the power 2026?", o: ["9", "1", "3", "7"], num: true,
          why: "The last digits repeat every four: 7, 9, 3, 1. 2026 leaves a remainder of 2 when divided by 4, so the last digit is 9." }
      ]))
    },
    logical: {
      name: "Logical", hint: "Spotting patterns and reasoning step by step",
      color: "#E0A838", ink: "#845600", icon: "log",
      tip: "Write down every step instead of holding it in your head. Practise number series, codes and seating or ranking puzzles.",
      careers: [["Software Engineer", "career-as-software-engineer.html"], ["Lawyer", "career-as-lawyer.html"], ["Data Scientist", "career-as-data-scientist.html"], ["Management Consultant", "career-as-management-consultant.html"]],
      bank: [].concat(level(1, [
        { q: "What comes next?  3, 6, 11, 18, 27, …", o: ["38", "36", "37", "40"], num: true,
          why: "The gaps are 3, 5, 7, 9, so the next gap is 11. 27 + 11 = 38." },
        { q: "What comes next?  2, 6, 12, 20, 30, …", o: ["42", "36", "40", "44"], num: true,
          why: "The gaps grow by 2 each time: 4, 6, 8, 10, then 12. 30 + 12 = 42." },
        { q: "If CAT is written as DBU, how is DOG written in the same code?", o: ["EPH", "CNF", "EPG", "FQI"],
          why: "Each letter moves one place forward: D to E, O to P, G to H." },
        { q: "You face north. You turn right, right again, then left. Which way are you facing?", o: ["East", "West", "South", "North"],
          why: "North, right to east, right to south, left back to east." },
        { q: "Which number does not belong with the others?  4, 9, 16, 20, 25", o: ["20", "9", "16", "25"], num: true,
          why: "4, 9, 16 and 25 are square numbers. 20 is not." },
        { q: "What comes next?  81, 27, 9, 3, …", o: ["1", "0", "2", "6"], num: true,
          why: "Each number is the one before it divided by 3. 3 ÷ 3 = 1." },
        { q: "Which letter comes next?  A, C, E, G, …", o: ["I", "H", "J", "K"],
          why: "The series skips one letter each time, so after G comes I." },
        { q: "If yesterday was Tuesday, what day is the day after tomorrow?", o: ["Friday", "Thursday", "Saturday", "Sunday"],
          why: "Today is Wednesday, tomorrow is Thursday, and the day after that is Friday." },
        { q: "All the roses in a garden are red. You pick a rose from that garden. What must be true?", o: ["It is red", "It has thorns", "The garden has only roses", "Every red flower there is a rose"],
          why: "All its roses are red, so yours is red. The statement says nothing about other flowers or thorns." },
        { q: "You are 7th from the front of a queue and 14th from the back. How many people are in the queue?", o: ["20", "19", "21", "22"], num: true,
          why: "7 + 14 = 21 counts you twice, so there are 20 people." }
      ]), level(2, [
        { q: "All doctors at a hospital are graduates. Some graduates are singers. Which statement must be true?", o: ["Some singers are graduates", "Some doctors are singers", "All graduates are doctors", "No doctor is a singer"],
          why: "If some graduates are singers, those same people are singers who are graduates. Nothing tells us whether any of them are doctors." },
        { q: "A woman points to a boy’s photo and says, “His mother is my mother’s only daughter.” How is the boy related to her?", o: ["Her son", "Her brother", "Her nephew", "Her cousin"],
          why: "Her mother’s only daughter is the woman herself. So she is the boy’s mother." },
        { q: "Aman is taller than Bela. Charu is taller than Aman. Dev is shorter than Bela. Esha is taller than Charu. Who is in the middle by height?", o: ["Aman", "Bela", "Charu", "Dev"],
          why: "From tallest: Esha, Charu, Aman, Bela, Dev. Aman is third of five." },
        { q: "If it rains, the match is always cancelled. The match was not cancelled. What must be true?", o: ["It did not rain", "It rained a little", "It will rain later", "Nothing can be concluded"],
          why: "Rain always means a cancelled match. The match went ahead, so it cannot have rained." },
        { q: "What comes next?  5, 11, 23, 47, …", o: ["95", "71", "92", "94"], num: true,
          why: "Each number is double the one before it, plus 1. 47 × 2 + 1 = 95." },
        { q: "If BAD is written as 214, how is FACE written in the same code?", o: ["6135", "5136", "6134", "6235"],
          why: "Each letter becomes its place in the alphabet: F is 6, A is 1, C is 3, E is 5." },
        { q: "1 March is a Monday. What day is 1 April in the same year?", o: ["Thursday", "Tuesday", "Wednesday", "Friday"],
          why: "March has 31 days, which is 4 weeks and 3 days. Three days after Monday is Thursday." },
        { q: "You walk 3 km north, then 4 km east, then 3 km south. Where are you compared with where you started?", o: ["4 km east", "4 km west", "10 km east", "Back at the start"],
          why: "The 3 km north and 3 km south cancel out, which leaves 4 km east." },
        { q: "Ravi is Sita’s brother. Sita is Mohan’s mother. How is Ravi related to Mohan?", o: ["Uncle", "Father", "Brother", "Grandfather"],
          why: "Ravi is the brother of Mohan’s mother, so he is Mohan’s uncle." },
        { q: "Every student who passed had attended all the classes. Nisha attended all the classes. What can you conclude?", o: ["Nisha may or may not have passed", "Nisha passed", "Nisha did not pass", "Everyone who attended passed"],
          why: "Passing required attendance, but attendance did not guarantee passing." }
      ]), level(3, [
        { q: "P, Q, R, S and T sit in a row. P is at the left end and R is in the middle. S sits next to P. T is not at either end. Who is at the right end?", o: ["Q", "R", "S", "T"],
          why: "P is first, S second and R third. T is not at an end, so T is fourth and Q is at the right end." },
        { q: "Three boxes are labelled Apples, Oranges and Mixed. One holds only apples, one only oranges and one a mix, but every label is wrong. You take a fruit from the box labelled Mixed and it is an apple. What is in the box labelled Oranges?", o: ["A mix of both", "Only apples", "Only oranges", "It cannot be known"],
          why: "The box labelled Mixed is not mixed, so it holds only apples. The box labelled Oranges cannot hold only oranges, so it must be the mix." },
        { q: "Each of three people either always tells the truth or always lies. Anu says, “Biju is lying.” Biju says, “Chitra is lying.” Chitra says, “Anu and Biju are both lying.” Who is telling the truth?", o: ["Only Biju", "Only Anu", "Only Chitra", "Anu and Chitra"],
          why: "If Anu were truthful, Biju would be lying and Chitra truthful, but Chitra calls Anu a liar. So Anu is lying, Biju is truthful, and Chitra is lying." },
        { q: "What comes next?  4, 6, 12, 14, 28, 30, …", o: ["60", "32", "58", "62"], num: true,
          why: "The steps alternate: add 2, then double. After 28 + 2 = 30 comes 30 × 2 = 60." },
        { q: "In a club, no engineer is a painter. Some painters are musicians. Which statement must be true?", o: ["Some musicians are not engineers", "Some engineers are musicians", "No musician is an engineer", "All musicians are painters"],
          why: "The musicians who paint cannot be engineers. We know nothing about the other musicians." },
        { q: "Six friends A, B, C, D, E and F sit evenly around a round table. A is opposite D. B sits between A and C. E sits next to D. Who is opposite B?", o: ["E", "F", "C", "D"],
          why: "Going round the table the order is A, B, C, D, E, F. Three places on from B is E." },
        { q: "A building’s alarm sounds only if a door is open. The alarm is sounding. What must be true?", o: ["At least one door is open", "All the doors are open", "Exactly one door is open", "The alarm is faulty"],
          why: "“Only if” means the alarm cannot sound unless a door is open. It does not tell us how many are open." },
        { q: "If RIVER is written as SKYIW, how is LAKE written in the same code?", o: ["MCNI", "MBLF", "MCNJ", "NCNI"],
          why: "The first letter moves 1 place forward, the second 2, the third 3 and so on: L to M, A to C, K to N, E to I." },
        { q: "Today is Saturday. What day will it be 100 days from today?", o: ["Monday", "Sunday", "Tuesday", "Friday"],
          why: "100 days is 14 weeks and 2 days. Two days after Saturday is Monday." },
        { q: "You have 9 coins that look the same, but one is slightly heavier. Using a balance scale, what is the fewest weighings that will always find it?", o: ["2", "1", "3", "4"], num: true,
          why: "Weigh 3 against 3 to find which group of three holds the heavy coin. Then weigh 1 against 1 from that group." }
      ]))
    },
    verbal: {
      name: "Verbal", hint: "Understanding words, sentences and meaning",
      color: "#D65C87", ink: "#A8325F", icon: "ver",
      tip: "Read one good article a day and note the new words. For passages, choose only what the text actually says.",
      careers: [["Journalist", "career-as-journalist.html"], ["Lawyer", "career-as-lawyer.html"], ["Content Writer", "career-as-content-writer.html"], ["Teacher", "career-as-teacher.html"]],
      bank: [].concat(level(1, [
        { q: "Which word is the opposite of “scarce”?", o: ["Abundant", "Rare", "Expensive", "Fragile"],
          why: "Scarce means in short supply. Abundant means plentiful." },
        { q: "Author is to novel as composer is to …", o: ["Symphony", "Orchestra", "Piano", "Audience"],
          why: "An author creates a novel, and a composer creates a symphony. The orchestra only performs it." },
        { q: "Choose the best word: “Although the plan looked simple on paper, carrying it out proved ___.”", o: ["difficult", "effortless", "easy", "straightforward"],
          why: "“Although” signals a contrast with “simple”, so the missing word must mean the opposite." },
        { q: "What does it mean to “read between the lines”?", o: ["To notice a meaning that is not stated directly", "To read very quickly", "To skip the difficult parts", "To check for spelling mistakes"],
          why: "It means working out what someone is implying but has not said." },
        { q: "Which word is closest in meaning to “rapid”?", o: ["Quick", "Careful", "Loud", "Heavy"],
          why: "Rapid means happening fast, so quick is the closest." },
        { q: "Which word is the opposite of “generous”?", o: ["Selfish", "Kind", "Wealthy", "Honest"],
          why: "A generous person gives freely. A selfish person keeps things for themselves." },
        { q: "Bird is to nest as bee is to …", o: ["Hive", "Honey", "Flower", "Wing"],
          why: "A bird lives in a nest, and a bee lives in a hive." },
        { q: "Choose the correct word: “She has been living in Pune ___ 2019.”", o: ["since", "for", "from", "by"],
          why: "Use “since” with the point when something began. “For” goes with a length of time, such as “for five years”." },
        { q: "What does it mean to “break the ice”?", o: ["To help people relax and start talking", "To end a friendship", "To make a serious mistake", "To refuse to help"],
          why: "It means getting past the awkward first moments when people meet." },
        { q: "Which sentence is correct?", o: ["He doesn’t like tea.", "He don’t like tea.", "He doesn’t likes tea.", "He not like tea."],
          why: "With “he”, use “doesn’t” and then the plain verb “like”." }
      ]), level(2, [
        { q: "Which word is closest in meaning to “meticulous”?", o: ["Very careful", "Very fast", "Very cheerful", "Very strict"],
          why: "A meticulous person pays close attention to every detail." },
        { q: "Choose the correct word: “Neither of the two answers ___ correct.”", o: ["is", "are", "were", "have"],
          why: "“Neither” is singular here, so it takes “is”." },
        { q: "“A school replaced printed notices with an app. Fewer parents missed deadlines, but some parents without smartphones stopped getting updates.” Which statement does this support?", o: ["The change helped some parents and left others out", "Most parents did not have smartphones", "Printed notices worked better for everyone", "The school went back to printed notices"],
          why: "The passage gives one benefit and one drawback. The other statements go beyond what it says." },
        { q: "Which spelling is correct?", o: ["Accommodation", "Accomodation", "Acommodation", "Acomodation"],
          why: "It has a double c and a double m: accommodation." },
        { q: "What does “ambiguous” mean?", o: ["Having more than one possible meaning", "Completely false", "Very detailed", "Easy to understand"],
          why: "An ambiguous sentence can be understood in more than one way." },
        { q: "Which word is the opposite of “reluctant”?", o: ["Eager", "Unwilling", "Tired", "Shy"],
          why: "Reluctant means unwilling. Eager means keen to do something." },
        { q: "Thermometer is to temperature as barometer is to …", o: ["Air pressure", "Wind speed", "Rainfall", "Height"],
          why: "A thermometer measures temperature, and a barometer measures air pressure." },
        { q: "Choose the best word: “The committee could not reach a ___, so the vote was postponed.”", o: ["consensus", "consequence", "conscience", "contrast"],
          why: "A consensus is a general agreement, which is what the committee failed to reach." },
        { q: "“The library opens at 9 am on weekdays. On Saturdays it opens an hour later and closes at 2 pm. It is closed on Sundays.” Which statement is true?", o: ["It opens at 10 am on Saturdays", "It opens at 8 am on Saturdays", "It closes at 2 pm on weekdays", "It is open every day"],
          why: "An hour later than 9 am is 10 am. The passage does not give a weekday closing time." },
        { q: "Choose the correct word: “The new timetable had a good ___ on attendance.”", o: ["effect", "affect", "effort", "affection"],
          why: "“Effect” is the noun, meaning a result. “Affect” is usually the verb." }
      ]), level(3, [
        { q: "Which word is closest in meaning to “pragmatic”?", o: ["Practical", "Stubborn", "Hopeful", "Careless"],
          why: "A pragmatic person deals with things in a sensible, practical way." },
        { q: "Which word is the opposite of “ephemeral”?", o: ["Lasting", "Brief", "Invisible", "Delicate"],
          why: "Ephemeral means lasting only a short time, so its opposite is lasting." },
        { q: "“A café’s sales rose after it began playing music. The owner concludes that the music made people buy more.” Which fact most weakens this conclusion?", o: ["A rival café next door closed that same week", "Some customers liked the music", "The café plays music all day", "Sales stayed high for a month"],
          why: "The rival closing gives another reason for the rise, so the music may not be the cause." },
        { q: "Choose the best word: “Her speech was so ___ that even people who disagreed with her were moved.”", o: ["eloquent", "hesitant", "tedious", "predictable"],
          why: "Eloquent means expressive and persuasive, which fits a speech that moved its critics." },
        { q: "“We should hold the exam in the morning, because students concentrate better then.” What does this argument take for granted?", o: ["Better concentration helps students in an exam", "Students dislike afternoon exams", "The exam should be shorter", "All students wake up early"],
          why: "The reason only supports the plan if concentration matters for how students do in the exam." },
        { q: "Which word is closest in meaning to “candid”?", o: ["Frank", "Secretive", "Polite", "Sweet"],
          why: "A candid person says openly and honestly what they think." },
        { q: "Which word is the opposite of “frugal”?", o: ["Extravagant", "Thrifty", "Hungry", "Careful"],
          why: "A frugal person avoids waste and spends little. An extravagant person spends too much." },
        { q: "Which of these sentences has no grammar mistake?", o: ["The list of winners is on the notice board.", "The list of winners are on the notice board.", "The lists of winners is on the notice board.", "The list of winners have gone up on the notice board."],
          why: "The verb goes with “list”, which is singular, and not with “winners”." },
        { q: "“The minister’s answer was long, polished and entirely beside the point.” What does the writer think of the answer?", o: ["It did not address the question", "It was too short", "It was honest and useful", "It was hard to hear"],
          why: "“Beside the point” means not relevant to what was being asked." },
        { q: "Drought is to rain as famine is to …", o: ["Food", "Water", "Farmer", "Disease"],
          why: "A drought is a severe lack of rain, and a famine is a severe lack of food." }
      ]))
    },
    spatial: {
      name: "Spatial", hint: "Picturing shapes and turning them in your mind",
      color: "#2A9488", ink: "#1B6E65", icon: "spa",
      tip: "Fold real paper nets, sketch objects from different sides, and try puzzles that need shapes turned or fitted together.",
      careers: [["Architect", "career-as-architect.html"], ["Mechanical Engineer", "career-as-mechanical-engineer.html"], ["Interior Designer", "career-as-interior-designer.html"], ["Civil Engineer", "career-as-civil-engineer.html"]],
      bank: [].concat(level(1, [
        mirror(L_SHAPE),
        mirror(Y_SHAPE),
        mirror(C_SHAPE),
        mirror(W_SHAPE),
        cubes([[2, 1], [1, 1]], 5, [4, 6, 7], "Count column by column. Back row: 2 + 1 = 3. Front row: 1 + 1 = 2. Together, 5."),
        cubes([[3, 1], [1, 1]], 6, [4, 5, 7], "Count column by column. Back row: 3 + 1 = 4. Front row: 1 + 1 = 2. Together, 6."),
        cubes([[2, 2, 1], [1, 1, 1]], 8, [6, 7, 9], "Count column by column. Back row: 2 + 2 + 1 = 5. Front row: 3. Together, 8."),
        net([[1, 0, "A"], [0, 1, "B"], [1, 1, "C"], [2, 1, "D"], [1, 2, "E"], [1, 3, "F"]], "A", ["E", "C", "D", "F"],
          "A, C, E and F form a strip that wraps around the cube. Faces two steps apart in the strip end up opposite, so A faces E."),
        net([[0, 0, "P"], [0, 1, "Q"], [1, 1, "R"], [2, 1, "S"], [3, 1, "T"], [3, 2, "U"]], "Q", ["S", "P", "T", "U"],
          "Q, R, S and T form a strip that wraps around the cube. Faces two steps apart in the strip end up opposite, so Q faces S."),
        net([[1, 0, "J"], [0, 1, "K"], [1, 1, "L"], [2, 1, "M"], [3, 1, "N"], [1, 2, "O"]], "L", ["N", "K", "M", "J"],
          "K, L, M and N form a strip that wraps around the cube. Faces two steps apart in the strip end up opposite, so L faces N.")
      ]), level(2, [
        rotation(F_SHAPE, 1, [0, 1, 2]),
        rotation(P_SHAPE, 3, [0, 1, 3]),
        rotation(N_SHAPE, 2, [0, 1, 3]),
        water(S_SHAPE),
        water(F_SHAPE),
        cubes([[3, 2, 1], [2, 1, 1]], 10, [8, 9, 11], "Count column by column. Back row: 3 + 2 + 1 = 6. Front row: 2 + 1 + 1 = 4. Together, 10."),
        cubes([[3, 3, 1], [2, 1, 1], [1, 1, 1]], 14, [12, 13, 16], "Count column by column. Back row: 3 + 3 + 1 = 7. Middle row: 2 + 1 + 1 = 4. Front row: 3. Together, 14."),
        cubes([[3, 2, 2], [2, 2, 1]], 12, [10, 11, 13], "Count column by column. Back row: 3 + 2 + 2 = 7. Front row: 2 + 2 + 1 = 5. Together, 12."),
        net([[0, 0, "A"], [0, 1, "B"], [1, 1, "C"], [2, 1, "D"], [3, 1, "E"], [2, 2, "F"]], "A", ["F", "C", "D", "E"],
          "B, C, D and E wrap around the cube like a belt. A and F are the two faces left over, one on each side of the belt, so they are opposite."),
        net([[2, 0, "P"], [0, 1, "Q"], [1, 1, "R"], [2, 1, "S"], [3, 1, "T"], [0, 2, "U"]], "U", ["P", "Q", "S", "R"],
          "Q, R, S and T wrap around the cube like a belt. P and U are the two faces left over, one on each side of the belt, so they are opposite.")
      ]), level(3, [
        rotation(Z_SHAPE, 1, [0, 1, 2]),
        rotation(H_SHAPE, 3, [0, 2, 3]),
        cubes([[4, 3, 2], [3, 2, 1], [2, 1, 1]], 19, [17, 18, 21], "Count column by column. Back row: 4 + 3 + 2 = 9. Middle row: 3 + 2 + 1 = 6. Front row: 2 + 1 + 1 = 4. Together, 19."),
        net([[0, 0, "A"], [1, 0, "B"], [1, 1, "C"], [2, 1, "D"], [2, 2, "E"], [3, 2, "F"]], "B", ["E", "A", "C", "D"],
          "In this staircase net, each face ends up opposite the one three places further along: A and D, B and E, C and F."),
        net([[0, 0, "P"], [1, 0, "Q"], [2, 0, "R"], [2, 1, "S"], [3, 1, "T"], [4, 1, "U"]], "Q", ["T", "P", "S", "U"],
          "P and R fold up on either side of Q, so they face each other. In the same way S and U face each other. That leaves Q opposite T."),
        rotation(E_SHAPE, 1, [0, 1, 3]),
        rotation(T_SHAPE, 2, [0, 1, 3]),
        cubes([[4, 4, 2], [3, 2, 1], [2, 2, 1]], 21, [19, 20, 23], "Count column by column. Back row: 4 + 4 + 2 = 10. Middle row: 3 + 2 + 1 = 6. Front row: 2 + 2 + 1 = 5. Together, 21."),
        { q: "A big cube is built from 27 small cubes, 3 along each edge. The outside is painted. How many small cubes have paint on exactly two faces?", o: ["12", "6", "8", "20"], num: true,
          why: "Those are the cubes in the middle of each edge of the big cube. A cube has 12 edges, so there are 12." },
        net([[2, 0, "K"], [3, 0, "L"], [1, 1, "M"], [2, 1, "N"], [0, 2, "O"], [1, 2, "P"]], "K", ["P", "L", "M", "N"],
          "Follow the staircase: L, K, N, M, P, O. Each face ends up opposite the one three places further along, so K faces P.")
      ]))
    }
  };
  var ORDER = ["numerical", "logical", "verbal", "spatial"];

  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  // The message a student can choose to send to a counsellor
  function whatsappText(name, level, scores, total, of) {
    name = String(name || "").trim();
    return ["Hi Lume Live! I took the free aptitude test and would like a counsellor to look at my result.", ""]
      .concat(name ? ["Name: " + name] : [], ["Level: " + level, "Score: " + total + " out of " + of],
        scores.map(function (s) { return AREAS[s.area].name + ": " + s.right + " out of " + s.of; })).join("\n");
  }

  // Picks the questions for one test as [{ area, q }], easiest first in each
  // area. `seen` lists the ids already shown and is updated in place.
  function pickPaper(seen, mix) {
    var out = [];
    ORDER.forEach(function (area) {
      var bank = AREAS[area].bank;
      function id(q) { return area + ":" + bank.indexOf(q); }
      Object.keys(mix).forEach(function (lv) {
        var all = bank.filter(function (q) { return q.lv === +lv; });
        var fresh = all.filter(function (q) { return seen.indexOf(id(q)) < 0; });
        if (fresh.length < mix[lv]) { // this level is used up, so start it again
          all.forEach(function (q) { var i = seen.indexOf(id(q)); if (i >= 0) seen.splice(i, 1); });
          fresh = all;
        }
        shuffle(fresh).slice(0, mix[lv]).forEach(function (q) { seen.push(id(q)); out.push({ area: area, q: q }); });
      });
    });
    return out;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { AREAS: AREAS, ORDER: ORDER, PER_AREA: PER_AREA, LEVELS: LEVELS, whatsappText: whatsappText, pickPaper: pickPaper, turn: turn, flip: flip, normal: normal };
    return;
  }

  /* ---- helpers ---- */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fig(cls, markup) { var e = el("div", cls); e.innerHTML = markup; return e; }
  function icon(area) { return fig("apt-ic", '<svg aria-hidden="true"><use href="#i-' + AREAS[area].icon + '"/></svg>'); }
  function tint(node, area) { node.style.setProperty("--ac", AREAS[area].color); node.style.setProperty("--ai", AREAS[area].ink); return node; }
  var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function button(cls, text, fn) { var b = el("button", cls, text); b.type = "button"; b.addEventListener("click", fn); return b; }
  function track(name) { try { if (window.gtag) gtag("event", name, { event_category: "aptitude_test", event_label: state.level }); } catch (e) {} }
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

  function newPaper(mix) {
    var seen = [];
    try { seen = JSON.parse(localStorage.getItem(SEEN_KEY)) || []; } catch (e) {}
    if (!Array.isArray(seen)) seen = [];
    var paper = pickPaper(seen, mix).map(function (item) {
      var q = item.q, order = [0, 1, 2, 3];
      if (q.num) order.sort(function (a, b) {
        return parseFloat(String(q.o[a]).replace(/[^\d.]/g, "")) - parseFloat(String(q.o[b]).replace(/[^\d.]/g, ""));
      });
      else order = shuffle(order);
      return { area: item.area, q: q, order: order, pick: null };
    });
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (e) {}
    return paper;
  }

  function start(level, timed) {
    clearInterval(ticker);
    var L = LEVELS[level];
    state = { level: level, span: L.minutes * 60000, paper: newPaper(L.mix), i: 0, deadline: timed ? Date.now() + L.minutes * 60000 : 0, timed: timed, late: false, began: Date.now(), seen: -1 };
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
    c.style.setProperty("--left", (state.deadline - Date.now()) / state.span);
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
      t.appendChild(el("span", "", clock())); t.style.setProperty("--left", (state.deadline - Date.now()) / state.span); t.id = "aptClock"; t.setAttribute("role", "timer"); t.setAttribute("aria-label", "Time left");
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
    card.insertBefore(el("p", "apt-level", LEVELS[state.level].name + " test"), h);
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

    card.appendChild(counsellorBox(scores, total));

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
    var book = el("a", "apt-ghost", "Book a counselling session"); book.href = "book-session.html";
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
    end.appendChild(button("apt-ghost", "Take it again", function () { start(state.level, state.timed); }));
    end.appendChild(button("apt-ghost", "Change class level", function () {
      root.hidden = true; document.body.classList.remove("apt-began");
      var intro = document.getElementById("aptIntro"); intro.hidden = false;
      window.scrollTo({ top: 0, behavior: "instant" });
      intro.querySelector("[data-level]").focus({ preventScroll: true });
    }));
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

  /* ---- send to a counsellor ---- */
  function counsellorBox(scores, total) {
    var box = el("div", "apt-wa");
    box.appendChild(el("h3", "", "Want a counsellor to look at this?"));
    box.appendChild(el("p", "", "This opens WhatsApp with your class level, your scores and your name if you typed it above. Your scores reach us only when you press send there. You can attach your PDF report too."));
    // A button, not a link: analytics records the address of clicked links, and this one holds scores.
    box.appendChild(button("apt-send", "Send to a counsellor on WhatsApp", function () {
      track("aptitude_whatsapp");
      var name = document.querySelector(".apt-pdf input").value;
      var url = "https://wa.me/917015671280?text=" + encodeURIComponent(whatsappText(name, LEVELS[state.level].name, scores, total, state.paper.length));
      var w = window.open(url, "_blank");
      if (w) w.opener = null; else window.location.href = url; // pop-up blocked
    }));
    box.appendChild(el("p", "apt-wa-note", "Under 18? Please check with a parent first."));
    return box;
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
        name: input.value, level: LEVELS[state.level].name, total: total, of: paper.length, took: took, summary: summary, careers: careers,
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
    if (!root) return;
    Array.prototype.forEach.call(document.querySelectorAll("[data-level]"), function (b) {
      b.addEventListener("click", function () {
        var timed = !document.getElementById("aptUntimed").checked;
        document.getElementById("aptIntro").hidden = true;
        root.hidden = false;
        start(b.getAttribute("data-level"), timed);
      });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
