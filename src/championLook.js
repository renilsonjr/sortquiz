// What a Season 1 winner chose for their profile (owner, 2026-12-28), as the
// screens read it: the profile card, its editor and the leaderboard.
//
// The server sends a look, `scene-color-title-motion-crown`, only for the
// three who won Season 1 (backend/auth/champions.py). The lists below match
// the server's; tests/champion-look.test.mjs holds them to it. The animated
// drawing is in championScenes.js, which only a winner's profile fetches.

// Each scene's three colors: the accent, its light, its deep tone, the ground.
const PALETTES = {
  form: [['#ffb52e', '#fff1b8', '#e2410f', '#3a0703'], ['#4cc4ff', '#e6fbff', '#2356f0', '#040b3a'], ['#d774ff', '#fbe6ff', '#8a1fe0', '#1c0538']],
  moon: [['#ff9ecb', '#ffe9f4', '#7a3a8f', '#0c0a2c'], ['#8fd8ff', '#f0fbff', '#2f5fa6', '#040d29'], ['#ffb27a', '#fff0d8', '#a83a4a', '#1c0620']],
  neon: [['#22e6ff', '#d6fbff', '#ff2f92', '#0a0626'], ['#b6ff3c', '#f3ffd6', '#18c98b', '#03140f'], ['#ff8a2a', '#ffe7c2', '#ff2f55', '#1d0510']],
  ink: [['#ff3b30', '#ffffff', '#111111', '#f6f1e6'], ['#ffc400', '#ffffff', '#111111', '#fbf6e4'], ['#2f7bff', '#ffffff', '#0b1020', '#eef3fb']],
  dragon: [['#45e0b8', '#eafff6', '#0d6b66', '#04211f'], ['#ff7a59', '#fff0e0', '#8a1f3a', '#240714'], ['#8ea6ff', '#f0f3ff', '#3a3fa8', '#0a0c30']],
};
export const SCENES = [
  ['form', 'Final Form'], ['moon', 'Moon Blossom'], ['neon', 'Neon Belt'],
  ['ink', 'Ink Hero'], ['dragon', 'Parcel Dragon'],
];
export const TITLES = [['champion', 'Season 1 Champion'], ['legend', 'Belt Legend'], ['master', 'ZIP Master']];
export const MOTIONS = [['full', 'Full'], ['calm', 'Calm'], ['still', 'Still']];
export const CROWNS = [['plain', 'No crown'], ['crown', 'Crown']];
export const COLORS = ['0', '1', '2'];

const has = (list, key) => list.some(([name]) => name === key);

// The five choices, or null for anything that is not a look.
export function parseLook(look) {
  const [scene, color, title, motion, crown, more] = String(look ?? '').split('-');
  const good = has(SCENES, scene) && COLORS.includes(color) && has(TITLES, title)
    && has(MOTIONS, motion) && has(CROWNS, crown) && more === undefined;
  return good ? { scene, color, title, motion, crown } : null;
}

export function lookText({ scene, color, title, motion, crown }) {
  return [scene, color, title, motion, crown].join('-');
}

export function palette(look) {
  const chosen = parseLook(look);
  return chosen ? PALETTES[chosen.scene][Number(chosen.color)] : null;
}

// The look's colors as CSS variables, for a style attribute.
export function lookStyle(look) {
  const colors = palette(look);
  if (!colors) return '';
  const [accent, light, deep, ground] = colors;
  // the manga page's ground is paper; its card is the ink
  const base = parseLook(look).scene === 'ink' ? '#141414' : ground;
  return `--champ-a:${accent};--champ-b:${light};--champ-c:${deep};--champ-d:${base}`;
}

export function lookTitle(look, t) {
  const chosen = parseLook(look);
  return chosen ? t(TITLES.find(([key]) => key === chosen.title)[1]) : '';
}

// The classes of a ring in the look's colors; '' for everybody else.
export function ringClass(look) {
  const chosen = parseLook(look);
  if (!chosen) return '';
  return ` champ-ring${chosen.motion === 'still' ? ' champ-still' : ''}`;
}

const CROWN = `<svg class="champ-crown" viewBox="0 0 46 30" aria-hidden="true"><path d="M4 27 1 8l12 8L23 1l10 15 12-8-3 19z" fill="#ffc93c" stroke="#5a3200" stroke-width="2" stroke-linejoin="round"/><circle cx="23" cy="19" r="3.4" fill="#ff3b5c"/><path d="M7 23h32" stroke="#fff1b8" stroke-width="2"/></svg>`;

// The animated header: the scene, the photo, the title and the name. `face`
// is markup the caller made safe; `name` and `tag` are plain text. `main` is
// the profile itself, whose name is the screen's heading.
export function headMarkup(look, { t, esc }, { name, face, tag = '', main = false }) {
  const chosen = parseLook(look);
  if (!chosen) return '';
  return `<div class="champ-head champ-${chosen.scene}${chosen.motion === 'still' ? ' champ-still' : ''}">
          <canvas aria-hidden="true"></canvas>
          <div class="champ-who">
            <div class="champ-face${ringClass(look)}" aria-hidden="true"><span class="champ-av"${main ? ' id="profile-avatar-mark"' : ''}>${face}</span>${chosen.crown === 'crown' ? CROWN : ''}<i>S1</i></div>
            <div class="champ-text">
              <span class="champ-title">${esc(lookTitle(look, t))}</span>
              ${main ? `<h1 class="champ-name" id="profile-name">${esc(name)}</h1>
              <p class="champ-tag" id="profile-tag">${esc(tag)}</p>` : `<p class="champ-name">${esc(name)}</p>`}
            </div>
          </div>
          <canvas class="champ-front" aria-hidden="true"></canvas>
        </div>`;
}
