// Notices for players (owner, 2026-12-05). The board the owner writes was
// read by supervisors only. A notice now has an audience, and a player's
// Home shows the ones written for everyone.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const app = read('src/app.js');
const owner = read('src/ownerScreens.js');
const i18n = read('src/i18n.js');
const rule = read('backend/auth/notices.py');
const routes = read('backend/routers/ranked_owner.py');
const migration = read('backend/migrations/versions/0055_notice_audience.py');

const { modules: [{ noticeBoardMarkup }], cleanup } = await loadAppModules(['src/noticeBoard.js']);
after(cleanup);
const deps = {
  t: (key, values = {}) => key.replace(/\{(\w+)\}/g, (_, name) => values[name]),
  esc: (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  language: { date: () => '12/5/2026' },
};

test('an empty board draws nothing, so Home can stay quiet', () => {
  assert.equal(noticeBoardMarkup([], deps), '');
  assert.equal(noticeBoardMarkup(undefined, deps), '');
});

test('a pinned notice is a card and the rest are a list', () => {
  const html = noticeBoardMarkup([
    { title: 'Hours', body: 'Mon 5 PM', pinned: true, created_at: 'x' },
    { title: 'Safety', body: 'Gloves on.', pinned: false, created_at: 'x' },
  ], deps);
  assert.equal((html.match(/<article class="oh-note">/g) ?? []).length, 1);
  assert.equal((html.match(/<details class="oh-brief">/g) ?? []).length, 1);
  assert.ok(html.indexOf('Hours') < html.indexOf('Safety'));
});

test('what the owner typed is never markup', () => {
  const html = noticeBoardMarkup([{ title: '<img src=x>', body: '<script>1</script>', pinned: true, created_at: 'x' }], deps);
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /&lt;img src=x&gt;/);
});

test('a player\'s Home asks for the board and stays hidden without one', () => {
  const home = app.slice(app.indexOf('function showStart()'), app.indexOf('async function fillHomeNotices('));
  assert.match(home, /\$\{signedIn\(\) \? `<section class="home-stripe" id="home-notices" hidden>/);
  assert.match(home, /if \(signedIn\(\)\) fillHomeNotices\(view\.querySelector\('#home-notices'\)\);/);
  const fill = app.slice(app.indexOf('async function fillHomeNotices('), app.indexOf('function badgeProgress('));
  assert.match(fill, /if \(!body \|\| !section\.isConnected\) return;/);
  assert.match(fill, /if \(notices\.length === 0\) return;/);
  assert.match(fill, /noticeBoardMarkup\(notices, \{ t, esc, language, fold: true \}\)/);
  assert.ok(fill.indexOf('if (notices.length === 0) return;') < fill.indexOf('section.hidden = false'));
});

test('the filter is in the query, not in the page', () => {
  // A supervisors-only notice never leaves the database for a player.
  assert.match(rule, /\+ \("" if staff else " WHERE audience = 'everyone'"\)/);
  assert.doesNotMatch(app, /audience/);
});

test('notices that already exist stay with supervisors', () => {
  assert.match(migration, /ADD COLUMN audience text NOT NULL DEFAULT 'supervisors'/);
  assert.match(migration, /CHECK \(audience IN \('supervisors', 'everyone'\)\)/);
  // And a request that leaves the field out (an older tab) publishes to nobody new.
  assert.match(routes, /audience: str = "supervisors"/);
});

test('the owner chooses who reads it, and sees the choice on the list', () => {
  assert.match(owner, /<input id="notice-everyone" type="checkbox"\$\{\(notice \? notice\.audience === 'everyone' : true\) \? ' checked' : ''\}>/);
  assert.match(owner, /audience: view\.querySelector\('#notice-everyone'\)\.checked \? 'everyone' : 'supervisors',/);
  assert.match(owner, /t\(notice\.audience === 'everyone' \? 'Everyone' : 'Supervisors only'\)/);
});

test('pinning a notice does not change who reads it', () => {
  assert.match(owner, /pinned: !notice\.pinned, audience: notice\.audience,/);
});

test('the new words have their Spanish', () => {
  for (const key of ['Show to players too', 'Unticked, only supervisors and you can read it.', 'Everyone', 'Supervisors only']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
});

test('Home folds every notice after the first, and leaves none out', () => {
  const html = noticeBoardMarkup([
    { title: 'Newest', body: 'x', pinned: false, created_at: 'a' },
    { title: 'Older', body: 'y', pinned: false, created_at: 'b' },
    { title: 'Oldest', body: '', pinned: false, created_at: 'c' },
  ], { ...deps, fold: true });
  assert.equal((html.match(/class="oh-note"/g) ?? []).length, 1);
  assert.match(html, /<details class="oh-more">/);
  assert.equal((html.match(/class="oh-brief"/g) ?? []).length, 2);
  assert.ok(html.indexOf('Newest') < html.indexOf('oh-more'));
  // an unpinned notice shown whole is not called pinned
  assert.doesNotMatch(html.slice(0, html.indexOf('oh-more')), /Pinned/);
  const one = noticeBoardMarkup([{ title: 'Only', body: '', pinned: true, created_at: 'a' }], { ...deps, fold: true });
  assert.doesNotMatch(one, /oh-more/);
  assert.equal(noticeBoardMarkup([], { ...deps, fold: true }), '');
});
