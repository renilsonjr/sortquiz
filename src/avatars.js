// What a player's icon draws (issue #272).
//
// A new icon is a photo of the player's own (src/profilePhoto.js). The
// animals are the icons of Season 1: nobody can choose one any more, and
// each account keeps the one it was using on 2026-12-25.
//
// The account stores the key; this is the only place that turns a key into
// something to draw. A key the server does not know never gets here, and a
// key this file does not know draws nothing rather than a broken glyph.
//
// The owner approved an all-animal set on 2026-11-22 and added ten more
// on 2026-11-25: full-colour glyphs of similar weight on every phone, where
// a star or a bolt would render flat and smaller beside them. New icons go
// at the end, so nothing already chosen moves. The keys and their order match
// backend/auth/avatars.py, and tests/avatar-list.test.mjs holds them to it.
export const AVATARS = [
  ['fox', '🦊'],
  ['panda', '🐼'],
  ['lion', '🦁'],
  ['frog', '🐸'],
  ['owl', '🦉'],
  ['octopus', '🐙'],
  ['bee', '🐝'],
  ['dinosaur', '🦖'],
  ['turtle', '🐢'],
  ['butterfly', '🦋'],
  ['penguin', '🐧'],
  ['deer', '🦌'],
  ['fish', '🐟'],
  ['raccoon', '🦝'],
  ['caterpillar', '🐛'],
  // added 2026-11-25
  ['pig', '🐷'],
  ['rabbit', '🐰'],
  ['dog', '🐶'],
  ['hedgehog', '🦔'],
  ['squirrel', '🐿️'],
  ['cat', '🐱'],
  ['bear', '🐻'],
  ['unicorn', '🦄'],
  ['tabby', '🐈'],
  ['giraffe', '🦒'],
];

const BY_KEY = new Map(AVATARS);

// An approved photo's id. The server makes it; it is not a word on the list.
const PHOTO_KEY = /^p[0-9a-f]{15}$/;

// A guest sees initials: photos are for people with an account, and the
// server refuses a guest the picture (app.js says which this is).
let photosShown = false;
export function showPhotos(on) {
  photosShown = Boolean(on);
}

export function isPhoto(key) {
  return PHOTO_KEY.test(key ?? '');
}

// What to draw for a key, as markup, or '' when the player has none. Callers
// fall back to the initial letter they already show, so nobody is given an
// icon they did not pick. Nothing a player typed is ever in it.
export function avatarEmoji(key, alt = '') {
  if (isPhoto(key)) {
    const said = String(alt).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
    return photosShown ? `<img class="avatar-photo" src="/api/profile-photos/${key}" alt="${said}" width="64" height="64" draggable="false">` : '';
  }
  return BY_KEY.get(key) ?? '';
}
