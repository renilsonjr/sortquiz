// The picture above the greeting on a signed-in Home (src/homeArt.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const { modules: [{ homeArtMarkup, HOME_ART_SRC }], cleanup } = await loadAppModules(['src/homeArt.js']);
test.after(cleanup);

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('the picture is decoration: empty alt, and sized so the card does not jump', () => {
  const img = homeArtMarkup();
  assert.match(img, /^<img class="home-art" src="assets\/home-sorter\.jpg" alt="" width="1120" height="630" decoding="async">$/);
});

test('the file is in the repo, is a JPEG of that size, and stays light', () => {
  const file = new URL(`../${HOME_ART_SRC}`, import.meta.url);
  const bytes = readFileSync(file);
  assert.deepEqual([bytes[0], bytes[1]], [0xff, 0xd8]);
  assert.ok(statSync(file).size < 200 * 1024, 'the Home picture is over 200 KB');
});

test('the picture is cropped, never stretched, and capped on a wide window', () => {
  const rule = page.match(/\n {2}\.home-art \{[^}]+\}/)[0];
  assert.match(rule, /object-fit: cover/);
  assert.match(rule, /aspect-ratio: 2 \/ 1/);
  assert.match(rule, /max-height: 260px/);
});

test('only a signed-in Home shows it, inside the greeting', () => {
  // #634: the greeting is the top of the hero card, with the season's stamp on the picture
  assert.match(app, /\$\{signedIn\(\) \? `\s*<div class="sx-hero-top">\s*\$\{homeArtMarkup\(\)\}\s*<span class="sx-hero-stamp" data-season-stamp><\/span>\s*<div class="home-hello-text">/);
  assert.equal(app.match(/homeArtMarkup\(\)/g).length, 1);
  assert.match(page, /<link rel="modulepreload" href="src\/homeArt\.js">/);
});
