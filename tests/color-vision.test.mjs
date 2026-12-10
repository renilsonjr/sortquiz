// #532: the color vision setting. The palettes are checked here the way
// they were chosen: in a simulation of each kind of color vision.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BELTS, BELT_STYLE } from '../src/belts.js';
import {
  BELT_PALETTES, BELT_PATTERN, COLOR_VISION_MODES, VERDICT_COLORS, beltCss, beltLook,
  beltName, beltPaint, currentColorVision, normalizeColorVision, setColorVision,
} from '../src/colorVision.js';
import { SPARK_RGB, VERDICT, VERDICT_COLOR_VISION, verdictSpec } from '../src/conveyor/view.js';
import { createLanguage } from '../src/i18n.js?v=chart-destination-20261108-r2';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

// Machado, Oliveira and Fernandes (2009), severity 1.0, on linear RGB.
const MATRIX = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};
const channels = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const clamp = (c) => Math.min(1, Math.max(0, c));
function seen(hex, view) {
  const rgb = channels(hex).map(linear);
  if (view === 'mono') { const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]; return [y, y, y]; }
  return MATRIX[view].map((row) => clamp(row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]));
}
function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
const apart = (a, b) => { const x = oklab(a); const y = oklab(b); return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
const luminance = (hex) => { const [r, g, b] = channels(hex).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05); };
const VIEWS = { redgreen: ['protan', 'deutan'], blueyellow: ['tritan'], nocolor: ['mono'] };

test('there are four settings, and Standard is the app as it has always been', () => {
  assert.deepEqual(COLOR_VISION_MODES, ['standard', 'redgreen', 'blueyellow', 'nocolor']);
  for (const belt of BELTS) {
    assert.deepEqual(beltLook(belt, 'standard'), { ...BELT_STYLE[belt], pattern: 'solid' });
    assert.equal(beltCss(belt, 'standard'), `background-color:${BELT_STYLE[belt].bg};color:${BELT_STYLE[belt].fg}`);
  }
});

test('every belt has a shade in every setting, and one pattern in all of them', () => {
  assert.deepEqual(Object.keys(BELT_PATTERN).sort(), [...BELTS].sort());
  for (const mode of Object.keys(VIEWS)) {
    assert.deepEqual(Object.keys(BELT_PALETTES[mode]).sort(), [...BELTS].sort(), mode);
    for (const belt of BELTS) assert.equal(beltLook(belt, mode).pattern, BELT_PATTERN[belt]);
  }
  // CHECK is the checkerboard, and nothing else is.
  assert.equal(BELT_PATTERN.CHECK, 'check');
  assert.equal(Object.values(BELT_PATTERN).filter((pattern) => pattern === 'check').length, 1);
});

test('two belts with the same pattern stay far apart in shade, as each player sees them', () => {
  // Color alone cannot separate 11 belts for a colorblind player, so two
  // belts either differ in pattern or are plainly lighter and darker.
  for (const [mode, views] of Object.entries(VIEWS)) {
    for (const view of views) {
      for (let i = 0; i < BELTS.length; i += 1) {
        for (let j = i + 1; j < BELTS.length; j += 1) {
          const [a, b] = [BELTS[i], BELTS[j]];
          if (BELT_PATTERN[a] !== BELT_PATTERN[b]) continue;
          const gap = apart(seen(BELT_PALETTES[mode][a].bg, view), seen(BELT_PALETTES[mode][b].bg, view));
          assert.ok(gap >= 20, `${mode}/${view}: ${a} and ${b} are ${gap.toFixed(1)} apart`);
        }
      }
    }
  }
});

test('the No color setting has no color in it', () => {
  for (const belt of BELTS) {
    const [r, g, b] = channels(BELT_PALETTES.nocolor[belt].bg);
    assert.ok(r === g && g === b, belt);
  }
});

test('the belt name reads on its belt in every setting', () => {
  for (const mode of Object.keys(VIEWS)) {
    for (const belt of BELTS) {
      const { bg, fg } = BELT_PALETTES[mode][belt];
      assert.ok(contrast(bg, fg) >= 4.5, `${mode} ${belt}: ${contrast(bg, fg).toFixed(2)}`);
    }
  }
});

test('a patterned belt is drawn with its pattern, in the ink of its own name', () => {
  assert.match(beltCss('ORANGE', 'redgreen'), /^background-color:#eda23c;color:#14100a;background-image:repeating-linear-gradient\(45deg, rgba\(0,0,0,0\.34\)/);
  assert.match(beltCss('PURPLE', 'redgreen'), /rgba\(255,255,255,0\.34\)/);
  assert.match(beltCss('GOLD', 'nocolor'), /radial-gradient.*background-size:12px 12px$/);
  assert.match(beltCss('CHECK', 'blueyellow'), /conic-gradient.*background-size:18px 18px$/);
  assert.doesNotMatch(beltCss('BLUE', 'redgreen'), /background-image/);
  // an unknown belt still draws something
  assert.equal(beltLook('NOPE', 'redgreen').bg, '#333333');
});

test('the choice is kept on the device and marked on the page', () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const marks = {};
  const root = { setAttribute: (name, value) => { marks[name] = value; } };
  assert.equal(currentColorVision(storage), 'standard');
  assert.equal(setColorVision('redgreen', { storage, root }), 'redgreen');
  assert.equal(values.get('sortTest.colorVision.v1'), 'redgreen');
  assert.equal(marks['data-color-vision'], 'redgreen');
  assert.equal(currentColorVision(storage), 'redgreen');
  // anything unknown is Standard, and a storage that throws is survived
  assert.equal(normalizeColorVision('rainbow'), 'standard');
  assert.equal(setColorVision('rainbow', { storage, root }), 'standard');
  const broken = { getItem() { throw new Error('private'); }, setItem() { throw new Error('private'); } };
  assert.equal(currentColorVision(broken), 'standard');
  assert.equal(setColorVision('nocolor', { storage: broken, root }), 'nocolor');
});

test('Settings has the Color vision screen, in English and Spanish', () => {
  const screens = read('src/profileScreens.js');
  assert.match(screens, /<button id="profile-color-vision" class="lab-choice" type="button">/);
  assert.match(screens, /#profile-color-vision'\)\.addEventListener\('click', \(\) => showColorVision\(\)\)/);
  assert.match(screens, /paint\(setColorVision\(button\.dataset\.mode\)\)/);
  assert.match(read('src/app.js'), /setColorVision\(currentColorVision\(\)\);/);
  const language = createLanguage(null);
  language.set('es');
  for (const text of ['Color vision', 'Standard', 'Red-green', 'Blue-yellow', 'No color', 'Shades and patterns only',
    'Protanopia and deuteranopia', 'Tritanopia', 'The colors as they have always been', 'The belts in this setting',
    'Saved on this device.',
    'Choose how you see color. Belt names never change: only the shade and a pattern are added.']) {
    assert.ok(screens.includes(`'${text}'`), `the screen should say: ${text}`);
    assert.notEqual(language.text(text), text, `no Spanish for: ${text}`);
  }
});

// ---- Slice 3: the quiz follows the setting --------------------------------

test('in Standard a belt is painted exactly as it always was', () => {
  for (const belt of BELTS) {
    assert.equal(beltPaint(belt, 'standard'), `background:${BELT_STYLE[belt].bg};color:${BELT_STYLE[belt].fg}`, belt);
    assert.equal(beltName(belt, (text) => text, 'standard'), belt, belt);
  }
});

test('outside Standard a belt is its shade and pattern, with the name on a plate', () => {
  for (const mode of ['redgreen', 'blueyellow', 'nocolor']) {
    for (const belt of BELTS) {
      const look = beltLook(belt, mode);
      const paint = beltPaint(belt, mode);
      assert.ok(paint.startsWith(beltCss(belt, mode)), `${mode} ${belt}`);
      assert.ok(paint.endsWith(`;--belt-bg:${look.bg}`), `${mode} ${belt}`);
      assert.doesNotMatch(paint, /["<>]/, 'safe inside a style attribute');
      const name = beltName(belt, (text) => text, mode);
      if (look.pattern === 'solid') assert.equal(name, belt, `${mode} ${belt}`);
      else assert.equal(name, `<b class="belt-plate" style="background-color:${look.bg}">${belt}</b>`, `${mode} ${belt}`);
    }
  }
});

test('every belt the quiz draws goes through the setting', () => {
  const app = read('src/app.js');
  const button = app.slice(app.indexOf('function beltButton('), app.indexOf('// The leaderboard (#12'));
  assert.match(button, /style="\$\{esc\(beltPaint\(belt\)\)\}">\$\{beltName\(belt, esc\)\}<span class="belt-key"/);
  const chip = app.slice(app.indexOf('function rqChip('), app.indexOf('function rqChip(') + 260);
  assert.match(chip, /style="\$\{esc\(beltPaint\(belt\)\)\}">\$\{beltName\(belt, esc\)\}<\/span>/);
  // Practice draws its own buttons and its own "Your choice" chip.
  assert.match(app, /<button class="belt" data-belt="\$\{esc\(belt\)\}" style="\$\{esc\(beltPaint\(belt\)\)\}">\$\{beltName\(belt, esc\)\}<\/button>/);
  assert.match(app, /beltChip\(response\.answered, 'answer'\)/);
  // Versus is handed the same three functions, it draws none of its own.
  const versus = read('src/versus/screens.js');
  assert.match(versus, /beltButton, questionLabel, rqChip, beltHero, backLink,/);
  assert.doesNotMatch(versus, /BELT_STYLE/);
});

test('right and wrong are blue and orange outside Standard, readable on both pages', () => {
  const html = read('index.html');
  const CV = 'html:is([data-color-vision="redgreen"], [data-color-vision="blueyellow"], [data-color-vision="nocolor"])';
  assert.ok(html.includes(`${CV} { --good: ${VERDICT_COLORS.night.good}; --bad: ${VERDICT_COLORS.night.bad}; }`));
  assert.ok(html.includes(`html[data-theme="day"]${CV.slice(4)} { --good: ${VERDICT_COLORS.day.good}; --bad: ${VERDICT_COLORS.day.bad}; }`));
  // Standard is never named: it keeps the green and red it has.
  assert.doesNotMatch(html, /data-color-vision="standard"/);
  const PAGE = { night: ['#140d09', '#241811'], day: ['#fbf4e8', '#fffaf2'] };
  for (const theme of ['night', 'day']) {
    const { good, bad } = VERDICT_COLORS[theme];
    for (const surface of PAGE[theme]) {
      assert.ok(contrast(good, surface) >= 4.5, `${theme} good on ${surface}: ${contrast(good, surface).toFixed(2)}`);
      assert.ok(contrast(bad, surface) >= 4.5, `${theme} bad on ${surface}: ${contrast(bad, surface).toFixed(2)}`);
    }
    // The pair must stay two colors for every kind of color vision.
    for (const view of ['protan', 'deutan', 'tritan']) {
      assert.ok(apart(seen(good, view), seen(bad, view)) >= 20, `${theme} ${view}: ${apart(seen(good, view), seen(bad, view)).toFixed(1)}`);
    }
  }
});

test('right and wrong never rest on color alone', () => {
  const html = read('index.html');
  // The pressed belt gets a tick or a cross in its corner...
  assert.match(html, /\.belt\.belt-correct::before \{ content: "\\2713"; background: #1d5fb8; \}/);
  assert.match(html, /\.belt\.belt-incorrect::before \{ content: "\\2715"; background: #a85400; \}/);
  // ...white on its disc, readable.
  assert.ok(contrast('#ffffff', '#1d5fb8') >= 4.5);
  assert.ok(contrast('#ffffff', '#a85400') >= 4.5);
  // ...and a missed question in the progress row is hollow, not just orange.
  assert.match(html, /\.q-ticks i\.miss \{ background: transparent; box-shadow: inset 0 0 0 2px var\(--bad\); \}/);
  // The new rules use no CSS nesting, which older phones do not read.
  const block = html.slice(html.indexOf('Color vision in the quiz (#532'), html.indexOf('/* The label on a served question'));
  assert.doesNotMatch(block, /&\s*\./);
});

// ---- Slice 4: everything else that is colored ------------------------------

const CV = 'html:is([data-color-vision="redgreen"], [data-color-vision="blueyellow"], [data-color-vision="nocolor"])';

test('the study chart chips follow the setting like the quiz chips', () => {
  const app = read('src/app.js');
  const chip = app.slice(app.indexOf('function beltChip('), app.indexOf('function beltChip(') + 220);
  assert.match(chip, /style="\$\{esc\(beltPaint\(belt\)\)\}">\$\{beltName\(belt, esc\)\}<\/div>/);
  assert.match(app, /beltChip\(belt, 'lab-belt-chip'\)/);
  // Nothing in the app paints a belt from the raw colors any more.
  assert.doesNotMatch(app, /BELT_STYLE/);
  assert.doesNotMatch(read('src/conveyor/view.js'), /BELT_STYLE/);
});

test('chart progress: each state has a shape of its own, not only a color', () => {
  const html = read('index.html');
  // The dot: learning is half full, needs work is a hollow ring.
  assert.ok(html.includes(`${CV} .cp-dot.is-learning { background: linear-gradient(90deg, var(--gold) 50%, transparent 50%); border: 2px solid var(--gold); }`));
  assert.ok(html.includes(`${CV} .cp-dot.is-weak { background: transparent; border: 3px solid var(--bad); }`));
  // The bar across the top and a row's own bar: striped, and hollow.
  assert.ok(html.includes(`${CV} .cp-split .is-learning, ${CV} .cp-row.is-learning .cp-bar i { background: repeating-linear-gradient(`));
  assert.ok(html.includes(`${CV} .cp-split .is-weak, ${CV} .cp-row.is-weak .cp-bar i { background: transparent; box-shadow: inset 0 0 0 2px var(--bad); }`));
  // Day gold is not for marks on cream: the ring gold is.
  assert.ok(html.includes(`html[data-theme="day"]${CV.slice(4)} .cp-dot.is-learning { background: linear-gradient(90deg, var(--gold-ring) 50%`));
  // The row is rated in the markup, so the bar has a state to draw.
  assert.match(read('src/progressScreens.js'), /<li class="cp-row is-\$\{esc\(row\.status\)\}"/);
});

test('Handler: the wash is blue and orange outside Standard, with the same glyphs', () => {
  for (const kind of ['sorted', 'missort', 'dropped']) {
    assert.equal(verdictSpec(kind, 'standard'), VERDICT[kind]);
    for (const mode of ['redgreen', 'blueyellow', 'nocolor']) {
      assert.equal(verdictSpec(kind, mode), VERDICT_COLOR_VISION[kind]);
      assert.equal(verdictSpec(kind, mode).glyph, VERDICT[kind].glyph);
    }
  }
  const hex = (rgb) => `#${rgb.split(',').map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
  const right = hex(VERDICT_COLOR_VISION.sorted.rgb);
  const wrong = hex(VERDICT_COLOR_VISION.missort.rgb);
  for (const view of ['protan', 'deutan', 'tritan']) {
    assert.ok(apart(seen(right, view), seen(wrong, view)) >= 20, `${view}: ${apart(seen(right, view), seen(wrong, view)).toFixed(1)}`);
    // And the blue is not the streak's icy spark.
    assert.ok(apart(seen(right, view), seen(hex(SPARK_RGB), view)) >= 12, `${view} spark: ${apart(seen(right, view), seen(hex(SPARK_RGB), view)).toFixed(1)}`);
  }
  assert.match(read('src/conveyor/view.js'), /const spec = verdictSpec\(kind\);/);
});

test('Handler: a patterned destination keeps its words on plates', () => {
  const html = read('index.html');
  assert.ok(html.includes(`${CV} .hd-dest-arrow, ${CV} .hd-dest-name, ${CV} .hd-dest-sub { padding: 0 6px; border-radius: 6px; background: var(--belt-bg); opacity: 1; }`));
  assert.match(read('src/conveyor/view.js'), /button\.style\.cssText = option \? beltPaint\(option\.belt\) : ''/);
});

// ---- A guest can reach the setting ------------------------------------------

test('a guest has a way to Color vision from Home, and Back returns to Home', () => {
  const app = read('src/app.js');
  // The row is drawn for a guest only: a signed-in player has it in Settings.
  assert.match(app, /\$\{signedIn\(\) \? '' : `\s*<button id="home-color-vision" class="lab-choice" type="button">/);
  assert.match(app, /#home-color-vision'\)\.addEventListener\('click', showGuestColorVision\)/);
  assert.match(app, /return profile\(\)\.showColorVision\(showStart, 'home'\);/);
  const screens = read('src/profileScreens.js');
  assert.match(screens, /function showColorVision\(onBack = \(\) => showProfile\('settings'\), tab = 'profile'\)/);
  assert.match(screens, /#cv-back'\)\.addEventListener\('click', onBack\)/);
  // A language change redraws the same screen with the same way back.
  assert.match(screens, /`, tab, \(\) => showColorVision\(onBack, tab\)\);/);
  assert.match(screens, /return \{ showProfile, showColorVision \};/);
});

test('the Quiz Cup answer line keeps the bank\'s own words out', () => {
  const app = read('src/app.js');
  const source = app.slice(app.indexOf('function modeWord('), app.indexOf('function destinationLine('));
  const modeWord = new Function(`${source}; return modeWord;`)();
  assert.equal(modeWord('ordinary'), '');
  assert.equal(modeWord('base'), '');
  assert.equal(modeWord(undefined), '');
  assert.equal(modeWord('suffix:1S'), '1S');
  assert.equal(modeWord('suffix:2S'), '2S');
  assert.equal(modeWord('+1'), '+1');
  assert.equal(modeWord('EAM'), 'Early 1+');
  assert.equal(modeWord('address:KY'), 'KY address');
  // The line itself: service, mode word, state. '*' is the bank's mark for a
  // code with no state of its own, and it is not a word for the player.
  const start = app.indexOf('function destinationLine(');
  const line = new Function('SERVICE_LABEL', `${source}; ${app.slice(start, app.indexOf('\n}\n', start) + 2)}; return destinationLine;`)({ NDA: 'Next Day Air' });
  assert.deepEqual(line({ service: 'NDA', mode: 'ordinary', region_label: 'NY', routing_code: '102' }),
    { service: 'Next Day Air · NY', code: '102' });
  assert.deepEqual(line({ service: 'NDA', mode: 'ordinary', region_label: '*', routing_code: '314' }),
    { service: 'Next Day Air', code: '314' });
  assert.deepEqual(line({ service: 'NDA', mode: '+1', region_label: '*', named_destination: 'WORLD' }, 'tie'),
    { service: 'Next Day Air · +1 · tie', code: 'WORLD' });
  // Every mode in the bank is one of the kinds handled above.
  const bank = JSON.parse(read('backend/data/ranked/routes-v1.json'));
  const modes = new Set(JSON.stringify(bank).match(/"mode":"[^"]*"/g).map((m) => m.slice(8, -1)));
  for (const mode of modes) assert.doesNotMatch(modeWord(mode), /ordinary|suffix:/, mode);
  assert.ok(modes.has('ordinary'));
});
