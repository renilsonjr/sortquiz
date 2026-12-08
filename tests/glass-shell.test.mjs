// Glass redesign, stage 1: the material tokens, the backdrop behind them, and
// the two pieces of frame every screen shares. Cards move to the tokens in
// later stages; this file only holds what stage 1 promised.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const start = html.indexOf('Glass redesign, stage 1');
const block = html.slice(start, html.indexOf('Loader, the second mini-game'));
const rules = block.slice(block.indexOf('*/') + 2);

test('the glass block exists, before the mini-games and the desktop layout', () => {
  assert.ok(start > 0);
  assert.ok(start < html.indexOf('Loader, the second mini-game'));
  assert.ok(start < html.indexOf('Desktop (#273'));
});

test('every material token has a night value and a day value', () => {
  const night = rules.slice(rules.indexOf(':root {'), rules.indexOf('html[data-theme="day"] {'));
  const day = rules.slice(rules.indexOf('html[data-theme="day"] {'), rules.indexOf('#app.lab-page'));
  for (const token of ['--mat-glass:', '--mat-edge:', '--mat-shine:', '--mat-shadow:', '--mat-well:', '--mat-frame:', '--mat-backdrop:']) {
    assert.ok(night.includes(token), `${token} is missing at night`);
    assert.ok(day.includes(token), `${token} is missing in the day theme`);
  }
  assert.ok(night.includes('--mat-blur: blur(18px) saturate(150%);'));
});

test('the backdrop is still paint on the app column: not fixed, nothing that moves', () => {
  assert.ok(rules.includes('#app.lab-page, html[data-theme="day"] #app.lab-page { background: var(--mat-backdrop);'));
  assert.ok(!rules.includes('fixed;'), 'a fixed background repaints on every scroll frame');
  assert.ok(!rules.includes('animation'));
  assert.ok(!rules.includes('@keyframes'));
});

test('the header and the dock are glass, drawn from the tokens', () => {
  const line = (selector) => rules.split('\n').find((row) => row.trimStart().startsWith(selector));
  for (const selector of ['.lab-top {', '.lab-nav {']) {
    const row = line(selector);
    assert.ok(row, `${selector} has no stage-1 rule`);
    assert.ok(row.includes('var(--mat-frame)'));
    assert.ok(row.includes('backdrop-filter: var(--mat-blur)'));
    assert.ok(row.includes('-webkit-backdrop-filter: var(--mat-blur)'));
    assert.ok(row.includes('var(--mat-edge)'));
  }
});

test('the settings panel stays solid: a blur nested in the blurred header shows the page sharp', () => {
  const row = rules.split('\n').find((line) => line.trimStart().startsWith('.lab-quick {'));
  assert.ok(row);
  assert.ok(!row.includes('backdrop-filter'));
  assert.ok(!row.includes('background'));
});

test('a browser without blur gets the nearly solid frame back', () => {
  const at = rules.indexOf('@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))');
  assert.ok(at > 0);
  const fallback = rules.slice(at);
  assert.ok(fallback.includes('.lab-top { background: var(--dock-bg); }'));
  assert.ok(fallback.includes('.lab-nav { background: var(--dock-bg) !important; }'));
});

test('the Play tab is a joystick', () => {
  const row = app.split('\n').find((line) => line.trimStart().startsWith('play: '));
  assert.ok(row);
  assert.ok(row.includes('<circle cx="12" cy="6" r="3"/>'), 'the ball of the stick');
  assert.ok(row.includes('<path d="M12 9v6"/>'), 'the stick');
  assert.ok(!row.includes('<rect'), 'the gamepad body is gone');
});
