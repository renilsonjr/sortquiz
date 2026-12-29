// One Play tab, two Home tiles, and titles in sentence case (owner,
// 2026-12-05). Structure only: the brown, the gold and the cards are the
// app's own, untouched.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'src/app.js'), 'utf8');
const i18n = readFileSync(join(root, 'src/i18n.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

const tabs = app.slice(app.indexOf('function navTabs()'), app.indexOf('function labPage('));
const page = app.slice(app.indexOf('function labPage('), app.indexOf('\nfunction ', app.indexOf('function labPage(') + 10));
const play = app.slice(app.indexOf('const PLAY_MODES'), app.indexOf('function navTabs()'));

test('a signed-in player has four tabs', () => {
  const player = tabs.slice(tabs.indexOf('if (signedIn())'), tabs.lastIndexOf('return ['));
  assert.deepEqual([...player.matchAll(/\['(\w+)', ICONS\./g)].map((m) => m[1]), ['home', 'practice', 'play', 'profile']);
});

test('a guest keeps three, with Handler named', () => {
  const guest = tabs.slice(tabs.lastIndexOf('return ['));
  assert.deepEqual([...guest.matchAll(/\['(\w+)', ICONS\./g)].map((m) => m[1]), ['home', 'practice', 'handler']);
});

test('the three games light the Play tab for a player, and only for a player', () => {
  assert.match(play, /function playsUnderOneTab\(\) \{\s*return signedIn\(\) && !isStaff\(\);/);
  assert.match(play, /return playsUnderOneTab\(\) && PLAY_MODES\.includes\(active\) \? 'play' : active;/);
  // Staff keep their own mapping, checked first.
  assert.match(play, /if \(isStaff\(\)\) return SUPERVISOR_TAB\[active\] \?\? active;/);
});

test('Play opens the game the player was last in, Quiz Cup the first time', () => {
  assert.match(play, /let lastPlayMode = 'ranked';/);
  assert.match(page, /if \(PLAY_MODES\.includes\(active\)\) lastPlayMode = active;/);
  assert.match(page, /else if \(button\.dataset\.nav === 'play'\) openPlayMode\(lastPlayMode\);/);
});

test('the switch is on the three screens, and never over a live attempt', () => {
  assert.match(page, /playsUnderOneTab\(\) && PLAY_MODES\.includes\(active\) && !attemptLive \? playSwitch\(active\) : ''/);
  // A Handler round begins inside a page built before it: CSS takes the switch away.
  assert.match(html, /\n  #app\.hd-live \.play-switch \{ display: none; \}/);
});

test('the switch says which game is in view, and pressing it does nothing', () => {
  assert.match(play, /aria-pressed="\$\{mode === active\}"/);
  assert.match(page, /if \(button\.dataset\.play !== active\) openPlayMode\(button\.dataset\.play\);/);
  assert.match(html, /\n  \.play-switch button \{ min-height: 44px;/);
});

test('Home has two tiles, and a tile without its read stays out of the row', () => {
  const home = app.slice(app.indexOf('function showStart()'), app.indexOf('async function fillHomeNotices('));
  assert.match(home, /<div class="home-tiles">\s*<div id="home-chart" hidden><\/div>\s*<button id="home-place" class="cp-card home-tile" type="button" hidden>/);
  assert.match(home, /#home-place'\)\.addEventListener\('click', showLeaderboard\);/);
  assert.match(html, /\n  \.home-tiles \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax\(0, 1fr\)\);/);
  assert.match(html, /\n  \.home-tiles > \[hidden\] \{ display: none; \}/);
});

test('a failed stats read is not "no place yet"', () => {
  const fill = app.slice(app.indexOf('async function fillHomeIdentity('), app.indexOf('function fillAuthSeasonBubble('));
  assert.match(fill, /if \(place && stats\) \{/);
  assert.match(fill, /season\?\.phase === 'pre_season' \? 'Your place in the Pre-Season' : 'Your place this season'/);
});

test('section titles are sentence case in ink, in both themes', () => {
  const rule = html.match(/\n  \.lab-eyebrow, html\[data-theme="day"\] \.lab-eyebrow \{([^}]*)\}/);
  assert.ok(rule, 'no sentence-case rule');
  assert.match(rule[1], /color: var\(--ink\)/);
  assert.match(rule[1], /text-transform: none/);
  // It has to come after every older eyebrow rule to win.
  const older = html.lastIndexOf('\n  .lab-eyebrow { color: var(--gold);');
  assert.ok(older !== -1 && html.indexOf(rule[0]) > older);
});

test('over a screen title the label is small and quiet, not a second title', () => {
  assert.match(html, /\n  \.lab-eyebrow:has\(\+ \.lab-title\), html\[data-theme="day"\] \.lab-eyebrow:has\(\+ \.lab-title\) \{ color: var\(--muted\); font-size: 13px;/);
});

test('the new words have their Spanish', () => {
  for (const key of ['Your place this season', 'Your place in the Pre-Season', 'Play once to get a place']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
});
