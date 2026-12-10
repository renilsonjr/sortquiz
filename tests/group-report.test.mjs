// The owner's group report (#610): what the screen draws from the totals
// the server sends, on a phone and on a printed page.
//
// The server's side -- what is counted, and that no name leaves it -- is in
// backend/tests/test_group_report.py. Here: the markup keeps the same
// promise, a week without a percentage is a gap and not a zero, and the
// print rules leave the report alone on white.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { barChart, groupReportMarkup, lineChart, weekLabel } from '../src/groupReport.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const css = html.replace(/\/\*[\s\S]*?\*\//g, '');
const owner = read('../src/ownerScreens.js');
const i18n = read('../src/i18n.js');

const deps = {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]),
  esc: (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  language: { locale: 'en-US', date: () => 'Dec 9, 2026', state: (name) => name },
};
const WEEKS = [
  { week_start: '2026-11-23', players: 0, quizzes: 0, accuracy: null },
  { week_start: '2026-11-30', players: 2, quizzes: 3, accuracy: null },
  { week_start: '2026-12-07', players: 5, quizzes: 9, accuracy: 74 },
];
const BODY = {
  generated_at: '2026-12-09T17:00:00+00:00', weeks_covered: 8, min_players: 3, min_row_answers: 10,
  accounts: 9, players: 5, quizzes: 12, accuracy: 71, weeks: WEEKS,
  missed_rows: [
    { state: 'NJ', code: '078 9', belts: ['GOLD'], seen: 20, missed: 9, miss_rate: 45 },
    { state: '*', code: 'ends 1S', belts: ['PURPLE'], seen: 12, missed: 3, miss_rate: 25 },
  ],
};

test('a week is named by its Monday, whatever the time zone of the browser', () => {
  assert.equal(weekLabel('2026-12-07', 'en-US'), 'Dec 7');
  assert.equal(weekLabel('2026-12-07', 'es-US'), '7 dic');
  assert.equal(weekLabel('nonsense', 'en-US'), '');
});

test('the report shows the four totals and all five parts', () => {
  const markup = groupReportMarkup(BODY, deps);
  for (const [name, value] of [['Accounts', 9], ['Played', 5], ['Quizzes', 12], ['Accuracy', '71%']]) {
    assert.match(markup, new RegExp(`<dt>${name}</dt><dd>${value}</dd>`));
  }
  for (const title of ['People who played, by week', 'Quizzes finished, by week', 'Correct answers, by week',
    'Week by week', 'Where the group misses']) {
    assert.match(markup, new RegExp(`<h2>${title}</h2>`));
  }
  assert.equal((markup.match(/<svg class="gr-chart"/g) ?? []).length, 3);
  assert.match(markup, /Quiz Cup, the last 8 weeks\. Group totals only: no names\./);
});

test('a week with no percentage is a dash in the table and a gap in the line', () => {
  const markup = groupReportMarkup(BODY, deps);
  assert.match(markup, /<th scope="row">Nov 30<\/th><td>2<\/td><td>3<\/td><td>—<\/td>/);
  assert.match(markup, /<th scope="row">Dec 7<\/th><td>5<\/td><td>9<\/td><td>74%<\/td>/);
  assert.match(markup, /fewer than 3 players shows no percentage/);
  const line = lineChart(WEEKS, { esc: deps.esc, locale: 'en-US', label: 'x' });
  assert.equal((line.match(/class="gr-dot"/g) ?? []).length, 1, 'one dot, for the one week with a percentage');
  assert.doesNotMatch(line, /class="gr-line"/, 'a lone point is joined to nothing');
});

test('the line joins neighbouring weeks only', () => {
  const weeks = [70, null, 60, 80].map((accuracy, index) => ({ week_start: `2026-11-0${index + 2}`, accuracy }));
  const line = lineChart(weeks, { esc: deps.esc, locale: 'en-US', label: 'x' });
  assert.equal((line.match(/class="gr-dot"/g) ?? []).length, 3);
  assert.equal((line.match(/class="gr-line"/g) ?? []).length, 1, '60 to 80 only: the gap is not bridged');
});

test('a bar chart gives every week its place and its number', () => {
  const chart = barChart(WEEKS, 'quizzes', { esc: deps.esc, locale: 'en-US', label: 'Quizzes' });
  assert.equal((chart.match(/<rect class="gr-bar/g) ?? []).length, 3);
  assert.equal((chart.match(/class="gr-bar is-empty"/g) ?? []).length, 1);
  assert.match(chart, /role="img" aria-label="Quizzes"/);
  for (const value of [0, 3, 9]) assert.match(chart, new RegExp(`class="gr-value"[^>]*>${value}</text>`));
  // nothing is drawn outside the frame
  for (const [, y, height] of chart.matchAll(/<rect class="gr-bar[^"]*" x="[^"]*" y="([^"]*)" width="[^"]*" height="([^"]*)"/g)) {
    assert.ok(Number(y) >= 0 && Number(y) + Number(height) <= 136);
  }
});

test('the missed rows are named as the chart names them, with the share and the count', () => {
  const markup = groupReportMarkup(BODY, deps);
  assert.match(markup, /<b>NJ 078 9<\/b><small>Gold<\/small>/);
  assert.match(markup, /<b>ends in 1S<\/b><small>Purple<\/small>/);
  assert.match(markup, /<i style="width:45%"><\/i>/);
  assert.match(markup, /<b>45%<\/b><small>9 of 20<\/small>/);
});

test('with no row to list it says when one would be', () => {
  const markup = groupReportMarkup({ ...BODY, missed_rows: [] }, deps);
  assert.doesNotMatch(markup, /gr-missed/);
  assert.match(markup, /A row is listed after 10 answers from at least 3 people\./);
});

test('with no games it says so and draws no chart', () => {
  const markup = groupReportMarkup({ ...BODY, players: 0, quizzes: 0, accuracy: null, missed_rows: [] }, deps);
  assert.match(markup, /No Quiz Cup games in the last 8 weeks\./);
  assert.doesNotMatch(markup, /<svg/);
  assert.match(markup, /<dt>Accuracy<\/dt><dd>—<\/dd>/);
});

test('the screen is in Owner tools and asks the owner-only route', () => {
  assert.match(owner, /<button id="owner-group-report" class="lab-choice" type="button">/);
  assert.match(owner, /api\('\/ranked\/owner\/group-report'\)/);
  assert.match(owner, /<button id="report-print" class="primary" type="button" hidden>/);
  assert.match(owner, /globalThis\.print\?\.\(\)/);
});

test('printing leaves the report alone, in ink on white', () => {
  const print = css.slice(css.indexOf('@media print {', css.indexOf('.gr-report {')));
  assert.match(print, /html:has\(\.gr-report\) body \* \{ visibility: hidden; \}/);
  assert.match(print, /html:has\(\.gr-report\) \.gr-report, html:has\(\.gr-report\) \.gr-report \* \{ visibility: visible; \}/);
  assert.match(print, /--ink: #1a1a1a;[^}]*--panel: #fff;/);
  assert.match(print, /html:has\(\.gr-report\) \.gr-print-head \{ display: flex;/);
  // on screen the printed heading is not shown, and the button is outside the report
  assert.match(css, /\.gr-print-head \{ display: none; \}/);
  assert.doesNotMatch(groupReportMarkup(BODY, deps), /report-print/);
});

test('every sentence of the report has its Spanish', () => {
  const source = read('../src/groupReport.js') + owner.slice(owner.indexOf('function showOwnerGroupReport'), owner.indexOf('// Feedback: the recommendation score'));
  const keys = [...source.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
  assert.ok(keys.length >= 18, 'could not read the sentences');
  for (const key of keys) assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
});
