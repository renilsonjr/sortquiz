// Two owner corrections of 2026-12-10, both taken from real labels:
//
//   - "1+" is not a rule of its own. It is printed on NEXT DAY AIR EARLY,
//     which the chart row ALL 1DA EAM already asks about; it never comes
//     with Ground, 2 Day Air or 3 Day Select.
//   - A Ground label whose routing code reads OH 452 while its address is in
//     Kentucky goes to BROWN, not to Ohio's ORANGE.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const { modules: [{ COMMON_CORE, NJ_TWILIGHT }, { DECKS }, { CHART, ROUTE_REFERENCE_VERSION }, label, { formatDestinationLabel }, i18n], cleanup } = await loadAppModules([
  'src/questions.js', 'src/decks.js', 'src/chart.js', 'src/label.js', 'src/destination.js', 'src/i18n.js',
]);
after(cleanup);
const { labelFor, labelForQuestion, labelMarkup, questionCard } = label;
const bank = JSON.parse(readFileSync(new URL('../backend/data/ranked/routes-v1.json', import.meta.url), 'utf8')).questions;
const ALL_CARDS = [...COMMON_CORE, ...NJ_TWILIGHT, ...DECKS.flatMap(deck => deck.cards)];
const seeded = (seed) => { let n = seed; return () => { n = (Math.imul(1664525, n) + 1013904223) >>> 0; return n / 2 ** 32; }; };

// ------------------------------------------------------------ 1+ / Early

test('no card and no bank question carries a +1 marking any more', () => {
  for (const card of ALL_CARDS) {
    assert.equal(card.destinationModifier, undefined, card.id);
    assert.ok(!card.code.includes('+1'), card.id);
  }
  assert.deepEqual(bank.filter(q => q.context.mode === '+1'), []);
  assert.deepEqual(bank.filter(q => q.source.row_kind === 'destination-modifier'), []);
});

test('the bank asks about Next Day Air Early once, and only on Next Day Air', () => {
  const early = bank.filter(q => q.context.mode === 'EAM');
  assert.equal(early.length, 1);
  assert.equal(early[0].context.service, 'NDA');
  assert.equal(early[0].correct_belt, 'PURPLE');
  assert.match(early[0].copy.en.explanation, /Next Day Air Early.*1\+.*PURPLE/);
  assert.match(early[0].copy.es.explanation, /Next Day Air Early.*1\+.*PURPLE/);
});

test('a served Early question is drawn as NEXT DAY AIR EARLY with a large 1+', () => {
  const q = { service: 'NDA', mode: 'EAM', region_label: 'NY', routing_code: '109', named_destination: null };
  const drawn = labelForQuestion(q, 'attempt:3');
  assert.equal(drawn.service, 'NEXT DAY AIR EARLY');
  assert.equal(drawn.mark, '1+');
  assert.match(drawn.routing, /^NY 109 \d-\d{2}$/);
  const markup = labelMarkup(drawn, (value) => String(value));
  assert.match(markup, /<strong>NEXT DAY AIR EARLY<\/strong>/);
  assert.match(markup, /<b>1\+<\/b>/);
  assert.doesNotMatch(markup, /EAM/);
});

test('the Practice chart row ALL 1DA EAM is drawn the same way, with an ordinary routing code', () => {
  const cards = DECKS.flatMap(deck => deck.cards).filter(card => card.code === 'ALL 1DA EAM');
  assert.ok(cards.length > 0);
  for (const card of cards) {
    for (let seed = 0; seed < 50; seed += 1) {
      const drawn = labelFor(card, seeded(seed));
      assert.equal(drawn.service, 'NEXT DAY AIR EARLY', `${card.id} seed ${seed}`);
      assert.equal(drawn.mark, '1+');
      assert.match(drawn.routing, /^\d{3} \d-\d{2}$/, `${card.id} seed ${seed}`);
      assert.doesNotMatch(drawn.routing, /EAM/);
    }
  }
});

test('only the Early service gets the 1+ mark', () => {
  for (const svc of ['GND', '2DA', '3DS', 'NDA']) {
    const drawn = labelFor({ svc, state: 'NY', code: '109' }, seeded(1));
    assert.notEqual(drawn.mark, '1+', svc);
    assert.doesNotMatch(drawn.service, /EARLY/, svc);
  }
});

test('away from the label, Early is said in words and old +1 results still read as they were saved', () => {
  assert.equal(formatDestinationLabel('Next Day Air', 'EAM'), 'Next Day Air Early 1+');
  assert.equal(formatDestinationLabel('Ground', '+1'), 'Ground +1');
  assert.equal(formatDestinationLabel('Ground'), 'Ground');
});

test('the Early explanation names what the label says, in both languages', () => {
  const language = i18n.createLanguage();
  const response = { svc: 'NDA', state: 'All states', code: 'ALL 1DA EAM', correctBelt: 'PURPLE', why: 'On the Twilight Next Day Air chart, * ALL 1DA EAM goes to PURPLE.' };
  assert.match(language.explanation(response), /Next Day Air Early, marked 1\+, goes to PURPLE/);
  language.set('es');
  assert.match(language.explanation(response), /Next Day Air Early, marcado 1\+, va a PURPLE/);
});

// ------------------------------------------------------------ OH 452, KY address

test('the bank holds the Kentucky address rule as a context of its own', () => {
  const rule = bank.filter(q => q.context.mode.startsWith('address:'));
  assert.equal(rule.length, 1);
  const [q] = rule;
  assert.equal(q.context.service, 'GND');
  assert.equal(q.context.mode, 'address:KY');
  assert.deepEqual(q.rule, { kind: 'prefix_range', parts: ['452', '452'] });
  assert.equal(q.correct_belt, 'BROWN');
  assert.equal(q.difficulty, 'Hard');
  assert.equal(q.presentation.region_label, 'OH');
  // and the ordinary row it contradicts is still there, with its own belt
  const ordinary = bank.find(q => q.context.service === 'GND' && q.context.mode === 'ordinary' && q.source.code_label === '430–459');
  assert.equal(ordinary.correct_belt, 'ORANGE');
  assert.deepEqual(ordinary.exclusion_refs.filter(ref => ref === q.source.review_ref), []);
});

test('a served Kentucky address question shows Ohio in the routing code and Kentucky in the address', () => {
  const q = { service: 'GND', mode: 'address:KY', region_label: 'OH', routing_code: '452', named_destination: null };
  assert.deepEqual(questionCard(q), { svc: 'GND', state: 'OH', code: '452', addressState: 'KY' });
  for (let seed = 0; seed < 50; seed += 1) {
    const drawn = labelForQuestion(q, `attempt:${seed}`);
    assert.match(drawn.routing, /^OH 452 \d-\d{2}$/, `seed ${seed}`);
    assert.match(drawn.city, /^ANYTOWN KY 410\d{2}$/, `seed ${seed}`);
    assert.equal(drawn.service, 'GROUND');
    assert.equal(drawn.mark, 'GND');
  }
});

test('the ordinary Ohio question keeps an Ohio address', () => {
  const q = { service: 'GND', mode: 'ordinary', region_label: 'OH', routing_code: '452', named_destination: null };
  assert.equal(questionCard(q).addressState, undefined);
  for (let seed = 0; seed < 50; seed += 1) {
    assert.match(labelForQuestion(q, `attempt:${seed}`).city, /^ANYTOWN OH 452\d{2}$/, `seed ${seed}`);
  }
});

test('Practice carries the Kentucky address card in both Common sets, beside the ordinary Ohio row', () => {
  const card = COMMON_CORE.find(card => card.id === 'ky-address-oh-452-gnd');
  assert.ok(card);
  assert.equal(card.svc, 'GND');
  assert.equal(card.state, 'OH');
  assert.equal(card.code, '452');
  assert.equal(card.addressState, 'KY');
  assert.equal(card.belt, 'BROWN');
  assert.ok(card.confusions.includes('ORANGE'), 'the belt the routing code alone would give is offered');
  assert.ok(!card.confusions.includes('BROWN'));
  assert.equal(card.referenceVersion, ROUTE_REFERENCE_VERSION);
  assert.match(card.why, /Kentucky address.*BROWN.*not ORANGE/);
  for (const id of ['common-twilight-1', 'common-twilight-2']) {
    assert.ok(DECKS.find(deck => deck.id === id).cards.some(other => other.id === card.id), id);
  }
  assert.equal(CHART.Ground.main.find(([state, code]) => state === 'OH' && code === '430–459')?.[2], 'ORANGE');
  const drawn = labelFor(card, seeded(7));
  assert.match(drawn.routing, /^OH 452 \d-\d{2}$/);
  assert.match(drawn.city, /^ANYTOWN KY 410\d{2}$/);
});

test('only the address card puts another state in the address', () => {
  for (const card of ALL_CARDS) {
    if (card.id === 'ky-address-oh-452-gnd') continue;
    assert.equal(card.addressState, undefined, card.id);
  }
});

test('the Kentucky address explanation is said in Spanish too', () => {
  const language = i18n.createLanguage();
  const card = COMMON_CORE.find(card => card.id === 'ky-address-oh-452-gnd');
  const response = { svc: card.svc, state: card.state, code: card.code, addressState: card.addressState, correctBelt: card.belt, why: card.why };
  assert.equal(language.explanation(response), card.why);
  language.set('es');
  assert.match(language.explanation(response), /OH 452 con dirección en Kentucky va a BROWN, no a ORANGE/);
});
