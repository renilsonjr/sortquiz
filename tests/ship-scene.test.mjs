// The animated label and the illustrated results (#625).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answerScene, countUp, shipStage, shipTo, truckMarkup, wireTruck } from '../src/shipScene.js';
import { beltName, beltPaint } from '../src/colorVision.js';
import { escapeHtml as esc } from '../src/common.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const tools = { esc, beltPaint, beltName };

test('a label rides in a box; a package that is whole already does not', () => {
  assert.match(shipStage('<b>x</b>'), /class="ship-parcel"><b>x<\/b>/);
  assert.match(shipStage('<b>x</b>', { bare: true }), /class="ship-parcel bare"/);
});

test('a wrong answer shows both belts, the right one last; a right one only its own', () => {
  const wrong = answerScene({ belt: 'BLUE', chosen: 'RED', right: false, stamp: '-5 points' }, tools);
  assert.deepEqual([...wrong.matchAll(/ship-lane (\w+)" data-belt="(\w+)"/g)].map((m) => [m[1], m[2]]), [['wrong', 'RED'], ['main', 'BLUE']]);
  assert.match(wrong, /ship-thing hop/);
  assert.doesNotMatch(wrong, /ship-strip/);
  const right = answerScene({ belt: 'BLUE', chosen: 'BLUE', right: true, stamp: '+30 points' }, tools);
  assert.equal(right.match(/ship-lane/g).length, 1);
  assert.match(right, /ship-strip/);
  // out of time: nothing was chosen, so there is no other belt to show
  const late = answerScene({ belt: 'BLUE', chosen: null, right: false }, tools);
  assert.equal(late.match(/ship-lane/g).length, 1);
  assert.doesNotMatch(late, /ship-stamp/);
});

test('the picture is not read aloud, the points are', () => {
  const scene = answerScene({ belt: 'BLUE', chosen: 'BLUE', right: true, stamp: '+30 points' }, tools);
  assert.match(scene, /<div aria-hidden="true">[\s\S]*ship-thing[\s\S]*<\/div><\/div>\s*<span class="ship-stamp">\+30 points/);
});

test('the truck has a space for every question, and a miss leaves it empty', () => {
  const load = Array.from({ length: 9 }, (_, i) => ({ ok: i !== 4, label: `Question ${i + 1}`, color: '#123456' }));
  const truck = truckMarkup(load, { esc, tap: true });
  assert.equal(truck.match(/<button/g).length, 9);
  assert.equal(truck.match(/ship-cell miss/g).length, 1);
  assert.match(truck, /aria-label="Question 5"/);
  // Practice lists its misses below, so its truck is only a picture
  const still = truckMarkup(Array.from({ length: 30 }, () => ({ ok: true, color: '#000' })), { esc });
  assert.match(still, /^<div class="ship-truck small" aria-hidden="true">/);
  assert.doesNotMatch(still, /<button/);
});

test('a box says what it was when tapped', () => {
  const cells = [0, 1].map((i) => ({
    dataset: { cell: String(i) }, pressed: 'false', tap: null,
    addEventListener(_, handler) { this.tap = handler; }, setAttribute(_, value) { this.pressed = value; },
  }));
  const line = { textContent: '' };
  wireTruck({ querySelectorAll: () => cells }, ['one', 'two'], line);
  cells[1].tap();
  assert.equal(line.textContent, 'two');
  assert.deepEqual(cells.map((cell) => cell.pressed), ['false', 'true']);
});

test('nothing breaks where there is nothing to move', () => {
  shipTo({ querySelector: () => null }, null);
  countUp(null, 5, String);
});

test('reduced motion stops every animation here', () => {
  const css = html.slice(html.indexOf('The pictures of a quiz (#625)'), html.indexOf('The label on a served question (Ranked'));
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  const animated = [...css.slice(0, css.indexOf('@media (prefers-reduced-motion')).matchAll(/^\s*(\.ship[\w.:-]*)[^{\n]*\{[^}]*animation: ship-/gm)].map((m) => m[1]);
  assert.ok(animated.length >= 8, animated.join());
  for (const selector of animated) assert.ok(reduced.includes(selector), selector);
});

test('a duel and a tie-break keep the label as it was', () => {
  // Only the Quiz Cup puts the parcel on the conveyor, through its own frame
  // (#633); questionLabel, which the tie-break uses, draws it flat.
  const flat = app.slice(app.indexOf('function questionLabel('), app.indexOf('function beltButton('));
  assert.doesNotMatch(flat, /shipStage|stage\(/);
  assert.match(app, /questionLabel\(q, `tiebreak:\$\{attempt\.attemptId\}:\$\{q\.seq\}`\)/);
  assert.match(app, /stagedQuestion\(q, `ranked:\$\{attempt\.attemptId\}:\$\{q\.seq\}`/);
});
