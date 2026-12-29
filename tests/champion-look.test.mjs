// The Season 1 winners' animated profile (owner, 2026-12-28).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const { modules: [champion, scenes], cleanup } = await loadAppModules(
  ['src/championLook.js', 'src/championScenes.js']);
test.after(cleanup);
const { SCENES, COLORS, TITLES, MOTIONS, CROWNS } = champion;
const keys = (list) => list.map(([key]) => key);
const LOOK = 'dragon-1-legend-calm-crown';
const words = { t: (text) => text, esc: (text) => String(text).replace(/</g, '&lt;') };

test('the choices are the ones the server accepts', () => {
  const python = read('backend/auth/champions.py');
  const listed = (name) => [...python.match(new RegExp(`^${name} = \\((.*)\\)$`, 'm'))[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(keys(SCENES), listed('SCENES'));
  assert.deepEqual(COLORS, listed('COLORS'));
  assert.deepEqual(keys(TITLES), listed('TITLES'));
  assert.deepEqual(keys(MOTIONS), listed('MOTIONS'));
  assert.deepEqual(keys(CROWNS), listed('CROWNS'));
});

test('a look is read back the way it was written, and nothing else is a look', () => {
  assert.equal(champion.lookText(champion.parseLook(LOOK)), LOOK);
  for (const bad of [null, undefined, '', 'dragon', 'dragon-9-legend-calm-crown', `${LOOK}-x`]) {
    assert.equal(champion.parseLook(bad), null);
    assert.equal(champion.ringClass(bad), '');
    assert.equal(champion.lookStyle(bad), '');
    assert.equal(champion.lookTitle(bad, words.t), '');
    assert.equal(champion.headMarkup(bad, words, { name: 'A', face: '' }), '');
  }
});

test('the header says the title and the name, and the name cannot carry markup', () => {
  const html = champion.headMarkup(LOOK, words, { name: '<b>dock', face: 'F', tag: 'Tag #AB', main: true });
  assert.match(html, /Belt Legend/);
  assert.match(html, /<h1 class="champ-name" id="profile-name">&lt;b>dock<\/h1>/);
  assert.match(html, /class="champ-crown"/);
  assert.doesNotMatch(champion.headMarkup('ink-0-master-full-plain', words, { name: 'x', face: '' }), /champ-crown|<h1/);
});

test('the title on the accent can be read, in every color of every scene', () => {
  const light = (hex) => {
    const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(full.slice(at, at + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const scene of keys(SCENES)) for (const color of COLORS) {
    const [accent] = champion.palette(`${scene}-${color}-champion-full-plain`);
    const ratio = (light(accent) + 0.05) / (light('#120a04') + 0.05);
    assert.ok(ratio >= 4.5, `${scene} ${color}: ${ratio.toFixed(2)}`);
  }
});

// a canvas that notes what was drawn on it
function canvas() {
  const calls = [];
  const gradient = { addColorStop(at, color) { assert.ok(at >= 0 && at <= 1 && color); } };
  const context = new Proxy({}, {
    get: (target, name) => {
      if (name in target) return target[name];
      if (String(name).startsWith('create')) return () => gradient;
      return (...args) => {
        for (const arg of args) if (typeof arg === 'number') assert.ok(Number.isFinite(arg), `${String(name)}(${args})`);
        calls.push([String(name), ...args].join());
      };
    },
    set: (target, name, value) => { target[name] = value; calls.push(`${String(name)}=${value}`); return true; },
  });
  return { calls, width: 0, height: 0, getContext: () => context };
}
const drawn = (look, t, width = 390) => {
  const pair = [canvas(), canvas()];
  scenes.drawScene(pair, look, t, width);
  return pair.map((one) => one.calls.join('\n')).join('\n--\n');
};

test('every scene draws in every color, moves, and draws a moment the same way twice', () => {
  for (const scene of keys(SCENES)) {
    for (const color of COLORS) {
      const look = `${scene}-${color}-champion-full-plain`;
      assert.ok(drawn(look, 6).length > 500, look);
      assert.equal(drawn(look, 6), drawn(look, 6), look);
      assert.notEqual(drawn(look, 6), drawn(look, 6.5), look);
    }
    for (const width of [225, 320, 900]) for (const t of [0, 3.3, 61, 3600]) drawn(`${scene}-0-champion-full-plain`, t, width);
  }
});

test('only a winner’s profile fetches the drawing', () => {
  const profile = read('src/profileScreens.js');
  assert.match(profile, /import\('\.\/championEditor\.js'\)/);
  assert.doesNotMatch(profile, /^import .*champion(Editor|Scenes)/m);
  assert.doesNotMatch(read('index.html'), /modulepreload" href="src\/champion(Editor|Scenes)/);
});

test('the leaderboard shows a champion to everyone', () => {
  const app = read('src/app.js');
  const board = app.slice(app.indexOf('function boardPodium'), app.indexOf('async function fillLeaderboard') + 9000);
  assert.equal(board.match(/ringClass\(row\.champion\)/g)?.length, 2, 'the podium and the list');
  assert.equal(board.match(/lookStyle\(row\.champion\)/g)?.length, 2);
  assert.match(board, /lookTitle\(row\.champion, t\)/);
});

test('it stands still for a phone that asks for less motion', () => {
  const page = read('index.html');
  assert.match(page, /prefers-reduced-motion: reduce\) \{\s*\.champ-ring::before, \.champ-crown, \.champ-name \{ animation: none/);
  assert.match(read('src/championScenes.js'), /prefers-reduced-motion: reduce/);
});

test('every word has its Spanish', () => {
  const spanish = read('src/i18n.js');
  const used = [read('src/championEditor.js'), read('src/championLook.js')].join('\n');
  const said = [...used.matchAll(/\bt\('((?:[^'\\]|\\.)+)'\)/g)].map((m) => m[1]);
  const names = [...SCENES, ...TITLES, ...MOTIONS, ...CROWNS].map(([, name]) => name);
  assert.ok(said.length > 5);
  for (const text of [...said, ...names, 'Change my look']) {
    assert.ok(spanish.includes(`'${text}':`) || spanish.includes(`"${text}":`), text);
  }
});
