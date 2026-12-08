// Glass redesign, stage 4: Quiz Cup, from the way in to the result. The
// cards are glass, the belts keep their colour, and the shipping label
// stays a label on paper that is no longer pure white.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const start = html.indexOf('Stage 4: Quiz Cup');
const rules = html.slice(html.indexOf('*/', start) + 2, html.lastIndexOf('/*', html.indexOf('No blur support (older Android WebView)')))
  .replace(/\/\*[\s\S]*?\*\//g, '');
const fallback = html.slice(html.indexOf('No blur support (older Android WebView)'), html.indexOf('Loader, the second mini-game'));

test('the hooks the glass is hung on are still in the screens', () => {
  assert.ok(start > 0);
  assert.ok(app.includes('<div id="ranked-panel">'));
  assert.ok(app.includes('id="rq-play" data-ranked-music'));
  assert.ok(app.includes('<div class="home-spot rq-score">'));
  assert.ok(app.includes('<div class="rq-climb" id="rq-climb">'));
  assert.ok(app.includes('class="play-switch"'));
});

test('the label keeps its ink and its boxes; only the paper is toned down', () => {
  const label = html.split('\n').find((row) => row.trimStart().startsWith('.sl {'));
  assert.ok(label.includes('border: 2px solid #000;') && label.includes('color: #000;'), 'the label itself is untouched');
  assert.ok(rules.includes('.sl::after { content: ""; position: absolute; inset: 0;'));
  assert.ok(rules.includes('background: var(--label-paper); mix-blend-mode: multiply; pointer-events: none;'));
  assert.ok(rules.includes('.sl { position: relative; isolation: isolate; }'), 'the sheet tones the label, not the page behind it');
});

test('the paper is light enough for black ink, at night and by day', () => {
  const papers = [...rules.matchAll(/--label-paper: rgb\((\d+), (\d+), (\d+)\)/g)].map((m) => m.slice(1, 4).map(Number));
  assert.equal(papers.length, 2);
  const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const paper of papers) assert.ok((lum(paper) + 0.05) / 0.05 >= 15, `black on ${paper} is under 15:1`);
  assert.ok(lum(papers[0]) < lum(papers[1]), 'night paper is the softer one');
});

test('the Quiz Cup cards are the stage 1 glass', () => {
  const sheet = rules.slice(rules.indexOf('.play-switch,'), rules.indexOf('}', rules.indexOf('.play-switch,')));
  for (const card of ['#ranked-panel .home-spot', '#ranked-panel .rules-open', '#ranked-panel .home-prize', '#ranked-panel .rk-note',
    '#rq-play .rq-quit', '.lab-screen[data-ranked-music] .rq-cmp', '.rq-score', '.rq-climb', '.lab-screen:has(> .rq-score) .sum', '.rq-pair .ghost']) {
    assert.ok(sheet.includes(card), card);
  }
  assert.ok(sheet.includes('background: var(--mat-glass);'));
  assert.ok(sheet.includes('backdrop-filter: var(--mat-blur);'));
});

test('the belts keep their solid colour: the colour is the answer', () => {
  assert.equal(/\.belt\b/.test(rules), false);
  assert.equal(/\.belt-hero\b/.test(rules), false);
});

test('without blur the cards go back to a nearly solid surface', () => {
  for (const card of ['.play-switch', '#ranked-panel .rk-note', '.rq-climb', '.rq-score']) assert.ok(fallback.includes(card), card);
});
