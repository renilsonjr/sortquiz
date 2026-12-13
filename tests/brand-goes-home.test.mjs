// The brand at the top (the RJ mark and the name) goes Home from every
// screen, for a guest too. During a match it still works, but it asks
// first: each mode says what leaving costs, and nothing is abandoned on one
// press.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const versus = readFileSync(new URL('../src/versus/screens.js', import.meta.url), 'utf8');
const i18n = readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = html.replace(/\/\*[\s\S]*?\*\//g, '');
const between = (source, from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const shell = between(app, 'function labPage(', 'function askLeave(');

test('the brand is a button that opens Home', () => {
  assert.match(shell, /<button type="button" class="lab-brand" id="brand-home"/);
  assert.match(shell, /else showStart\(\);/);
});

test('it is in the one page shell, so a guest gets it too', () => {
  const before = shell.slice(0, shell.indexOf('id="brand-home"'));
  assert.doesNotMatch(before, /signedIn\(\)/);
});

test('its name says where it goes, in the player\'s language', () => {
  assert.match(shell, /aria-label="Sort Quiz · \$\{esc\(t\('Home'\)\)\}"/);
});

test('it is a 44px target and keeps the text look', () => {
  const rule = css.match(/button\.lab-brand \{([^}]*)\}/)[1];
  assert.match(rule, /min-height: 44px/);
  assert.match(rule, /background: none/);
  assert.match(rule, /padding: 0/);
  assert.ok(html.indexOf('button.lab-brand {') < html.indexOf('Handler, the conveyor mini-game (#395)'));
});

test('during a match the screen decides what the brand does, never a bare Home', () => {
  // onBrand first; Home is the last branch.
  assert.match(shell, /if \(onBrand\) onBrand\(\);\s*\/\/[^\n]*\n\s*else if \(app\.classList\.contains\('hd-live'\)\) askLeaveHandlerRound\(\);\s*else showStart\(\);/);
  // A live screen that hands in no way out keeps the brand as plain text.
  assert.match(shell, /\$\{attemptLive && !onBrand\s*\? '<div class="lab-brand">/);
});

test('the question is a modal dialog that keeps the match behind it', () => {
  const ask = between(app, 'function askLeave(', 'function askLeaveHandlerRound(');
  assert.match(ask, /document\.createElement\('dialog'\)/);
  assert.match(ask, /dialog\.showModal\(\)/);
  assert.match(ask, /data-leave-stay>\$\{esc\(t\('Keep playing'\)\)\}/);
  assert.match(ask, /data-leave-go>\$\{esc\(t\('Leave and go Home'\)\)\}/);
  // A key pressed in the dialog is not an answer to the question behind it.
  assert.match(ask, /addEventListener\('keydown', \(event\) => event\.stopPropagation\(\)\)/);
  // Leaving happens only on the second button.
  assert.equal(ask.match(/onLeave\(\)/g).length, 1);
});

test('a new screen closes the question', () => {
  assert.match(app, /function render\(node\) \{\n  screenSerial \+= 1;\n  closeLeaveAsk\(\);/);
});

test('Ranked: the brand opens the quit question, and quitting from it goes Home', () => {
  const play = between(app, 'id="rq-play"', "view.querySelector('#rq-cancel')");
  assert.match(play, /onBrand: \(\) => showQuitConfirm\(attempt, mode, q\.seq, tally, \{ home: true \}\)/);
  const confirm = between(app, 'function showQuitConfirm(', '// The canonical result');
  assert.match(confirm, /await attempt\.quit\(\);\s*attempt\.stop\(\);[\s\S]*if \(home\) \{ leftForHome\.add\(attempt\); showStart\(\); return; \}/);
  // The question's countdown outlives its screen; its late read must not
  // pull the player from Home to the result.
  assert.match(app, /async function playRankedAttempt\(attempt, mode, tally\) \{\n  if \(leftForHome\.has\(attempt\)\) return;/);
  // "Continue quiz" goes back to where the player was.
  assert.match(confirm, /stay \? stay\(\) : playRankedAttempt\(attempt, mode, tally\)/);
});

test('Ranked: after the last answer there is nothing to quit', () => {
  const feedback = between(app, 'function showRankedFeedback(', 'const QUIT_PENALTY');
  assert.match(feedback, /onBrand: response\.finished \? null : \(\) => showQuitConfirm\(/);
  assert.match(feedback, /stay: \(\) => showRankedFeedback\(attempt, mode, q, chosen, response, tally, ring\)/);
});

test('Handler: the brand asks before leaving a round', () => {
  const ask = between(app, 'function askLeaveHandlerRound(', 'function stopTick(');
  assert.match(ask, /t\('Leave this round\?'\)/);
  assert.match(ask, /onLeave: \(\) => showStart\(\)/);
  // It is no longer switched off while the round runs.
  const hold = between(app, 'function holdHandlerDock(', 'let handlerDock');
  assert.doesNotMatch(hold, /disabled/);
});

test('Versus: leaving from the brand is a forfeit, said before it is sent', () => {
  const leaves = between(versus, 'function brandLeaves(', '// ---');
  assert.match(leaves, /t\('Leaving counts as a loss\.'\)/);
  assert.match(leaves, /await client\.forfeit\(matchId\);\s*goHome\(\);/);
  assert.equal(versus.match(/onBrand: brandLeaves\(state\.id\)/g).length, 2);
  // Finished and waiting: nothing is abandoned, so no question.
  assert.match(versus, /onBrand: \(\) => goHome\(\)/);
});

test('Practice: the mark in the quiz header opens the stop panel', () => {
  const header = between(app, 'function quizHeader(', 'function stopPanelHtml(');
  assert.match(header, /class="lab-brand quiz-brand" id="quiz-brand"/);
  assert.match(app, /#quiz-brand'\)\?\.addEventListener\('click', \(\) => view\.querySelector\('#cancel'\)\.click\(\)\)/);
});

test('every new sentence has Spanish', () => {
  for (const s of ['Leave this duel?', 'Leaving counts as a loss.', 'Leave this round?',
    'Nothing from this round is scored or saved.', 'Keep playing', 'Leave and go Home']) {
    assert.ok(i18n.includes(`'${s}': '`), s);
  }
});
