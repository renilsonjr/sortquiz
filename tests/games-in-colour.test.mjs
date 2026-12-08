// Glass redesign, stage 5: Handler and Loader in colour (owner, 2026-12-08).
// A sunset ground, three coloured score blocks, a purple belt with gold
// rails. Everything still goes through the two games' own tokens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SKIN, SKIN_DAY } from '../src/conveyor/view.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = (selector) => html.match(new RegExp(`\\n  ${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))[1];
const token = (css, name) => css.match(new RegExp(`${name}: ([^;]+);`))?.[1];
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const stops = (sky) => sky.match(/#[0-9a-f]{6}/g);

for (const [game, night, day] of [['hd', block('.hd'), block('html[data-theme="day"] .hd')], ['ld', block('.ld'), block('html[data-theme="day"] .ld')]]) {
  test(`${game}: the ground is a sky, painted over a solid colour that stays as the fallback`, () => {
    assert.ok(night.includes(`background-image: var(--${game}-sky);`));
    assert.equal(stops(token(night, `--${game}-sky`)).length, 4);
    assert.equal(stops(token(day, `--${game}-sky`)).length, 4);
  });

  test(`${game}: every kind of ink reads on every part of the sky, at night and by day`, () => {
    for (const [name, css] of [['night', night], ['day', day]]) {
      for (const ink of ['ink', 'ink-soft', 'ink-faint']) {
        for (const stop of stops(token(css, `--${game}-sky`))) {
          const got = ratio(token(css, `--${game}-${ink}`), stop);
          assert.ok(got >= 4.5, `${name} --${game}-${ink} on ${stop} is ${got.toFixed(2)}:1`);
        }
      }
    }
  });

  test(`${game}: three score blocks, each with a dark ink that reads on its own colour`, () => {
    for (const letter of ['a', 'b', 'c']) {
      const ink = token(night, `--${game}-stat-${letter}-ink`);
      for (const stop of stops(token(night, `--${game}-stat-${letter}`))) assert.ok(ratio(ink, stop) >= 4.5, `${letter} on ${stop}`);
    }
    assert.ok(html.includes(`.${game}-strip > div:nth-child(2) { background: var(--${game}-stat-b); color: var(--${game}-stat-b-ink); }`));
    assert.ok(html.includes(`.${game}-strip > div:nth-child(3) { background: var(--${game}-stat-c); color: var(--${game}-stat-c-ink); }`));
  });

  test(`${game}: the stage gets its ring as a shadow, so the playing area keeps its measured size`, () => {
    assert.ok(html.includes(`box-shadow: 0 0 0 3px var(--${game}-stage-ring);`));
  });
}

test('a belt button is ringed in white, so PURPLE shows on the purple room', () => {
  assert.ok(html.includes('box-shadow: 0 0 0 2px var(--hd-dest-ring), 0 14px 28px #0004;'));
  assert.equal(token(block('.hd'), '--hd-dest-ring'), 'rgba(255, 255, 255, 0.85)');
});

test('the canvas has the same purple belt and gold rails, at night and by day', () => {
  assert.equal(SKIN.frameOuter, '#ffb23e');
  assert.equal(SKIN_DAY.frameOuter, '#f5a623');
  assert.ok(lum(SKIN.belt) < 0.05 && lum(SKIN_DAY.belt) > 0.35, 'a dark belt at night, a light one by day');
  // The package is the same cardboard on both, and stands out from both belts.
  assert.ok(ratio(SKIN.boxFace, SKIN.belt) >= 3);
  assert.ok(ratio(SKIN_DAY.boxLine, SKIN_DAY.belt) >= 3);
});

test('the truck is blue steel through tokens, not grey written by hand', () => {
  assert.ok(html.includes('border: 6px solid var(--ld-metal); border-top-width: 8px; border-bottom: 10px solid var(--ld-metal-dark);'));
  assert.ok(html.includes('background: linear-gradient(90deg, var(--ld-metal-lite), var(--ld-metal-mid));'));
  for (const grey of ['#6f7377', '#4b4e52', '#8b9095', '#5d6165']) assert.equal(html.includes(grey), false, grey);
});
