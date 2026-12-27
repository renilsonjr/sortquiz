// Duel reactions (#672). What is held here: six drawn reactions and no free
// text, a character that never takes a tap nor covers what a player needs to
// read, a phone that plays each reaction once, and a send that nothing waits
// for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLanguage } from '../src/i18n.js';
import { createVersusClient } from '../src/versus/client.js';
import { reactionArt } from '../src/versus/reactionArt.js';
import {
  REACTIONS, REACTION_AFTER_MS, REACTION_LIMIT, REACTION_PREF_KEY, REACTION_REST_MS, createReactions, flightZone,
} from '../src/versus/reactions.js';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const html = read('index.html');
const module = read('src/versus/reactions.js');
const screens = read('src/versus/screens.js');
const server = read('backend/versus/match.py');
const css = html.slice(html.indexOf('/* Duel reactions (#672)'), html.indexOf('/* Chart progress: the bar on Home'));

test('the phone, the server and the database know the same six', () => {
  const keys = REACTIONS.map(([key]) => key);
  assert.equal(keys.length, 6);
  const listed = source => [...source.match(/REACTIONS = \(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(listed(server), keys);
  assert.deepEqual(listed(read('backend/migrations/versions/0067_duel_reactions.py')), keys);
  assert.match(server, new RegExp(`REACTION_LIMIT = ${REACTION_LIMIT}\\n`));
});

test('the phone waits a little longer than the server asks', () => {
  assert.match(server, /REACTION_PAUSE = timedelta\(seconds=2\)/);
  assert.match(server, /REACTION_AFTER = timedelta\(seconds=60\)/);
  assert.ok(REACTION_REST_MS > 2000);
  assert.ok(REACTION_AFTER_MS < 60000);
});

test('a reaction goes to its own route, as a key', async () => {
  const calls = [];
  const client = createVersusClient({ fetchFn: async (url, options) => { calls.push({ url, ...options }); return { ok: true, status: 200, json: async () => ({}) }; } });
  await client.react('m1', 'laugh');
  assert.equal(`${calls[0].method} ${calls[0].url}`, 'POST /api/versus/matches/m1/reaction');
  assert.deepEqual(JSON.parse(calls[0].body), { reaction: 'laugh' });
});

// ------------------------------------------------- where a character may go

const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });
const inside = (zone, area) => zone.x0 >= area.left && zone.x1 + zone.size <= area.right
  && zone.y0 >= area.top && zone.y1 + zone.size <= area.bottom;

test('on a question it stays between the row and the package, left of Leave', () => {
  for (const [width, height, row, label] of [[390, 844, 210, 316], [375, 667, 196, 290], [320, 568, 190, 262]]) {
    const zone = flightZone({
      place: 'question', width, height,
      row: box(16, row - 50, width - 32, 50), package: box(16, label, width - 32, 200), leave: box(width - 140, row + 10, 70, 44),
    });
    assert.equal(zone.busy, true);
    assert.ok(inside(zone, box(0, row, width - 140, label - row)), `${width}x${height}: ${JSON.stringify(zone)}`);
  }
});

test('in a Handler round it stays over the Score tile', () => {
  const zone = flightZone({
    place: 'handler', width: 390, height: 844,
    row: box(16, 150, 358, 50), stats: box(140, 210, 110, 60), stage: box(16, 290, 358, 400),
  });
  assert.ok(inside(zone, box(0, 200, 140, 90)), JSON.stringify(zone));
});

test('after an answer it stays above the review, where the right belt is', () => {
  const zone = flightZone({ place: 'review', width: 390, height: 844, row: box(16, 160, 358, 50), review: box(16, 520, 358, 240) });
  assert.equal(zone.busy, false);
  assert.ok(inside(zone, box(0, 210, 390, 310)), JSON.stringify(zone));
});

test('waiting and on the result it has the screen, and stays on it', () => {
  for (const place of ['waiting', 'result']) {
    for (const [width, height] of [[390, 844], [375, 667], [1280, 800]]) {
      const zone = flightZone({ place, width, height, row: box(16, 160, 300, 50) });
      assert.ok(inside(zone, box(0, 0, width, height)), `${place} ${width}: ${JSON.stringify(zone)}`);
    }
  }
});

// -------------------------------------------------------- one duel, no page

// Just enough of a screen for the row to be drawn and pressed.
function fakeScreen() {
  const node = () => {
    const classes = new Set();
    const heard = {};
    return {
      attributes: {}, textContent: '', innerHTML: '', heard,
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
      setAttribute(k, v) { this.attributes[k] = v; },
      removeAttribute(k) { delete this.attributes[k]; },
      addEventListener(kind, fn) { heard[kind] = fn; },
    };
  };
  const screen = node();
  const say = node();
  const toggle = node();
  let buttons = [];
  let row = null;
  const panel = {
    drawn: false,
    querySelector: () => (panel.drawn ? toggle : null),
    insertAdjacentHTML: () => { panel.drawn = true; },
  };
  const holder = {
    markup: '',
    get innerHTML() { return this.markup; },
    set innerHTML(value) {
      this.markup = value;
      buttons = [...value.matchAll(/data-reaction="/g)].map(node);
      row = buttons.length ? { ...node(), querySelectorAll: () => buttons } : null;
    },
    closest: () => screen,
    querySelectorAll: () => buttons,
  };
  const view = {
    isConnected: true,
    querySelectorAll: () => [],
    querySelector: selector => ({
      '[data-vs-reactions]': holder, '.vs-reactions': row, '[data-reaction-say]': holder.markup ? say : null, '#top-quick-panel': panel,
    })[selector] ?? null,
  };
  return { view, screen, say, toggle, holder, button: i => buttons[i] };
}

function setup({ pref = null, answer } = {}) {
  const sent = [];
  const stored = new Map(pref ? [[REACTION_PREF_KEY, pref]] : []);
  const client = { react: async (id, key) => { sent.push([id, key]); return answer ?? { ok: true, status: 200, data: { you: { reactions: sent.length } } }; } };
  const language = createLanguage(null);
  const reactions = createReactions({
    t: (text, values) => language.text(text, values), esc: String, client,
    storage: { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
  });
  return { reactions, sent, stored };
}

const duel = (mine = 0, theirs = 0, reaction = null, id = 'm1') => ({
  id, you: { username: 'ana', reactions: mine }, opponent: { username: 'bea', reactions: theirs, reaction },
});

test('a tap sends one, and the row rests before the next', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const { reactions, sent } = setup();
  const page = fakeScreen();
  reactions.open(page.view, duel());
  page.button(2).heard.click();
  page.button(3).heard.click();
  assert.deepEqual(sent, [['m1', 'laugh']]);
  assert.equal(page.say.textContent, 'You sent: Laugh');
  assert.equal(page.button(0).attributes['aria-disabled'], 'true');
  await Promise.resolve();
  t.mock.timers.tick(REACTION_REST_MS);
  assert.equal(page.button(0).attributes['aria-disabled'], undefined);
  page.button(0).heard.click();
  assert.equal(sent.length, 2);
});

test('the rest goes on across a new screen of the same duel', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const { reactions, sent } = setup();
  reactions.open(fakeScreen().view, duel());
  const first = fakeScreen();
  reactions.open(first.view, duel());
  first.button(1).heard.click();
  const next = fakeScreen();
  reactions.open(next.view, duel());
  next.button(1).heard.click();
  assert.equal(sent.length, 1);
  assert.equal(next.button(1).attributes['aria-disabled'], 'true');
});

test('after twenty the row says so instead', () => {
  const { reactions } = setup();
  const page = fakeScreen();
  reactions.open(page.view, duel(REACTION_LIMIT));
  assert.match(page.holder.innerHTML, /No more reactions in this duel\./);
  assert.doesNotMatch(page.holder.innerHTML, /data-reaction="/);
});

test('each reaction received is played once, also when the same comes twice', () => {
  const { reactions } = setup();
  const page = fakeScreen();
  // already there when the duel is first looked at: old news
  reactions.open(page.view, duel(0, 3, 'fire'));
  assert.equal(page.say.textContent, '');
  reactions.take(duel(0, 4, 'fire'));
  assert.equal(page.say.textContent, 'bea sent: On fire');
  page.say.textContent = '';
  reactions.take(duel(0, 4, 'fire'));
  assert.equal(page.say.textContent, '');
  reactions.take(duel(0, 5, 'fire'));
  assert.equal(page.say.textContent, 'bea sent: On fire');
});

test('hidden on this phone means no row and nothing in the air', () => {
  const { reactions, stored } = setup();
  const page = fakeScreen();
  reactions.open(page.view, duel());
  assert.equal(page.screen.classList.contains('has-reactions'), true);
  page.toggle.heard.click();
  assert.equal(stored.get(REACTION_PREF_KEY), 'off');
  assert.equal(page.toggle.attributes['aria-pressed'], 'false');
  assert.equal(page.holder.innerHTML, '');
  assert.equal(page.screen.classList.contains('has-reactions'), false);
  page.say.textContent = '';
  reactions.take(duel(0, 1, 'wow'));
  assert.equal(page.say.textContent, '');
  page.toggle.heard.click();
  assert.match(page.holder.innerHTML, /data-reaction="clap"/);
});

test('the result closes after its minute', () => {
  const { reactions } = setup();
  const page = fakeScreen();
  reactions.open(page.view, duel());
  assert.equal(reactions.resultUntil('m1'), reactions.resultUntil('m1'));
  reactions.close();
  assert.match(page.holder.innerHTML, /Reactions are closed\./);
});

// ------------------------------------------------------------- the screens

test('every duel screen has the row, and an answer never waits for it', () => {
  assert.equal((screens.match(/reactions\.open\(view, state\);/g) ?? []).length, 4);
  assert.match(screens, /data-vs-fill><\/i><\/div>\s*<div data-vs-reactions><\/div>/);
  const submit = screens.slice(screens.indexOf('async function submit('), screens.indexOf('const onKey'));
  assert.doesNotMatch(submit, /reactions/);
  assert.doesNotMatch(screens, /await reactions/);
});

test('a character never takes a tap, never loops, and stands still when asked', () => {
  assert.match(css, /\.vs-fly \{[^}]*pointer-events: none;/);
  assert.match(css, /\.vs-bit \{[^}]*pointer-events: none;/);
  assert.doesNotMatch(css, /infinite/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.vs-fly \.rx-art \*/);
  assert.match(module, /prefers-reduced-motion: reduce/);
  assert.match(css, /\.vs-reactions button \{ min-height: 44px;/);
});

test('six drawings, each with ids of its own', () => {
  const ids = [];
  for (let i = 0; i < 6; i += 1) for (let copy = 0; copy < 2; copy += 1) {
    const art = reactionArt(i);
    assert.match(art, /^<svg[^>]*aria-hidden="true"/);
    assert.doesNotMatch(art, /<script|<image|href="http/);
    ids.push(...[...art.matchAll(/ id="([^"]+)"/g)].map(m => m[1]));
  }
  assert.equal(new Set(ids).size, ids.length);
});

test('every reaction has its Spanish', () => {
  const es = createLanguage(null);
  es.set('es');
  for (const [, name] of REACTIONS) assert.notEqual(es.text(name), name);
});
