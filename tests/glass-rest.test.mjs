// Glass redesign, stage 6: the rest of the signed-in app. Profile, Practice,
// Chart, the leaderboard and the supervisor and owner tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('Stage 6: the rest of the signed-in app');
const rules = html.slice(html.indexOf('*/', start) + 2, html.lastIndexOf('/*', html.indexOf('Stage 7: Versus')))
  .replace(/\/\*[\s\S]*?\*\//g, '');
const fallback = html.slice(html.indexOf('No blur support (older Android WebView)'), html.indexOf('Loader, the second mini-game'));
const rule = (opening) => rules.slice(rules.indexOf(opening), rules.indexOf('}', rules.indexOf(opening)));

test('the shared cards are the stage 1 glass', () => {
  assert.ok(start > 0);
  const sheet = rule('#app :is(.lab-choice,');
  for (const card of ['.lab-choice', '.cp-card', '.decks-card', '.cp-chart', '.pf-stat', '.pf-week', '.pf-miles', '.sv-card', '.sv-seg', '.ck-sheet', '.owner-form', '.profile-balance', '.sum']) {
    assert.ok(sheet.includes(card), card);
  }
  assert.ok(sheet.includes('background: var(--mat-glass);'));
  assert.ok(sheet.includes('backdrop-filter: var(--mat-blur);'));
});

test('the two games keep their skin, and a Practice row stays flat inside its list', () => {
  assert.ok(rule('#app :is(.lab-choice,').includes(':not(.hd *, .ld *, .decks-card *)'));
  for (const opening of ['#app :is(#chart-rows,', '#app :is(.home-spot,']) assert.ok(rule(opening).includes('.hd *, .ld *)'), opening);
});

test('long lists and small buttons get the glass colour without a blur of their own', () => {
  const light = rule('#app :is(#chart-rows,');
  for (const item of ['#chart-rows', '.board li', '.ghost']) assert.ok(light.includes(item), item);
  assert.ok(light.includes('background: var(--mat-glass);'));
  assert.equal(light.includes('backdrop-filter'), false);
});

test('a bad notice keeps its red; the gold wash is for the others', () => {
  assert.ok(rule('#app :is(.home-spot,').includes(':not(.board-notice-bad,'));
});

test('no colour is written by hand, so Day follows by itself', () => {
  assert.equal(/#[0-9a-f]{3,8}\b(?![-\w])|rgba?\(/i.test(rules.replace(/#app|#chart-rows/g, '')), false);
});

test('without blur the cards go back to a nearly solid surface', () => {
  assert.ok(fallback.includes('#app :is(.lab-choice, .cp-card, .decks-card,'));
  assert.ok(fallback.includes('#app :is(.home-spot, .board-notice):not(.board-notice-bad, .hd *, .ld *) { background: color-mix('));
});

// Stage 7: Versus.
test('the Versus cards join the glass, and the marked scores keep their gold', () => {
  const versus = html.slice(html.indexOf('Stage 7: Versus'), html.indexOf('No blur support (older Android WebView)'));
  assert.ok(versus.includes('#app :is(.vs-seat, .vs-final, .vs-join-how, .home-short):not(.hd *, .ld *) {\n    background: var(--mat-glass);'));
  assert.ok(versus.includes('#app :is(.vs-final-you, .vs-final-won) {'));
  assert.equal(/#[0-9a-f]{3,8}\b(?![-\w])|rgba?\(/i.test(versus.replace(/\/\*[\s\S]*?\*\//g, '').replace(/#app/g, '')), false);
  assert.ok(fallback.includes('#app :is(.vs-seat, .vs-final, .vs-join-how, .home-short):not(.hd *, .ld *) { background: var(--glass-surface-sub); }'));
});
