// A second press on Next must never answer the next question unseen (#632).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGuard, decide, noteShown, WINDOW_MS, NAV_WINDOW_MS, SHOWN_MS, BORN_MS } from '../src/pressGuard.js';

test('an answer pressed soon after Next is dropped, later it counts', () => {
  const g = createGuard();
  assert.equal(decide(g, 'next', 1000, 0), 'pass');
  assert.equal(decide(g, 'answer', 1000 + 300), 'drop');
  assert.equal(decide(g, 'answer', 1000 + 600), 'drop');
  assert.equal(decide(g, 'answer', 1000 + WINDOW_MS + 1), 'pass');
});

test('a question that arrives late (slow server) is guarded from when it appears', () => {
  const g = createGuard();
  decide(g, 'next', 1000, 0);
  noteShown(g, 1480);
  assert.equal(decide(g, 'answer', 1700), 'drop'); // 220 ms after it appeared
  assert.equal(decide(g, 'answer', 1480 + SHOWN_MS + 1), 'pass');
});

test('Next drops presses right after it is drawn, so a double press on a belt cannot skip the answer', () => {
  const g = createGuard();
  assert.equal(decide(g, 'next', 5100, 5000), 'drop');
  assert.equal(decide(g, 'next', 5000 + BORN_MS + 1, 5000), 'pass');
});

test('a double press on Finish cannot open the tab bar and skip the result', () => {
  const g = createGuard();
  decide(g, 'next', 1000, 0);
  assert.equal(decide(g, 'nav', 1000 + 700), 'drop');
  assert.equal(decide(g, 'nav', 1000 + NAV_WINDOW_MS + 1), 'pass');
});

test('nothing is guarded before any Next press, and other presses always pass', () => {
  const g = createGuard();
  assert.equal(decide(g, 'answer', 10), 'pass');
  assert.equal(decide(g, 'nav', 10), 'pass');
  decide(g, 'next', 1000, 0);
  assert.equal(decide(g, 'other', 1001), 'pass');
});

test('the app installs the guard, stamps Next and starts one attempt per press', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /function startRankedAttempt\([^)]*\) \{\n  installPressGuard\(document\);/);
  assert.match(app, /#rq-next'\)\.dataset\.born = String\(performance\.now\(\)\)/);
  assert.match(app, /performance\.now\(\) - rankedStartAt < 1500\) return;/);
});
