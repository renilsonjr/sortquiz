// Home, friendlier (owner pick, 2026-12-02). What a player met on a first
// visit: a notice, then "0 points", an empty bar, "0 / 1,000", "0%" and
// "0 of 132 chart rows". Nothing addressed to them, and five zeros.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'src/app.js'), 'utf8');
const progress = readFileSync(join(root, 'src/progressScreens.js'), 'utf8');
const i18n = readFileSync(join(root, 'src/i18n.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

const home = app.slice(app.indexOf('function showStart()'), app.indexOf('function badgeProgress('));
const fill = app.slice(app.indexOf('async function fillHomeIdentity('), app.indexOf('function fillAuthSeasonBubble('));
const card = progress.slice(progress.indexOf('async function fillHomeCard'), progress.indexOf('function rowMarkup'));

test('a signed-in player is greeted by name, above the season notice', () => {
  const hello = home.indexOf("t('Hi, {name}', { name: session.username })");
  assert.notEqual(hello, -1, 'no greeting');
  assert.ok(hello < home.indexOf("seasonBubbleMarkup('launch-callout')"));
  // The name goes through esc(): it is whatever the player typed.
  assert.match(home, /\$\{esc\(t\('Hi, \{name\}', \{ name: session\.username \}\)\)\}/);
  // A guest has no name: the block is not drawn at all.
  assert.match(home, /\$\{signedIn\(\) \? `\s*<div class="home-hello">/);
});

test('the page keeps one h1, the hidden "Home"; the greeting is not a heading', () => {
  assert.equal((home.match(/<h1/g) ?? []).length, 1);
  assert.match(home, /<p class="home-hello-name">/);
});

test('a first visit is invited to play instead of shown zeros', () => {
  // Never finished a Ranked quiz and nothing on the balance.
  assert.match(fill, /const firstTime = Boolean\(stats\) && !stats\.best_ranked && entry\.points === 0;/);
  assert.match(fill, /t\('Play your first quiz'\)/);
  assert.match(fill, /t\('Everyone starts in Iron\. 1,000 points takes you to Bronze\.'\)/);
  // The badge is still drawn, and the ordinary balance is not.
  const first = fill.slice(fill.indexOf('if (firstTime) {'), fill.indexOf('const placed ='));
  assert.match(first, /badgeArt\(entry\.badge\)/);
  assert.match(first, /return;\s*\}\s*$/);
  assert.doesNotMatch(first, /profile-bar/);
});

test('a failed stats read is not taken for a first visit', () => {
  // `stats` is null when the read failed; the balance then shows as before.
  assert.match(fill, /Boolean\(stats\) &&/);
  assert.match(fill, /if \(hello && stats\) \{/);
});

test('the chart card invites when there is no answer to count', () => {
  const empty = card.slice(card.indexOf('if (progress.answers === 0) {'), card.indexOf('const worst ='));
  assert.ok(empty.length > 0, 'no empty state');
  assert.match(empty, /t\('Learn the chart'\)/);
  assert.match(empty, /\{ total: progress\.total \}/);
  // No percentage and no bar to read as a score.
  assert.doesNotMatch(empty, /cp-pct|meter\(/);
  // It opens the same screen as the bar does.
  assert.match(empty, /#home-chart-open'\)\.addEventListener\('click', onOpen\)/);
});

test('the stripes are named for what is in them', () => {
  assert.match(home, /home-split-board">\s*<p class="lab-eyebrow">\$\{esc\(t\('Prize and standings'\)\)\}<\/p>/);
  assert.match(home, /home-split-actions">\s*<p class="lab-eyebrow">\$\{esc\(t\('Train'\)\)\}<\/p>/);
});

test('the legal line keeps its words and loses its box on Home only', () => {
  assert.match(home, /Not affiliated with or endorsed by UPS\. This practice does not replace any required UPS test or training\./);
  assert.match(html, /\n  \.home-screen > \.lab-disclaimer \{[^}]*border: 0;[^}]*background: none;/);
});

test('every new string has its Spanish, and badge names stay as the app writes them', () => {
  for (const key of ['Hi, {name}', 'New here? Start with one quick quiz.', 'Ready for another round?',
    'Play your first quiz', 'Everyone starts in Iron. 1,000 points takes you to Bronze.', 'Learn the chart',
    '{total} routes. We keep track of the ones you know.', 'Prize and standings', 'Train']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
  assert.match(i18n, /'Todos empiezan en Iron\. Con 1,000 puntos llegas a Bronze\.'/);
});
