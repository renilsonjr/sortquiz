// The drawing above the greeting on a signed-in Home (src/homeArt.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const { modules: [{ homeArtMarkup }], cleanup } = await loadAppModules(['src/homeArt.js']);
test.after(cleanup);

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('the drawing is decoration: hidden from screen readers, never focusable', () => {
  const svg = homeArtMarkup();
  assert.match(svg, /^<svg class="home-art" viewBox="0 0 300 118" aria-hidden="true" focusable="false">/);
  assert.doesNotMatch(svg, /<text|<title|<a |<image|href=/);
});

test('every colour in the drawing is a token, so the theme can change it', () => {
  const svg = homeArtMarkup();
  assert.doesNotMatch(svg, /#[0-9a-f]{3,8}\b/i);
  const used = new Set(svg.match(/--ha-[a-z-]+/g));
  assert.ok(used.size >= 10);
  const night = page.match(/\n {2}\.home-art \{[^}]+\}/)[0];
  for (const token of used) assert.ok(night.includes(`${token}:`), `${token} has no night value`);
  const day = page.match(/html\[data-theme="day"\] \.home-art \{[^}]+\}/)[0];
  for (const token of day.match(/--ha-[a-z-]+/g)) assert.ok(used.has(token), `${token} is set for day but never drawn`);
});

test('only a signed-in Home draws it, inside the greeting', () => {
  assert.match(app, /<div class="home-hello">\s*\$\{homeArtMarkup\(\)\}\s*<div class="home-hello-text">/);
  assert.equal(app.match(/homeArtMarkup\(\)/g).length, 1);
  assert.match(page, /<link rel="modulepreload" href="src\/homeArt\.js">/);
});
