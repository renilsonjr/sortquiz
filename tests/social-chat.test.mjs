// The chat inside Sort Social (#667).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRoom, messageKey, MESSAGE_MAX, CHAT_POLL_MS } from '../src/socialChat.js';
import { createLanguage } from '../src/i18n.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const chat = read('../src/socialChat.js');
const screens = read('../src/supervisorScreens.js');
const page = (ids, more = false) => ({ messages: ids.map((id) => ({ id })), more });
const ids = (room) => room.list().map((message) => message.id);

test('the newest page brings what arrived and takes away what was removed', () => {
  const room = createRoom();
  room.newest(page([1, 2, 3]));
  room.newest(page([1, 3, 4]));
  assert.deepEqual(ids(room), [1, 3, 4]);
  room.newest(page([]));
  assert.deepEqual(ids(room), []);
});

test('earlier messages stay while the newest page moves on', () => {
  const room = createRoom();
  room.newest(page([5, 6, 7], true));
  room.older(page([2, 3, 4], true));
  room.newest(page([6, 7, 8], true));
  assert.deepEqual(ids(room), [2, 3, 4, 5, 6, 7, 8]);
  room.older(page([1], false));
  room.newest(page([7, 8, 9], true));
  assert.equal(room.more(), false, 'the beginning was reached and stays reached');
});

test('a phone that slept through more than a page starts over instead of hiding a hole', () => {
  const room = createRoom();
  room.newest(page([1, 2, 3], false));
  room.newest(page([20, 21, 22], true));
  assert.deepEqual(ids(room), [20, 21, 22]);
  assert.equal(room.more(), true);
});

test('a message sent or removed here shows at once', () => {
  const room = createRoom();
  room.newest(page([1, 2]));
  room.add({ id: 3 });
  room.drop(1);
  assert.deepEqual(ids(room), [2, 3]);
});

test('every message has a name of its own, also where randomUUID is missing', () => {
  const plain = { getRandomValues: (bytes) => globalThis.crypto.getRandomValues(bytes) };
  for (const source of [globalThis.crypto, plain]) {
    const [one, two] = [messageKey(source), messageKey(source)];
    assert.match(one, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.notEqual(one, two);
  }
});

test('nothing a person typed is ever put on the page as markup', () => {
  for (const raw of ['${message.body}', '${message.author}', '${item.body}', '${mine.text}']) {
    assert.ok(!chat.includes(raw), `unescaped ${raw}`);
  }
  assert.match(chat, /\$\{esc\(message\.body\)\}/);
  assert.match(chat, /\$\{esc\(item\.body\)\}/);
  // the new message is announced as text
  assert.match(chat, /heard\.textContent = /);
});

test('the limits on the page match the ones the server keeps', () => {
  assert.match(read('../backend/auth/social_chat.py'), new RegExp(`^MESSAGE_MAX = ${MESSAGE_MAX}$`, 'm'));
  assert.match(chat, /maxlength="\$\{MESSAGE_MAX\}"/);
});

test('it asks only while it is on screen and the phone is awake', () => {
  assert.equal(CHAT_POLL_MS, 5000);
  assert.match(chat, /if \(busy \|\| document\.hidden\) return;/);
  assert.match(chat, /if \(view\.isConnected\) refresh\(\);\s*else \{ clearInterval\(timer\);/);
});

test('trying again sends the same message under the same name', () => {
  assert.match(chat, /apiSend\('POST', PATH, \{ body: item\.body, key: item\.key \}\)/);
  assert.match(chat, /if \(item\) deliver\(item\);/);
});

test('Social opens on the chat, and what happens to a post goes back to the posts', () => {
  assert.match(screens, /const showSocial = \(\{ back = null \} = \{\}\) => chat\.showChat\(\{ back \}\);/);
  const remove = screens.slice(screens.indexOf('function confirmRemove('));
  assert.doesNotMatch(remove, /showSocial\(\{/);
});

test('the privacy page says what the chat keeps and for how long', () => {
  assert.match(read('../assets/privacy/privacy-en.html'), /Sort Social chat messages: 30 days/);
  assert.match(read('../assets/privacy/privacy-es.html'), /Mensajes del chat de Sort Social: 30 días/);
  assert.match(read('../backend/auth/social_chat.py'), /^RETENTION_DAYS = 30$/m);
});

test('moving between the tabs does not touch who a post is for', () => {
  assert.doesNotMatch(screens, /querySelectorAll\('\.sv-seg-btn'\)/);
  assert.equal(screens.match(/querySelectorAll\('\[data-visibility\]'\)/g).length, 2);
});

test('the names a screen reader hears scroll with the room, and do not stretch the page', () => {
  assert.match(read('../index.html'), /\.ch-list \{ position: relative;/);
});

test('the chat speaks Spanish', () => {
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Write a message'), 'Escribe un mensaje');
  assert.equal(es.text('Not sent. Try again'), 'No se envió. Reintentar');
});
