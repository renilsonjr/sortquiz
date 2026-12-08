import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const read = name => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
const [viewSource, app, html, supervisor, i18n] = await Promise.all([
  read('src/loader/view.js'), read('src/app.js'), read('index.html'), read('src/supervisorScreens.js'), read('src/i18n.js'),
]);
const { modules: [view], cleanup } = await loadAppModules(['src/loader/view.js']);
after(cleanup);
const { codeSize, fillText, formatClock } = view;

const block = html.slice(html.indexOf('Loader, the second mini-game (#589)'), html.indexOf('Handler, the conveyor mini-game'));
const rules = block.slice(block.indexOf('*/') + 2).replace(/\/\*[\s\S]*?\*\//g, '');

test('the clock counts down in whole seconds', () => {
  assert.equal(formatClock(60000), '1:00');
  assert.equal(formatClock(59999), '1:00');
  assert.equal(formatClock(9001), '0:10');
  assert.equal(formatClock(1), '0:01');
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(-40), '0:00');
});

test('a long code is set smaller so it fits the label', () => {
  assert.equal(codeSize('125'), '');
  assert.equal(codeSize('034 0'), ' is-mid');
  assert.equal(codeSize('MEXICO'), ' is-long');
  assert.equal(codeSize('575 3-6'), ' is-long');
  assert.match(rules, /\.ld-code\.is-mid \{ font-size: 20px; \}/);
  assert.match(rules, /\.ld-code\.is-long \{ font-size: 17px;/);
});

test('the truck says how full it is, and what went on top once it is full', () => {
  assert.equal(fillText(0, 30), '0%');
  assert.equal(fillText(15, 30), '50%');
  assert.equal(fillText(30, 30), '100%');
  assert.equal(fillText(33, 30, (source, values) => source.replace('{extra}', values.extra)), 'FULL +3');
});

test('the best belongs to the account and the season, through Handler\'s own store', () => {
  const page = app.slice(app.indexOf('function showLoader()'), app.indexOf('function showHandler()'));
  assert.match(page, /createBestScores\(\{ base: '\/api\/loader', modes: loaderEngine\.LEVEL_ORDER \}\)/);
  assert.match(page, /board: createHandlerBoard\(\{ base: '\/api\/loader' \}\)/);
  // Fresh bests redraw the level list only while it is the screen in view.
  assert.match(page, /if \(loaderScreen === screen && screen\.onLevels\(\)\) screen\.showLevels\(\);/);
});

test('a guest and a round between seasons are told the score is not saved', () => {
  assert.match(viewSource, /t\('Scores are kept only while you are signed in\. This one is not saved\.'\)/);
  assert.match(viewSource, /t\('The season is over, so this score is not saved\. Scores count again when the next season starts\.'\)/);
  assert.match(viewSource, /t\('Sign in to save your score\.'\)/);
});

test('the leaderboard has one tab per level and three plain answers', () => {
  assert.match(viewSource, /LEVEL_ORDER\.map\(level => `\n\s+<button type="button" class="ld-board-tab" data-ld-board-level/);
  assert.match(viewSource, /if \(request !== boardRequest \|\| !root\.contains\(list\)\) return;/, 'a late answer is dropped');
  assert.match(viewSource, /t\('Sign in to see the Loader leaderboard\.'\)/);
  assert.match(viewSource, /t\('The leaderboard could not be loaded\. Try again in a moment\.'\)/);
  // Names come from other players: every one is escaped.
  assert.match(viewSource, /\$\{esc\(row\.username\)\}<small>#\$\{esc\(row\.tag\)\}<\/small>/);
  assert.match(rules, /\.ld-board-tabs \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
  assert.match(rules, /\.ld-board-tab \{\n\s+min-height: 44px;/);
});

test('a package is a button, answered on the touch itself', () => {
  assert.match(viewSource, /createElement\('button'\)/);
  assert.match(viewSource, /node\.addEventListener\('pointerdown', tap\);\n\s+node\.addEventListener\('click', tap\);/);
  assert.match(viewSource, /if \(!handled && !paused\)/, 'a paused belt takes no taps');
});

test('the screen gives back its frame and its listener when it is left', () => {
  assert.match(viewSource, /unmount\(\) \{\n\s+stop\(\);\n\s+win\?\.removeEventListener\?\.\('resize', onResize\);/);
  assert.match(app, /if \(!node\.querySelector\?\.\('\[data-loader-root\]'\)\) unmountLoader\(\);/);
});

test('Loader has its own tokens, with one day version and no other theme rule', () => {
  assert.ok(block.length > 0, 'the Loader block sits before the Handler block');
  assert.match(rules, /\n  \.ld \{[^}]*--ld-ground: #3b1a5a;/);
  assert.equal(rules.split('data-theme').length - 1, 1);
  const day = rules.match(/html\[data-theme="day"\] \.ld \{([^}]*)\}/);
  assert.ok(day);
  const declared = day[1].split(';').map(part => part.trim()).filter(Boolean);
  assert.ok(declared.every(part => part.startsWith('--ld-')), 'the day rule only re-declares tokens');
  // In colour (owner, 2026-12-08): by day gold words take a deep burnt orange.
  assert.match(day[1], /--ld-gold: #7a2e0e/);
});

test('targets are 44px and motion can be turned off', () => {
  assert.match(rules, /\.ld-btn \{\n\s+min-height: 44px;/);
  assert.match(rules, /\.ld-level \{\n\s+width: 100%; min-height: 58px;/);
  assert.match(rules, /@media \(prefers-reduced-motion: reduce\) \{\n\s+\.ld-pkg\.is-bad, \.ld-crate, \.ld-float \{ animation: none; \}/);
});

test('Loader is one of the Play games, and a guest reaches it beside Handler', () => {
  assert.match(app, /const PLAY_MODES = \['ranked', 'versus', 'handler', 'loader'\];/);
  assert.match(app, /const GUEST_PLAY_MODES = \['handler', 'loader'\];/);
  assert.match(app, /else if \(mode === 'loader'\) showLoader\(\);/);
  assert.match(app, /if \(guestPlays\(active\)\) return 'handler';/);
  assert.match(app, /\$\{guestPlays\(active\) \? playSwitch\(active, GUEST_PLAY_MODES\) : ''\}/);
  // Four names share the switch, so its columns are counted from its buttons.
  assert.match(html, /\n  \.play-switch \{ display: grid; grid-auto-flow: column; grid-auto-columns: minmax\(0, 1fr\);/);
});

test('the page takes the dock away for the minute, with the same question on the way out', () => {
  const page = app.slice(app.indexOf('function showLoader()'), app.indexOf('function showHandler()'));
  assert.match(page, /onRound: \(live\) => holdHandlerDock\(view, live\)/);
  assert.match(page, /sound: \{ isEnabled: isSoundEnabled, toggle: toggleSound, tone: playTone \}/);
});

test('a supervisor finds Loader in the Play list', () => {
  assert.match(supervisor, /id="play-loader"/);
  assert.match(supervisor, /view\.querySelector\('#play-loader'\)\.addEventListener\('click', \(\) => showLoader\(\)\);/);
});

test('the words that carry a name keep their placeholder in Spanish', () => {
  for (const source of ['goes to {belt}', 'Wrong. That one goes to {belt}.', 'Right. {belt}.', 'FULL +{extra}']) {
    const line = i18n.split('\n').find(candidate => candidate.startsWith(`  '${source}':`));
    assert.ok(line, source);
    for (const name of source.match(/\{\w+\}/g)) assert.ok(line.split(':').slice(1).join(':').includes(name), `${source} lost ${name}`);
  }
});
