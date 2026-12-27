// The red numbers on the owner's tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOwnerNews, newsPlaces } from '../src/ownerNews.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const COUNTS = { photos: 2, changes: 1, supervisors: 1, messages: 1, cases: 0, ties: 0, accounts: 2, social: 3, feedback: 1, chat: 2 };

// A page with every place a number can go, and the marks laid on it.
function page() {
  const places = new Map();
  const target = () => {
    const spot = {
      mark: null,
      querySelector: (what) => (what === '.news-count' ? spot.mark : null),
      append: (mark) => { spot.mark = mark; mark.remove = () => { spot.mark = null; }; },
    };
    return spot;
  };
  return {
    root: {
      ownerDocument: { createElement: () => ({}) },
      querySelector: (place) => places.get(place) ?? places.set(place, target()).get(place),
    },
    shown: () => Object.fromEntries([...places].filter(([, spot]) => spot.mark)
      .map(([place, spot]) => [place, spot.mark.innerHTML.match(/>([\d+]+)</)[1]])),
  };
}

function setUp(answers, { owner = true } = {}) {
  const drawn = page();
  const calls = [];
  const state = { owner, time: 0 };
  const news = createOwnerNews({
    api: async (path) => { calls.push(path); return typeof answers === 'function' ? answers() : answers; },
    apiSend: async (method, path) => { calls.push(`${method} ${path}`); return { ok: true }; },
    t: (words) => words, isOwner: () => state.owner, root: drawn.root, now: () => state.time,
  });
  return { news, calls, state, shown: drawn.shown };
}

test('the way to a tool adds up what waits in the tools behind it', () => {
  const places = Object.fromEntries(newsPlaces(COUNTS));
  assert.equal(places['[data-nav="home"]'], 1);
  // Sort Social's two tabs, and the two ways in
  assert.deepEqual([places['#social-tab-posts'], places['#social-tab-chat']], [3, 2]);
  assert.deepEqual([places['#sv-go-social'], places['[data-nav="social"]']], [5, 5]);
  assert.equal(places['[data-nav="profile"]'], 7);
  assert.equal(places['#profile-owner'], 7);
  assert.equal(places['#owner-photos'], 2);
  assert.equal(places['#owner-cases'], 0);
  assert.ok(newsPlaces(null).every(([, n]) => n === 0));
});

test('every place it marks is on the screens', () => {
  const screens = ['../src/app.js', '../src/ownerScreens.js', '../src/profileScreens.js', '../src/supervisorScreens.js'].map(read).join('\n');
  for (const [place] of newsPlaces(null)) {
    const id = place.match(/#([\w-]+)$/)?.[1];
    if (id) assert.ok(screens.includes(`id="${id}"`) || screens.includes(`tool('${id}'`), place);
  }
});

test('nothing is drawn at zero, and a big number stays small', async () => {
  const { news, shown } = setUp({ ...COUNTS, accounts: 250, social: 0, chat: 0 });
  await news.refresh();
  assert.equal(shown()['#owner-accounts'], '99+');
  assert.ok(!('#sv-go-social' in shown()));
});

test('nobody but the owner asks for them or sees them', async () => {
  const { news, calls, state, shown } = setUp(COUNTS, { owner: false });
  await news.refresh({ force: true });
  await news.seen('social');
  assert.deepEqual(calls, []);
  state.owner = true;
  await news.refresh();
  assert.equal(shown()['#sv-go-social'], '5');
  state.owner = false;
  news.paint();
  assert.deepEqual(shown(), {});
});

test('it asks once in fifteen seconds, or when something was answered', async () => {
  const { news, calls, state } = setUp(COUNTS);
  await news.refresh();
  await news.refresh();
  assert.equal(calls.length, 1);
  await news.refresh({ force: true });
  state.time = 15000;
  await news.refresh();
  assert.equal(calls.length, 3);
});

test('a failed read keeps the numbers that were there', async () => {
  const answers = [COUNTS, null];
  const { news, shown } = setUp(() => answers.shift());
  await news.refresh();
  await news.refresh({ force: true });
  assert.equal(shown()['#owner-photos'], '2');
});

test('opening a list clears its number at once, and a late answer does not bring it back', async () => {
  const waiting = [];
  const { news, calls, shown } = setUp(() => new Promise((done) => { waiting.push(done); }));
  const first = news.refresh();
  waiting[0](COUNTS);
  await first;
  const late = news.refresh({ force: true });
  const opened = news.seen('social');
  assert.ok(!('#social-tab-posts' in shown()));
  // the chat is not read by opening the posts
  assert.equal(shown()['#sv-go-social'], '2');
  assert.equal(shown()['[data-nav="home"]'], '1');
  waiting[1](COUNTS);
  await Promise.all([late, opened]);
  assert.ok(!('#social-tab-posts' in shown()));
  // the chat is not read by opening the posts
  assert.equal(shown()['#sv-go-social'], '2');
  assert.ok(calls.includes('POST /ranked/owner/news/social/seen'));
});

test('a supervisor asks for the chat alone, and an account change drops the old numbers', async () => {
  const drawn = page();
  const calls = [];
  const who = { owner: false, supervisor: true };
  const news = createOwnerNews({
    api: async (path) => { calls.push(path); return path.startsWith('/supervisor') ? { chat: 4 } : COUNTS; },
    apiSend: async () => ({ ok: true }), t: (words) => words, root: drawn.root, now: () => 0,
    isOwner: () => who.owner, isSupervisor: () => who.supervisor,
  });
  await news.refresh();
  assert.deepEqual(calls, ['/supervisor/social/messages/unread']);
  assert.deepEqual(drawn.shown(), { '#social-tab-chat': '4', '#sv-go-social': '4', '[data-nav="social"]': '4' });
  who.supervisor = false;
  news.onScreen();
  assert.deepEqual(drawn.shown(), {});
  who.owner = true;
  await news.refresh();
  assert.equal(drawn.shown()['#social-tab-chat'], '2');
});

test('the three lists that only bring news say they were opened', () => {
  assert.match(read('../src/ownerScreens.js'), /newsSeen\('accounts'\);\s*fillOwnerAccounts/);
  assert.match(read('../src/ownerScreens.js'), /newsSeen\('feedback'\);\s*fillOwnerFeedback/);
  assert.match(read('../src/supervisorScreens.js'), /newsSeen\('social'\);/);
  assert.match(read('../src/app.js'), /if \(!attemptLive\) ownerNews\.onScreen\(\);/);
  assert.match(read('../src/app.js'), /if \(response\.ok\) ownerNews\.refresh\(\{ force: true \}\);/);
});
