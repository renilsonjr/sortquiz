// The owner can move the day the running season ends (owner pick,
// 2026-12-08: Season 1 closes on December 25, not 31). The date lived only
// in the database, with no way to change it short of opening the database.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(join(root, file), 'utf8');
const owner = read('src/ownerScreens.js');
const i18n = read('src/i18n.js');
const app = read('src/app.js');
const screen = owner.slice(owner.indexOf('function showOwnerSeasonEnd('), owner.indexOf('// What the owner checks after a launch'));

test('the row is there only while an official season is still open', () => {
  assert.match(owner, /<button id="owner-season-end" class="lab-choice" type="button" hidden>/);
  assert.match(owner, /if \(season\?\.phase === 'official' && season\.status === 'open' && season\.closes_at\) \{\s*seasonEnd\.hidden = false;/);
});

test('the owner picks a day and the server owns the hour', () => {
  assert.match(screen, /<input id="season-end-day" type="date"/);
  assert.match(screen, /apiSendOwner\('POST', '\/ranked\/season\/end', \{ ends_on: day\.value \}\)/);
  // the day shown and the earliest day offered are Eastern days
  assert.match(owner, /timeZone: 'America\/New_York'/);
});

test('nothing is sent until the day is a different one', () => {
  assert.match(screen, /save\.disabled = !day\.value \|\| day\.value === easternDay\(season\.closes_at\);/);
  assert.match(screen, /id="season-end-save" class="primary" type="button" disabled/);
});

test('the new date is read back from the answer, and kept copies are dropped', () => {
  assert.match(screen, /clearReadCache\(\);\s*showOwnerSeasonEnd\(\{ \.\.\.season, closes_at: result\.data\.closes_at \}, true\);/);
});

test('the hat notice names the season that is running', () => {
  assert.match(app, /official season \(Dec 1-25, 2026\)/);
  assert.doesNotMatch(app, /Dec 1-31/);
});

test('every new string has its Spanish', () => {
  for (const key of ['Season end date', 'The day the official season ends.', 'Saved. The season now closes on the date below.',
    'What moves with it', 'Hat approvals close at the same moment.', 'Last day of the season', 'Save the new date',
    'Players were told the old date. Pin a notice so nobody is caught out.',
    'Play Quiz Cup in the official season (Dec 1-25, 2026) and finish in the top 3.']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
});
