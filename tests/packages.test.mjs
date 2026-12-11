// The small sort and the damaged box (#623, #624).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PACKAGE_DECK, SMALL_SORT, hasLabel, isSmallSort, packageMarkup, packageArt, packageTitle, selectPackageCards } from '../src/packages.js';
import { CHART } from '../src/chart.js?v=chart-destination-20261108-r2';
import { parseRange } from '../src/conveyor/routes.js';
import { buildOptions, createRun, answerCard, summarize } from '../src/quiz.js?v=chart-destination-20261108-r2';
import { labelFor, labelMarkup } from '../src/label.js';
import { LEVEL_DECKS } from '../src/levels.js?v=sort-change-20261116-r1';
import { escapeHtml as esc } from '../src/common.js';
import { createLanguage } from '../src/i18n.js?v=chart-destination-20261108-r2';

const en = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
const server = readFileSync(new URL('../backend/ranked_bank/packages.py', import.meta.url), 'utf8');

test('the limits are the server\'s: 16 x 16 x 7 inches and 8 lb', () => {
  assert.match(server, /MAX_INCHES = \(16, 16, 7\)/);
  assert.match(server, /MAX_POUNDS = 8\b/);
  assert.deepEqual(SMALL_SORT, { inches: [16, 16, 7], pounds: 8 });
  assert.ok(isSmallSort([7, 16, 16], 8));
  assert.ok(!isSmallSort([16, 16, 7], 9));
  assert.ok(!isSmallSort([17, 5, 5], 2));
});

test('every Practice card has the belt its rule or its chart row gives', () => {
  for (const card of PACKAGE_DECK.cards) {
    const { kind, inches, pounds } = card.package;
    if (kind === 'damaged') { assert.equal(card.belt, 'BLUE', card.id); continue; }
    if (kind === 'bag' || isSmallSort(inches, pounds)) { assert.equal(card.belt, 'GREY', card.id); continue; }
    const prefix = Number(card.code);
    const rows = CHART.Ground.main.filter(([state, code]) => {
      const range = parseRange(code.replace('–', '-'));
      return state.split(', ').includes(card.state) && range && prefix >= range.from && prefix <= range.to;
    });
    assert.deepEqual(rows.map((row) => row[2]), [card.belt], card.id);
  }
});

test('a run has some of every kind, ten cards, none twice', () => {
  for (let i = 0; i < 50; i += 1) {
    const cards = selectPackageCards();
    assert.equal(cards.length, PACKAGE_DECK.questionCount);
    assert.equal(new Set(cards.map((card) => card.id)).size, 10);
    assert.equal(cards.filter((card) => card.package.kind === 'damaged').length, 2);
    assert.equal(cards.filter((card) => card.package.kind === 'bag').length, 2);
  }
});

test('GREY is always offered here, and never on a ZIP question in Practice', () => {
  for (const card of PACKAGE_DECK.cards) {
    const options = buildOptions(card);
    assert.equal(new Set(options).size, 4, card.id);
    assert.ok(options.includes('GREY'), card.id);
    assert.ok(options.includes(card.belt), card.id);
  }
  for (const card of LEVEL_DECKS.flatMap((deck) => deck.cards)) assert.ok(!card.confusions.includes('GREY'));
});

test('a label never weighs so little that it could be small sort', () => {
  const card = { svc: 'GND', state: 'CA', code: '910' };
  for (let i = 0; i < 300; i += 1) assert.ok(Number.parseInt(labelFor(card).weight, 10) > SMALL_SORT.pounds);
});

test('a box shows its size, its weight and its route, and says them aloud', () => {
  const pkg = { kind: 'box', inches: [12, 9, 4], pounds: 3 };
  const label = labelFor({ svc: 'GND', state: 'CA', code: '910' });
  const html = packageMarkup(pkg, { label, t: en, esc });
  for (const part of ['12"', '9"', '4"', '3 lb', label.routing, 'GROUND']) assert.ok(html.includes(part), part);
  assert.match(html, /role="img" aria-label="Box 12 x 9 x 4 in, 3 lb\. GROUND, CA 910/);
  assert.doesNotMatch(html, /GREY|small sort/i);
});

test('a damaged box is said to be damaged, and its torn half is not read twice', () => {
  const label = labelFor({ svc: 'GND', state: 'CA', code: '910' });
  const html = packageMarkup({ kind: 'damaged' }, { label, labelHtml: labelMarkup(label, esc), t: en, esc });
  assert.match(html, /sr-only">Damaged box</);
  assert.equal(html.match(/class="sl"/g).length, 2);
  assert.equal(html.match(/pkg-torn-bottom" aria-hidden="true"/g).length, 1);
  // the answer shows it in the blue tote
  assert.match(packageArt({ kind: 'damaged' }), /#2f6fd0/);
});

test('the two bags are drawn apart and named in words', () => {
  const none = packageMarkup({ kind: 'bag', bag: 'no_label' }, { t: en, esc });
  const mixed = packageMarkup({ kind: 'bag', bag: 'mixed' }, { t: en, esc });
  assert.match(none, /aria-label="Bag with no label"/);
  assert.match(mixed, /aria-label="Bag with mixed packages"/);
  assert.notEqual(none, mixed);
});

test('a finished run keeps what it was about, in both languages', () => {
  const card = PACKAGE_DECK.cards.find((one) => one.package.kind === 'damaged');
  const run = createRun({ name: '', cards: [card] });
  const response = answerCard(run, 'RED', 1000);
  assert.deepEqual(response.package, { kind: 'damaged' });
  assert.equal(summarize(run, 0).missed.length, 1);
  const language = createLanguage(null);
  assert.equal(language.explanation(response), card.why);
  language.set('es');
  assert.equal(language.explanation(response), card.whyEs);
  for (const one of PACKAGE_DECK.cards) {
    const title = packageTitle(one.package, (s, v) => language.text(s, v));
    assert.match(title, /^(Caja|Bolsa)/);
  }
  assert.equal(language.deckName(PACKAGE_DECK), 'Small sort y dañados');
});

test('a Quiz Cup bag, which the server sends with no route, still draws', () => {
  // it came up blank once: the label code threw on a question with no service
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const from = app.slice(app.indexOf('function questionLabel'));
  const body = from.slice(0, from.indexOf('\n}\n') + 2);
  const draw = new Function('hasLabel', 'labelForQuestion', 'packageDrawing', 'esc', 'labelMarkup', 'destinationLine', `${body}; return questionLabel;`)(
    hasLabel,
    (q) => { if (!q.service) throw new Error('no label to draw'); return labelFor({ svc: q.service, state: q.region_label, code: q.routing_code }); },
    (pkg, label) => packageMarkup(pkg, { label, labelHtml: label ? labelMarkup(label, esc) : '', t: en, esc }),
    esc, labelMarkup, () => ({}),
  );
  const bag = { seq: 4, service: '', region_label: '', routing_code: '', mode: 'ordinary', package: { kind: 'bag', bag: 'mixed' } };
  assert.match(draw(bag, 'seed'), /aria-label="Bag with mixed packages"/);
  const hurt = { ...bag, service: 'GND', region_label: 'CA', routing_code: '910', package: { kind: 'damaged' } };
  assert.match(draw(hurt, 'seed'), /pkg-hurt/);
});
