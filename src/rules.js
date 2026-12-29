// "Understand the rules": one button on each mode's screen (Ranked, Handler,
// Versus) that opens a sheet with how that mode works. The numbers here are
// the ones the server and the engines use; when a rule changes there, it
// changes here too, and in docs/player-manual.
//
// Every sentence is written as t('...') so the Spanish coverage test finds it.

import { COMBO_STEP, COMBO_CAP } from './conveyor/engine.js';

export const RULE_MODES = ['ranked', 'handler', 'versus'];

// Season 1's quiz is the only one with fifteen. Every later season has the
// bonus question and the five-question promotion (#619, #620).
function rulesFor(mode, t, questions) {
  const later = questions !== 15;
  if (mode === 'ranked') {
    return {
      title: t('Quiz Cup'),
      parts: [
        [t('The quiz'), [
          t('{n} questions: {each} Easy, {each} Medium, {each} Hard.', { n: questions, each: questions / 3 }),
          t('10 seconds per question. Running out of time counts as wrong.'),
          t('Once you answer, it is locked. There is no going back.'),
          ...(later ? [t('After question 5 comes a bonus question: +20 right, and nothing lost if you miss. 20 seconds.')] : []),
        ]],
        [t('Points per question'), [
          t('Easy: +10 right, -15 wrong.'),
          t('Medium: +20 right, -10 wrong.'),
          t('Hard: +30 right, -5 wrong.'),
          t('Quitting a quiz costs an extra -10.'),
        ]],
        [t('Badges and promotion'), [
          t('Iron up to 1,000, Bronze up to 2,000, Silver up to 3,000, Gold up to 4,000, then Challenger.'),
          t('At the top of a badge, normal Quiz Cup stops and promotion opens: {n} out of {n} moves you up.', { n: later ? 5 : questions }),
          ...(later ? [t('A promotion asks about DOK, safety and sort methods, 20 seconds each. The first miss ends it and costs 10 points.')] : []),
          t('Losing points can drop you a badge.'),
          ...(later ? [t('For a Challenger in the top 3, 3 days without completing a quiz cost 150 points. The app warns you on day 3.')] : []),
        ]],
        [t('If something goes wrong'), [
          t('If your internet drops, you have 15 seconds to come back. The clock keeps running.'),
          t('If the server goes down, the quiz is cancelled and no points change.'),
        ]],
        [t('The prize'), [
          t('The top 3 approved players of the official season win a prize. Home shows which one, and the How to play manual has the details.'),
        ]],
      ],
    };
  }
  if (mode === 'handler') {
    return {
      title: t('Handler'),
      parts: [
        [t('How to play'), [
          t('Read the code on the box'),
          t('Swipe it to its belt'),
          t('Do not let it reach the end'),
        ]],
        [t('How it scores'), [
          t('A round lasts one minute. It ends on the clock, not when packages run out.'),
          t('Right belt: one point, times your streak multiplier.'),
          t('Wrong belt, or a package that runs off the end: one point off, and the streak resets.'),
          t('The multiplier rises every {step} in a row and stops at x{cap}. Your score never goes below zero.', { step: COMBO_STEP, cap: COMBO_CAP }),
          t('Each mode keeps its own best score. Scores from different modes are not compared.'),
        ]],
        [t('Leaderboard'), [
          t('The Handler leaderboard keeps your best one-minute score in each mode this season. It never changes your Quiz Cup points.'),
        ]],
      ],
    };
  }
  return {
    title: t('Versus'),
    parts: [
      [t('Start a duel'), [
        t('Challenge a coworker sends it to them. They see it on Home or in Versus, and it waits 5 minutes.'),
        t('Pick Quiz duel or Handler duel. This opens a room with a code, like HAT-42.'),
        t('Your opponent taps Versus and types the code under Join a room.'),
        t('When you are both in, the player who opened the room starts the duel.'),
        t('A room waits 5 minutes, then closes. You can have one room open at a time.'),
      ]],
      [t('Quiz duel'), [
        t('10 questions, Medium and Hard, the same for both of you, in the same order.'),
        t('5 seconds per question. Each of you answers at your own pace.'),
        t('Right: 100 points, plus up to 100 more the faster you answer. Wrong or too late: 0.'),
      ]],
      [t('Handler duel'), [
        t('One 1-minute round in Expert mode. You both get the same packages in the same order.'),
        t('Usual Handler scoring. The score you end with is the one that counts.'),
      ]],
      [t('Who wins'), [
        t('The higher score wins. The same score is a tie.'),
        t('Leaving ends your duel with the points you have so far.'),
        t('The Versus leaderboard counts duels won this season, then total duel points.'),
        t('A duel never changes your Quiz Cup points, your badge or the prize race.'),
      ]],
    ],
  };
}

// The button, as markup. Any screen can place it; one click listener on the
// document (installRulesButtons) opens the right sheet.
// `questions` is how many a Quiz Cup quiz has this season (#614).
export function rulesButtonMarkup(mode, t, esc, questions = 15) {
  return `<button class="rules-open" type="button" data-rules="${esc(mode)}" data-questions="${esc(questions)}"><span aria-hidden="true">?</span>${esc(t('Understand the rules'))}</button>`;
}

export function rulesSheetMarkup(mode, t, esc, questions = 15) {
  const { title, parts } = rulesFor(mode, t, questions);
  return `
    <div class="rules-head">
      <p class="lab-eyebrow">${esc(t('Understand the rules'))}</p>
      <h2 id="rules-title" tabindex="-1">${esc(title)}</h2>
    </div>
    ${parts.map(([heading, lines]) => `
      <section class="rules-part">
        <h3>${esc(heading)}</h3>
        <ul>${lines.map(line => `<li>${esc(line)}</li>`).join('')}</ul>
      </section>`).join('')}
    <button class="primary rules-close" type="button" data-rules-close>${esc(t('Got it'))}</button>`;
}

export function openRules(mode, { t, esc, questions, doc = globalThis.document }) {
  if (!RULE_MODES.includes(mode)) return null;
  const sheet = doc.createElement('dialog');
  sheet.className = 'rules-sheet';
  sheet.setAttribute('aria-labelledby', 'rules-title');
  sheet.innerHTML = rulesSheetMarkup(mode, t, esc, questions);
  const close = () => sheet.close();
  sheet.querySelector('[data-rules-close]').addEventListener('click', close);
  // A tap on the dimmed backdrop closes it too.
  sheet.addEventListener('click', event => { if (event.target === sheet) close(); });
  sheet.addEventListener('close', () => sheet.remove());
  doc.body.append(sheet);
  sheet.showModal();
  // Open at the top: the browser would focus the button at the bottom and
  // scroll the first rules out of sight.
  sheet.querySelector('#rules-title').focus();
  sheet.scrollTop = 0;
  return sheet;
}

export function installRulesButtons({ t, esc, doc = globalThis.document }) {
  doc.addEventListener('click', event => {
    const button = event.target.closest?.('[data-rules]');
    if (button) openRules(button.dataset.rules, { t, esc, questions: Number(button.dataset.questions) || 15, doc });
  });
}
