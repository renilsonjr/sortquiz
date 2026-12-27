// Email notices in Settings: the three screens, run with stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';
import { standInPage } from './helpers/stand-in-page.mjs';

const { modules: [emails], cleanup } = await loadAppModules(['src/emailNotices.js']);
test.after(cleanup);
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const KINDS = { work_schedule: true, sort_changes: false, training: false, news: false, duels: false };
const NEW = { available: true, address: null, waiting: null, kinds: KINDS };

async function run(state, answer = { ok: true, data: NEW }) {
  const page = standInPage();
  const drawn = [];
  const sent = [];
  const buttons = new Map();
  const screens = emails.createEmailNotices({
    labPage: (html) => {
      drawn.push(html);
      const view = page.element();
      view.querySelector = (id) => {
        const found = page.element();
        const listen = found.addEventListener;
        found.addEventListener = (type, handler) => { buttons.set(id, handler); listen(type, handler); };
        return found;
      };
      return view;
    },
    t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_all, key) => values[key]),
    esc: (text) => String(text ?? '').replace(/</g, '&lt;'),
    ICONS: new Proxy({}, { get: () => '' }),
    api: async () => state,
    apiSend: async (...call) => { sent.push(call); return answer; },
    stopQuizClock() {}, toSettings() {},
  });
  await screens.open();
  const press = (id) => buttons.get(id)({ preventDefault() {}, currentTarget: page.element() });
  return { page, drawn, sent, screens, press };
}

test('each state opens its own screen', async () => {
  assert.match((await run(NEW)).drawn.at(-1), /id="email-address"/);
  const waiting = await run({ ...NEW, waiting: { address: '<b>@x.co', expired: false } });
  assert.match(waiting.drawn.at(-1), /id="email-code"[^>]*autocomplete="one-time-code"/);
  assert.doesNotMatch(waiting.drawn.at(-1), /<b>@x\.co/, 'the address is escaped');
  const on = (await run({ ...NEW, address: 'ana@example.com' })).drawn.at(-1);
  assert.equal((on.match(/data-kind="/g) || []).length, 5);
  assert.match(on, /data-kind="duels"(?! checked)/, 'nobody is signed up for challenges by having signed up for the rest');
  assert.ok(on.indexOf('data-kind="duels"') < on.indexOf('data-kind="work_schedule"'));
  assert.match(on, /data-kind="work_schedule" checked/);
  assert.doesNotMatch(on, /data-kind="news" checked/);
});

test('the owner cannot send a notice as a duel challenge', () => {
  assert.deepEqual(emails.NOTICE_KINDS.map(one => one.id), ['work_schedule', 'sort_changes', 'training', 'news']);
  assert.doesNotMatch(read('src/noticeEmails.js'), /\bKINDS\b/);
});

test('an expired code says so, and offers a new one', async () => {
  const { drawn } = await run({ ...NEW, waiting: { address: 'a@b.co', expired: true } });
  assert.match(drawn.at(-1), /That code no longer works\. Ask for a new one\./);
});

test('changing the address can be called off: the one in use keeps its screen', async () => {
  const { page, drawn, press } = await run({ ...NEW, address: 'old@b.co', waiting: { address: 'typo@b.co', expired: false } });
  assert.match(drawn.at(-1), /id="email-code"/);
  await press('#email-cancel');
  assert.match(drawn.at(-1), /old@b\.co[\s\S]*id="email-off"/);
  assert.ok(page);
});

test('every button works, answered or refused, and with the server away', async () => {
  for (const state of [NEW, { ...NEW, waiting: { address: 'a@b.co', expired: false } }, { ...NEW, address: 'a@b.co' }, null]) {
    for (const answer of [{ ok: true, data: NEW }, { ok: false, reason: 'no' }]) {
      const { page } = await run(state, answer);
      await page.pressEverything(40);
    }
  }
});

test('the row shows only where the server offers it', async () => {
  for (const [state, hidden] of [[NEW, false], [{ ...NEW, available: false }, true], [null, true]]) {
    const { screens } = await run(state);
    const row = { hidden: true, addEventListener() {} };
    await screens.paintRow(row);
    assert.equal(row.hidden, hidden);
  }
  const profile = read('src/profileScreens.js');
  assert.match(profile, /<button id="profile-emails" class="lab-choice" type="button" hidden>/);
});

test('every word has Spanish, the server\'s reasons too', () => {
  const i18n = read('src/i18n.js');
  const said = [...read('src/emailNotices.js').matchAll(/(?:\bt\(|label: |detail: )'((?:[^'\\]|\\.)+)'/g)].map((m) => m[1]);
  const server = [...(read('backend/routers/email_notices.py') + read('backend/auth/email_subscriptions.py'))
    .matchAll(/(?:TOO_MANY = |NOT_SENT = |SubscriptionError\()"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(said.length > 20 && server.length === 6, `${said.length} words, ${server.length} reasons`);
  for (const text of [...said, ...server]) assert.ok(i18n.includes(`'${text}': '`), `no Spanish: ${text}`);
});
