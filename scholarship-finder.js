/* Lume Live — scholarship finder.
 *
 * Loads data/scholarships.json and filters it by the student's stage, stream, category,
 * family income, gender and disability. Every match links to its official portal; the page
 * copy reminds students to verify current rules and deadlines there before applying.
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var all = [];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function incomeLabel(ceil) {
    if (ceil == null) return 'Merit / no income limit';
    if (ceil >= 15) return 'Higher income allowed';
    return 'Income criteria apply';
  }

  function matches(s, f) {
    if (f.level !== 'any' && s.levels.indexOf('any') === -1 && s.levels.indexOf(f.level) === -1) return false;
    if (f.stream !== 'any' && s.streams.indexOf('any') === -1 && s.streams.indexOf(f.stream) === -1) return false;
    if (f.category !== 'any' && s.categories.indexOf('any') === -1 && s.categories.indexOf(f.category) === -1) return false;
    // Income: show a scheme if the student's income is at or below its ceiling (null = no limit).
    if (f.income !== 'any' && s.incomeCeilingLakh != null && Number(f.income) > s.incomeCeilingLakh) return false;
    if (f.gender === 'female' && s.gender && s.gender !== 'any' && s.gender !== 'female') return false;
    // A scheme that is female-only shouldn't show when the student didn't say girl student.
    if (f.gender !== 'female' && s.gender === 'female') return false;
    if (f.disability === 'yes' && !s.disability) return false;
    if (f.disability !== 'yes' && s.disability) return false;
    return true;
  }

  function levelLabel(l) {
    return { 'class9-10': 'Class 9–10', 'class11-12': 'Class 11–12', 'ug': 'Undergraduate', 'any': 'All stages' }[l] || l;
  }

  function render() {
    var f = {
      level: $('level').value, stream: $('stream').value, category: $('category').value,
      income: $('income').value, gender: $('gender').value, disability: $('disability').value
    };
    var hits = all.filter(function (s) { return matches(s, f); });

    $('count').innerHTML = hits.length
      ? 'Showing <b>' + hits.length + '</b> scholarship' + (hits.length > 1 ? 's' : '') + ' that fit your filters'
      : '';

    if (!hits.length) {
      $('list').innerHTML = '<li class="sch empty"><b>No exact matches</b>' +
        '<p>Try widening a filter — for example set income or category to “Any”. New schemes open through the year, so it’s worth checking the ' +
        '<a href="scholarships-for-students-india.html">full scholarship guide</a> too.</p></li>';
      return;
    }

    $('list').innerHTML = hits.map(function (s) {
      var tags = [];
      (s.levels || []).forEach(function (l) { if (l !== 'any') tags.push(levelLabel(l)); });
      (s.categories || []).forEach(function (c) { if (c !== 'any') tags.push(c); });
      if (s.gender === 'female') tags.push('Girl students');
      if (s.disability) tags.push('Differently-abled');
      tags.push(incomeLabel(s.incomeCeilingLakh));
      var tagHtml = tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
      return '<li class="sch">' +
        '<h3>' + esc(s.name) + '</h3>' +
        '<div class="prov">' + esc(s.provider) + '</div>' +
        '<p>' + esc(s.summary) + '</p>' +
        '<div class="tags">' + tagHtml + '</div>' +
        '<a class="apply" href="' + esc(s.url) + '" target="_blank" rel="nofollow noopener">Official details &amp; apply →</a>' +
        '</li>';
    }).join('');

    if (window.gtag) gtag('event', 'scholarship_filter', { matches: hits.length });
  }

  function load() {
    fetch('data/scholarships.json', { credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) {
        all = (data && data.scholarships) || [];
        render();
      })
      .catch(function () {
        $('list').innerHTML = '<li class="sch empty"><b>Couldn’t load the scholarship list</b>' +
          '<p>This is usually a connection problem — please refresh. Meanwhile, the ' +
          '<a href="scholarships-for-students-india.html">scholarship guide</a> has the main schemes.</p></li>';
      });
  }

  document.addEventListener('DOMContentLoaded', function () {
    ['level', 'stream', 'category', 'income', 'gender', 'disability'].forEach(function (id) {
      $(id).addEventListener('change', render);
    });
    load();
  });
})();
