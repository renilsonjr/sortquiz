// The owner's server outage screen (Decision 5). Recording an outage
// cancels Quiz Cup quizzes for every player in the window and nothing takes
// it back, so what this file guards is: nothing is sent from the first
// screen, the second screen says what will happen before anything is sent,
// the send asks for the Quiz Code again, and the limits the screen checks
// are the server's own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';
import { standInPage } from './helpers/stand-in-page.mjs';

const owner = readFileSync(new URL('../src/ownerScreens.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const i18n = readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8');
const outages = readFileSync(new URL('../backend/ranked/outages.py', import.meta.url), 'utf8');

function body(name) {
  const start = owner.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  const end = owner.indexOf('\n  function ', start + 1);
  return owner.slice(start, end === -1 ? undefined : end);
}

function hasSpanish(key) {
  const plain = key.replace(/\\'/g, "'").replace(/\\u2019/g, '’');
  return i18n.includes(`'${key}': '`) || i18n.includes(`'${plain}': '`);
}

test('Owner tools has a Server outage row with a drawn icon', () => {
  const tools = body('showOwnerTools');
  assert.match(tools, /id="owner-outage"/);
  assert.match(tools, /\$\{ICONS\.outage\}/);
  assert.match(tools, /#owner-outage'\)\.addEventListener\('click', \(\) => showOwnerOutage\(\)\)/);
  assert.match(app, /\n {2}outage: '<svg viewBox="0 0 24 24">/);
});

test('the first screen sends nothing: it only leads to the confirmation', () => {
  const first = body('showOwnerOutage');
  assert.doesNotMatch(first, /apiSend/);
  assert.match(first, /confirmOutage\(start, end,/);
  // a window the screen can already see is wrong is refused before the
  // owner is asked for anything
  assert.match(first, /const problem = outageWindowProblem\(start, end\);\n\s*if \(problem\)/);
});

test('the confirmation says what happens, and keeping things is the easy answer', () => {
  const confirm = body('confirmOutage');
  assert.match(confirm, /This cannot be undone/);
  for (const line of [
    'Every Quiz Cup quiz that was being played in this window is cancelled, for every player. No points change and there is no Quit penalty.',
    'A prize tie-break round being played starts again for everybody in it, with new questions and a new 24-hour window.',
    'Quizzes already scored are not changed.',
  ]) {
    assert.ok(confirm.includes(`t('${line}')`), `the confirmation does not say: ${line}`);
  }
  assert.match(confirm, /id="outage-keep" class="primary"/);
  assert.match(confirm, /id="outage-go" class="ghost owner-danger"/);
});

test('the outage goes through the owner path, which asks for the Quiz Code', () => {
  const confirm = body('confirmOutage');
  assert.match(confirm, /apiSendOwner\('POST', '\/ranked\/owner\/outages'/);
  // sent as an instant, not as the phone's wall-clock text
  assert.match(confirm, /starts_at: start\.toISOString\(\)/);
  assert.match(confirm, /ends_at: end\.toISOString\(\)/);
  assert.match(confirm, /clearReadCache\(\);\n\s*showOutageDone/);
});

test('the result says how many quizzes were cancelled', () => {
  const done = body('showOutageDone');
  assert.match(done, /done\.attempts_voided/);
  assert.match(done, /done\.rounds_restarted/);
  assert.match(done, /done\.flags_removed/);
});

test('the limits the screen checks are the server’s', () => {
  assert.match(outages, /MAX_WINDOW = timedelta\(hours=2\)/);
  assert.match(outages, /MAX_LOOKBACK = timedelta\(days=7\)/);
  assert.match(owner, /const OUTAGE_MAX_MINUTES = 120;/);
  assert.match(owner, /const OUTAGE_LOOKBACK_DAYS = 7;/);
});

test('every refusal the server can give has Spanish', () => {
  const refusals = [...outages.matchAll(/InvalidOutageError\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1]);
  assert.ok(refusals.length >= 5, `found ${refusals.length} refusals`);
  for (const reason of refusals) assert.ok(hasSpanish(reason), `no Spanish for: ${reason}`);
  const router = readFileSync(new URL('../backend/routers/ranked_owner.py', import.meta.url), 'utf8');
  const route = router.slice(router.indexOf('def record_outage('));
  for (const [, reason] of route.matchAll(/unprocessable\("([^"]+)"\)/g)) {
    assert.ok(hasSpanish(reason), `no Spanish for: ${reason}`);
  }
});

test('every word of the outage screens has Spanish', () => {
  const screens = ['showOwnerOutage', 'fillOutages', 'confirmOutage', 'showOutageDone', 'outageWindowProblem']
    .map(body).join('\n');
  const keys = [
    ...[...screens.matchAll(/t\('((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1]),
    // countLine passes its words through t() itself
    ...[...screens.matchAll(/countLine\([^,]+, '([^']+)', '([^']+)'\)/g)].flatMap((m) => [m[1], m[2]]),
  ];
  assert.ok(keys.length >= 20, `found ${keys.length} strings`);
  for (const key of keys) assert.ok(hasSpanish(key), `no Spanish for: ${key}`);
});

test('the outage screens use the app language for dates and numbers', () => {
  const screens = ['fillOutages', 'confirmOutage', 'showOutageDone', 'countLine'].map(body).join('\n');
  assert.doesNotMatch(screens, /toLocale/);
  assert.match(screens, /language\.dateTime\(/);
  assert.match(screens, /language\.number\(/);
});

// --- run ---

const { modules: [ownerScreens], cleanup } = await loadAppModules(['src/ownerScreens.js']);
test.after(cleanup);

function localInput(moment) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`
    + `T${pad(moment.getHours())}:${pad(moment.getMinutes())}`;
}

async function walk({ value, answer }) {
  const { element, pressEverything } = standInPage({ value });
  const titles = [];
  const texts = [];
  const sent = [];
  const screens = ownerScreens.createOwnerScreens({
    labPage: (html) => {
      titles.push(html.match(/class="lab-title">([^<$]*)/)?.[1].trim());
      texts.push(html);
      return element();
    },
    t: (text) => text,
    esc: (text) => String(text ?? ''),
    ICONS: new Proxy({}, { get: () => '' }),
    language: { date: String, dateTime: String, number: String },
    backLink: (id) => `<button id="${id}"></button>`,
    api: async (path) => (path === '/ranked/owner/outages' ? { outages: [] } : null),
    apiSend: async () => ({ ok: false, reason: '' }),
    apiSendOwner: async (method, path, payload) => {
      sent.push({ method, path, payload });
      return answer;
    },
    clearReadCache() {},
    newsSeen() {},
    stopQuizClock() {},
    account: () => ({ username: 'Ana', tag: 'K7Q2MX', avatar: 'fox' }), showSettings() {},
    showSocial() {},
  });
  screens.showOwnerTools();
  await pressEverything();
  return { titles, texts: texts.join('\n'), sent };
}

const DONE = {
  starts_at: '2026-12-05T10:00:00+00:00', ends_at: '2026-12-05T10:20:00+00:00',
  attempts_voided: 3, rounds_restarted: 1, flags_removed: 0,
};

test('a sound window goes to the confirmation, then is sent in UTC and reported', async () => {
  const recent = localInput(new Date(Date.now() - 30 * 60 * 1000));
  const { titles, texts, sent } = await walk({ value: recent, answer: { ok: true, data: DONE } });
  assert.ok(titles.includes('Server outage'));
  assert.ok(titles.includes('Record this outage?'));
  assert.ok(titles.includes('Outage recorded'));
  const outage = sent.find((s) => s.path === '/ranked/owner/outages');
  assert.ok(outage, 'the outage was never sent');
  assert.equal(outage.method, 'POST');
  assert.match(outage.payload.starts_at, /Z$/);
  assert.match(outage.payload.ends_at, /Z$/);
  assert.match(texts, /3 quizzes cancelled\./);
  assert.match(texts, /1 tie-break round restarted\./);
  assert.match(texts, /0 connection flags removed\./);
});

test('a refusal leaves the owner on the confirmation', async () => {
  const recent = localInput(new Date(Date.now() - 30 * 60 * 1000));
  const { titles } = await walk({
    value: recent,
    answer: { ok: false, reason: 'This window overlaps an outage already recorded. Nothing was changed.' },
  });
  assert.ok(titles.includes('Record this outage?'));
  assert.ok(!titles.includes('Outage recorded'));
});

for (const [why, value] of [
  ['an unreadable time', 'not a time'],
  ['a time in the future', localInput(new Date(Date.now() + 60 * 60 * 1000))],
  ['a time more than 7 days ago', localInput(new Date(Date.now() - 8 * 24 * 60 * 60 * 1000))],
]) {
  test(`${why} never reaches the confirmation or the server`, async () => {
    const { titles, sent } = await walk({ value, answer: { ok: true, data: DONE } });
    assert.ok(titles.includes('Server outage'));
    assert.ok(!titles.includes('Record this outage?'));
    assert.equal(sent.filter((s) => s.path === '/ranked/owner/outages').length, 0);
  });
}
