// The bag chart (#615, #616).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BAG_DECK, BAG_ROWS, hubBagMarkup, searchBags, selectBagCards } from '../src/bagChart.js';
import { hasLabel, packageArt, packageMarkup, packageTitle } from '../src/packages.js';
import { buildOptions, createRun, answerCard } from '../src/quiz.js?v=chart-destination-20261108-r2';
import { escapeHtml as esc } from '../src/common.js';
import { createLanguage } from '../src/i18n.js?v=chart-destination-20261108-r2';

const t = (s) => s;

test('the rows are the server\'s, one by one', () => {
  const server = readFileSync(new URL('../backend/ranked_bank/bag_chart.py', import.meta.url), 'utf8');
  const rows = [...server.matchAll(/^ {4}\(('[^)]+')\),$/gm)]
    .map((match) => [...match[1].matchAll(/'([^']*)'/g)].map((cell) => cell[1]));
  assert.equal(rows.length, 37);
  assert.deepEqual(BAG_ROWS, rows);
});

test('a run is ten different bags', () => {
  for (let i = 0; i < 50; i += 1) {
    const cards = selectBagCards();
    assert.equal(cards.length, BAG_DECK.questionCount);
    assert.equal(new Set(cards.map((card) => card.id)).size, 10);
  }
});

test('the options hold the answer and the belt of the same hub\'s other sort', () => {
  for (const card of BAG_DECK.cards) {
    const options = buildOptions(card);
    assert.equal(new Set(options).size, 4, card.id);
    for (const belt of [card.belt, ...card.confusions]) assert.ok(options.includes(belt), card.id);
  }
  const day = BAG_DECK.cards.find((card) => card.package.hub === 'CACH' && card.package.sort === 'DAY');
  assert.deepEqual(day.confusions, ['BROWN']);
});

test('the bag says its hub, sort and address, and never its belt', () => {
  for (const card of BAG_DECK.cards) {
    const { hub, sort, city, state, zip } = card.package;
    const html = hubBagMarkup(card.package, esc);
    for (const part of [hub, sort, city, state, zip, 'BAG', 'NOT A REAL LABEL']) assert.ok(html.includes(part), `${card.id} ${part}`);
    assert.match(html, /role="img" aria-label="BAG\. SORT TO /);
    assert.doesNotMatch(html, new RegExp(`\\b${card.belt}\\b`), card.id);
    assert.doesNotMatch(html, /\bUPS\b/);
  }
});

test('it has no shipping label, its own title, and the patch on the belt', () => {
  const pkg = BAG_DECK.cards[1].package;
  assert.ok(!hasLabel(pkg));
  assert.ok(!hasLabel({ kind: 'bag', bag: 'mixed' }));
  assert.ok(hasLabel({ kind: 'damaged' }));
  assert.ok(hasLabel(undefined));
  assert.equal(packageTitle(pkg, t), 'CHELMSFORD TWILIGHT · MA 01800');
  assert.equal(packageMarkup(pkg, { t, esc }), hubBagMarkup(pkg, esc));
  assert.match(packageArt(pkg), /#f2bd05[\s\S]*fill="#fff"/);
  assert.notEqual(packageArt(pkg), packageArt({ kind: 'bag' }));
});

test('an answered bag explains itself in both languages', () => {
  const card = BAG_DECK.cards.find((one) => one.package.hub === 'CACH' && one.belt === 'BROWN');
  const response = answerCard(createRun({ name: '', cards: [card] }), 'ORANGE', 1000);
  const language = createLanguage(null);
  assert.equal(language.explanation(response), 'Bag chart: CACH SUNRISE, IL 60500, goes to BROWN. The DAY sort goes to ORANGE.');
  language.set('es');
  assert.match(language.explanation(response), /va a BROWN\. El sort DAY va a ORANGE/);
  assert.equal(language.deckName(BAG_DECK), 'Tabla de bolsas');
  assert.equal(language.deckLabel('Bag chart · Twilight'), 'Tabla de bolsas · Twilight');
});

test('the Sort chart finds a bag by hub, sort, state, belt or ZIP', () => {
  const zips = (input) => searchBags(input).map((row) => `${row[1]} ${row[4]}`);
  assert.equal(searchBags().length, 37);
  assert.deepEqual(zips('cach'), ['DAY 60500', 'SUNRISE 60500']);
  assert.deepEqual(zips('CACH sunrise'), ['SUNRISE 60500']);
  assert.deepEqual(zips('605'), ['DAY 60500', 'SUNRISE 60500']);
  assert.deepEqual(zips('17203-05'), ['NIGHT 17203-0503']);
  // two letters are a state, and nothing else that holds them
  assert.ok(searchBags('OH').every((row) => row[3] === 'OH') && searchBags('OH').length === 2);
  assert.deepEqual(searchBags('nueva york'), searchBags('new york'));
  assert.deepEqual(searchBags('new york'), searchBags('NY'));
  assert.ok(searchBags('gold').every((row) => row[5] === 'GOLD'));
  assert.deepEqual(zips('mmu9'), ['MORNING 07608']);
  assert.deepEqual(searchBags('nowhere'), []);
});

test('the Bags tab sits beside Ground, where a phone shows it', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /const chartTabs = \(\) => .*\(i \? \[service\] : \[service, BAGS\]\)/);
  assert.match(app, /\$\{chartTabs\(\)\.map\(\(service\)/);
});
