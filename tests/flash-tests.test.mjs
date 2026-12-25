// Flash tests (#567): five questions each, every one a row of the chart,
// from the list the owner gave on 2026-12-04.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FLASH_TESTS, flashById, flashRows, selectFlashCards } from '../src/flash.js';
import { CHART } from '../src/chart.js?v=chart-destination-20261108-r2';
import { createLanguage } from '../src/i18n.js?v=chart-destination-20261108-r2';
import { screensSource } from './helpers/screens-source.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = screensSource();
const screens = read('../src/supervisorScreens.js');
const SERVICE = { GND: 'Ground', '2DA': '2 Day Air', '3DS': '3 Day Select', NDA: 'Next Day Air' };
const say = (card) => `${card.svc} ${card.state} ${card.code} ${card.belt}`;

function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

test('the first Flash test is exactly the five the owner named', () => {
  const five = flashById('flash-five');
  assert.deepEqual(flashRows(five).map(say), [
    'GND TX 750–779 BLACK',
    'GND CA 900–935 RED',
    'GND NY 140–147 GOLD',
    'GND NJ 078 9 GOLD',
    '2DA IL 600–619 PURPLE',
  ]);
  // the same five every time, in a new order
  for (let seed = 1; seed <= 20; seed++) {
    assert.deepEqual(selectFlashCards(five, seeded(seed)).map(say).sort(), flashRows(five).map(say).sort());
  }
});

test('every Flash test deals five different rows, on the 15-second clock', () => {
  assert.equal(FLASH_TESTS.length, 4);
  for (const flash of FLASH_TESTS) {
    assert.equal(flash.questionCount, 5, flash.id);
    assert.equal(flash.kind, 'flash');
    for (let seed = 1; seed <= 50; seed++) {
      const cards = selectFlashCards(flash, seeded(seed));
      assert.equal(cards.length, 5, flash.id);
      assert.equal(new Set(cards.map((card) => card.id)).size, 5, `${flash.id} repeated a row`);
    }
  }
  // no clock of its own: the run uses the same seconds as every other test
  assert.match(app, /run = createRun\(\{ name, cards: flash \? cardsToday\(selectFlashCards\(flash\)\) : practiceCards\(deck\) \}\);/);
  assert.match(read('../src/quiz.js'), /export const CARD_SECONDS = 15;/);
});

test('every row a Flash test can ask is on the chart, with the chart\'s belt', () => {
  for (const flash of FLASH_TESTS) {
    for (const card of flashRows(flash)) {
      const section = CHART[SERVICE[card.svc]];
      const found = [...section.main, ...section.exceptions]
        .find(([state, code]) => state === card.state && code === card.code);
      assert.ok(found, `${say(card)} is not on the chart`);
      assert.equal(found[2], card.belt, say(card));
    }
  }
});

test('New Jersey appears only as 078 9 and 079 9', () => {
  const jersey = new Set(FLASH_TESTS.flatMap((flash) => flashRows(flash))
    .filter((card) => card.state === 'NJ').map((card) => card.code));
  assert.deepEqual([...jersey].sort(), ['078 9', '079 9']);
});

test('the mix always has one Texas, one California, one 2 Day, and both New Jersey codes', () => {
  const mix = flashById('flash-mixed');
  for (let seed = 1; seed <= 50; seed++) {
    const cards = selectFlashCards(mix, seeded(seed));
    assert.equal(cards.filter((card) => card.state === 'TX').length, 1);
    assert.equal(cards.filter((card) => card.state === 'CA').length, 1);
    assert.equal(cards.filter((card) => card.svc === '2DA').length, 1);
    assert.deepEqual(cards.filter((card) => card.state === 'NJ').map((card) => card.code).sort(), ['078 9', '079 9']);
  }
});

test('the Tests tab lists them above the Practice tests, with the rows each one asks', () => {
  const tab = screens.slice(screens.indexOf('function showTests'), screens.indexOf('async function finishTest'));
  assert.ok(tab.indexOf("t('Flash tests')") < tab.indexOf("t('Practice tests')"));
  assert.match(tab, /<div class="decks decks-card">\$\{flashTestRows\(\)\}<\/div>/);
  // the chips come from the test's own rows, so they cannot drift from it
  assert.match(app, /flashRows\(test\)\.map\(\(card\) => `<span class="sv-zip">\$\{esc\(card\.state\)\} \$\{esc\(card\.code\)\}/);
  assert.match(app, /card\.svc === 'GND' \? '' : ` · \$\{esc\(serviceName\(card\.svc\)\)\}`/);
  // they are a supervisor's tests: not in the Practice tab's list
  assert.doesNotMatch(read('../src/decks.js'), /flash/i);
});

test('a Flash result is saved as a Flash test', () => {
  assert.match(app, /finishTest\(summary, activeDeck \? activeDeck\.id : 'practice', activeDeck\?\.kind === 'flash' \? 'flash' : 'practice'\)/);
  assert.match(screens, /async function finishTest\(summary, testKey, kind = 'practice'\)/);
  assert.match(screens, /tested_name: summary\.name,\s*kind,/);
});

test('names and blurbs have Spanish', () => {
  const es = createLanguage(null);
  es.set('es');
  for (const flash of FLASH_TESTS) {
    assert.notEqual(es.deckBlurb(flash), flash.blurb, flash.id);
  }
  assert.equal(es.deckName(flashById('flash-mixed')), 'Flash mixto');
  assert.equal(es.deckLabel('Flash mix · Twilight'), 'Flash mixto · Twilight');
  assert.equal(es.text('Flash tests'), 'Pruebas Flash');
});
