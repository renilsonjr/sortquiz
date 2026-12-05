// Handler, friendlier (owner pick, 2026-12-02). A first round taught the
// game by losing it: four mode names, a closed "How it scores", a bare
// 3-2-1, and a summary that said "Round over" with fourteen boxes dropped
// and nothing about why.
//
// What is deliberately NOT here: a description under each mode. The owner
// asked for those to go on 2026-11-26 and the mode list stays a list of
// names (tests/handler-round-and-modes.test.mjs guards it).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const view = readFileSync(join(root, 'src/conveyor/view.js'), 'utf8');
const i18n = readFileSync(join(root, 'src/i18n.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

const between = (from, to) => view.slice(view.indexOf(from), view.indexOf(to, view.indexOf(from) + from.length));
const modes = between('  function showModes(', '  function showBoard(');
const count = between('  function startCountdown(', '  function showPlaying(');
const summary = between('  function roundTip(', '  // -------------------------------------------------------------------- input');

// The tip chooser has no DOM: run it.
const roundTip = new Function(`${between('  function roundTip(', '  function showSummary(')}; return roundTip;`)();

test('how to play is three steps, on screen before the modes', () => {
  const how = modes.indexOf('<ol class="hd-how"');
  assert.notEqual(how, -1, 'no how-to');
  assert.ok(how < modes.indexOf('<ul class="hd-mode-list">'));
  assert.equal((modes.slice(how, modes.indexOf('</ol>', how)).match(/<li>/g) ?? []).length, 3);
  // The scoring rules are behind the "Understand the rules" button.
  assert.match(modes, /rulesButtonMarkup\('handler', t, esc\)/);
});

test('the countdown says what to do, and does not name belts it cannot know', () => {
  assert.match(count, /<p class="hd-count-tip">\$\{esc\(t\('Read the code, then swipe the box to its belt\.'\)\)\}<\/p>/);
  // Rules 4 and 5: the two belts are drawn per package.
  assert.doesNotMatch(count, /options|\.belt\b/);
});

test('a wrong belt and a drop both say where the package belonged', () => {
  assert.match(view, /say\(t\('Wrong belt\. \{belt\} was not it\.', \{ belt: result\.belt \}\)\);\s*teach\(front\?\.route\);/);
  assert.match(view, /say\(t\('A package ran off the end\.'\)\);\s*teach\(lost\?\.route\);/);
  const teach = between('  function teach(', '  // A streak worth seeing');
  // The label's own code and the chart's belt for it.
  assert.match(teach, /t\('\{code\} goes to \{belt\}', \{ code: route\.code, belt: route\.belt \}\)/);
});

test('the lesson uses the hint line, so nothing covers the belt and nothing moves', () => {
  const teach = between('  function teach(', '  // A streak worth seeing');
  assert.match(teach, /root\.querySelector\('\.hd-hint'\)/);
  // It goes back to the hint, and the timer dies with the round.
  assert.match(teach, /line\.textContent = t\('Swipe the front box, tap a side belt, or use the arrow keys\.'\);/);
  assert.match(view, /if \(teachTimer\) \{ clearTimeout\(teachTimer\); teachTimer = null; \}/);
  // The words are larger, on a line box pinned to the hint's own height:
  // measured at 390px, the line is 15px tall in both states.
  const rule = html.match(/\n  \.hd-hint\.is-teach \{([^}]*)\}/);
  assert.ok(rule);
  assert.match(rule[1], /line-height: 15px/);
  assert.doesNotMatch(rule[1], /padding|margin/);
});

test('a beaten best is the headline, and says by how much when there was one', () => {
  assert.match(summary, /t\(beaten && bestScores\.saved !== false \? 'New best!' : 'Round over'\)/);
  assert.match(summary, /previous > 0\s*\? t\('\{n\} more than your last best in \{mode\} \(\{previous\}\)\.', \{ n: summary\.score - previous,/);
  // A first score has no "last best" to compare with.
  assert.match(summary, /: t\('A new best for \{mode\}\.'/);
});

test('a score that is not saved is never called a new best', () => {
  // A guest's round, or one between seasons, beats a stored 0 every time.
  assert.match(summary, /beaten && bestScores\.saved !== false/);
});

test('the tip follows the round: waiting, not reading, or nothing', () => {
  assert.match(roundTip({ sorts: 0, missorts: 0, drops: 14 }), /do not have to wait/);
  assert.match(roundTip({ sorts: 3, missorts: 9, drops: 2 }), /Read the whole code/);
  assert.equal(roundTip({ sorts: 19, missorts: 2, drops: 1 }), '');
  assert.equal(roundTip({ sorts: 0, missorts: 0, drops: 0 }), '');
});

test('everything new takes its colour from the Handler tokens, not from a theme selector', () => {
  // Plain string matching on purpose: no pattern is built from the names.
  const selectors = html.split('\n')
    .filter((line) => line.startsWith('  ') && line.includes(' {'))
    .map((line) => line.slice(0, line.indexOf(' {')).trim());
  for (const name of ['.hd-how', '.hd-count-tip', '.hd-tip', '.hd-hint.is-teach']) {
    const rules = selectors.filter((selector) => selector.includes(name));
    assert.ok(rules.length > 0, `no rule for ${name}`);
    for (const selector of rules) assert.ok(!selector.includes('data-theme'), `${name} has a theme variant`);
  }
});

test('every new string has its Spanish', () => {
  for (const key of ['Not played yet', 'How to play', 'Read the code on the box', 'Swipe it to its belt',
    'Do not let it reach the end', 'Read the code, then swipe the box to its belt.', '{code} goes to {belt}',
    'New best!', '{n} more than your last best in {mode} ({previous}).', 'For next round:',
    'You do not have to wait. Swipe the front box as soon as you read its code.',
    'Read the whole code before you swipe. A wrong belt costs a point and your streak.']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
});
