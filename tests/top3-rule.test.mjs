// The top 3 lose 150 points after 3 days without a quiz (#640).

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const { modules: [top3, rules], cleanup } = await loadAppModules(['src/top3.js', 'src/rules.js']);
after(cleanup);

const t = (key, values = {}) => key.replace(/\{(\w+)\}/g, (_, name) => values[name]);
const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const language = { number: (n) => n.toLocaleString('en-US'), locale: 'en-US' };
const deps = { t, esc, language };
const LOSS = { lost_at: '2027-01-18T05:00:00+00:00', points_before: 1240, points_after: 1090 };

test('nothing to say draws nothing', () => {
  assert.equal(top3.top3BubbleCopy(null, deps), null);
  assert.equal(top3.top3BubbleCopy({ warning: null, loss: null, losses: [] }, deps), null);
  assert.equal(top3.top3RuleMarkup(null, deps), '');
  assert.equal(top3.top3RuleMarkup(undefined, deps), '');
});

test('a loss says how much and from what to what, before any warning', () => {
  const copy = top3.top3BubbleCopy({ loss: LOSS, warning: { points: 150 } }, deps);
  assert.equal(copy.kind, 'loss');
  assert.equal(copy.title, 'You lost 150 points');
  assert.match(copy.text, /from 1,240 to 1,090/);
});

test('the warning names the points really at stake', () => {
  const copy = top3.top3BubbleCopy({ warning: { points: 40 } }, deps);
  assert.equal(copy.kind, 'warning');
  assert.equal(copy.title, 'Play today or lose 40 points');
});

test('the leaderboard tells the rule, and a loss by the day that ended', () => {
  const html = top3.top3RuleMarkup({ days: 3, loss: 150, losses: [
    { username: 'ana<b>', points: 150, lost_at: LOSS.lost_at, you: false },
  ] }, deps);
  assert.match(html, /For a Challenger in the top 3, 3 days without completing a quiz cost 150 points/);
  assert.match(html, /ana&lt;b> lost 150 points on January 17, 2027/);
  assert.doesNotMatch(top3.top3RuleMarkup({ days: 3, loss: 150, losses: [] }, deps), /<ul>/);
});

test('the private history gets only the losses of its own phase', () => {
  const rows = top3.top3HistoryRows({ losses: [
    { phase: 'official', ...LOSS }, { phase: 'pre_season', ...LOSS },
  ] }, 'pre_season');
  assert.deepEqual(rows.map((row) => row.adjustment), [-150]);
  assert.deepEqual(top3.top3HistoryRows(null, 'pre_season'), []);
});

test('only closing a loss is remembered by the server', () => {
  const app = read('src/app.js');
  const fill = app.slice(app.indexOf('async function fillTop3Notice('), app.indexOf('async function fillLaunchCallout('));
  assert.match(fill, /if \(copy\.kind === 'loss'\) apiSend\('POST', '\/ranked\/top3\/seen'\);/);
  assert.match(app, /if \(signedIn\(\)\) fillTop3Notice\(/);
});

test('the rules sheet has it from Season 2 on, with the server\'s numbers', () => {
  assert.match(rules.rulesSheetMarkup('ranked', t, esc, 9), /For a Challenger in the top 3, 3 days/);
  assert.doesNotMatch(rules.rulesSheetMarkup('ranked', t, esc, 15), /in the top 3, 3 days/);
  const server = read('backend/ranked/top3.py');
  assert.match(server, /^DAYS = 3$/m);
  assert.match(server, /^LOSS = 150$/m);
  for (const manual of ['en', 'es']) {
    assert.match(read(`docs/player-manual/manual.${manual}.md`), /\*\*Challenger\*\*.*\*\*150 (points|puntos)\*\*/);
  }
});

test('every sentence has its Spanish', () => {
  const i18n = read('src/i18n.js');
  for (const [, key] of read('src/top3.js').matchAll(/\bt\('([^']+)'/g)) {
    assert.ok(i18n.includes(`'${key}':`), key);
  }
});
