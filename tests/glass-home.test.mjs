// Glass redesign, stage 3: Home, for the player, the supervisor and the
// owner. Every card on it is the same sheet of glass; nothing moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const supervisor = readFileSync(new URL('../src/supervisorScreens.js', import.meta.url), 'utf8');
const start = html.indexOf('Stage 3: Home, for the player');
// From the end of the comment that names the stage, so only rules are read.
const rules = html.slice(html.indexOf('*/', start) + 2, html.lastIndexOf('/*', html.indexOf('No blur support (older Android WebView)')));
const fallback = html.slice(html.indexOf('No blur support (older Android WebView)'), html.indexOf('Loader, the second mini-game'));
const CARDS = ['.home-hello', '.fb-card', '.home-spot', '.cp-card', '.home-prize', '.lab-choice', '.home-short', '.oh-note', '.oh-briefs', '.oh-tool'];

test('the three Homes share the screen class the glass is scoped to', () => {
  assert.ok(app.includes('<section class="lab-screen home-screen">'));
  assert.ok(supervisor.includes('<section class="lab-screen home-screen sv-home">'));
});

test('every Home card is one sheet of glass, from the stage 1 materials', () => {
  assert.ok(start > 0);
  const sheet = rules.slice(0, rules.indexOf('}'));
  for (const card of CARDS) assert.ok(sheet.includes(`.home-screen ${card}`), card);
  assert.ok(sheet.includes('background: var(--mat-glass);'));
  assert.ok(sheet.includes('border: 1px solid var(--mat-edge);'));
  assert.ok(sheet.includes('-webkit-backdrop-filter: var(--mat-blur); backdrop-filter: var(--mat-blur);'));
});

test('the glass stays on Home: no rule here reaches another screen', () => {
  const selectors = rules.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map((rule) => rule.split('{')[0]).join(',').split(',').map((s) => s.trim()).filter(Boolean);
  assert.ok(selectors.length >= CARDS.length);
  for (const selector of selectors) assert.ok(selector.startsWith('.home-screen '), selector);
});

test('the cards that ask for something keep their gold, and no colour is written by hand', () => {
  assert.ok(rules.includes('.home-screen .home-spot, .home-screen .oh-note, .home-screen .fb-card {'));
  assert.ok(rules.includes('color-mix(in srgb, var(--gold) 16%, transparent)'));
  const code = rules.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/#[0-9a-f]{3,8}\b|rgba?\(/i.test(code), false, 'colours come from tokens, so Day follows by itself');
});

test('without blur the cards go back to a nearly solid surface', () => {
  for (const card of CARDS) assert.ok(fallback.includes(`.home-screen ${card}`), card);
  assert.ok(fallback.includes('background: var(--glass-surface-sub);'));
});
