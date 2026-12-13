// Practice, friendlier (owner pick, 2026-12-02). Three things a player was
// missing on the Practice tab:
//
//   1. The round built from their own Quiz Cup misses existed, but only at the
//      bottom of Chart progress, two taps from the tab made for practising.
//   2. A deck said "15" and nothing about how long that is.
//   3. The results screen listed the missed routes and then offered only
//      "Back to main page", so practising them again meant replaying the
//      whole deck and hoping they came up.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'src/app.js'), 'utf8');
const progress = readFileSync(join(root, 'src/progressScreens.js'), 'utf8');
const i18n = readFileSync(join(root, 'src/i18n.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

function body(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} is gone`);
  const next = source.indexOf('\n  }\n', start);
  const top = source.indexOf('\n}\n', start);
  return source.slice(start, Math.min(...[next, top].filter((at) => at !== -1)) + 4);
}

test('the weak-spots round is offered on the Practice tab, above the lists', () => {
  const picker = body(app, 'showDeckPicker');
  const slot = picker.indexOf('<div id="practice-weak" hidden></div>');
  assert.notEqual(slot, -1, 'the Practice tab has no place for the round');
  // #634: it moved under the wall (chart poster and level tickets), and
  // still comes before the lists of packages and quizzes.
  assert.ok(slot > picker.indexOf('class="sx-wall"'), 'the round sits under the wall');
  assert.ok(slot < picker.indexOf("t('Special packages · Twilight')"), 'the round sits under the lists');
  // A guest has no Quiz Cup answers to build it from, so nothing is fetched.
  assert.match(picker, /if \(signedIn\(\)\) chartProgress\(\)\.fillPracticeCard\(view\.querySelector\('#practice-weak'\)\)/);
});

test('the card stays hidden until there is a round to offer', () => {
  const fill = body(progress, 'fillPracticeCard');
  // No answers yet, or nothing that needs work: the slot keeps its
  // `hidden` and takes no room.
  assert.match(fill, /progress\.answers === 0\) return;/);
  assert.match(fill, /if \(!round\) return;/);
  assert.ok(fill.indexOf('if (!round) return;') < fill.indexOf('box.hidden = false'));
  // It names the rows and starts the very round it showed.
  assert.match(fill, /round\.rows\.map\(/);
  assert.match(fill, /weakSpots\.start\(round\)/);
  // And says what every Practice surface says: Quiz Cup points are safe.
  assert.match(fill, /Practice never changes Quiz Cup points\./);
});

test('a deck says how long it can take, as a ceiling', () => {
  assert.match(app, /function deckMinutes\(count\) \{\n  return Math\.ceil\(\(count \* CARD_SECONDS\) \/ 60\);\n\}/);
  const row = body(app, 'deckRow');
  assert.match(row, /<small class="deck-time" aria-hidden="true">\$\{esc\(t\('up to \{n\} min', \{ n: deckMinutes\(count\) \}\)\)\}<\/small>/);
  // A locked deck has no count and so no time.
  assert.match(row, /count === null \? '' : `<small class="deck-time"/);
});

test('the results offer the missed cards again, and only when there are some', () => {
  const show = body(app, 'showResults');
  assert.match(show, /const missedCards = run\.cards\.map\(\(entry\) => entry\.card\)\.filter\(\(card\) => missedIds\.has\(card\.id\)\);/);
  const results = body(app, 'renderResults');
  assert.match(results, /\$\{missedCards\.length \? `\s*<div class="retry-missed">/);
  // Straight under the score, before the list it refers to.
  // (the list is drawn by missedMarkup, shared with a supervisor's test result)
  assert.ok(results.indexOf('id="retry-missed"') < results.indexOf('${missedMarkup(summary)}'));
  assert.match(body(app, 'missedMarkup'), /<ul class="missed">/);
  // One card is "the one", not "the 1".
  assert.match(results, /missedCards\.length === 1\s*\? t\('Practice the one you missed'\)\s*: t\('Practice the \{n\} you missed', \{ n: missedCards\.length \}\)/);
  // It starts an ordinary run on exactly those cards.
  assert.match(results, /run = createRun\(\{ name: practiceName, cards: missedCards \}\);\s*showCard\(\);/);
});

test('a screen has one primary action: Back steps down when the retry is there', () => {
  const results = body(app, 'renderResults');
  assert.match(results, /<button id="again" class="\$\{missedCards\.length \? 'ghost' : 'primary'\}">/);
});

test('every new string has its Spanish', () => {
  for (const key of ['Made for you', 'The routes you miss most', 'up to {n} min',
    'Practice the {n} you missed', 'Practice the one you missed', 'Only those. Practice never costs points.']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
});

test('day gold is not text: the kicker takes the ring colour by day', () => {
  assert.match(html, /html\[data-theme="day"\] \.pw-kicker \{ color: var\(--gold-ring\); \}/);
});
