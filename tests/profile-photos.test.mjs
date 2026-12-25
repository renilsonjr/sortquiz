// A player's own photo as their icon: what may be picked, the crop, and
// where it is drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { avatarEmoji, isPhoto, showPhotos } from '../src/avatars.js';
import {
  PHOTO_BYTES_MAX, PHOTO_FILE_MAX, PHOTO_SIDE, cropSquare, fileProblem, sizeProblem,
} from '../src/profilePhoto.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const PHOTO = `p${'ab1'.repeat(5)}`;

test('only JPG, PNG and WebP up to 10 MB may be picked', () => {
  for (const type of ['image/jpeg', 'image/png', 'image/webp']) assert.equal(fileProblem({ type, size: 5 }), '');
  for (const type of ['image/gif', 'image/svg+xml', 'video/mp4', 'image/heic', '', undefined]) {
    assert.match(fileProblem({ type, size: 5 }), /JPG, PNG or WebP/, String(type));
  }
  assert.equal(fileProblem({ type: 'image/png', size: PHOTO_FILE_MAX }), '');
  assert.match(fileProblem({ type: 'image/png', size: PHOTO_FILE_MAX + 1 }), /10 MB/);
  assert.equal(sizeProblem(256, 900), '');
  assert.match(sizeProblem(255, 900), /too small/);
});

test('the crop is a square that stays inside the photo and is never stretched', () => {
  assert.deepEqual(cropSquare({ width: 1000, height: 600 }), { x: 500, y: 300, zoom: 1, most: 600 / 256, side: 600, left: 200, top: 0 });
  for (const [x, y] of [[-999, -999], [9999, 9999]]) {
    const crop = cropSquare({ width: 1000, height: 600, zoom: 2, x, y });
    assert.ok(crop.left >= 0 && crop.top >= 0);
    assert.ok(crop.left + crop.side <= 1000 && crop.top + crop.side <= 600);
  }
  assert.equal(cropSquare({ width: 300, height: 300, zoom: 4 }).side, PHOTO_SIDE);
  assert.equal(cropSquare({ width: 5000, height: 5000, zoom: 99 }).zoom, 4);
});

test('the phone and the server agree on the limits', () => {
  const server = read('../backend/auth/profile_photos.py');
  assert.match(server, new RegExp(`SIDE = ${PHOTO_SIDE}\\n`));
  assert.equal(Number(server.match(/MAX_BYTES = ([\d_]+)/)[1].replace('_', '')), PHOTO_BYTES_MAX);
  // base64 of the largest photo fits in the body every request is held to
  assert.ok(Math.ceil(PHOTO_BYTES_MAX / 3) * 4 < 60_000);
});

test('a photo is drawn for a signed-in player only, and only from an id', () => {
  showPhotos(false);
  assert.equal(avatarEmoji(PHOTO), '');
  showPhotos(true);
  assert.match(avatarEmoji(PHOTO), /^<img class="avatar-photo" src="\/api\/profile-photos\/pab1ab1ab1ab1ab1" alt=""/);
  assert.match(avatarEmoji(PHOTO, '"><b>'), /alt="&#34;&#62;&#60;b&#62;"/);
  assert.equal(avatarEmoji('fox'), '🦊');
  for (const bad of ['p"onerror=alert(1)', `${PHOTO}f`, 'pig-', null]) {
    assert.equal(isPhoto(bad), false);
    assert.equal(avatarEmoji(bad), '');
  }
  assert.equal(isPhoto('panda'), false);
  showPhotos(false);
});

test('photos follow the session: on when it starts, off when it ends', () => {
  const app = read('../src/app.js');
  assert.match(app, /function setSession\(account\) \{\n  session = account;\n  showPhotos\(signedIn\(\)\);/);
  assert.match(app, /session = null;\n  showPhotos\(false\);/);
});

test('every sentence the crop can answer with has Spanish', () => {
  const i18n = read('../src/i18n.js');
  const said = [...read('../src/profilePhoto.js').matchAll(/'([A-Z][^'\n]+\.)'/g)].map((m) => m[1]);
  const server = [...read('../backend/auth/profile_photos.py').matchAll(/PhotoError\("([^"]+\.)"/g)].map((m) => m[1]);
  assert.ok(said.length >= 5 && server.length >= 4);
  for (const words of [...said, ...server]) assert.ok(i18n.includes(`'${words}': '`), `no Spanish for: ${words}`);
});
