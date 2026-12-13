// Questions in words: the bonus and the promotion (#618, #619, #620).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bonusBurst, bonusScene, isWords, wordAnswer, wordChosen, wordQuestion } from '../src/wordQuestion.js';
import { truckMarkup } from '../src/shipScene.js';
import { escapeHtml as esc } from '../src/common.js';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const t = (s) => s;
const q = {
  seq: 6, prompt_en: 'Who can "unsecure" it?', prompt_es: '¿Quién?',
  answers: ['a', 'b', 'c', 'd'].map((id) => ({ id, en: `en ${id}`, es: `es ${id}` })),
};

test('four buttons in the order sent, each carrying its id, in the player\'s language', () => {
  const html = wordQuestion(q, { bonus: true, t, esc, code: 'en' });
  assert.deepEqual([...html.matchAll(/data-belt="(\w)"/g)].map((m) => m[1]), ['a', 'b', 'c', 'd']);
  assert.match(html, /wq-card bonus/);
  assert.match(html, /\+20 points/);
  assert.match(html, /&quot;unsecure&quot;/);
  assert.match(wordQuestion(q, { bonus: false, stake: 'Promotion', t, esc, code: 'es' }), /Promotion[\s\S]*¿Quién\?[\s\S]*es a/);
});

test('a belt question is not one of these', () => {
  assert.ok(isWords(q));
  assert.ok(!isWords({ answers: null }));
  assert.ok(!isWords({}));
});

test('the answer is said in words, and so is what was chosen', () => {
  const response = { correct_answer: { en: 'The person', es: 'La persona' } };
  assert.match(wordAnswer(q, response, { t, esc, code: 'en' }), /<b>The person<\/b>/);
  assert.match(wordAnswer(q, response, { t, esc, code: 'es' }), /<b>La persona<\/b>/);
  assert.equal(wordChosen(q, 'c', 'es'), 'es c');
  assert.equal(wordChosen(q, null, 'en'), '');
});

test('a missed bonus says 0 points, never a loss', () => {
  assert.match(bonusScene(0, { t, esc }), />0 points</);
  assert.match(bonusScene(20, { t, esc }), />\+20 points</);
  assert.match(bonusBurst({ t, esc }), /BONUS POINTS[\s\S]*Nothing to lose\./);
});

// The two helpers that keep the count at nine, run as written.
const { isBonus, questionNumber } = new Function(`${app.match(/const isBonus = .*;/)[0]}\n${app.match(/const questionNumber = .*;/)[0]}\nreturn { isBonus, questionNumber };`)();

test('the bonus has no number: the count says 1 to 9', () => {
  const tally = { bonusAfter: 5 };
  const seqs = Array.from({ length: 10 }, (_, i) => ({ seq: i + 1 }));
  assert.deepEqual(seqs.filter((one) => isBonus(one, tally)).map((one) => one.seq), [6]);
  assert.deepEqual(seqs.filter((one) => !isBonus(one, tally)).map((one) => questionNumber(one, tally)), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  // Season 1 and a promotion have none
  assert.ok(!seqs.some((one) => isBonus(one, { bonusAfter: null })));
  assert.equal(questionNumber({ seq: 12 }, { bonusAfter: null }), 12);
});

test('the bonus is sent only after the announcement, so its clock never runs behind it', () => {
  // #633: the announcement is the wait's gold-taped box. Before an ordinary
  // question the wait sends at once; before the bonus only on Tap to start or
  // once the announcement has been read.
  assert.match(app, /toBonus: q\.seq === tally\.bonusAfter,/);
  const wait = app.slice(app.indexOf('function showRankedWait'), app.indexOf('// Which ranked screen'));
  assert.match(wait, /const go = async \(\) => \{\s*if \(fired \|\| !view\.isConnected\) return;\s*fired = true;/);
  assert.match(wait, /if \(!toBonus \|\| wait\.ready\) \{ go\(\); return view; \}\s*const start = view\.querySelector\('\.wq-burst'\);/);
  // a key pressed twice on Next before does not also start the bonus
  assert.match(wait, /start\.addEventListener\('click', \(\) => \{ if \(Date\.now\(\) - shownAt >= START_ARM_MS\) go\(\); \}\);/);
  assert.match(wait, /setTimeout\(go, BURST_MS\);/);
  assert.doesNotMatch(wait, /deadline/);
});

test('Quit during the wait is not drawn over by the next question', () => {
  // The advance is shared by every drawing of the wait (Stay draws it again),
  // and only a drawing still on screen goes on to the question.
  const wait = app.slice(app.indexOf('function showRankedWait'), app.indexOf('// Which ranked screen'));
  assert.match(wait, /if \(!wait\.ready\) wait\.ready = attempt\.advance\(\);\s*await wait\.ready;\s*if \(!view\.isConnected\) return;\s*playRankedAttempt\(attempt, mode, tally\);/);
  // and a question read already in flight is dropped once the dialog shows
  const confirm = app.slice(app.indexOf('function showQuitConfirm'));
  assert.match(confirm, /^function showQuitConfirm[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*rankedScreen \+= 1;/);
});

test('the bonus rides the truck with a star', () => {
  const html = truckMarkup([{ ok: true, label: 'x' }, { ok: true, star: true, label: 'Bonus' }], { esc, tap: true });
  assert.match(html, /ship-cell star/);
  assert.match(html, /★/);
});
