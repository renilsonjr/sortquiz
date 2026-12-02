// The label quiz (#533): a Practice question drawn as a shipping label. What
// decides the belt must come from the question; everything else is
// decoration and must never change the answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLanguage } from '../src/i18n.js';
import { DECKS } from '../src/decks.js?v=chart-destination-20261108-r2';
import { CHART } from '../src/chart.js?v=chart-destination-20261108-r2';
import { SERVICE_NAMES, shadowedPrefixes } from '../src/conveyor/routes.js';
import { canLabel, labelFor, labelMarkup, seededRand } from '../src/label.js';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const app = read('src/app.js');
const page = read('index.html');
const source = read('src/label.js');
const DECK = DECKS.find((deck) => deck.id === 'read-the-label');
const ALL = DECKS.flatMap((deck) => deck.cards);
const esc = (text) => String(text);
const seeded = (start = 0.11) => { let n = start; return () => ((n += 0.618034) % 1); };
const card = (code, extra = {}) => ALL.find((c) => String(c.code) === code && Object.entries(extra).every(([k, v]) => c[k] === v));
const plain = (code) => String(code).trim().replace(/–/g, '-');

// --------------------------------------------------- what the label says

test('a range question prints one prefix from its range, a fourth digit and an extension', () => {
  const ma = card('010–024', { svc: 'GND' });
  for (let i = 0; i < 40; i++) {
    const label = labelFor(ma, seeded(i / 41));
    assert.match(label.routing, /^MA 0(1\d|2[0-4]) \d-\d{2}$/);
    assert.equal(label.routing, `MA ${label.prefix} ${label.digit}-${label.extension}`);
  }
});

test('a single-code exception keeps its own fourth digit', () => {
  const label = labelFor(card('148 1', { svc: 'GND' }), seeded());
  assert.match(label.routing, /^NY 148 1-\d{2}$/);
});

test('a fourth-digit range draws only inside that range', () => {
  const ne = card('575 3-6');
  const seen = new Set();
  for (let i = 0; i < 60; i++) seen.add(labelFor(ne, seeded(i / 61)).digit);
  assert.ok([...seen].every((digit) => digit >= 3 && digit <= 6), [...seen].join());
  assert.ok(seen.size > 1);
});

test('a plain prefix never shows a fourth digit that an exception row claims', () => {
  // The chart sends 148-149 one way and "148 1" another. A label for the
  // range must never read 148 1: that would be the other question.
  for (const deckCard of DECK.cards) {
    const service = SERVICE_NAMES[deckCard.svc];
    if (!service) continue;
    const claimed = new Map();
    for (const row of CHART[service].exceptions) {
      const one = /^(\d{3}) (\d)$/.exec(plain(row[1]));
      const span = /^(\d{3}) (\d)-(\d)$/.exec(plain(row[1]));
      const add = (prefix, digit) => claimed.set(`${prefix} ${digit}`, plain(row[1]));
      if (one) add(one[1], Number(one[2]));
      if (span) for (let d = Number(span[2]); d <= Number(span[3]); d++) add(span[1], d);
    }
    for (let i = 0; i < 6; i++) {
      const label = labelFor(deckCard, seeded(i / 7));
      if (label.suffix || label.prefix === null) continue;
      const own = claimed.get(`${label.prefix} ${label.digit}`);
      if (own) assert.equal(own, plain(deckCard.code), `${deckCard.id} printed ${label.routing}`);
    }
  }
});

test('a main row gives up the prefixes its exceptions speak about, as on the Handler belt', () => {
  const tn = card('370–385', { svc: 'GND' });
  const shadowed = shadowedPrefixes('Ground');
  for (let i = 0; i < 60; i++) {
    const label = labelFor(tn, seeded(i / 61));
    assert.ok(!shadowed.has(Number(label.prefix)), `TN 370-385 printed ${label.prefix}`);
  }
});

test('a card that IS an exception row keeps its whole range', () => {
  const tn = card('376-378');
  const seen = new Set();
  for (let i = 0; i < 60; i++) seen.add(labelFor(tn, seeded(i / 61)).prefix);
  assert.deepEqual([...seen].sort(), ['376', '377', '378']);
});

test('a 1S or 2S ending is printed as the app writes it, with no extension', () => {
  const label = labelFor(card('109 2S'), seeded());
  assert.equal(label.routing, 'NY 109 2S');
  assert.equal(label.extension, null);
  assert.ok(Object.values(SERVICE_NAMES).map((name) => name.toUpperCase()).includes(label.service),
    'a card for every service prints one of them');
});

test('a +1 destination is said on the service line, and the code stays the code', () => {
  const plusOne = ALL.find((c) => c.destinationModifier === '+1' && c.svc === 'NDA');
  const label = labelFor(plusOne, seeded());
  assert.equal(label.service, 'NEXT DAY AIR +1');
  assert.match(label.routing, /^NY 109 \d-\d{2}$/);
});

test('a row for several states prints one of them, and a row for every state prints none', () => {
  const dc = card('200–219', { svc: 'GND' });
  const states = new Set();
  for (let i = 0; i < 40; i++) states.add(labelFor(dc, seeded(i / 41)).state);
  assert.deepEqual([...states].sort(), ['DC', 'MD']);
  const every = ALL.find((c) => c.state === 'All states' && /^\d{3}/.test(c.code));
  const label = labelFor(every, seeded());
  assert.equal(label.state, '');
  assert.match(label.routing, /^\d{3} \d-\d{2}$/);
  assert.match(label.city, /^ANYTOWN \d{5}$/);
});

test('the address ZIP starts with the code on the label', () => {
  let checked = 0;
  for (const deckCard of DECK.cards) {
    const label = labelFor(deckCard, seeded(0.3));
    if (label.prefix === null) continue;
    checked += 1;
    const zip = label.city.split(' ').pop();
    assert.match(zip, /^\d{5}$/);
    assert.ok(zip.startsWith(label.prefix + (label.digit ?? '')), `${label.routing} vs ${label.city}`);
  }
  assert.ok(checked > 250);
});

test('the same question and the same draw give the same label', () => {
  const ma = card('010–024', { svc: 'GND' });
  assert.deepEqual(labelFor(ma, seeded(0.4)), labelFor(ma, seeded(0.4)));
});

// ------------------------------------------- codes that are not a ZIP

test('a code that is not a ZIP is printed as the chart writes it', () => {
  // Owner, 2026-11-30: keep these on the label quiz, as they are in the
  // bank; they need not follow the ZIP pattern.
  const expected = {
    MEXICO: ['MEXICO', 'ANYTOWN MEXICO'],
    CANADA: ['CANADA', 'ANYTOWN CANADA'],
    PR: ['PR', 'ANYTOWN PR'],
    WORLD: ['WORLD', 'ANYTOWN'],
    'ends 2S': ['ENDS 2S', 'ANYTOWN'],
    'ends 1S': ['ENDS 1S', 'ANYTOWN'],
    'ALL 1DA EAM': ['ALL 1DA EAM', 'ANYTOWN'],
  };
  for (const [code, [routing, city]] of Object.entries(expected)) {
    const c = card(code);
    assert.ok(c, code);
    assert.equal(canLabel(c), true, code);
    const label = labelFor(c, seeded());
    assert.equal(label.routing, routing);
    assert.equal(label.city, city);
    assert.deepEqual([label.prefix, label.digit, label.suffix, label.extension], [null, null, null, null], code);
  }
});

test('the chart\'s column labels for a place are not printed as a state', () => {
  for (const code of ['MEXICO', 'CANADA', 'PR']) assert.equal(labelFor(card(code), seeded()).state, '');
});

test('the deck is the whole Hard level plus every marking a label can carry', () => {
  const hard = DECKS.find((deck) => deck.id === 'level-hard').cards;
  assert.ok(DECK.label && DECK.verified);
  assert.ok(DECK.cards.every(canLabel));
  for (const c of hard) assert.ok(DECK.cards.some((mine) => mine.id === c.id), `${c.id} is missing`);
  for (let i = 0; i < 5; i++) for (const c of DECK.cards) assert.ok(labelFor(c, seeded(i / 6)), c.id);
  assert.ok(DECK.cards.some((c) => c.destinationModifier === '+1'));
  assert.ok(DECK.cards.some((c) => /\d{3} [12]S$/.test(c.code)));
  assert.ok(DECK.cards.some((c) => /^\d{3} \d$/.test(c.code)));
  assert.ok(DECK.cards.some((c) => c.code === 'MEXICO'));
});

// ------------------------------------------------- what it must not be

test('the label carries no carrier name or mark, and says it is not real', () => {
  const html = labelMarkup(labelFor(card('148 1', { svc: 'GND' }), seeded()), esc);
  assert.ok(html.includes('NOT A REAL LABEL'));
  assert.doesNotMatch(html, /\bUPS\b|United Parcel|1Z/i);
  assert.doesNotMatch(source.replace(/^\s*\/\/.*$/gm, ''), /\bUPS\b|United Parcel/i);
});

test('names, streets and tracking are plainly invented', () => {
  for (let i = 0; i < 30; i++) {
    const label = labelFor(card('148 1', { svc: 'GND' }), seeded(i / 31));
    assert.match(label.name, /(SAMPLE|EXAMPLE)$/);
    assert.match(label.street, /^\d{3} (EXAMPLE|SAMPLE|PRACTICE) /);
    assert.match(label.tracking, /^PRACTICE \d{4} \d{4}$/);
    assert.ok(label.city.startsWith('ANYTOWN'));
  }
});

test('the markup escapes what it prints and names the label for a screen reader', () => {
  const seen = [];
  const html = labelMarkup(labelFor(card('148 1', { svc: 'GND' }), seeded()), (text) => { seen.push(text); return `[${text}]`; });
  assert.ok(seen.length >= 8);
  assert.match(html, /role="group" aria-label="\[GROUND, NY 148 1-\d{2}\]"/);
});

// ------------------------------------------------------------ in the app

test('Practice draws the label in place of the bare code, once per question', () => {
  assert.match(app, /if \(deck\.label\) for \(const entry of run\.cards\) entry\.label = labelFor\(entry\.card\);/);
  assert.match(app, /\$\{label \? labelMarkup\(label, esc\) : `/);
});

test('a language switch on a label question does not look for the service line', () => {
  assert.match(app, /const line = view\.querySelector\('\.p-line'\);\s+if \(line\) line\.textContent/);
});

test('the test has a name and a blurb in Spanish, and a name in the shift log', () => {
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.deckName(DECK), 'Lee la etiqueta');
  assert.notEqual(es.deckBlurb(DECK), DECK.blurb);
  assert.equal(es.deckLabel('Read the label · Twilight'), 'Lee la etiqueta · Twilight');
});

test('the label is black on white in both themes, and its styles sit before the Handler block', () => {
  assert.match(page, /\.sl \{[^}]*background: #fff; color: #000;/);
  assert.doesNotMatch(page, /data-theme="day"\] \.sl/);
  assert.ok(page.indexOf('.sl {') < page.indexOf('Handler, the conveyor mini-game'));
});

// Label everywhere (#533, slice 3): Practice and Ranked show every question
// as a label, and Ranked cannot skip one, so no card may be left without.
test('every card in every deck can be a label, whatever the draw', () => {
  const cards = new Map();
  for (const deck of DECKS) for (const c of deck.cards ?? []) cards.set(c.id, c);
  assert.ok(cards.size >= 380, `only ${cards.size} cards`);
  for (const c of cards.values()) {
    assert.equal(canLabel(c), true, c.id);
    for (let i = 0; i < 6; i += 1) assert.ok(labelFor(c, seededRand(`${c.id}:${i}`)), c.id);
  }
});

test('a card for every service reads the exception rows of the service it prints', () => {
  const cards = new Map();
  for (const deck of DECKS) for (const c of deck.cards ?? []) cards.set(c.id, c);
  const any = [...cards.values()].filter((c) => c.svc === 'ALL' && /^\d{3}/.test(c.code));
  assert.ok(any.length >= 6);
  for (const c of any) {
    for (let i = 0; i < 12; i += 1) {
      const label = labelFor(c, seededRand(`${c.id}:${i}`));
      assert.ok(['GND', 'NDA', '2DA', '3DS'].includes(label.mark), c.id);
      assert.match(label.routing, /\d{3} \d/, c.id);
    }
  }
});

test('a seeded draw repeats: the same seed gives the same label, another seed another', () => {
  const c = DECKS.find((deck) => deck.id === 'level-hard').cards.find((one) => /^\d{3}-\d{3}$/.test(one.code.replace('\u2013', '-')));
  assert.ok(c);
  assert.deepEqual(labelFor(c, seededRand('attempt-41:7')), labelFor(c, seededRand('attempt-41:7')));
  const seen = new Set();
  for (let i = 0; i < 20; i += 1) seen.add(labelFor(c, seededRand(`attempt-${i}:7`)).tracking);
  assert.ok(seen.size > 15);
  const first = seededRand('x');
  for (let i = 0; i < 1000; i += 1) { const n = first(); assert.ok(n >= 0 && n < 1); }
});
