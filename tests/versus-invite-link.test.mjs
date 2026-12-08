// Versus, the invitation link (owner pick, 2026-12-07). Share handed over a
// room code the other player still had to type. It hands over a link that
// opens the room, with a dare in front of it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { inviteLink, inviteCode } from '../src/versus/logic.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(join(root, file), 'utf8');
const app = read('src/app.js');
const screens = read('src/versus/screens.js');
const auth = read('src/auth.js');

test('the link carries the room code and nothing else', () => {
  assert.equal(inviteLink('https://example.test', 'LANE-25'), 'https://example.test/?duel=LANE-25');
  assert.equal(inviteLink('https://example.test/', 'lane 25'), 'https://example.test/?duel=LANE-25');
});

test('a code is read back out of the address the link makes', () => {
  assert.equal(inviteCode(new URL(inviteLink('https://example.test', 'HAT-42')).search), 'HAT-42');
  assert.equal(inviteCode('?duel=hat42'), 'HAT-42');
  assert.equal(inviteCode('?x=1&duel=LANE-25'), 'LANE-25');
});

test('anything that is not shaped like a code is refused', () => {
  for (const search of ['', '?duel=', '?other=HAT-42', '?duel=<script>', '?duel=HAT', '?duel=42',
    '?duel=HAT-421', '?duel=ABCDEFGHIJ-12', '?duel=H-12']) {
    assert.equal(inviteCode(search), null, search);
  }
  assert.equal(inviteCode(null), null);
});

test('the invitation waits for a signed-in player, and is used once', () => {
  const set = app.slice(app.indexOf('function setSession('), app.indexOf('window.setSortLabSession = setSession'));
  assert.match(set, /if \(signedIn\(\) && takeDuelInvite\(\)\) return;\s*showStart\(\);/);
  const take = app.slice(app.indexOf('function takeDuelInvite('), app.indexOf('function mountHandlerDuel') > 0 ? app.indexOf('function mountHandlerDuel') : undefined);
  assert.match(take, /searchParams\.delete\(INVITE_PARAM\);\s*globalThis\.history\?\.replaceState\(/);
  assert.match(take, /versus\(\)\.joinInvite\(code\);/);
});

test('a link to a room that has gone says so, in the lobby', () => {
  const join = screens.slice(screens.indexOf('async function joinInvite('), screens.indexOf('// -------------------------------------------------------------- the room'));
  assert.match(join, /const lobby = showVersus\(\);\s*const answer = await client\.joinRoom\(code\);/);
  assert.match(join, /if \(answer\.ok\) \{ showRoom\(answer\.data\); return; \}/);
  assert.match(join, /answer\.status === 404\s*\? t\('That duel link is not open any more\. Ask for a new one, or create a room\.'\)/);
});

test('the sign-in screen says why an invited visitor is looking at it', () => {
  assert.match(auth, /new URLSearchParams\(view\?\.location\?\.search \?\? ''\)\.has\('duel'\)/);
  assert.match(auth, /message\.textContent = 'Log in to join the duel\.';/);
});
