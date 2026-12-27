// Duel invitations and the rematch (#674). What is held here: which screens
// ask for challenges, that leaving a wait takes the challenge back, and that
// the player who asked cannot tell "turned off" from "did not answer".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createVersusClient } from '../src/versus/client.js';
import { INVITE_POLL_MS, REMATCH_LISTEN_MS, REMATCH_POLL_MS, clockLeft, createInvites } from '../src/versus/invites.js';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const app = read('src/app.js');
const module = read('src/versus/invites.js');
const screens = read('src/versus/screens.js');
const html = read('index.html');

test('each call goes to its own route', async () => {
  const calls = [];
  const client = createVersusClient({ fetchFn: async (url, options) => { calls.push([`${options.method} ${url.replace('/api/versus', '')}`, options.body && JSON.parse(options.body)]); return { ok: true, status: 200, json: async () => ({}) }; } });
  await client.invites();
  await client.invitePeople();
  await client.findPlayer('Bea');
  await client.sendInvite('Bea', 'quiz');
  await client.sendInvite('Bea', 'handler', true);
  await client.acceptInvite('i1');
  await client.declineInvite('i1');
  await client.closeMissed('i1');
  await client.invitePreferences();
  await client.setInvites(false);
  await client.stopInvites('Bea');
  await client.allowInvites('Bea');
  assert.deepEqual(calls, [
    ['GET /invites', undefined],
    ['GET /invites/people', undefined],
    ['POST /invites/find', { username: 'Bea' }],
    ['POST /invites', { username: 'Bea', game: 'quiz', rematch: false }],
    ['POST /invites', { username: 'Bea', game: 'handler', rematch: true }],
    ['POST /invites/i1/accept', undefined],
    ['POST /invites/i1/decline', undefined],
    ['POST /invites/i1/close', undefined],
    ['GET /invites/preferences', undefined],
    ['PUT /invites/preferences', { on: false }],
    ['POST /invites/stop', { username: 'Bea' }],
    ['POST /invites/allow', { username: 'Bea' }],
  ]);
});

test('the clock counts down and never goes under zero', () => {
  assert.equal(clockLeft(300000, 0), '5:00');
  assert.equal(clockLeft(59001, 0), '1:00');
  assert.equal(clockLeft(8000, 0), '0:08');
  assert.equal(clockLeft(0, 5000), '0:00');
});

test('it asks every fifteen seconds, and every three for a minute on a result', () => {
  assert.deepEqual([INVITE_POLL_MS, REMATCH_POLL_MS, REMATCH_LISTEN_MS], [15000, 3000, 60000]);
  assert.match(read('backend/versus/invites.py'), /REMATCH_TTL = timedelta\(minutes=1\)/);
});

test('only Home, the lobby and a result ask for challenges', () => {
  assert.equal(app.match(/watchDuelInvites\(view\);/g).length, 1);
  assert.match(app, /if \(signedIn\(\)\) watchDuelInvites\(view\);/);
  assert.equal(read('src/supervisorScreens.js').match(/watchDuelInvites\(view\);/g).length, 1);
  assert.equal(screens.match(/invites\.watch\(view/g).length, 1);
  assert.equal(screens.match(/invites\.mountRematch\(/g).length, 1);
  const lobby = screens.slice(screens.indexOf('function showVersus('), screens.indexOf('async function joinInvite'));
  assert.match(lobby, /invites\.watch\(view/);
});

// The smallest page that can hold these screens: every view is connected
// until the next one replaces it, and buttons are found by what they say.
function page(answers) {
  let current = null;
  const log = [];
  const node = () => {
    const listeners = {};
    return {
      listeners, innerHTML: '', textContent: '', dataset: {}, hidden: false, disabled: false, classList: { toggle() {}, add() {} },
      addEventListener(name, work) { listeners[name] = work; },
      querySelector() { return null; }, querySelectorAll() { return []; },
    };
  };
  function labPage(markup, active, redraw) {
    if (current) current.isConnected = false;
    const parts = new Map();
    const view = {
      markup, redraw, isConnected: true,
      querySelector(selector) { if (!parts.has(selector)) parts.set(selector, node()); return parts.get(selector); },
      querySelectorAll() { return []; },
    };
    current = view;
    return view;
  }
  const client = new Proxy({}, { get: (_, name) => async (...args) => { log.push([name, ...args]); const answer = answers[name]; return typeof answer === 'function' ? answer(...args) : answer ?? { ok: true, status: 200, data: {} }; } });
  const invites = createInvites({
    labPage, client, language: { locale: 'en-US' }, t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]), esc: String,
    backLink: () => '', every: () => () => {}, face: () => '', gameIcon: () => '', GAME_NAME: { quiz: 'Quiz duel', handler: 'Handler duel' },
    showVersus: () => labPage('LOBBY'), showRoom: room => labPage(`ROOM ${room.id}`),
  });
  return { invites, log, labPage, node, screen: () => current, press: (selector) => current.querySelector(selector).listeners.click({ currentTarget: node() }) };
}

const ok = data => ({ ok: true, status: 200, data });
const waitingRoom = { id: 'r1', state: 'waiting', game: 'quiz', seconds_left: 60, match_id: null, invited: { username: 'Bea', answer: null } };
const state = { id: 'm1', game: 'quiz', opponent: { username: 'Bea' } };

// A slot whose one button is whatever was drawn last.
function slotOf(p) {
  const buttons = [];
  return {
    html: '',
    get innerHTML() { return this.html; },
    set innerHTML(markup) { this.html = markup; buttons.length = 0; for (const _ of markup.matchAll(/<button/g)) buttons.push(p.node()); },
    querySelector(selector) { return selector.includes(':disabled') ? buttons.find(b => b.disabled) ?? null : buttons[0] ?? null; },
    querySelectorAll(selector) { return selector === 'button' ? buttons : []; },
  };
}
const settle = async () => { for (let i = 0; i < 12; i += 1) await null; };

async function rematch(t, answers) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const p = page({ invites: ok({ invites: [] }), sendInvite: ok(waitingRoom), readRoom: ok(waitingRoom), ...answers });
  const view = p.labPage('RESULT');
  const slot = slotOf(p);
  p.invites.mountRematch(view, slot, state);
  await settle();
  return { ...p, view, slot };
}

test('a rematch waits, and a yes opens the room', async t => {
  let room = waitingRoom;
  const p = await rematch(t, { readRoom: () => ok(room) });
  p.slot.querySelector('button').listeners.click();
  await settle();
  assert.deepEqual(p.log.find(([name]) => name === 'sendInvite'), ['sendInvite', 'Bea', 'quiz', true]);
  assert.match(p.slot.html, /Waiting for Bea/);
  room = { ...waitingRoom, state: 'full' };
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(p.screen().markup, 'ROOM r1');
  t.mock.timers.tick(3000);
  await settle();
  assert.ok(!p.log.some(([name]) => name === 'leaveRoom'), 'a room both are in is not left');
});

test('a no and a silence read differently, and only those two', async t => {
  for (const [answer, words] of [['declined', /Bea can’t play right now/], [null, /No answer from Bea/]]) {
    t.mock.timers.reset();
    const p = await rematch(t, { readRoom: ok({ ...waitingRoom, state: 'closed', invited: { username: 'Bea', answer } }) });
    p.slot.querySelector('button').listeners.click();
    await settle();
    t.mock.timers.tick(1000);
    await settle();
    assert.match(p.slot.html, words);
    assert.match(p.slot.html, /Rematch/);
  }
});

test('both pressing at once goes straight to the one room', async t => {
  const p = await rematch(t, { sendInvite: ok({ ...waitingRoom, id: 'r9', state: 'full' }) });
  p.slot.querySelector('button').listeners.click();
  await settle();
  assert.equal(p.screen().markup, 'ROOM r9');
});

test('going to another screen takes the challenge back, a redraw does not', async t => {
  const p = await rematch(t, {});
  p.slot.querySelector('button').listeners.click();
  await settle();
  const redrawn = p.labPage('RESULT');
  const slot = slotOf(p);
  p.invites.mountRematch(redrawn, slot, state);
  assert.match(slot.html, /Waiting for Bea/);
  t.mock.timers.tick(2000);
  await settle();
  assert.ok(!p.log.some(([name]) => name === 'leaveRoom'));
  p.labPage('HOME');
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(p.log.filter(([name]) => name === 'leaveRoom'), [['leaveRoom', 'r1']]);
});

test('a rematch from the other player shows, and Play takes it', async t => {
  const invite = { id: 'i1', from: { username: 'Bea' }, game: 'quiz', rematch: true, seconds_left: 50 };
  const other = { ...invite, id: 'i2', from: { username: 'Carl' }, rematch: false };
  const p = await rematch(t, { invites: ok({ invites: [other, invite] }), acceptInvite: ok({ ...waitingRoom, state: 'full' }) });
  assert.match(p.slot.html, /Bea wants a rematch/);
  p.slot.querySelectorAll('button')[0].listeners.click();
  await settle();
  assert.deepEqual(p.log.find(([name]) => name === 'acceptInvite'), ['acceptInvite', 'i1']);
  assert.equal(p.screen().markup, 'ROOM r1');
});

const missed = { id: 'i7', from: { username: 'Bea' }, game: 'quiz', at: '2026-12-27T23:42:00Z' };
async function home(t, answers) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const p = page({ sendInvite: ok(waitingRoom), readRoom: ok(waitingRoom), ...answers });
  const view = p.labPage('HOME');
  const slot = slotOf(p);
  p.invites.watch(view, slot);
  await settle();
  t.mock.timers.tick(0);
  return { ...p, view, slot };
}

test('a missed challenge says who, and can be sent back', async t => {
  const p = await home(t, { invites: ok({ invites: [], missed, by_email: true }) });
  assert.match(p.slot.html, /Bea challenged you/);
  assert.match(p.slot.html, /Quiz duel · \d+:42.[AP]M · it is over/);
  p.slot.querySelectorAll('button')[0].listeners.click();
  await settle();
  assert.deepEqual(p.log.find(([name]) => name === 'sendInvite'), ['sendInvite', 'Bea', 'quiz']);
  assert.match(p.screen().markup, /Waiting for Bea/);
  assert.match(p.screen().markup, /or by email if they asked for that/);
});

test('a missed challenge that was closed is gone, here and on the server', async t => {
  const p = await home(t, { invites: ok({ invites: [], missed }) });
  p.slot.querySelectorAll('button')[1].listeners.click();
  await settle();
  assert.equal(p.slot.html, '');
  assert.deepEqual(p.log.find(([name]) => name === 'closeMissed'), ['closeMissed', 'i7']);
});

test('a challenge that is still open comes before a missed one', async t => {
  const open = { id: 'i8', from: { username: 'Carl' }, game: 'quiz', rematch: false, seconds_left: 200 };
  const p = await home(t, { invites: ok({ invites: [open], missed }) });
  assert.match(p.slot.html, /Carl challenges you/);
  assert.doesNotMatch(p.slot.html, /Bea/);
});

test('with the emails off nobody is told about an email', async t => {
  const p = await home(t, { invites: ok({ invites: [], missed, by_email: false }) });
  p.slot.querySelectorAll('button')[0].listeners.click();
  await settle();
  assert.doesNotMatch(p.screen().markup, /email/);
});

test('a room kept for one player shows no code to give away', () => {
  assert.match(screens, /\$\{room\.invited \? '' : `<div class="vs-room home-spot">/);
});

test('names are escaped wherever they become markup', () => {
  for (const line of module.split('\n')) {
    if (/\$\{(?:player|invite\.from|room\.invited)\.username\}/.test(line)) assert.fail(line.trim());
  }
});

test('the drawings rest after a moment, and stay still for reduced motion', () => {
  const css = html.slice(html.indexOf('/* Duel invitations and the rematch (#674) */'), html.indexOf('/* Chart progress: the bar on Home'));
  assert.ok(css.length > 1000);
  assert.ok(!/infinite/.test(css));
  assert.match(css, /prefers-reduced-motion:reduce\)\{[^}]*animation:none!important/);
});
