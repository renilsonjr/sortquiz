// Sending a notice by email too: the owner's screens, run with stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';
import { standInPage } from './helpers/stand-in-page.mjs';

const { modules: [notices], cleanup } = await loadAppModules(['src/noticeEmails.js']);
test.after(cleanup);
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DRAFT = { title: 'Hours', body: '<b>5 PM</b>', pinned: true, audience: 'everyone', kind: 'training', byEmail: true };
const FOUND = {
  people: 14, today: 14, later: 0, limit: 80, ticket: 'ticket-1',
  email: { place: 'place', label: 'kind', title: 'Hours', body: '<b>5 PM</b>', button: 'Open', why: [{ lang: 'en', text: 'why', stop: 'stop' }] },
};

function screens(answer = { ok: true, status: 201, data: {} }) {
  const page = standInPage();
  const seen = { drawn: [], sent: [], board: [], form: [] };
  const buttons = new Map();
  const said = page.element();
  const made = notices.createNoticeEmails({
    labPage: (html) => {
      seen.drawn.push(html);
      const view = page.element();
      view.querySelector = (id) => {
        if (id === '#mail-said') return said;
        if (!html.includes(`id="${id.slice(1)}"`)) return null;
        const found = page.element();
        found.addEventListener = (_type, handler) => buttons.set(id, handler);
        return found;
      };
      return view;
    },
    t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_all, key) => values[key]),
    esc: (text) => String(text ?? '').replace(/</g, '&lt;'),
    api: async () => null,
    apiSendOwner: async (...call) => { seen.sent.push(call); return answer; },
    stopQuizClock() {}, toBoard: (...call) => seen.board.push(call), toForm: (draft) => seen.form.push(draft),
  });
  return { ...seen, made, said, press: (id) => buttons.get(id)(), buttons };
}

test('the look shows how many people and the email, and sends nothing', () => {
  const { made, drawn, sent } = screens();
  made.showPreview(DRAFT, FOUND);
  assert.match(drawn[0], /<b>14<\/b>/);
  assert.match(drawn[0], /Post and send to 14 people/);
  assert.doesNotMatch(drawn[0], /<b>5 PM/, 'the owner\'s words are text');
  assert.doesNotMatch(drawn[0], /mail-board-only|Not everybody/);
  assert.deepEqual(sent, []);
});

test('over the limit it says how many wait, and nobody at all leaves no send button', () => {
  const { made, drawn } = screens();
  made.showPreview(DRAFT, { ...FOUND, people: 95, today: 80, later: 15 });
  assert.match(drawn[0], /Send 80 now, 15 later/);
  assert.match(drawn[0], /id="mail-board-only"/);
  made.showPreview(DRAFT, { ...FOUND, people: 0, today: 0 });
  assert.doesNotMatch(drawn[1], /id="mail-post"/);
  assert.match(drawn[1], /id="mail-board-only"/);
  made.showPreview(DRAFT, { ...FOUND, people: 1, today: 1 });
  assert.match(drawn[2], /Post and send to 1 person</);
});

test('posting carries the ticket; only the board does not', async () => {
  const { made, sent, board, press } = screens();
  made.showPreview(DRAFT, { ...FOUND, people: 95, today: 80, later: 15 });
  await press('#mail-post');
  await press('#mail-board-only');
  const notice = { title: 'Hours', body: '<b>5 PM</b>', pinned: true, audience: 'everyone' };
  assert.deepEqual(sent[0], ['POST', '/ranked/owner/notices', { ...notice, email_kind: 'training', email_ticket: 'ticket-1' }]);
  assert.deepEqual(sent[1], ['POST', '/ranked/owner/notices', notice]);
  assert.equal(board.length, 2);
});

test('a lost answer keeps the screen and says pressing again is safe', async () => {
  const { made, board, press, said } = screens({ ok: false, status: 0, reason: 'x' });
  made.showPreview(DRAFT, FOUND);
  await press('#mail-post');
  assert.equal(board.length, 0);
  assert.match(said.textContent, /will not post or send twice/);
});

test('back to the notice keeps what was typed', () => {
  const { made, form, press } = screens();
  made.showPreview(DRAFT, FOUND);
  press('#mail-back');
  assert.deepEqual(form, [DRAFT]);
});

test('a kind is needed, and a starting text is finished first', () => {
  const { made } = screens();
  assert.match(made.problem({ ...DRAFT, kind: null }), /Choose the kind/);
  assert.match(made.problem({ ...DRAFT, title: 'We start on [day]' }), /brackets/);
  assert.equal(made.problem(DRAFT), null);
});

test('every word has Spanish, the server\'s reasons too', () => {
  const i18n = read('src/i18n.js');
  const source = read('src/noticeEmails.js');
  const said = [...source.matchAll(/(?:\bt\(|label: |title: |body: |one \? |\|\| |number\(count\.\w+, )'((?:[^'\\]|\\.)+)'(?: : '((?:[^'\\]|\\.)+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean);
  const server = [...read('backend/routers/notice_emails.py').matchAll(/^[A-Z_]+ = "([^"]+\.)"$/gm)].map((m) => m[1]);
  assert.ok(said.length > 35 && server.length === 4, `${said.length} words, ${server.length} reasons`);
  for (const text of [...said, ...server, 'Look at the email before sending it.']) assert.ok(i18n.includes(`'${text}': '`), `no Spanish: ${text}`);
});
