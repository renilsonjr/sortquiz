// Versus, friendlier (owner pick, 2026-12-02). Creating a room left the
// player with a code and no way to hand it over but reading it out, and no
// word on what the other player does with it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const versus = readFileSync(join(root, 'src/versus/screens.js'), 'utf8');
const i18n = readFileSync(join(root, 'src/i18n.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

const between = (from, to) => versus.slice(versus.indexOf(from), versus.indexOf(to, versus.indexOf(from) + from.length));
const room = between('  function showRoom(', '  // ------------------------------------------------------------ the tug bar');
const tug = between('  function tugMarkup(', '  function followMatch(');

test('the link can be copied while the seat is empty, and only then', () => {
  assert.match(room, /\$\{full \? '' : `<div class="vs-share">\s*<button id="vs-copy" class="vs-share-btn" type="button">/);
  assert.match(room, /const link = inviteLink\(globalThis\.location\?\.origin, room\.code\);/);
  assert.match(room, /navigator\.clipboard\.writeText\(link\)/);
});

test('a refused clipboard is said, never silent', () => {
  const copy = room.slice(room.indexOf("#vs-copy')?.addEventListener"), room.indexOf("#vs-send')?.addEventListener"));
  assert.match(copy, /try \{[\s\S]*t\('Copied\. Paste it to your opponent\.'\)[\s\S]*\} catch \{[\s\S]*t\('Could not copy\. Read the code out instead\.'\)/);
  assert.match(room, /<p class="vs-share-note" id="vs-share-note" role="status"><\/p>/);
});

test('Share is drawn only where the phone has a share sheet', () => {
  assert.match(versus, /function canShare\(\) \{\s*return typeof globalThis\.navigator\?\.share === 'function';/);
  assert.match(room, /\$\{canShare\(\) \? `<button id="vs-send"/);
  // A dare and the link to the room: nothing about the player.
  assert.match(room, /navigator\.share\(\{ text: t\('Think you can beat me\? Prove it in my Sort Quiz duel\.'\), url: link \}\)/);
});

test('the room says how the other player joins, until they have', () => {
  const how = room.slice(room.indexOf('<div class="vs-join-how">'), room.indexOf('<p class="notice" id="vs-error"'));
  assert.ok(how.length > 0, 'no steps');
  assert.equal((how.match(/<li>/g) ?? []).length, 3);
  assert.match(room, /\$\{full \? '' : `<div class="vs-join-how">/);
});

test('the duel bar has a face at each end and calls the player "You"', () => {
  assert.match(tug, /<span class="vs-tug-you">\$\{face\(state\.you\)\}<b>\$\{esc\(t\('You'\)\)\}<\/b>/);
  assert.match(tug, /<b>\$\{esc\(state\.opponent\.username\)\}<\/b>\$\{face\(state\.opponent\)\}<\/span>/);
  // A screen reader still hears both names and both scores.
  assert.match(tug, /`\$\{state\.you\.username\} \$\{state\.you\.score\}, \$\{state\.opponent\.username\} \$\{state\.opponent\.score\}`/);
});

test('a tie is said in words a player uses', () => {
  assert.match(tug, /where\.key === 'level'\s*\? t\('Tied so far'\)/);
  assert.doesNotMatch(tug, /t\('Level'\)/);
});

test('nothing here loops', () => {
  const block = html.slice(html.indexOf('/* Versus, friendlier'), html.indexOf('.vs-tug-names .vs-face {'));
  assert.doesNotMatch(block, /animation/);
});

test('every new string has its Spanish', () => {
  for (const key of ['Copy link', 'Share', 'Copied. Paste it to your opponent.', 'Could not copy. Read the code out instead.',
    'Think you can beat me? Prove it in my Sort Quiz duel.', 'How they join', 'Send them the link, or read out the code',
    'The link opens this room once they log in', 'That duel link is not open any more. Ask for a new one, or create a room.', 'You start the duel when both are in', 'Tied so far']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
});
