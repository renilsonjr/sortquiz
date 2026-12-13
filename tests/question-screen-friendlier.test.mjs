// Question screen, friendlier (owner pick, 2026-12-02). Under the top row
// there was a thin bar that drained with the clock -- the same thing the
// ring beside it shows -- and nothing said how the run was going. The bar
// is one tick per question now, and a run of right answers is named.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'src/app.js'), 'utf8');
const versus = readFileSync(join(root, 'src/versus/screens.js'), 'utf8');
const i18n = readFileSync(join(root, 'src/i18n.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

// The two helpers have no DOM and no imports of their own: run them.
const source = app.slice(app.indexOf('function progressRow('), app.indexOf('function setBarFill('));
const { progressRow, rightInARow } = new Function('esc', 't', `${source}; return { progressRow, rightInARow };`)(
  (text) => String(text), (key, values = {}) => key.replace(/\{(\w+)\}/g, (_, name) => values[name]),
);
const ticks = (markup) => [...markup.matchAll(/<i(?: class="(\w+)")?><\/i>/g)].map((m) => m[1] ?? '');
after(() => {});

test('one tick per question: answered, in play, and still to come', () => {
  assert.deepEqual(ticks(progressRow(5, ['ok', 'miss'], 2)), ['ok', 'miss', 'now', '', '']);
});

test('a feedback screen has no tick in play', () => {
  assert.deepEqual(ticks(progressRow(4, ['ok', 'miss'], -1)), ['ok', 'miss', '', '']);
});

test('a question answered before the page loaded is drawn as done, not guessed', () => {
  // A Quiz Cup attempt resumed on question 4 with nothing remembered.
  assert.deepEqual(ticks(progressRow(6, [], 3)), ['done', 'done', 'done', 'now', '', '']);
  // And one remembered answer after the resume.
  const marks = []; marks[3] = 'ok';
  assert.deepEqual(ticks(progressRow(6, marks, 4)), ['done', 'done', 'done', 'ok', 'now', '']);
});

test('the streak counts right answers at the end of the run only', () => {
  assert.equal(rightInARow(['ok', 'ok', 'miss', 'ok', 'ok', 'ok']), 3);
  assert.equal(rightInARow(['ok', 'miss']), 0);
  assert.equal(rightInARow([]), 0);
});

test('the streak is named from two, and never for one', () => {
  assert.match(progressRow(5, ['miss', 'ok', 'ok'], 3), /<span class="q-streak">2 in a row<\/span>/);
  assert.doesNotMatch(progressRow(5, ['ok'], 1), /q-streak/);
  assert.doesNotMatch(progressRow(5, ['ok', 'ok'], 2, { streak: false }), /q-streak/);
});

test('the ticks are decoration: the count is already said in words', () => {
  assert.match(progressRow(3, [], 0), /<div class="q-ticks" aria-hidden="true">/);
});

test('all three modes draw the row, each from its own answers', () => {
  assert.match(app, /\$\{progressRow\(total, run\.responses\.map\(\(response\) => \(response\.outcome === 'correct' \? 'ok' : 'miss'\)\), withTimer \? run\.index : -1\)\}/);
  // The Quiz Cup's row is the truck being loaded since #633, built from the
  // same answers, with the same streak rule.
  assert.match(app, /const run = mode === 'promotion' \? 0 : rightInARow\(tally\.marks \?\? \[\]\);\n  const cells = loadCells\(tally, at, \(belt\) => beltLook\(belt\)\.bg\);/);
  assert.match(app, /\$\{loadRow\(cells, \{ esc, fresh,/);
  assert.match(versus, /\$\{progressRow\(q\.of, duelMarks\.get\(state\.id\) \?\? \[\], q\.seq - 1\)\}/);
});

test('Ranked and Versus remember each answer by its question number', () => {
  assert.match(app, /if \(!bonus\) marks\[number - 1\] = isRight \? 'ok' : 'miss';[\s\S]*?const nextTally = [\s\S]*?: \{ \.\.\.tally, correctCount: tally\.correctCount \+ \(isRight \? 1 : 0\), marks, load \};/);
  assert.match(versus, /marks\[q\.seq - 1\] = right \? 'ok' : 'miss';\s*duelMarks\.set\(state\.id, marks\);/);
});

test('the clock is still on screen: the ring stays in every mode', () => {
  assert.match(app, /id="ring" class="quiz-timer" role="timer"/);
  assert.match(app, /class="rq-ring" id="rq-clock" role="timer"/);
  assert.match(versus, /class="rq-ring" id="vs-clock" role="timer"/);
  // The tie-break keeps its own bar; this change did not reach it.
  assert.match(app, /<div class="tb-bar"><i id="tb-bar-fill"><\/i><\/div>/);
});

test('the question reads as a sentence, and "Time ran out" keeps its red', () => {
  const rule = html.match(/\n  \.rq-cue:not\(\.over\), \.quiz-cue \{([^}]*)\}/);
  assert.ok(rule, 'no rule for the question line');
  assert.match(rule[1], /text-transform: none/);
  assert.match(rule[1], /font-size: 17px/);
  assert.match(html, /\n  \.rq-cue\.over \{ color: var\(--bad\); \}/);
  // It has to come after the older gold-capitals rule to win over it.
  assert.ok(html.indexOf('.rq-cue:not(.over), .quiz-cue {') > html.indexOf('.quiz-cue { text-align: left; color: var(--gold);'));
});

test('the streak has its Spanish', () => {
  assert.ok(i18n.includes("'{n} in a row': '{n} seguidas'"));
});
