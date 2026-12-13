// Answer screens, friendlier (owner pick, 2026-12-02). After a wrong answer
// the screen led with "Review this route" in red beside a red X, and the
// one thing worth remembering -- the belt -- was a small chip in a table
// row. The belt is the screen now, in Practice, Quiz Cup and Versus alike.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'src/app.js'), 'utf8');
const versus = readFileSync(join(root, 'src/versus/screens.js'), 'utf8');
const i18n = readFileSync(join(root, 'src/i18n.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

const hero = app.slice(app.indexOf('function beltHero('), app.indexOf('function rqChip('));
const practice = app.slice(app.indexOf('function showFeedback('), app.indexOf('function showResults('));
const ranked = app.slice(app.indexOf('function showRankedFeedback('), app.indexOf('const QUIT_PENALTY'));
const duel = versus.slice(versus.indexOf('async function submit('), versus.indexOf('belts.forEach((button, index)'));

test('one block draws the right belt for all three modes', () => {
  // The block is painted by the Color vision setting (#532): in Standard
  // that is the belt's own colour, as before (tests/color-vision.test.mjs).
  assert.match(hero, /class="belt-hero" data-belt="\$\{esc\(belt\)\}" style="\$\{esc\(beltPaint\(belt\)\)\}"/);
  assert.match(hero, /<strong>\$\{beltName\(belt, esc\)\}<\/strong>/);
  // Practice and Quiz Cup draw it as the package on its belt since #625,
  // and say it in words under the picture.
  assert.match(practice, /answerScene\(\{ belt: response\.correctBelt,/);
  assert.match(practice, /goesTo\([\s\S]*response\.correctBelt\)/);
  // The Quiz Cup draws it on the answered parcel itself since #633: the
  // block where the upper answers were, in the belt's paint, with its name.
  assert.match(ranked, /class="s2-hero" data-belt="\$\{esc\(response\.correct_belt\)\}" style="\$\{esc\(beltPaint\(response\.correct_belt\)\)\}"/);
  assert.match(ranked, /<strong>\$\{beltName\(response\.correct_belt, esc\)\}<\/strong>/);
  assert.match(ranked, /answer: \{ belt: response\.correct_belt,/);
  assert.match(duel, /beltHero\(result\.data\.correct_belt, ''\)/);
});

test('the belt name is never translated', () => {
  // Belt names are routing words: the block prints the name as it is.
  assert.doesNotMatch(hero, /\bt\(belt\)/);
});

test('a miss is named as something learned, in every mode', () => {
  for (const [name, source] of [['practice', practice], ['ranked', ranked], ['duel', duel]]) {
    assert.match(source, /'Almost\. Now you know\.'/, name);
    assert.doesNotMatch(source, /Review this route/, name);
  }
});

test('running out of time keeps its own words', () => {
  assert.match(practice, /response\.outcome === 'timeout' \? 'Out of time'/);
  assert.match(ranked, /const late = response\.outcome === 'timeout';/);
  assert.match(ranked, /\(late \? t\('Time ran out'\)/);
  assert.match(duel, /choice === null \? t\('Time ran out'\)/);
});

test('Ranked still says what the answer cost, and promotion keeps its rules', () => {
  assert.match(ranked, /response\.worth > 0 \? '\+' : response\.worth < 0 \? '−' : ''\}\$\{language\.number\(Math\.abs\(response\.worth\)\)\}/);
  assert.match(ranked, /t\('Correct · still perfect'\)/);
  assert.match(ranked, /t\('This promotion ends here'\)/);
});

test('the choice is shown only when there was a miss', () => {
  assert.match(ranked, /const missed = right \? ''/);
  assert.match(ranked, /\$\{!right && words && !late \? `<p class="s2-chose">/);
  assert.match(practice, /\$\{right \? '<div class="quiz-auto-bar" aria-hidden="true"><i><\/i><\/div>' : `\s*<div class="answer-compare">/);
  assert.match(duel, /!right && choice !== null \? `<div class="rq-cmp">/);
});

test('Practice says a miss costs nothing, and keeps the explanation', () => {
  assert.match(practice, /t\('Nothing lost\. This is practice\.'\)/);
  assert.match(practice, /<p class="why">\$\{esc\(language\.explanation\(response\)\)\}<\/p>/);
  assert.match(practice, /t\('Got it, next'\)/);
});

test('the wait bar runs as long as the wait, and steps aside for reduced motion', () => {
  assert.match(practice, /setTimeout\(advance, 2100\)/);
  assert.match(html, /animation: quiz-auto-fill 2\.1s linear both;/);
  const reduced = html.slice(html.indexOf('.quiz-auto-bar { display: none; }') - 60);
  assert.match(reduced, /@media \(prefers-reduced-motion: reduce\) \{\s*\.quiz-auto-bar \{ display: none; \}/);
});

test('a miss is amber on the answer screens only, with a day colour of its own', () => {
  assert.match(html, /\n  \.rq-head \.rq-mark\.bad, \.quiz-feedback\.bad \.rq-mark\.bad \{ color: #e9b877;/);
  assert.match(html, /html\[data-theme="day"\] \.rq-head \.rq-mark\.bad,[^{]*\{ color: #8a5a12;/);
  // The unscoped rule other screens rely on is still the red one.
  assert.match(html, /\n  \.rq-verdict\.bad \{ color: var\(--bad\); \}/);
});

test('every new string has its Spanish', () => {
  for (const key of ['Almost. Now you know.', 'Nice one!', 'Nothing lost. This is practice.',
    'Got it, next', 'goes to', 'This one goes to']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
});
