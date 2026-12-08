// Glass redesign, stage 2: the login screen. The sorter stands above the
// name, small; the panel paints the warm backdrop and its cards are glass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const auth = readFileSync(new URL('../src/auth.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const panel = auth.slice(auth.indexOf('container.innerHTML = `'), auth.indexOf('`;', auth.indexOf('container.innerHTML = `')));
const rules = html.slice(html.indexOf('Stage 2: the login screen'), html.indexOf('No blur support (older Android WebView)'));
const line = (start) => rules.split('\n').find((row) => row.trimStart().startsWith(start));

test('the sorter stands above the name, as decoration with its box reserved', () => {
  const img = '<img class="auth-character" src="assets/sorter-character.webp" alt="" width="152" height="288" decoding="async">';
  assert.ok(panel.includes(img));
  assert.ok(panel.indexOf(img) < panel.indexOf('<div class="auth-brand">'));
  assert.ok(panel.indexOf(img) > panel.indexOf('id="auth-season"'), 'the season notice stays first');
});

test('the picture is light: one small WebP, not the 224 KB cut-out', () => {
  const file = new URL('../assets/sorter-character.webp', import.meta.url);
  assert.ok(statSync(file).size < 80 * 1024);
  assert.equal(readFileSync(file).subarray(8, 12).toString('latin1'), 'WEBP');
});

test('it is small, and it gives way to the form', () => {
  const row = line('.auth-character {');
  assert.ok(row.includes('height: 88px;'));
  assert.ok(row.includes('width: auto;'));
  assert.ok(rules.includes('@media (max-height: 720px) { .auth-character { display: none; } }'));
  assert.ok(rules.includes('.auth-screen:has(#auth-form:not([hidden])) .auth-character { display: none; }'));
});

test('the panel paints the backdrop in both themes, and the cards on it are glass', () => {
  assert.ok(line('#auth-panel, html[data-theme="day"] #auth-panel {').includes('background: var(--mat-backdrop);'));
  const card = line('#auth-panel .auth-card, #auth-panel .auth-howto {');
  assert.ok(card.includes('background: var(--mat-glass);'));
  assert.ok(card.includes('backdrop-filter: var(--mat-blur);'));
  assert.ok(card.includes('-webkit-backdrop-filter: var(--mat-blur);'));
});

test('without blur the login cards go back to their nearly solid surface', () => {
  const fallback = html.slice(html.indexOf('@supports not ((backdrop-filter: blur(1px))'));
  assert.ok(fallback.slice(0, 600).includes('#auth-panel .auth-card, #auth-panel .auth-howto { background: var(--glass-surface-sub); }'));
});

test('the login screen stays in English', () => {
  assert.ok(panel.includes('>Log in with Quiz Code<'));
  assert.ok(panel.includes('>Create account<'));
});
