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
import { canLabel, labelFor, labelForQuestion, labelMarkup, questionCard, seededRand } from '../src/label.js';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const app = read('src/app.js');
const page = read('index.html');
const source = read('src/label.js');
const ALL = DECKS.flatMap((deck) => deck.cards);
const esc = (text) => String(text);
// Every card the app has, once: any Practice test may draw any of them.
const DECK = { cards: [...new Map(ALL.map((c) => [c.id, c])).values()] };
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

test('a code the chart writes as a routing line is printed exactly as written', () => {
  // 833 9-7 and 922 2-0 are not a span of fourth digits, and reading them
  // as one printed NV 833 8, which is a different belt.
  for (const [code, state, zip] of [
    ['575 3-6', 'NE', '57536'], ['833 9-7', 'NV', '83397'], ['847 2-7', 'AZ', '84727'],
    ['864 4-7', 'NV', '86447'], ['890 0-0', 'NV', '89000'], ['922 2-0', 'AZ', '92220'],
  ]) {
    const c = { svc: 'GND', state, code };
    for (let i = 0; i < 20; i++) {
      const label = labelFor(c, seededRand(`${code}:${i}`));
      assert.equal(label.routing, `${state} ${code}`);
      assert.equal(label.city, `ANYTOWN ${state} ${zip}`);
    }
  }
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
      if (span) { add(span[1], Number(span[2])); for (let d = Number(span[2]); d <= Number(span[3]); d++) add(span[1], d); }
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

test('Next Day Air Early is said on the service line with its 1+, and the code stays a code', () => {
  // Owner, 2026-12-10: 1+ is printed on Next Day Air Early and nowhere else.
  const label = labelFor({ svc: 'NDA', state: 'NY', code: '109', destinationModifier: 'EAM' }, seeded());
  assert.equal(label.service, 'NEXT DAY AIR EARLY');
  assert.equal(label.mark, '1+');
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
    // The one card whose address is in another state than its code.
    if (deckCard.addressState) continue;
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

test('"Read the label" is no longer a test of its own: every Practice test is one', () => {
  assert.equal(DECKS.some((deck) => deck.id === 'read-the-label' || deck.label), false);
  assert.doesNotMatch(read('src/decks.js'), /label\.js/);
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

test('Practice draws a label for every question of every test, once per question', () => {
  assert.match(app, /if \(hasLabel\(entry\.card\.package\)\) entry\.label \?\?= labelFor\(entry\.card\);/);
  assert.doesNotMatch(app, /deck\.label/);
  assert.match(app, /: label \? shipStage\(labelMarkup\(label, esc\)\) : `/);
});

test('a language switch on a label question does not look for the service line', () => {
  assert.match(app, /const line = view\.querySelector\('\.p-line'\);\s+if \(line\) line\.textContent/);
});

test('a shift log written while the test existed still reads in Spanish', () => {
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.deckLabel('Read the label · Twilight'), 'Lee la etiqueta · Twilight');
});

test('the label is black on white in both themes, and its styles sit before the Handler block', () => {
  assert.match(page, /\.sl \{[^}]*background: #fff; color: #000;/);
  assert.doesNotMatch(page, /data-theme="day"\] \.sl/);
  assert.ok(page.indexOf('.sl {') < page.indexOf('Handler, the conveyor mini-game'));
});

// Label everywhere (#533, slice 3): Practice and Quiz Cup show every question
// as a label, and Quiz Cup cannot skip one, so no card may be left without.
test('every card in every deck can be a label, whatever the draw', () => {
  const cards = new Map();
  for (const deck of DECKS) for (const c of deck.cards ?? []) cards.set(c.id, c);
  assert.ok(cards.size >= 377, `only ${cards.size} cards`);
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

// ------------------------------------------------ Quiz Cup (#533, slice 6)

const BANK = JSON.parse(read('backend/data/ranked/routes-v1.json')).questions;
// What the server may send for one bank question: for a range, any prefix
// of it (the server draws one); otherwise the reviewed code.
function served(question) {
  const base = {
    service: question.context.service,
    mode: question.context.mode,
    region_label: question.presentation.region_label,
    named_destination: question.presentation.named_destination,
  };
  if (question.rule.kind !== 'prefix_range') return [{ ...base, routing_code: question.presentation.routing_code }];
  const [from, to] = question.rule.parts.map(Number);
  const out = [];
  for (let prefix = from; prefix <= to; prefix += 1) out.push({ ...base, routing_code: String(prefix).padStart(3, '0') });
  return out;
}

test('every question of the Quiz Cup bank draws a label, whatever the server sends for it', () => {
  assert.equal(BANK.length, 281);
  let drawn = 0;
  for (const question of BANK) {
    for (const q of served(question)) {
      const label = labelForQuestion(q, `ranked:7:${drawn % 15}`);
      assert.ok(label, question.source.row_id);
      drawn += 1;
      const kind = question.rule.kind;
      if (kind === 'named_destination') assert.equal(label.routing, q.named_destination);
      if (kind === 'qualified_code' || kind === 'exact_literal' || kind === 'suffix') {
        assert.ok(label.routing.endsWith(q.routing_code) || label.routing.includes(`${q.routing_code}-`), `${q.routing_code} -> ${label.routing}`);
      }
      if (kind === 'prefix_range' || kind === 'any_route') assert.equal(label.prefix, q.routing_code);
    }
  }
  assert.ok(drawn > 900);
});

test('a label for a Quiz Cup range never reads as another question of the bank', () => {
  // The fourth digit is drawn on the phone. It must not land on a code the
  // bank asks about on its own, for the same service.
  const taken = new Set();
  for (const question of BANK) {
    const code = question.presentation.routing_code ?? '';
    const match = /^(\d{3}) (\d)/.exec(code);
    if (match && question.context.mode === 'ordinary') taken.add(`${question.context.service} ${match[1]} ${match[2]}`);
  }
  assert.ok(taken.size > 50);
  for (const question of BANK.filter((one) => one.rule.kind === 'prefix_range')) {
    for (const q of served(question)) {
      for (let i = 0; i < 8; i += 1) {
        const label = labelForQuestion(q, `ranked:${i}:3`);
        assert.equal(taken.has(`${q.service} ${label.prefix} ${label.digit}`), false, `${question.source.row_id} printed ${label.routing}`);
      }
    }
  }
});

test('a served question becomes a card with its marking, and the same seed gives the same label', () => {
  assert.deepEqual(questionCard({ service: 'NDA', mode: 'EAM', region_label: 'NY', routing_code: '109', named_destination: null }),
    { svc: 'NDA', state: 'NY', code: '109', destinationModifier: 'EAM' });
  assert.deepEqual(questionCard({ service: 'GND', mode: 'ordinary', region_label: 'MEX', routing_code: null, named_destination: 'MEXICO' }),
    { svc: 'GND', state: 'MEX', code: 'MEXICO' });
  const q = { service: '2DA', mode: '+1', region_label: 'NY', routing_code: '109', named_destination: null };
  assert.deepEqual(labelForQuestion(q, 'ranked:41:7'), labelForQuestion(q, 'ranked:41:7'));
  assert.equal(labelForQuestion(q, 'ranked:41:7').service, '2 DAY AIR +1');
  assert.equal(labelForQuestion({ ...q, mode: 'ordinary', region_label: '*', routing_code: null, named_destination: 'WORLD' }, 'x').routing, 'WORLD');
});

test('Ranked and its tie-break draw the label, seeded by the attempt and the question', () => {
  assert.match(app, /stagedQuestion\(q, `ranked:\$\{attempt\.attemptId\}:\$\{q\.seq\}`, stakeLine\(/);
  assert.match(app, /const label = hasLabel\(q\.package\) \? labelForQuestion\(q, seed\) : null;\n  if \(!q\.package && !label\) return questionLabel\(q, seed, pill\);/);
  assert.match(app, /questionLabel\(q, `tiebreak:\$\{attempt\.attemptId\}:\$\{q\.seq\}`\)/);
  assert.match(page, /\.rq-label \{/);
  assert.ok(page.indexOf('.rq-label {') < page.indexOf('Handler, the conveyor mini-game'));
});

// ------------------------------------------------ Versus (#533, slice 7)

test('the quiz duel draws the label, seeded by the match so both players see the same one', () => {
  const versus = read('src/versus/screens.js');
  assert.match(versus, /questionLabel\(q, `versus:\$\{state\.id\}:\$\{q\.seq\}`, t\('Quiz duel'\)\)/);
  assert.doesNotMatch(versus, /destinationLine|rq-code/);
  assert.match(app, /beltButton, questionLabel, rqChip, beltHero, backLink,/);
  // The server draws the code from the match and the question, not from the
  // player, so the two phones are sent the same one.
  assert.match(read('backend/versus/match.py'), /routing_code_for\(question, attempt_id=match_id, seq=stored\["seq"\]\)/);
  const q = { service: 'GND', mode: 'ordinary', region_label: 'DC, MD', routing_code: '201', named_destination: null };
  assert.deepEqual(labelForQuestion(q, 'versus:m1:3'), labelForQuestion(q, 'versus:m1:3'));
  assert.match(page, /#vs-question \.rq-label ~ \.belts \.belt \{/);
});

test('a range question explains the range, not one example code', () => {
  // The server draws any prefix of the range for the label, so an
  // explanation that named one code ("routing code 220") contradicted a
  // label showing another (314).
  const bank = JSON.parse(readFileSync(new URL('../backend/data/ranked/routes-v1.json', import.meta.url), 'utf8'));
  for (const q of bank.questions) {
    if (q.rule.kind !== 'prefix_range') continue;
    const [from, to] = q.rule.parts;
    const range = from === to ? from : `${from}–${to}`;
    for (const lang of ['en', 'es']) assert.ok(q.copy[lang].explanation.includes(range), `${q.source.review_ref} ${lang}`);
  }
});
