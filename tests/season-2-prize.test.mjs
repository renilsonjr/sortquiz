// What Season 2 is played for, and when it starts (#621).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRIZES, keepPrize, keptPrize, prizeOf } from '../src/prize.js';
import { seasonBubbleCopy } from '../src/seasonNotice.js';
import { createLanguage } from '../src/i18n.js?v=chart-destination-20261108-r2';

const server = readFileSync(new URL('../backend/ranked/launch.py', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');

test('every prize the server can name is drawn, and named in both languages', () => {
  const named = [...server.matchAll(/"(\w+)"/g)].map((m) => m[1]).filter((key) => key in PRIZES);
  assert.deepEqual([...new Set(named)].sort(), Object.keys(PRIZES).sort());
  const es = createLanguage(null);
  es.set('es');
  for (const prize of Object.values(PRIZES)) {
    assert.ok(readFileSync(new URL(`../${prize.image}`, import.meta.url), 'utf8').startsWith('<svg'));
    for (const words of [prize.name, prize.howTo, prize.wentTo]) assert.notEqual(es.text(words), words, words);
  }
  assert.equal(es.text('Mystery prize'), 'Premio sorpresa');
});

test('an unknown prize falls back to the hat, and the phone remembers the last one', () => {
  assert.equal(prizeOf('trophy'), PRIZES.hat);
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.equal(keptPrize(storage), null);
  keepPrize('mystery', storage);
  keepPrize('trophy', storage);
  assert.equal(keptPrize(storage), 'mystery');
  // a phone that was told about the sweatshirt shows nothing until the next read
  kept.set('sortQuiz.prize.v1', 'sweatshirt');
  assert.equal(keptPrize(storage), null);
});

test('no sentence promises a hat any more, except the hat\'s own words', () => {
  const hats = [...app.matchAll(/t\('([^']*\bhats?\b[^']*)'\)/gi)].map((m) => m[1]);
  assert.deepEqual(hats, []);
  assert.doesNotMatch(app, /Dec 1-25, 2026/);
});

test('Pre-Season 2 announces Season 2, its date and what is new', () => {
  const en = createLanguage(null);
  const t = (s, v) => en.text(s, v);
  const notice = { started: false, announced_start: '2027-01-14T05:00:00Z', number: 2, prize: 'mystery' };
  const copy = seasonBubbleCopy(notice, { t, locale: 'en-US', signedIn: true });
  assert.equal(copy.title, 'Season 2 starts January 14, 2027');
  assert.match(copy.text, /12:00 AM EST\. Pre-Season points go back to 0 that day\. New this season: 9 questions and a bonus/);
  const first = seasonBubbleCopy({ ...notice, number: 1 }, { t, locale: 'en-US', signedIn: true });
  assert.equal(first.title, 'The official season starts January 14, 2027');
  assert.doesNotMatch(first.text, /New this season/);
  en.set('es');
  assert.equal(seasonBubbleCopy(notice, { t, locale: 'es-US', signedIn: true }).title, 'La Temporada 2 empieza el 14 de enero de 2027');
});
