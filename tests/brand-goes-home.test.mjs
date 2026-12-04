// The brand at the top (the RJ mark and the name) goes Home from every
// screen, for a guest too. While a scored attempt is live it is plain text:
// the dock is not drawn there (#427) and the brand must not be a second way
// to lose the attempt.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = html.replace(/\/\*[\s\S]*?\*\//g, '');
const shell = app.slice(app.indexOf('function labPage('), app.indexOf('function stopTick('));

test('the brand is a button that opens Home', () => {
  assert.match(shell, /<button type="button" class="lab-brand" id="brand-home"/);
  assert.match(shell, /#brand-home'\)\?\.addEventListener\('click', \(\) => showStart\(\)\)/);
});

test('it is in the one page shell, so a guest gets it too', () => {
  // No signedIn() test stands between the shell and the button.
  const before = shell.slice(0, shell.indexOf('id="brand-home"'));
  assert.doesNotMatch(before, /signedIn\(\)/);
  assert.equal(app.match(/class="lab-brand"/g).length, 2);
});

test('it is plain text while a scored attempt is live', () => {
  assert.match(shell, /\$\{attemptLive\s*\? '<div class="lab-brand">/);
});

test('it is switched off while a Handler round runs', () => {
  const hold = app.slice(app.indexOf('function holdHandlerDock('), app.indexOf('let handlerDock'));
  assert.match(hold, /#brand-home/);
  assert.match(hold, /brand\.disabled = live/);
});

test('its name says where it goes, in the player\'s language', () => {
  assert.match(shell, /aria-label="Sort Quiz · \$\{esc\(t\('Home'\)\)\}"/);
});

test('it is a 44px target and keeps the text look', () => {
  const rule = css.match(/button\.lab-brand \{([^}]*)\}/)[1];
  assert.match(rule, /min-height: 44px/);
  assert.match(rule, /background: none/);
  assert.match(rule, /padding: 0/);
  assert.ok(html.indexOf('button.lab-brand {') < html.indexOf('Handler, the conveyor mini-game (#395)'));
});
