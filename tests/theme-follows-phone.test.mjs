// The theme follows the phone until the player picks one (owner, 2026-12-06:
// a designer could not find the button, and Night reflects in the sun).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const block = app.slice(app.indexOf('const THEME_PICK_KEY'), app.indexOf('// The color vision setting'));

// The three small functions, run for real against a fake phone and storage.
function themeFor({ stored = {}, light = false, noMedia = false }) {
  const source = block.slice(0, block.indexOf('// The top edge of each theme'));
  const localStorage = { getItem: (key) => stored[key] ?? null };
  const globalThis_ = noMedia ? {} : { matchMedia: () => ({ matches: light }) };
  return new Function('localStorage', 'globalThis', `${source}; return currentTheme();`)(localStorage, globalThis_);
}

test('with no pick, the phone decides', () => {
  assert.equal(themeFor({ light: true }), 'day');
  assert.equal(themeFor({ light: false }), 'night');
  assert.equal(themeFor({ noMedia: true }), 'night');
});

test('a pick made with the button wins over the phone', () => {
  assert.equal(themeFor({ stored: { 'sortlab-theme-choice': 'night' }, light: true }), 'night');
  assert.equal(themeFor({ stored: { 'sortlab-theme-choice': 'day' }, light: false }), 'day');
});

test('the old key counts as a pick only when it says day', () => {
  // 'night' was written on every load, chosen or not
  assert.equal(themeFor({ stored: { 'sortlab-theme': 'night' }, light: true }), 'day');
  assert.equal(themeFor({ stored: { 'sortlab-theme': 'day' }, light: false }), 'day');
});

test('only the button saves a pick; opening the app does not', () => {
  const apply = block.slice(block.indexOf('function applyTheme('), block.indexOf('function pickTheme('));
  assert.doesNotMatch(apply, /setItem/);
  assert.match(block, /function pickTheme\(theme\) \{\s+applyTheme\(theme\);\s+try \{ localStorage\.setItem\(THEME_PICK_KEY,/);
  assert.match(block, /const next = currentTheme\(\) === 'day' \? 'night' : 'day';\s+pickTheme\(next\);/);
});

test('a phone that changes while the app is open carries it, unless picked', () => {
  assert.match(block, /addEventListener\?\.\('change', \(\) => \{\s+if \(pickedTheme\(\) !== null\) return;\s+applyTheme\(phoneTheme\(\)\);/);
});
