/**
 * career-graphics.mjs — shared illustrated blocks for the career-counselling
 * landing pages. build-career-pages.mjs emits them on the generated metro pages;
 * the hand-authored pages (Haryana cluster, droppers, college students, all-India)
 * carry the same markup pasted in. Styles live in career-city.css.
 */

const ICON = {
  test: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3.5h6v2.5H9zM8.5 11l1.5 1.5 3-3M8.5 16.5h7"/></svg>',
  talk: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3z"/><circle cx="9" cy="11" r="2"/><path d="M5.5 16c.8-1.4 2-2 3.5-2s2.7.6 3.5 2"/></svg>',
  map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/><circle cx="18" cy="9" r="1.6"/></svg>',
};

/** The three-part session format, drawn as a numbered strip. */
export const SESSION_FLOW = `<div class="cc-flow" role="list" aria-label="How a session works">
      <div class="cc-step" role="listitem"><span class="cc-ic">${ICON.test}</span><b><i>1</i>Validated assessment</b><span>Interests, learning style and values, measured with tools psychology recognises.</span></div>
      <div class="cc-step" role="listitem"><span class="cc-ic">${ICON.talk}</span><b><i>2</i>45-minute 1:1 call</b><span>A video conversation with your counsellor. Parents are welcome to join.</span></div>
      <div class="cc-step" role="listitem"><span class="cc-ic">${ICON.map}</span><b><i>3</i>Written roadmap</b><span>Streams, courses and next steps you can take home and discuss.</span></div>
    </div>`;

/** Fingerprint "DMIT" test vs the validated frameworks the sessions use. */
export const DMIT_VS = `<div class="cc-vs">
      <div class="cc-vs-col cc-vs-no">
        <svg class="cc-vs-art" viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="#B9475E" stroke-width="2.2" stroke-linecap="round"><path d="M20 44c-3-5-4-10-2-16 2-7 8-11 14-11s12 4 14 11"/><path d="M25 47c-3-5-3-11-1-16 1.5-4 4.5-6 8-6s6.5 2 8 6c1 3 1 6 .5 9"/><path d="M31 49c-2-5-2-10-1-14 .5-2 1-3 2-3s1.5 1 2 3c.8 4 .5 8-.5 11"/><path d="M38 50c1-3 2-7 2-10"/></g><circle cx="48" cy="46" r="11" fill="#FDECEF" stroke="#B9475E" stroke-width="2"/><path d="M44 42l8 8M52 42l-8 8" stroke="#B9475E" stroke-width="2.4" stroke-linecap="round"/></svg>
        <h3>Fingerprint “DMIT” test</h3>
        <ul><li>Reads fingerprints, which are fixed before birth</li><li>Cannot measure interests, aptitude or personality</li><li>No standing in mainstream psychology</li></ul>
      </div>
      <div class="cc-vs-col cc-vs-yes">
        <svg class="cc-vs-art" viewBox="0 0 64 64" aria-hidden="true"><rect x="12" y="10" width="34" height="44" rx="5" fill="#fff" stroke="#4B4FC4" stroke-width="2.2"/><path d="M19 22h20M19 30h20M19 38h12" stroke="#C9CDF0" stroke-width="3" stroke-linecap="round"/><circle cx="48" cy="46" r="11" fill="#E8F7EF" stroke="#1F9D61" stroke-width="2"/><path d="M43 46l3.5 3.5L53 43" fill="none" stroke="#1F9D61" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <h3>What we use instead</h3>
        <ul><li><strong>Holland RIASEC</strong> for career interests</li><li><strong>VARK</strong> for learning style</li><li><strong>Career Values</strong> inventory for what matters to you</li></ul>
      </div>
    </div>`;

/** Insert both blocks into an existing page's HTML; returns it unchanged if already present. */
export function addCareerGraphics(html) {
  if (!html.includes('class="cc-flow"')) {
    const i = html.indexOf('<div class="cta-box"');
    if (i > -1) html = html.slice(0, i) + SESSION_FLOW + '\n\n    ' + html.slice(i);
  }
  if (!html.includes('class="cc-vs"')) {
    const m = html.match(/<h2>[^<]*DMIT[^<]*<\/h2>\s*<p>[\s\S]*?<\/p>/);
    if (m) html = html.replace(m[0], m[0] + '\n    ' + DMIT_VS);
  }
  return html;
}
