// Temporary chart changes (backend/ranked/chart_changes.py): the belt a
// player sees while one is on, and the tool that asks for one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHART, searchChart } from '../src/chart.js?v=chart-destination-20261108-r2';
import { LEVEL_DECKS } from '../src/levels.js?v=sort-change-20261116-r1';
import { DECKS } from '../src/decks.js?v=chart-destination-20261108-r2';
import { FLASH_TESTS, selectFlashCards } from '../src/flash.js';
import { selectPackageCards } from '../src/packages.js';
import { drawRoute, routePool } from '../src/conveyor/routes.js';
import { createRun, answerCard } from '../src/quiz.js?v=chart-destination-20261108-r2';
import { createLanguage } from '../src/i18n.js?v=chart-destination-20261108-r2';
import {
  cardsToday, changeableRows, chartToday, loadChartChanges, practiceCards, setChartChanges, shortDay,
} from '../src/chartChanges.js';
import { addDays, createChartChangeScreens, findRows, formProblem } from '../src/chartChangeScreens.js';
import { escapeHtml } from '../src/common.js';
import { standInPage } from './helpers/stand-in-page.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const ALL = ['GND', 'NDA', '2DA', '3DS'];
const change = (state, code, belt, services = ALL, until = Date.now() + 86400000) => ({
  services, state, code, belt, last_day: '2026-12-28', until: new Date(until).toISOString(),
});
const rowOf = (service, state, code) => {
  const section = chartToday(service);
  return [...section.main, ...section.exceptions].find((row) => row[0] === state && row[1] === code);
};
const HARD = LEVEL_DECKS.find((deck) => deck.id === 'level-hard').cards;
test.afterEach(() => setChartChanges([]));

test('with no change on, everything is the official chart itself', () => {
  assert.equal(chartToday('Ground'), CHART.Ground);
  assert.equal(cardsToday(HARD), HARD);
});

test('a changed row has the new belt on its own services only, and the chart is not edited', () => {
  const before = JSON.stringify(CHART);
  setChartChanges([change('NJ', '078 9', 'RED', ['GND', '2DA'])]);
  for (const service of ['Ground', '2 Day Air']) {
    assert.deepEqual(rowOf(service, 'NJ', '078 9'), ['NJ', '078 9', 'RED', undefined, { official: 'GOLD', lastDay: '2026-12-28' }]);
  }
  assert.equal(chartToday('Next Day Air'), CHART['Next Day Air']);
  assert.equal(JSON.stringify(CHART), before);
  // found by its new belt, and the object beside it is not searchable text
  assert.ok(searchChart('Ground', 'NJ 078 9 RED', chartToday('Ground')).exceptions.length);
  assert.equal(searchChart('Ground', 'official', chartToday('Ground')).exceptions.length, 0);
});

test('it ends by itself, and a broken answer changes nothing', async () => {
  setChartChanges([change('NJ', '078 9', 'RED', ALL, Date.now() - 1)]);
  assert.equal(chartToday('Ground'), CHART.Ground);
  setChartChanges([{ services: ALL, state: 'NJ', code: '078 9', belt: 'TEAL', until: 'x' }, null, 7]);
  assert.equal(chartToday('Ground'), CHART.Ground);
  // a row the chart does not have is ignored
  setChartChanges([change('NJ', '999 9', 'RED')]);
  assert.deepEqual(chartToday('Ground').main, CHART.Ground.main);
  // a failed read keeps what was known; reads are not repeated at once
  let asked = 0;
  const reply = (body) => async (path) => { asked += 1; assert.equal(path, '/chart-changes'); return body; };
  await loadChartChanges(reply({ changes: [change('NJ', '078 9', 'RED')] }), { force: true });
  await loadChartChanges(reply(null), { force: true });
  assert.equal(rowOf('Ground', 'NJ', '078 9')[2], 'RED');
  await loadChartChanges(reply({ changes: [] }));
  assert.equal(asked, 2);
});

test('a note about a row that moved is not shown', () => {
  assert.equal(rowOf('Ground', 'TN', '370–385')[3], '376–378 is BLUE');
  setChartChanges([change('TN', '376–378', 'PINK', ['GND'])]);
  assert.equal(rowOf('Ground', 'TN', '370–385')[3], undefined);
  setChartChanges([change('TN', '370–385', 'PINK', ['GND'])]);
  assert.equal(rowOf('Ground', 'TN', '376–378')[3], undefined, 'it says "overrides BROWN"');
  const card = cardsToday(HARD).find((one) => one.svc === 'GND' && one.code === '376–378');
  assert.doesNotMatch(card.why, /BROWN/);
});

test('every chart card asks for the belt of today', () => {
  setChartChanges([change('NJ', '078 9', 'RED'), change('*', '220–999', 'PINK', ['NDA'])]);
  const cards = cardsToday(HARD);
  assert.equal(cards.length, HARD.length);
  const svc = { GND: 'Ground', NDA: 'Next Day Air', '2DA': '2 Day Air', '3DS': '3 Day Select' };
  for (const card of cards) {
    const row = rowOf(svc[card.svc], card.state === 'All states' ? '*' : card.state, card.code);
    assert.equal(card.belt, row[2]);
    assert.ok(!card.confusions.includes(card.belt));
  }
  assert.equal(HARD.find((card) => card.code === '078 9').belt, 'GOLD', 'the deck is not edited');
});

test('a hand-written card a change touches gives way to the chart card', () => {
  const decks = DECKS.filter((deck) => !deck.questionCount);
  setChartChanges([change('NY', '110–119', 'BLACK'), change('NJ', '078 9', 'RED')]);
  for (const deck of decks) {
    for (const card of cardsToday(deck.cards)) {
      if (card.temporary) continue;
      assert.ok(!/110.119/.test(`${card.code} ${card.why}`), `${deck.id}: ${card.id}`);
      assert.ok(!/078 9/.test(`${card.code} ${card.why}`), `${deck.id}: ${card.id}`);
    }
  }
  const york = cardsToday(decks.find((deck) => deck.id === 'new-york').cards);
  assert.equal(york.find((card) => card.code === '110–119').belt, 'BLACK');
  // 078 4 is another code of the same prefix, and stays
  const jersey = decks.flatMap((deck) => deck.cards).filter((card) => card.code === '078 4');
  if (jersey.length) assert.equal(cardsToday(jersey).filter((card) => !card.temporary).length, jersey.length);
});

test('a box decided by a ZIP that moved is not dealt', () => {
  setChartChanges([change('CA', '900–935', 'BLACK', ['GND'])]);
  for (let turn = 0; turn < 20; turn += 1) {
    const cards = cardsToday(selectPackageCards());
    assert.ok(cards.length > 0);
    assert.ok(cards.every((card) => card.belt !== 'RED'));
  }
});

test('every deck still gives a run, however much of the chart has moved', () => {
  const plain = Object.fromEntries(DECKS.map((deck) => [deck.id, practiceCards(deck).length]));
  setChartChanges(changeableRows().filter((row) => row.belts.GND !== 'BLACK').map((row) => change(row.state, row.code, 'BLACK', Object.keys(row.belts).filter((svc) => row.belts[svc] !== 'BLACK'))));
  for (const deck of DECKS) {
    const cards = practiceCards(deck);
    assert.ok(cards.length > 0 && cards.length <= plain[deck.id], deck.id);
    assert.equal(new Set(cards.map((card) => card.id)).size, cards.length, deck.id);
  }
  for (const flash of FLASH_TESTS) assert.equal(cardsToday(selectFlashCards(flash)).length, 5);
});

test('Handler and Loader send the box to the belt of today', () => {
  setChartChanges([change('NJ', '078 9', 'RED')]);
  const pool = routePool('level-hard').filter((entry) => entry.card.code === '078 9');
  assert.equal(pool.length, 4);
  for (let turn = 0; turn < 40; turn += 1) {
    const route = drawRoute(pool);
    assert.equal(route.belt, 'RED');
    assert.notEqual(route.options.find((option) => !option.correct).belt, 'RED');
  }
});

test('the explanation says it is temporary, in both languages', () => {
  setChartChanges([change('NJ', '078 9', 'RED')]);
  const [card] = cardsToday(HARD.filter((one) => one.svc === 'GND' && one.code === '078 9'));
  const response = answerCard(createRun({ name: '', cards: [card] }), 'GOLD', 10);
  assert.equal(response.outcome, 'wrong');
  const language = createLanguage(null);
  assert.equal(language.explanation(response), 'Temporary change, until Dec 28. On Ground, NJ 078 9 goes to RED. The official belt is GOLD.');
  language.set('es');
  assert.match(language.explanation(response), /^Cambio temporal, hasta el 28 dic\.? ?.*NJ 078 9 va a RED\. El color oficial es GOLD\.$/);
});

test('only rows with a belt of their own can change, and they are the bank\'s', () => {
  const rows = changeableRows();
  assert.ok(!rows.some((row) => row.state === 'Any state' || row.code === '070–089' || row.code === 'ALL 1DA EAM'));
  const svc = (row) => Object.entries(row.belts).map(([one, belt]) => `${one}|${row.state}|${row.code}|${belt}`);
  const bank = JSON.parse(read('../backend/data/ranked/routes-v1.json')).questions
    .filter((q) => q.context.mode === 'ordinary')
    .map((q) => `${q.context.service}|${q.source.state_label}|${q.source.code_label}|${q.correct_belt}`);
  assert.deepEqual(rows.flatMap(svc).sort(), bank.sort());
});

test('the form finds a code the way the Sort chart does', () => {
  assert.deepEqual(findRows('  '), []);
  assert.deepEqual(findRows('New Jersey, 078 9').map((row) => row.code), ['078 9']);
  assert.deepEqual(findRows('0789').map((row) => row.code), ['078 9']);
  assert.ok(findRows('Texas').every((row) => row.state === 'TX'));
  assert.deepEqual(findRows('Nueva Jersey 078 9').map((row) => row.code), ['078 9']);
  assert.deepEqual(findRows('110-119').map((row) => row.code), ['110–119']);
  assert.deepEqual(findRows('zzz'), []);
  assert.equal(addDays('2026-12-30', 2), '2027-01-01');
  assert.equal(shortDay('2026-12-28', 'en-US'), 'Dec 28');
});

test('the form says the first thing that is missing', () => {
  const full = { row: {}, services: ['GND'], belt: 'RED', first: '2026-12-24', last: '2026-12-26', reason: 'x' };
  assert.equal(formProblem(full), '');
  for (const [part, words] of [
    [{ row: null }, /code/], [{ services: [] }, /service/], [{ belt: null }, /new belt/], [{ last: '' }, /first and last/],
    [{ last: '2026-12-23' }, /before the first/], [{ reason: ' ' }, /reason/],
  ]) assert.match(formProblem({ ...full, ...part }), words);
  // each of them, and what the server refuses, has Spanish
  const es = createLanguage(null);
  es.set('es');
  const rules = read('../backend/ranked/chart_changes.py');
  for (const [, words] of rules.matchAll(/ChangeError\(\s*"([^"{]+)"\)/g)) {
    if (/not on the chart|no longer here/.test(words)) continue;
    assert.notEqual(es.text(words), words, words);
  }
  assert.match(rules, /^REASON_MAX = 120$/m);
  assert.match(read('../src/chartChangeScreens.js'), /id="tc-reason" type="text" maxlength="120"/);
});

for (const owner of [true, false]) {
  for (const works of [true, false]) {
    test(`the screens run for ${owner ? 'the owner' : 'a supervisor'} with the server ${works ? 'answering' : 'refusing'}`, async () => {
      const language = createLanguage(null);
      const says = { state: 'NJ', code: '078 9', svc: undefined, to: 'RED', tc: owner ? 'approve' : 'cancel' };
      const page = standInPage({ data: (key) => (key in says ? says[key] : 'a1'), value: '2026-12-24' });
      const drawn = [];
      const calls = [];
      const send = async (method, path) => {
        calls.push(`${method} ${path}`);
        return works ? { ok: true, data: { state: 'NJ', code: '078 9', belt: 'RED' } } : { ok: false, reason: 'no' };
      };
      const row = (id, status) => ({
        id, status, services: ALL, state: 'NJ', code: '078 9', belt: 'RED', first_day: '2026-12-24', last_day: '2026-12-26',
        reason: '<b>down</b>', requested_by: null, mine: false,
      });
      const screens = createChartChangeScreens({
        labPage: (html) => { drawn.push(html); return page.element(); },
        t: (source, values) => language.text(source, values), esc: escapeHtml, language,
        api: async () => (works ? { today: '2026-12-24', changes: ['waiting', 'approved', 'scheduled', 'declined', 'expired'].map((status, i) => row(i ? `x${i}` : 'a1', status)) } : null),
        apiSend: send, apiSendOwner: send, backLink: () => '', stopQuizClock() {},
        isOwner: () => owner, showHome() {}, refreshChart: async () => {},
      });
      const box = page.element();
      // only the owner's Home has it
      if (owner) await screens.fillWaiting(box);
      if (owner && works) {
        assert.match(box.innerHTML, /&lt;b&gt;down/, 'what a supervisor typed is text');
        assert.doesNotMatch(box.innerHTML, /<b>down/);
      } else if (owner) {
        assert.equal(box.hidden, true);
      }
      screens.showChanges();
      screens.showForm();
      await page.pressEverything(60);
      assert.ok(drawn.length >= 2);
      const base = owner ? '/ranked/owner/chart-changes' : '/supervisor/chart-changes';
      assert.ok(calls.includes(`POST ${base}`), 'the form sends to the right place');
      if (works) assert.ok(calls.includes(`POST ${base}/a1/${says.tc}`));
      assert.ok(calls.every((call) => call.startsWith(`POST ${base}`)));
    });
  }
}

test('the tool is in the toolbox of both, and requests are on the owner\'s Home only', () => {
  const screens = read('../src/supervisorScreens.js');
  assert.match(screens, /tool\('sv-go-changes', 't-change', ART\.change, t\('Temporary change'\)/);
  assert.match(screens, /\$\{owner \? '<section class="oh-sec" id="oh-changes" hidden><\/section><section class="oh-sec" id="oh-photos" hidden><\/section>' : ''\}/);
  assert.match(screens, /if \(owner\) \{\s*changes\.fillWaiting\(/);
  const tool = read('../src/chartChangeScreens.js');
  // the owner's writes go through the Quiz Code check, a supervisor's do not
  assert.match(tool, /const send = owner \? apiSendOwner : apiSend;/);
  assert.match(tool, /apiSendOwner\('POST', `\$\{OWNER_PATH\}\/\$\{one\.id\}\/\$\{action\}`\)/);
});
