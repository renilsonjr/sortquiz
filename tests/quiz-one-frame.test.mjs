// The Quiz Cup's one frame (#633): the question and its answer on the same
// parcel, the truck being loaded as the progress row, the result truck that
// reopens a question, and the loose bag's words in Spanish.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decidingParts, labelForQuestion, labelMarkup } from '../src/label.js';
import { beltRun, beltStamp, loadCells, loadRow, perfectLoad, stage, truckArt, waitStage } from '../src/shipScene.js';
import { packageMarkup } from '../src/packages.js';
import { hubBagMarkup } from '../src/bagChart.js';
import { createLanguage } from '../src/i18n.js';
import { beltName, beltPaint } from '../src/colorVision.js';
import { escapeHtml as esc } from '../src/common.js';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const tools = { esc, beltPaint, beltName };

// ------------------------------------------------------------ decidingParts

test('a row that names the fourth digit marks the prefix and the digit', () => {
  assert.deepEqual(decidingParts({ service: 'GND', mode: 'ordinary', routing_code: '109 4' }),
    { route: 'digit', service: true, mark: false, city: false });
});

test('a plain prefix or a range marks the prefix, anything else the whole line', () => {
  assert.equal(decidingParts({ service: 'GND', mode: 'ordinary', routing_code: '109' }).route, 'prefix');
  assert.equal(decidingParts({ service: 'GND', mode: 'ordinary', routing_code: '100-109' }).route, 'prefix');
  assert.equal(decidingParts({ service: 'GND', mode: 'ordinary', routing_code: null, named_destination: 'WORLD' }).route, 'all');
});

test('a row for every service leaves the service unmarked', () => {
  assert.equal(decidingParts({ service: 'ALL', mode: 'ordinary', routing_code: '109' }).service, false);
});

test('Early is all service: no routing mark', () => {
  const early = decidingParts({ service: '1DA', mode: 'EAM', routing_code: '109' });
  assert.deepEqual(early, { route: '', service: true, mark: true, city: false });
  assert.equal(decidingParts({ service: '1DA', mode: 'ordinary', routing_code: 'ALL 1DA EAM' }).route, '');
});

test('a rule about the address marks the city line too', () => {
  assert.equal(decidingParts({ service: 'GND', mode: 'address:NY', routing_code: '109' }).city, true);
  assert.equal(decidingParts({ service: 'GND', mode: 'ordinary', routing_code: '109' }).city, false);
});

test('the highlighter only exists on an answered label, and takes no words away', () => {
  const q = { service: 'GND', mode: 'ordinary', region_label: 'NY', routing_code: '109 4', named_destination: null };
  const label = labelForQuestion(q, 'ranked:1:1');
  const plain = labelMarkup(label, esc);
  const marked = labelMarkup(label, esc, decidingParts(q));
  assert.doesNotMatch(plain, /s2-hl/);
  assert.match(marked, /<mark class="s2-hl">/);
  // Taking the marks away gives back the plain label exactly: nothing else changed.
  assert.equal(marked.split('<mark class="s2-hl">').join('').split('</mark>').join(''), plain);
});

test('a box and a bag are marked only once answered', () => {
  const t = (x) => x;
  const bag = { kind: 'bag', bag: 'no_label' };
  assert.doesNotMatch(packageMarkup(bag, { t, esc }), /s2-/);
  assert.match(packageMarkup(bag, { t, esc, hl: true }), /s2-/);
  const hub = { hub: 'HUB1', sort: 'DAY', city: 'ANYTOWN', state: 'NY', zip: '10001' };
  assert.doesNotMatch(hubBagMarkup(hub, esc), /s2-hl/);
  const marked = hubBagMarkup(hub, esc, true);
  assert.equal(marked.match(/<mark class="s2-hl">/g).length, 3, 'the hub, the sort and the ZIP');
});

// ------------------------------------------------------ the answer's pieces

test('nothing that tells the answer is drawn before it', () => {
  // The stamp and the belt run are only passed in once the answer is known.
  const asked = stage('<b>x</b>');
  assert.doesNotMatch(asked, /s2-stamp|s2-run|data-belt/);
  const answered = stage('<b>x</b>', { stamp: beltStamp('BLUE', 'goes to', tools), run: beltRun('BLUE', tools) });
  assert.match(answered, /class="s2-stamp" data-belt="BLUE"/);
  assert.match(answered, /class="s2-run-belt" data-belt="BLUE"/);
  // the wait shows an empty box: nothing of the next question
  assert.doesNotMatch(waitStage({ leaving: '' }), /data-belt|s2-hl/);
});

test('the stamp and the run are painted the way Color vision paints a belt', () => {
  assert.ok(beltStamp('BLUE', 'goes to', tools).includes(esc(beltPaint('BLUE'))));
  assert.ok(beltRun('BLUE', tools).includes(esc(beltPaint('BLUE'))));
});

// ----------------------------------------------------------- the load row

test('the load row: a box per right answer with its tape, a cross per miss, the current one', () => {
  const tally = { total: 9, load: [{ ok: true, belt: 'BLUE' }, { ok: false, belt: 'RED' }] };
  const cells = loadCells(tally, 2, (belt) => `tape-${belt}`);
  assert.equal(cells.length, 9);
  assert.deepEqual(cells.slice(0, 4), [
    { state: 'ok', color: 'tape-BLUE' },
    { state: 'miss', color: '' },
    { state: 'now' },
    { state: '' },
  ]);
});

test('the bonus rides last with a star, and is not one of the nine', () => {
  const asked = loadCells({ total: 9, bonusAfter: 5, load: [] }, 'bonus');
  assert.equal(asked.length, 10);
  assert.deepEqual(asked.at(-1), { star: true, state: 'now' });
  assert.equal(asked.filter((cell) => cell.state === 'now').length, 1);
  assert.deepEqual(loadCells({ total: 9, bonusAfter: 5, bonus: { ok: false } }, 6).at(-1), { star: true, state: 'miss' });
  assert.equal(loadCells({ total: 5, load: [] }, 0).length, 5, 'a promotion has no bonus');
});

test('the row says itself in words, and its marks are decoration', () => {
  const row = loadRow(loadCells({ total: 3, load: [{ ok: true, belt: 'BLUE' }] }, 1), { esc, said: '1 of 3 on the truck' });
  assert.match(row, /role="img" aria-label="1 of 3 on the truck"/);
  assert.match(row, /class="s2-cab" viewBox="0 0 30 36" aria-hidden="true"/);
});

// ----------------------------------------------------- the result's truck

test('perfect only for a full load, and only with the bonus right when there was one', () => {
  assert.equal(perfectLoad({ correctCount: 9, total: 9 }), true);
  assert.equal(perfectLoad({ correctCount: 8, total: 9 }), false);
  assert.equal(perfectLoad({ correctCount: 9, total: 9, bonusAfter: 5, bonus: { ok: true } }), true);
  assert.equal(perfectLoad({ correctCount: 9, total: 9, bonusAfter: 5, bonus: { ok: false } }), false);
  assert.equal(perfectLoad({ correctCount: 9, total: 9, bonusAfter: 5 }), false, 'an unanswered bonus is not perfect');
});

test('the seal and the "Perfect" headline follow the same rule; otherwise the count of boxes aboard', () => {
  const result = app.slice(app.indexOf('function showRankedResult('), app.indexOf('function showRankedResult(') + 9000);
  assert.match(result, /const perfect = perfectLoad\(tally\);/);
  assert.match(result, /\$\{perfect \? `<div class="s2-seal"/);
  assert.match(result, /<h1 class="lab-title rq-score-line">\$\{perfect\s*\? esc\(t\('A full load\. Perfect!'\)\)\s*: `<b>\$\{esc\(tally\.correctCount\)\}<\/b>/);
});

test('every box on the result truck is a button that says what it holds', () => {
  const load = Array.from({ length: 9 }, (_, i) => ({ ok: i % 2 === 0, color: '#123456', label: `Question ${i + 1}` }));
  load.push({ ok: true, star: true, label: 'Bonus' });
  const markup = truckArt(load, { esc });
  const cells = [...markup.matchAll(/class="art-cell" data-cell="(\d+)"[^>]*role="button" tabindex="0" aria-label="([^"]*)"/g)];
  assert.equal(cells.length, 10);
  assert.deepEqual(cells.map((m) => +m[1]), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(cells[9][2], 'Bonus');
});

test('a tapped box reopens that question as it was left: the parcel stamped, the choice, the points', () => {
  const review = app.slice(app.indexOf('const review = (i) => {'), app.indexOf('const perfect = perfectLoad'));
  assert.match(review, /stagedQuestion\(one\.q, `ranked:\$\{attemptId\}:\$\{one\.q\.seq\}`, '', \{ bonus: bonusCell, answer: \{ belt: one\.belt, worth: one\.worth \} \}\)/);
  assert.match(review, /t\('Your choice'\)/);
  assert.match(review, /signed\(one\.worth\)/);
  // what a tap needs is kept with the answer
  assert.match(app, /load\[number - 1\] = \{ ok: isRight, belt: result\.data\.correct_belt, worth: result\.data\.worth, q, chosen: choice, outcome: result\.data\.outcome \};/);
  assert.match(app, /wireTruckArt\(view, review,/);
});

// ----------------------------------------------------- the loose bag's words

test('the loose bag\'s pocket says its words in Spanish', () => {
  const es = createLanguage({ getItem: () => 'es', setItem() {} });
  assert.equal(es.text('no label'), 'sin etiqueta');
  assert.equal(es.text('mixed packages'), 'paquetes variados');
  const t = (source) => es.text(source);
  assert.match(packageMarkup({ kind: 'bag', bag: 'no_label' }, { t, esc }), />sin etiqueta</);
  assert.match(packageMarkup({ kind: 'bag', bag: 'mixed' }, { t, esc }), />paquetes variados</);
});

test('long Spanish pocket words drop to 14 px to stay inside the pocket', () => {
  const es = createLanguage({ getItem: () => 'es', setItem() {} });
  const t = (source) => es.text(source);
  assert.match(packageMarkup({ kind: 'bag', bag: 'mixed' }, { t, esc }), /font-size="14" fill="#fff">paquetes variados/);
  assert.match(packageMarkup({ kind: 'bag', bag: 'no_label' }, { t: (x) => x, esc }), /font-size="16" fill="#fff">no label/);
});

// --------------------------------------------------------- the house rules

test('the quiz block loops nothing and has a reduced-motion rule', () => {
  const block = html.slice(html.indexOf('Quiz Cup, one screen (#633)'), html.indexOf('/* end of #633 */'));
  assert.ok(block.length > 1000);
  assert.doesNotMatch(block, /infinite/);
  assert.doesNotMatch(block, /transition:\s*all/);
  assert.match(block, /@media \(prefers-reduced-motion: reduce\)/);
});

test('every season token the quiz reads has a Day value', () => {
  const tokens = html.slice(html.indexOf('Season tokens (#633'), html.indexOf('Quiz Cup, one screen (#633)'));
  for (const name of ['--season-paper', '--season-tape-gold']) {
    const day = tokens.slice(tokens.indexOf('html[data-theme="day"]'));
    assert.match(day, new RegExp(`${name}:`), name);
  }
  // ink stays dark on the cream paper in both themes, so it needs no twin
  assert.match(tokens, /--season-ink: #2b1c10;/);
});

test('a 1S / 2S code marks only its suffix, never the ZIP range or the service (every bank row)', () => {
  const bank = JSON.parse(readFileSync(new URL('../backend/data/ranked/routes-v1.json', import.meta.url), 'utf8')).questions;
  const rows = bank.filter((r) => r.rule.kind === 'suffix');
  assert.ok(rows.length >= 8);
  for (const r of rows) {
    const q = { service: r.context.service, mode: r.context.mode, region_label: r.presentation.region_label, routing_code: r.presentation.routing_code, named_destination: r.presentation.named_destination };
    const marks = [...labelMarkup(labelForQuestion(q, 'ranked:1:1'), esc, decidingParts(q)).matchAll(/<mark class="s2-hl">([^<]*)<\/mark>/g)].map((m) => m[1]);
    assert.deepEqual(marks, [r.rule.parts[0]], r.canonical_id);
  }
});
