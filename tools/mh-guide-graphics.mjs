// Graphics for the 16 "understanding-*" condition guides that use mh-page.css.
//
// addGuideGraphics(html, slug) is idempotent. It:
//   • inserts a "what keeps it going" loop diagram after the causes section,
//   • turns the "What actually helps" list into numbered step cards,
//   • turns the "Other … explained" link list into icon tiles,
//   • turns the "Explore next" link list into icon tiles.
//
// build-mh-pages.mjs applies it to the generated condition pages and to the
// six hand-authored guides (HAND_GUIDES), so `--check` covers all of them.

export const HAND_GUIDES = [
  'understanding-anger.html',
  'understanding-loneliness.html',
  'understanding-overthinking.html',
  'understanding-perfectionism.html',
  'understanding-procrastination.html',
  'understanding-self-compassion.html',
];

// Four steps, clockwise; `cut` is the step where the loop is easiest to break,
// and `fix` says how. Kept short: each step is one or two lines in a card.
export const LOOPS = {
  'understanding-anxiety.html': {
    steps: ['A &ldquo;what if&rdquo; or a trigger', 'Body alarm: racing heart, tight chest', 'Avoid it, or seek reassurance', 'Quick relief &mdash; and the fear feels confirmed'],
    cut: 2, fix: 'Approach the feared thing in small steps, so the brain learns it was survivable.',
  },
  'understanding-depression.html': {
    steps: ['Feeling flat and heavy', 'Withdraw and do less', 'Less pleasure, less connection', 'Harsher self-talk, more flatness'],
    cut: 1, fix: 'Act before the motivation arrives &mdash; one small, planned activity a day.',
  },
  'understanding-ocd.html': {
    steps: ['An unwanted, intrusive thought', 'A spike of doubt or distress', 'A ritual, check or mental fix', 'Brief relief &mdash; the thought returns stronger'],
    cut: 2, fix: 'Delay or drop the ritual and let the distress fall on its own.',
  },
  'understanding-panic-attacks.html': {
    steps: ['A normal body sensation', 'Read as danger: &ldquo;something&rsquo;s wrong&rdquo;', 'Fear surges', 'Sensations get stronger'],
    cut: 1, fix: 'Name the sensation as panic, not danger, and let it peak and pass.',
  },
  'understanding-social-anxiety.html': {
    steps: ['A social situation coming up', 'Predicting judgement', 'Avoiding it, or hiding behind safety behaviours', 'The post-mortem replay'],
    cut: 2, fix: 'Show up without the safety behaviours and test what actually happens.',
  },
  'understanding-stress-and-burnout.html': {
    steps: ['Demands pile up', 'Push harder, skip rest', 'Energy and focus drain', 'Fall behind, feel more pressure'],
    cut: 1, fix: 'Protect recovery time as firmly as you protect deadlines.',
  },
  'understanding-adhd.html': {
    steps: ['A task feels heavy or dull', 'Switch away or put it off', 'Deadline panic', 'Guilt and the &ldquo;lazy&rdquo; label'],
    cut: 0, fix: 'Shrink the first step until it&rsquo;s easy to start, and make it visible.',
  },
  'understanding-insomnia.html': {
    steps: ['Lying awake', 'Worrying about not sleeping', 'Body stays alert', 'Tired next day, nap or lie in'],
    cut: 0, fix: 'Get up if you&rsquo;re awake for long, and keep one fixed wake-up time.',
  },
  'understanding-ptsd.html': {
    steps: ['A reminder of what happened', 'Alarm, flashback or numbing', 'Avoid anything linked to it', 'The memory stays unprocessed'],
    cut: 3, fix: 'Process the memory safely, at your pace, with trauma-informed support.',
  },
  'understanding-bipolar-disorder.html': {
    steps: ['Sleep gets disrupted', 'Mood shifts up or down', 'Routine and judgement slip', 'More stress, more disruption'],
    cut: 0, fix: 'Guard sleep and daily rhythm, and catch early signs with your care team.',
  },
  'understanding-anger.html': {
    steps: ['Stress fills the tank', 'A trigger lands', 'Flooded &mdash; you explode or shut down', 'Regret, and the real need stays unsaid'],
    cut: 2, fix: 'Buy a gap and calm the body before you respond &mdash; then say the small version.',
  },
  'understanding-loneliness.html': {
    steps: ['Feeling disconnected', 'Expecting rejection', 'Holding back, withdrawing', 'Fewer real connections'],
    cut: 2, fix: 'Make one small, low-stakes contact &mdash; a message, a walk, a hello.',
  },
  'understanding-overthinking.html': {
    steps: ['A worry or a doubt', 'Analysing and replaying', 'Feels productive, settles nothing', 'More doubt, more questions'],
    cut: 1, fix: 'Turn it into one next action, or park it for a set worry time.',
  },
  'understanding-perfectionism.html': {
    steps: ['A very high standard', 'Fear of falling short', 'Over-working or delaying', 'Self-criticism &mdash; and the bar goes up'],
    cut: 0, fix: 'Aim for &ldquo;good enough&rdquo; on purpose, and notice that nothing breaks.',
  },
  'understanding-procrastination.html': {
    steps: ['The task feels bad', 'Avoid it &mdash; mood lifts', 'Time runs short', 'Stress and guilt make it feel worse'],
    cut: 1, fix: 'Start for just five minutes; the feeling eases once you begin.',
  },
  'understanding-self-compassion.html': {
    steps: ['A mistake or setback', 'Harsh self-criticism', 'Shame and fear of failing', 'Hiding, or not trying'],
    cut: 1, fix: 'Speak to yourself the way you&rsquo;d speak to a friend in the same spot.',
  },
};

const ICONS = {
  'understanding-anxiety.html': 0x1F32A,
  'understanding-depression.html': 0x1F327,
  'understanding-ocd.html': 0x1F501,
  'understanding-panic-attacks.html': 0x1F493,
  'understanding-social-anxiety.html': 0x1F465,
  'understanding-stress-and-burnout.html': 0x1F50B,
  'understanding-adhd.html': 0x26A1,
  'understanding-insomnia.html': 0x1F319,
  'understanding-ptsd.html': 0x1F6E1,
  'understanding-bipolar-disorder.html': 0x1F317,
  'understanding-anger.html': 0x1F525,
  'understanding-loneliness.html': 0x1FAC2,
  'understanding-overthinking.html': 0x1F4AD,
  'understanding-perfectionism.html': 0x1F3AF,
  'understanding-procrastination.html': 0x23F3,
  'understanding-self-compassion.html': 0x1F49B,
};

function exploreIcon(href) {
  if (ICONS[href]) return ICONS[href];
  if (href.startsWith('therapy-for') || href.startsWith('online-therapy')) return 0x1F4AC;
  if (href === 'wellbeing-check.html') return 0x2705;
  if (/-test\.html$|-check\.html$/.test(href)) return 0x1F4DD;
  if (href === 'mental-health-counselling.html') return 0x1F9ED;
  if (href.startsWith('student')) return 0x1F393;
  if (href === 'for-parents.html') return 0x1F46A;
  if (href === 'book-session.html') return 0x1F4C5;
  return 0x1F4D6;
}

const ent = cp => `&#${cp};`;

export function loopFigure(slug) {
  const l = LOOPS[slug];
  if (!l) return '';
  const items = l.steps.map((s, i) =>
    `        <li${i === l.cut ? ' class="cut"' : ''}><span class="n">${i + 1}</span>${s}</li>`).join('\n');
  return `<figure class="mh-loop" aria-label="What keeps it going: a four-step loop">
      <figcaption><b>What keeps it going</b> Each step feeds the next, so it tends to circle back on itself.</figcaption>
      <ol class="loop">
${items}
      </ol>
      <p class="loop-break"><b>Break the loop at step ${l.cut + 1}:</b> ${l.fix}</p>
    </figure>

    `;
}

export function tileLinks(block) {
  return block.replace(/<a href="([^"]+)">(?:<span class="ti"[^>]*>[^<]*<\/span>)?/g,
    (_, href) => `<a href="${href}"><span class="ti" aria-hidden="true">${ent(exploreIcon(href))}</span>`);
}

export function addGuideGraphics(html, slug) {
  if (!LOOPS[slug]) return html;
  let out = html;

  // 1. Loop diagram: strip any previous copy, then insert before the
  //    reflection questions (hand-authored guides) or the helps heading.
  out = out.replace(/<figure class="mh-loop"[\s\S]*?<\/figure>\n\n    /, '');
  const anchor = out.includes('<div class="reflect">')
    ? '<div class="reflect">'
    : out.match(/<h2[^>]*>(?:What actually helps|How to build it)<\/h2>/)[0];
  out = out.replace(anchor, loopFigure(slug) + anchor);

  // 2. Helps list → numbered step cards.
  out = out.replace(
    /(<h2[^>]*>(?:What actually helps|How to build it)<\/h2>\s*(?:<p>[\s\S]*?<\/p>\s*)?)<ul>/,
    '$1<ul class="steps">');

  // 3. "Other conditions / everyday struggles" list → tiles.
  out = out.replace(
    /(<h2>Other [^<]*explained<\/h2>\s*)<div class="related(?: tiles)?">([\s\S]*?)<\/div>/,
    (_, h, inner) => `${h}<div class="related tiles">${tileLinks(inner)}</div>`);

  // 4. "Explore next" list → tiles.
  out = out.replace(
    /<div class="related(?: explore)?">(\s*<h2>Explore next<\/h2>[\s\S]*?)<\/div>/,
    (_, inner) => `<div class="related explore">${tileLinks(inner)}</div>`);

  return out;
}
