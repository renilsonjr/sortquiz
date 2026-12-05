// Chart progress on the page: what the lists show first, what the screens
// say in Spanish, and where the bar and the screen are wired in. The numbers
// themselves are the server's (backend/tests/test_chart_progress.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLanguage } from '../src/i18n.js';
import { STATUSES, beltList, groupRows, needsWork, rowKey, rowShare } from '../src/chartProgress.js';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const screens = read('src/progressScreens.js');
const app = read('src/app.js');
const profile = read('src/profileScreens.js');
const page = read('index.html');

const row = (state, code, seen, correct, status, belts = ['GOLD']) => ({ state, code, seen, correct, status, belts });
const ROWS = [
  row('NY', '120–121', 9, 3, 'weak', ['GOLD', 'ORANGE']),
  row('TX', '750–779', 14, 6, 'weak'),
  row('TN', '370–385', 8, 4, 'learning'),
  row('OH', '430–459', 4, 3, 'learning'),
  row('FL', '320–349', 12, 12, 'strong', ['PINK']),
  row('PA', '150–167', 18, 17, 'strong', ['GREEN']),
  row('MA', '010–024', 2, 2, 'new'),
  row('VT', '050–059', 0, 0, 'new'),
];

// ------------------------------------------------------------------ logic

test('a share is a whole percentage, and a row with no answers is zero', () => {
  assert.equal(rowShare(ROWS[0]), 33);
  assert.equal(rowShare(ROWS[4]), 100);
  assert.equal(rowShare(ROWS[7]), 0);
  assert.equal(rowShare(null), 0);
});

test('"needs work" is the rated rows that are not strong, lowest share first', () => {
  assert.deepEqual(needsWork(ROWS).map((r) => r.state), ['NY', 'TX', 'TN']);
  assert.deepEqual(needsWork(ROWS, 10).map((r) => r.state), ['NY', 'TX', 'TN', 'OH']);
});

test('a row with too few answers is never listed as needing work', () => {
  const unlucky = [row('MA', '010–024', 2, 0, 'new')];
  assert.deepEqual(needsWork(unlucky), []);
  assert.deepEqual(groupRows(unlucky).new, unlucky, 'it is filed under not rated yet');
});

test('between equal shares the row with more answers leads', () => {
  const tied = [row('A', '1', 4, 2, 'learning'), row('B', '2', 10, 5, 'learning')];
  assert.deepEqual(needsWork(tied).map((r) => r.state), ['B', 'A']);
});

test('every row falls into exactly one of the four groups', () => {
  const groups = groupRows(ROWS);
  assert.deepEqual(STATUSES, ['strong', 'learning', 'weak', 'new']);
  assert.deepEqual(Object.keys(groups), STATUSES);
  assert.equal(STATUSES.reduce((sum, status) => sum + groups[status].length, 0), ROWS.length);
  assert.deepEqual(STATUSES.map((status) => groups[status].length), [2, 2, 2, 2]);
});

test('inside a group the rows come in the order that is useful there', () => {
  const groups = groupRows(ROWS);
  assert.deepEqual(groups.weak.map((r) => r.state), ['NY', 'TX'], 'weakest first');
  assert.deepEqual(groups.learning.map((r) => r.state), ['TN', 'OH'], 'weakest first');
  assert.deepEqual(groups.strong.map((r) => r.state), ['PA', 'FL'], 'most answered first');
  assert.deepEqual(groups.new.map((r) => r.state), ['MA', 'VT'], 'chart order');
});

test('a row with a status the page does not know is treated as not rated', () => {
  assert.equal(groupRows([row('ZZ', '1', 5, 5, 'legendary')]).new.length, 1);
  assert.deepEqual(groupRows(null), { strong: [], learning: [], weak: [], new: [] });
});

test('grouping leaves the rows it was given in their own order', () => {
  const before = ROWS.map((r) => r.state).join();
  needsWork(ROWS); groupRows(ROWS);
  assert.equal(ROWS.map((r) => r.state).join(), before);
});

test('belts read as words, and a row has a key of its own', () => {
  assert.equal(beltList(ROWS[0]), 'Gold / Orange');
  assert.equal(beltList({}), '');
  assert.equal(rowKey(ROWS[0]), 'NY|120–121');
});

// ---------------------------------------------------------------- Spanish

function shownSentences() {
  const keys = new Set();
  for (const m of screens.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(m[1].replace(/\\'/g, "'"));
  // the status words are looked up through a table
  const table = screens.slice(screens.indexOf('const STATUS_WORD = {'), screens.indexOf('function statusWord'));
  for (const m of table.matchAll(/: '([^']+)'/g)) keys.add(m[1]);
  return [...keys];
}

test('every sentence the progress screens show has a Spanish entry', () => {
  const es = createLanguage(null);
  es.set('es');
  const keys = shownSentences();
  assert.ok(keys.length >= 15, `expected the screens' sentences, found ${keys.length}`);
  for (const status of ['Strong', 'Getting there', 'Needs work', 'Not rated yet']) assert.ok(keys.includes(status));
  assert.deepEqual(keys.filter((key) => es.text(key) === key), []);
});

test('placeholders survive translation', () => {
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Needs work: {row}', { row: 'NY 120–121' }), 'Por mejorar: NY 120–121');
  assert.equal(es.text('{n} of {total} chart rows', { n: 81, total: 132 }), '81 de 132 filas de la tabla');
});

test('the app speaks English and Spanish, and these screens add no third language', () => {
  for (const word of ['Progresso', 'Faixa', 'Você', 'Dominado', 'Precisa']) {
    assert.ok(!screens.includes(word), `"${word}" is Portuguese; the app is EN + ES`);
  }
});

// ----------------------------------------------------------------- wiring

test('Home shows the bar under the Quiz Cup card, for a signed-in player only', () => {
  const home = app.slice(app.indexOf('function showStart()'), app.indexOf('async function fillLaunchCallout'));
  const hero = home.slice(home.indexOf('home-split-hero'), home.indexOf('home-split-board'));
  // 2026-12-05: the chart is one of two tiles under the card, beside the
  // standings. Still for a signed-in player only, still hidden until read.
  assert.match(hero, /\$\{signedIn\(\) \? `<div class="home-tiles">\s*<div id="home-chart" hidden><\/div>/);
  assert.ok(hero.indexOf('id="home-ranked"') < hero.indexOf('id="home-chart"'), 'the bar sits under the Quiz Cup card');
  assert.match(home, /fillHomeCard\(view\.querySelector\('#home-chart'\), \(\) => showChartProgress\(showStart, 'home'\)\)/);
});

test('the bar stays hidden until the server has answered', () => {
  const fill = screens.slice(screens.indexOf('async function fillHomeCard'), screens.indexOf('function rowMarkup'));
  assert.match(fill, /if \(!progress \|\| !box\.isConnected\) return;/);
  assert.ok(fill.indexOf('box.hidden = false') > fill.indexOf('box.innerHTML'));
});

test('Profile opens the detailed screen, and Back returns to where it was opened', () => {
  assert.match(profile, /id="pf-chart"/);
  assert.match(profile, /#pf-chart'\)\.addEventListener\('click', showChartProgress\)/);
  assert.match(app, /showChartProgress: \(\) => showChartProgress\(\(\) => showProfile\('overview'\), 'profile'\)/);
  assert.match(screens, /#cp-back'\)\.addEventListener\('click', back\)/);
});

test('opening the screen ends a running quiz clock, like any other screen', () => {
  const open = app.slice(app.indexOf('function showChartProgress(back, tab)'), app.indexOf('let profileScreens = null;'));
  assert.match(open, /stopTick\(\);\s+clock = null;/);
});

test('the chart is one bar cut into the four groups, each as wide as its share of rows', () => {
  const fill = screens.slice(screens.indexOf('async function fillProgress'));
  assert.match(fill, /<i class="is-\$\{status\}" style="flex:\$\{groups\[status\]\.length\}"><\/i>/);
  assert.match(fill, /STATUSES\.filter\(\(status\) => groups\[status\]\.length\)/, 'an empty group draws no part');
  assert.ok(fill.includes("t('Your {n} chart rows'"));
});

test('each group is a button that shows its rows, one list at a time', () => {
  const fill = screens.slice(screens.indexOf('async function fillProgress'));
  assert.match(fill, /<button class="cp-group" type="button" data-group="\$\{status\}" aria-pressed="false"/);
  assert.match(fill, /groups\[status\]\.length \? '' : ' disabled'/, 'an empty group cannot be pressed');
  assert.match(fill, /<section class="home-stripe" id="cp-list" hidden><\/section>/);
  assert.match(fill, /show\(button\.getAttribute\('aria-pressed'\) === 'true' \? null : button\.dataset\.group\)/, 'pressing it again puts the list away');
});

test('a long group lists its first rows and offers the rest', () => {
  const fill = screens.slice(screens.indexOf('async function fillProgress'));
  assert.match(screens, /const LIST_PREVIEW = 5;/);
  assert.match(fill, /const short = !all && rows\.length > LIST_PREVIEW \+ 1;/, 'never "show all" for a single hidden row');
  assert.match(fill, /#cp-list-all'\)\?\.addEventListener\('click', \(\) => show\(status, true\)\)/);
});

test('the screen opens on the rows that need work, when there are any', () => {
  const fill = screens.slice(screens.indexOf('async function fillProgress'));
  assert.match(fill, /if \(groups\.weak\.length\) show\('weak'\);/);
});

test('the ten-digit strip is gone from the screen', () => {
  // Owner, 2026-11-29: "first digit of the ZIP" had to be explained to him.
  assert.doesNotMatch(screens, /digits|cp-cell|cp-strip|first digit/);
  assert.doesNotMatch(page, /\.cp-cell|\.cp-strip/);
});

test('status is never said by colour alone', () => {
  assert.match(screens, /<div class="cp-split" role="img" aria-label="\$\{esc\(summary\)\}">/);
  assert.match(screens, /<small>\$\{esc\(statusWord\(status\)\)\}<\/small>/, 'each group carries its word');
  assert.match(screens, /<span class="sr-only"> · \$\{esc\(statusWord\(row\.status\)\)\}<\/span>/);
});

test('a player with no Quiz Cup answers is told why the chart is empty', () => {
  assert.ok(screens.includes("t('No Quiz Cup answers yet')"));
  assert.ok(screens.includes('Practice does not count here.'));
});

test('the styles sit before the Handler block, which is dark in both themes', () => {
  assert.ok(page.indexOf('.cp-card {') > 0);
  assert.ok(page.indexOf('.cp-card {') < page.indexOf('Handler, the conveyor mini-game'));
});

test('the percentage is not written in the day theme\'s plain gold', () => {
  // --gold is 2.7:1 on the day theme's cream; gold words take --gold-ring.
  assert.match(page, /\.cp-pct \{[^}]*color: var\(--gold-ring\)/);
});
