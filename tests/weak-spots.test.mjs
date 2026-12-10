// Practice my weak spots: the round built from the chart rows a player's
// Quiz Cup answers say need work. The rows come from the server; the cards are
// the Practice decks the app already ships.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLanguage } from '../src/i18n.js';
import { DECKS } from '../src/decks.js?v=chart-destination-20261108-r2';
import { WEAK_SPOTS_MIN, WEAK_SPOTS_ROUND, WEAK_SPOTS_ROWS, cardsForRow, weakSpotRound } from '../src/weakSpots.js';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const screens = read('src/progressScreens.js');
const app = read('src/app.js');
const CARDS = DECKS.filter((deck) => deck.verified).flatMap((deck) => deck.cards);
const bank = JSON.parse(read('backend/data/ranked/routes-v1.json')).questions;

// The chart rows exactly as the server folds them (chart_progress.py).
const CHART_ROWS = [...new Map(bank.map((q) => {
  const address = /^address:([A-Z]{2})$/.exec(q.context.mode);
  const row = address
    ? { state: `${address[1]} address`, code: `${q.source.state_label} ${q.source.code_label}` }
    : { state: q.source.state_label, code: q.source.code_label };
  return [`${row.state}|${row.code}`, row];
})).values()];

const rated = (state, code, seen, correct, status) => ({ state, code, seen, correct, status, belts: [] });
const fixed = () => { let n = 0; return () => ((n += 0.37) % 1); };

// ------------------------------------------------------------ the cards

test('every chart row the server rates has Practice cards to practise it with', () => {
  assert.ok(CHART_ROWS.length > 100);
  const bare = CHART_ROWS.filter((row) => cardsForRow(row, CARDS).length === 0);
  assert.deepEqual(bare, []);
});

test('the chart\'s "*" rows find the cards that spell it "All states"', () => {
  const star = CHART_ROWS.find((row) => row.state === '*');
  const cards = cardsForRow(star, CARDS);
  assert.ok(cards.length > 0);
  assert.ok(cards.every((card) => card.state === 'All states' && card.code === star.code));
});

test('the address row takes the address card, and the Ohio ZIP row never takes it', () => {
  const row = CHART_ROWS.find((row) => row.state === 'KY address');
  assert.deepEqual(row, { state: 'KY address', code: 'OH 452' });
  const cards = cardsForRow(row, CARDS);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].addressState, 'KY');
  const ohio = cardsForRow({ state: 'OH', code: '430–459' }, CARDS);
  assert.ok(ohio.length > 0);
  assert.ok(ohio.every((card) => !card.addressState));
});

test('a question that sits in several decks is offered once', () => {
  // The Basic and Hard levels both ask Ground rows, under different ids.
  for (const row of CHART_ROWS) {
    const asked = cardsForRow(row, CARDS).map((card) => `${card.svc}|${card.destinationModifier ?? ''}`);
    assert.equal(asked.length, new Set(asked).size, `${row.state} ${row.code}`);
  }
});

// ------------------------------------------------------------ the round

const ROWS = [
  rated('NY', '110–119', 9, 3, 'weak'),
  rated('TX', '750–779', 10, 4, 'weak'),
  rated('PA', '150–167', 8, 4, 'learning'),
  rated('FL', '320–349', 6, 3, 'learning'),
  rated('MA', '010–024', 12, 12, 'strong'),
  rated('VT', '050–059', 2, 0, 'new'),
];

// Rows chosen by how many Practice cards they have, so the tests do not
// depend on which chart row happens to have how many.
const withCards = (n) => CHART_ROWS.filter((row) => !row.state.endsWith(' address') && cardsForRow(row, CARDS).length === n);
const weak = (row, seen, correct) => rated(row.state, row.code, seen, correct, 'weak');
const RICH = withCards(4).slice(0, 4);   // four cards each
const THIN = withCards(1).slice(0, 10);  // one card each
const keyOf = (item) => `${item.state === 'All states' ? '*' : item.state}|${item.code}`;

test('a round is eight cards from the three weakest rows when they have enough', () => {
  assert.equal(WEAK_SPOTS_ROUND, 8);
  assert.equal(WEAK_SPOTS_ROWS, 3);
  const rows = [weak(RICH[0], 9, 1), weak(RICH[1], 9, 2), weak(RICH[2], 9, 3), weak(RICH[3], 9, 4)];
  const round = weakSpotRound(rows, CARDS, { rand: fixed() });
  assert.deepEqual(round.rows, rows.slice(0, 3), 'the three weakest, weakest first');
  assert.equal(round.cards.length, 8);
  assert.equal(new Set(round.cards.map((card) => card.id)).size, 8, 'no card twice');
  const allowed = new Set(rows.slice(0, 3).map(keyOf));
  assert.ok(round.cards.every((card) => !card.destinationModifier && allowed.has(keyOf(card))));
});

test('the cards are dealt to the rows in turn, so no row crowds the others out', () => {
  const rows = [weak(RICH[0], 9, 1), weak(RICH[1], 9, 2), weak(RICH[2], 9, 3)];
  const round = weakSpotRound(rows, CARDS, { rand: fixed() });
  const perRow = rows.map((row) => round.cards.filter((card) => keyOf(card) === keyOf(row)).length);
  assert.deepEqual(perRow, [3, 3, 2]);
});

test('rows with one card each: the round reaches further down the list to fill up', () => {
  // Nearly half the chart has a single Practice card per row.
  assert.ok(THIN.length === 10);
  const rows = THIN.map((row, index) => weak(row, 10, index));
  const round = weakSpotRound(rows, CARDS, { rand: fixed() });
  assert.equal(round.cards.length, 8);
  assert.deepEqual(round.rows, rows.slice(0, 8), 'eight rows, one card each, weakest first');
});

test('only rows that were dealt a card are named', () => {
  const rows = [weak(RICH[0], 9, 1), weak(RICH[1], 9, 2), weak(THIN[0], 9, 3), weak(THIN[1], 9, 4)];
  const round = weakSpotRound(rows, CARDS, { rand: fixed() });
  const dealt = new Set(round.cards.map(keyOf));
  assert.ok(round.rows.every((row) => dealt.has(keyOf(row))));
});

test('too little to practise is no round at all', () => {
  assert.equal(WEAK_SPOTS_MIN, 3);
  assert.equal(weakSpotRound([weak(THIN[0], 9, 1)], CARDS), null, 'one question is not a round');
  assert.equal(weakSpotRound([weak(THIN[0], 9, 1), weak(THIN[1], 9, 2)], CARDS), null);
  assert.equal(weakSpotRound(THIN.slice(0, 3).map((row) => weak(row, 9, 1)), CARDS).cards.length, 3);
});

test('strong rows and rows with too few answers are never practised', () => {
  assert.equal(weakSpotRound([ROWS[4], ROWS[5]], CARDS), null);
  assert.equal(weakSpotRound([], CARDS), null);
});

test('a weak row with no Practice card is passed over for the next one', () => {
  const ghost = rated('ZZ', '000–000', 9, 0, 'weak');
  const rows = [ghost, weak(RICH[0], 9, 1), weak(RICH[1], 9, 2)];
  const round = weakSpotRound(rows, CARDS, { rand: fixed() });
  assert.deepEqual(round.rows, rows.slice(1));
  assert.equal(weakSpotRound([ghost], CARDS), null);
});

test('a single weak row with enough cards still makes a round', () => {
  const round = weakSpotRound([weak(RICH[0], 9, 1)], CARDS, { rand: fixed() });
  assert.equal(round.cards.length, 4);
});

// ---------------------------------------------------------- the screens

test('the button appears only when there is a round, and starts that round', () => {
  assert.match(screens, /if \(!round\) return '';/);
  assert.match(screens, /const round = empty \? null : weakSpots\?\.round\(progress\.rows\) \?\? null;/);
  assert.match(screens, /#cp-practice'\)\?\.addEventListener\('click', \(\) => weakSpots\.start\(round\)\)/);
});

test('the recommendation is explained in the player\'s own numbers', () => {
  assert.ok(screens.includes("t('You missed {missed} of your {seen} Quiz Cup answers on {row}.'"));
  assert.match(screens, /missed: worst\.seen - worst\.correct, seen: worst\.seen, row: rowName\(worst\)/);
});

test('the screen says Practice costs nothing', () => {
  assert.ok(screens.includes('Practice never changes Quiz Cup points.'));
});

test('it is an ordinary Practice run and reaches nothing of Quiz Cup', () => {
  const start = app.slice(app.indexOf('function startWeakSpots(round)'), app.indexOf('function showChartProgress(back, tab)'));
  assert.match(start, /run = createRun\(\{ name: practiceName, cards: round\.cards \}\);\s+showCard\(\);/);
  assert.doesNotMatch(start, /api\(|apiSend|startRankedAttempt|\/ranked\//);
  const logic = read('src/weakSpots.js').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(logic, /fetch|api\(|\/ranked\//);
});

test('the round has a name of its own in the shift log, in both languages', () => {
  assert.match(app, /const WEAK_SPOTS_DECK = \{ id: 'weak-spots', name: 'Weak spots', sort: 'Twilight' \};/);
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.deckLabel('Weak spots · Twilight'), 'Puntos débiles · Twilight');
  assert.equal(es.text('Practice my weak spots'), 'Practicar mis puntos débiles');
  assert.equal(es.text('{n} questions. Practice never changes Quiz Cup points.', { n: 8 }),
    '8 preguntas. La práctica nunca cambia los puntos de la Quiz Cup.');
  assert.notEqual(es.text('You missed {missed} of your {seen} Quiz Cup answers on {row}.'), 'You missed {missed} of your {seen} Quiz Cup answers on {row}.');
});
