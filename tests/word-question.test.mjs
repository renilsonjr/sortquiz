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
  assert.match(app, /const next = async \(\) => \{\s*await attempt\.advance\(\);/);
  assert.match(app, /if \(q\.seq === tally\.bonusAfter\) showBonusBurst\(next\); else next\(\);/);
  const burst = app.slice(app.indexOf('function showBonusBurst'), app.indexOf('// Which ranked screen'));
  assert.match(burst, /if \(gone \|\| !view\.isConnected\) return;/);
  assert.doesNotMatch(burst, /advance|deadline/);
});

test('the bonus rides the truck with a star', () => {
  const html = truckMarkup([{ ok: true, label: 'x' }, { ok: true, star: true, label: 'Bonus' }], { esc, tap: true });
  assert.match(html, /ship-cell star/);
  assert.match(html, /★/);
});
