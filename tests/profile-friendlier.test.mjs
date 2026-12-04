// Profile, friendlier (owner pick, 2026-12-02). The profile said where a
// player stands and nothing about what they have been doing or what comes
// next. Two cards do, both worked out from reads the app already makes.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const profile = readFileSync(join(root, 'src/profileScreens.js'), 'utf8');
const i18n = readFileSync(join(root, 'src/i18n.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

const { modules: [{ weekSummary, milestones }], cleanup } = await loadAppModules(['src/profileWeek.js']);
after(cleanup);

// Noon on a fixed day, so "today" is unambiguous in any time zone.
const NOW = new Date(2026, 11, 2, 12, 0, 0).getTime();
const daysAgo = (n, hour = 12) => new Date(2026, 11, 2 - n, hour, 0, 0).getTime();
const iso = (ms) => new Date(ms).toISOString();

test('the week counts Quiz Cup quizzes and Practices inside the last seven days', () => {
  const week = weekSummary(
    [{ settled_at: iso(daysAgo(0)) }, { settled_at: iso(daysAgo(0, 9)) }, { settled_at: iso(daysAgo(3)) }, { settled_at: iso(daysAgo(7)) }],
    [{ takenAt: daysAgo(1) }, { takenAt: daysAgo(6) }, { takenAt: daysAgo(30) }],
    NOW,
  );
  assert.equal(week.ranked, 3, 'the quiz from 7 days ago is outside the window');
  assert.equal(week.practised, 2);
  // Oldest first, today last: days 6, 3, 1 and 0 ago.
  assert.deepEqual(week.days, [true, false, false, true, false, true, true]);
  assert.equal(week.daysPlayed, 4);
});

test('an empty week is seven empty days, not an error', () => {
  const week = weekSummary([], [], NOW);
  assert.equal(week.ranked + week.practised + week.daysPlayed, 0);
  assert.equal(week.days.length, 7);
  assert.equal(week.starts.length, 7);
});

test('a date that does not parse, or lies in the future, is left out', () => {
  const week = weekSummary([{ settled_at: 'not a date' }, { settled_at: iso(daysAgo(-2)) }, {}], [{ takenAt: 'x' }, null], NOW);
  assert.equal(week.ranked, 0);
  assert.equal(week.practised, 0);
});

test('milestones come from what the server already says', () => {
  const none = milestones({ stats: { best_ranked: null, place: null }, entry: { badge: 'Iron' }, progress: { mastered: 0, total: 132 } });
  assert.deepEqual(none.list.map((item) => item.earned), [false, false, false, false]);
  assert.equal(none.next.key, 'first');
  assert.equal(none.toGo, null);

  const some = milestones({ stats: { best_ranked: { correct: 9, total: 15 }, place: 14 }, entry: { badge: 'Iron' }, progress: { mastered: 54, total: 132 } });
  assert.deepEqual(some.list.map((item) => item.earned), [true, false, false, false]);
  assert.equal(some.next.key, 'chart');
  assert.equal(some.toGo, 12, 'half of 132 is 66, and 54 are known');

  const all = milestones({ stats: { best_ranked: { correct: 15, total: 15 }, place: 2 }, entry: { badge: 'Silver' }, progress: { mastered: 100, total: 132 } });
  assert.deepEqual(all.list.map((item) => item.earned), [true, true, true, true]);
  assert.equal(all.next, null);
});

test('a read that failed earns nothing and invents nothing', () => {
  const blind = milestones({ stats: null, entry: { badge: 'Bronze' }, progress: null });
  assert.deepEqual(blind.list.map((item) => item.earned), [false, false, true, false]);
  assert.equal(blind.toGo, null);
});

test('the cards wait on their own reads, and a failed history leaves the week out', () => {
  const fill = profile.slice(profile.indexOf('async function fillWeekAndMilestones('), profile.indexOf('async function fillHistory('));
  assert.match(fill, /Promise\.all\(\[api\('\/ranked\/history'\), api\('\/ranked\/progress'\)\]\)/);
  assert.match(fill, /if \(weekBox && history !== null\) \{/);
  // The overview is drawn first; the cards are filled after it.
  const overview = profile.slice(profile.indexOf('async function fillOverview('), profile.indexOf('async function fillWeekAndMilestones('));
  assert.ok(overview.indexOf('panel.innerHTML = `') < overview.indexOf('fillWeekAndMilestones(panel, entry, stats);'));
});

test('the dots are decoration: the count is said once, in words', () => {
  assert.match(profile, /<ol class="pf-days" aria-label="\$\{esc\(t\('\{n\} of the last 7 days', \{ n: week\.daysPlayed \}\)\)\}">/);
  assert.match(profile, /aria-hidden="true"><i><\/i>\$\{esc\(letter\(week\.starts\[index\]\)\)\}<\/li>/);
});

test('a milestone says whether it is reached without relying on colour', () => {
  assert.match(profile, /<span class="sr-only"> · \$\{esc\(t\(item\.earned \? 'Reached' : 'Not yet'\)\)\}<\/span>/);
});

test('the icon picker is offered on the profile only until an icon is chosen', () => {
  assert.match(profile, /<button id="pf-pick-avatar" class="pf-pick" type="button" hidden>\$\{esc\(t\('Choose a profile icon'\)\)\}<\/button>/);
  assert.match(profile, /pick\.hidden = Boolean\(avatarEmoji\(key\)\);/);
  assert.match(profile, /pick\.onclick = \(\) => showAvatarPicker\(\);/);
});

test('the new module is preloaded with the rest', () => {
  assert.match(html, /<link rel="modulepreload" href="src\/profileWeek\.js">/);
});

test('every new string has its Spanish', () => {
  for (const key of ['Last 7 days', 'Quiz Cup quizzes', 'Days played', '{n} of the last 7 days', 'Milestones',
    'First Quiz Cup quiz', 'Half the chart', 'Out of Iron', 'Top 10', 'Reached', 'Next:',
    '1 more route to go', '{n} more routes to go']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
});
