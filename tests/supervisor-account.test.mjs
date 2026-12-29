import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLanguage } from '../src/i18n.js';

// The supervisor account, first slice (#564): a box at sign-up that only
// asks, the owner's list that decides, and a dock of five for whoever was
// approved. These read the source, like the rest of the screen tests.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/app.js');
const auth = read('../src/auth.js');
const owner = read('../src/ownerScreens.js');
const screens = read('../src/supervisorScreens.js');

test('sign-up has the box, and it only sends a request when ticked', () => {
  assert.match(auth, /<input id="register-supervisor" type="checkbox"/);
  assert.match(auth, /registerAccount\(username, supervisorBox\.checked\)/);
  // an unticked box sends exactly what sign-up always sent
  assert.match(auth, /supervisor \? \{ username, supervisor: true \} : \{ username \}/);
  // the sentence about approval is hidden until the box is ticked
  assert.match(auth, /id="register-supervisor-note" hidden>/);
});

test('the sign-up words have Spanish, like the rest of that form', () => {
  assert.match(auth, /'I am a supervisor':\s*\n\s*'Soy supervisor'/);
  assert.match(auth, /'Supervisor accounts are approved by the app owner\.[^']*':\s*\n\s*'Las cuentas de supervisor/);
});

test('an approved supervisor gets five tabs: Home, Tests, Social, Play, Profile', () => {
  const block = app.match(/if \(isStaff\(\)\) \{\s*return \[([\s\S]*?)\];/)[1];
  const ids = [...block.matchAll(/\['(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['home', 'tests', 'social', 'play', 'profile']);
  // the flag is the session's own, never a guess from the screen
  assert.match(app, /function isSupervisor\(\) \{\s*return session\?\.supervisor === true;/);
  // the owner gets the same dock and Home (owner decision, 2026-12-04)
  assert.match(app, /function isOwner\(\) \{\s*return session\?\.is_owner === true;/);
  assert.match(app, /function isStaff\(\) \{\s*return isSupervisor\(\) \|\| isOwner\(\);/);
});

test('a screen written for Quiz Cup, Handler, Loader or Versus lights Play; Practice lights Tests', () => {
  const map = app.match(/const SUPERVISOR_TAB = (\{[^}]*\});/)[1];
  assert.deepEqual(new Function(`return ${map}`)(), {
    ranked: 'play', handler: 'play', loader: 'play', versus: 'play', practice: 'tests',
  });
  assert.match(app, /\$\{dockTab\(active\) === id \? 'aria-current="page"' : ''\}/);
});

test('the three new tabs go somewhere', () => {
  assert.match(app, /button\.dataset\.nav === 'tests'\) staffScreen\(supervisorScreens, \(s\) => s\.showTests\(\)\)/);
  // A player has a Play tab too now; the supervisor's own Play screen is
  // reached only by staff.
  assert.match(app, /button\.dataset\.nav === 'play' && isStaff\(\)\) staffScreen\(supervisorScreens, \(s\) => s\.showPlay\(\)\)/);
  assert.match(app, /button\.dataset\.nav === 'social'\) staffScreen\(supervisorScreens, \(s\) => s\.showSocial\(\)\)/);
});

test('Play offers Quiz Cup, Handler and Versus, and says the hats are out', () => {
  for (const id of ['play-cup', 'play-handler', 'play-versus']) {
    assert.match(screens, new RegExp(`<button id="${id}" class="lab-choice lab-choice-quiz"`));
  }
  assert.match(screens, /do not compete for the prizes/);
  assert.doesNotMatch(screens, /t\('Ranked'\)/, 'players see Quiz Cup, not Ranked');
});

test('the owner decides: approve, decline, and remove only after asking', () => {
  assert.match(owner, /<button id="owner-supervisors" class="lab-choice"/);
  assert.match(owner, /decide\(button, 'approve', '\{name\} is now a supervisor\.'\)/);
  assert.match(owner, /decide\(button, 'decline', 'Declined: \{name\}\.'\)/);
  // removing goes through a question whose easy answer is to keep
  assert.match(owner, /<button id="sup-keep" class="primary">/);
  assert.match(owner, /<button id="sup-go" class="ghost owner-danger">/);
  assert.match(owner, /apiSendOwner\('DELETE', `\/ranked\/owner\/supervisors\/\$\{accountId\}`\)/);
});

test('the sentences with a name in them come out whole in Spanish', () => {
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('{name} is now a supervisor.', { name: 'maria_t' }), 'maria_t ahora es supervisor.');
  assert.equal(es.text('Remove {name} as supervisor?', { name: 'maria_t' }), '¿Quitar a maria_t como supervisor?');
});

test('an account that already exists can ask from Settings, and take the request back', () => {
  const profile = read('../src/profileScreens.js');
  // the row is there for everybody but the owner, who decides instead
  assert.match(profile, /<button id="profile-supervisor" class="lab-choice" type="button" hidden>/);
  assert.match(profile, /if \(me\?\.is_owner\) owner\.hidden = false;\s*\n\s*else if \(me\) supervisor\.hidden = false;/);
  // one screen, three states read from the server
  assert.match(profile, /me\.supervisor \? 'approved' : me\.supervisor_requested \? 'requested' : 'none'/);
  assert.match(profile, /state === 'none' \? `<button id="sv-ask" class="primary"/);
  assert.match(profile, /state === 'requested' \? `<button id="sv-withdraw" class="ghost"/);
  assert.match(profile, /apiSend\(method, '\/auth\/supervisor-request'\)/);
  assert.match(profile, /send\(view\.querySelector\('#sv-ask'\), 'POST'/);
  assert.match(profile, /send\(view\.querySelector\('#sv-withdraw'\), 'DELETE'/);
  // an approved supervisor gets no button: only the owner takes that back
  assert.doesNotMatch(profile, /state === 'approved' \? `<button/);
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Ask to be a supervisor'), 'Pedir ser supervisor');
  assert.equal(es.text('Cancel my request'), 'Cancelar mi solicitud');
});

// The supervisor's Home and the notice board (#565).
test('a supervisor opens on their own Home: a welcome and the notice board', () => {
  // Home is decided in one place, before the player's Home is drawn
  assert.match(app, /if \(isStaff\(\)\) return staffScreen\(supervisorScreens, \(s\) => s\.showHome\(\)\);/);
  const home = screens.slice(screens.indexOf('function showHome'), screens.indexOf('async function fillNotices'));
  assert.match(home, /t\('Hi, \{name\}', \{ name \}\)/);
  assert.match(home, /owner \? t\('Owner'\) : t\('Supervisor'\)/);
  assert.match(home, /t\('Notice board'\)/);
  // no balance on this screen, and the Quiz Cup podium is the owner's alone
  assert.doesNotMatch(home, /home-ident|Your balance/);
  const ownerOnly = home.match(/\$\{owner \? `\s*<section class="oh-sec">([\s\S]*?)<\/section>` : ''\}/)[1];
  assert.match(ownerOnly, /t\('Quiz Cup leaderboard'\)/);
  assert.match(ownerOnly, /<p class="oh-line" data-board-name hidden><\/p>/, 'and says which season it is');
  assert.match(ownerOnly, /id="home-podium"/);
  assert.equal(home.split('home-podium').length - 1, 2, 'the podium is drawn outside the owner branch');
  assert.match(home, /if \(owner\) \{[\s\S]*?fillPodium\(view\.querySelector\('#home-podium'\)\);\s*\}/);
  // the four tools, each with its picture
  for (const [id, art] of [['sv-go-tests', 'test'], ['sv-go-social', 'talk'], ['sv-go-cars', 'cars'], ['sv-go-employees', 'cards']]) {
    assert.match(home, new RegExp(`tool\\('${id}', 't-${art}', ART\\.${art},`));
  }
  assert.match(home, /t\('Quick test'\)/);
  assert.match(home, /t\('Time cards'\)/);
  assert.match(home, /t\('Your toolbox'\)/);
});

test('the board is asked for each time Home opens, and drawn as the owner typed it', () => {
  assert.match(screens, /const body = await api\('\/supervisor\/notices'\);/);
  // every word of a notice goes through esc(): the owner's text is never markup
  // The drawing moved to src/noticeBoard.js (2026-12-05) so a player's Home
  // draws the same board; this screen hands it the notices.
  assert.match(screens, /box\.innerHTML = noticeBoardMarkup\(notices, \{ t, esc, language \}\);/);
  const board = read('../src/noticeBoard.js');
  assert.match(board, /<b>\$\{esc\(notice\.title\)\}<\/b>/);
  assert.match(board, /<p class="sv-body">\$\{esc\(notice\.body\)\}<\/p>/);
  // a pinned notice is a card of its own; the others open from a short list
  assert.match(board, /const pinned = list\.filter\(\(notice\) => notice\.pinned\);/);
  assert.match(board, /<article class="oh-note">\$\{MEGAPHONE\}/);
  assert.match(board, /<details class="oh-brief">/);
  assert.match(board, /<small class="oh-clip">\$\{esc\(notice\.body\)\}<\/small>/);
  assert.match(screens, /t\('No notices yet\.'\)/);
  const html = read('../index.html');
  // line breaks the owner typed are kept
  assert.match(html, /\.sv-body \{[^}]*white-space: pre-line;/);
  // gold words on the cream day field take the readable gold
  assert.match(html, /\.sv-pin \{[^}]*color: var\(--gold-ring\);/);
  assert.match(html, /\.sv-role \{[^}]*color: var\(--gold-ring\);/);
});

test('the owner writes, edits, pins and removes a notice', () => {
  assert.match(owner, /<button id="owner-notices" class="lab-choice"/);
  assert.match(owner, /apiSendOwner\('POST', '\/ranked\/owner\/notices', payload\)/);
  assert.match(owner, /apiSendOwner\('PUT', `\/ranked\/owner\/notices\/\$\{notice\.id\}`, payload\)/);
  // pinning sends the notice back whole, with only the pin turned
  assert.match(owner, /title: notice\.title, body: notice\.body, pinned: !notice\.pinned,/);
  // removing asks first, and the easy button keeps the notice
  assert.match(owner, /<button id="notice-keep" class="primary"/);
  assert.match(owner, /<button id="notice-go" class="ghost owner-danger"/);
  assert.match(owner, /apiSendOwner\('DELETE', `\/ranked\/owner\/notices\/\$\{notice\.id\}`\)/);
  // the form holds what the server holds
  assert.match(owner, /id="notice-title" type="text" autocomplete="off" maxlength="80"/);
  assert.match(owner, /id="notice-body" rows="7" maxlength="1000"/);
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Hi, {name}', { name: 'maria_t' }), 'Hola, maria_t');
  assert.equal(es.text('Quiz Cup leaderboard'), 'Clasificación de la Quiz Cup');
  assert.equal(es.text('Time cards'), 'Tarjetas de tiempo');
  assert.equal(es.text('Notice board'), 'Tablón de avisos');
});

// The Tests tab and the results kept on the server (#566).
test('a test does not start without a name, and runs as an ordinary Practice run', () => {
  const tests = screens.slice(screens.indexOf('function showTests'), screens.indexOf('async function finishTest'));
  assert.match(tests, /<input id="sv-tested" type="text" autocomplete="off" maxlength="40"/);
  assert.match(tests, /if \(!name\) \{[\s\S]*?t\('Type who is being tested first\.'\)[\s\S]*?return;\s*\}\s*testedName = name;\s*startTest\(button\.dataset\.deck, name\);/);
  // the same decks as Practice, minus the ones nobody can play
  assert.match(app, /const quizzes = DECKS\.filter\(\(deck\) => !deck\.questionCount && deck\.verified\);/);
  assert.match(app, /run = createRun\(\{ name, cards: flash \? cardsToday\(selectFlashCards\(flash\)\) : practiceCards\(deck\) \}\);\s*run\.supervised = true;\s*showCard\(\);/);
});

test('the result goes to the server once, and not into this phone\'s Shift log', () => {
  const show = app.slice(app.indexOf('function showResults()'), app.indexOf('function missedMarkup'));
  // decided before the Shift log is touched
  assert.ok(show.indexOf('if (run.supervised)') < show.indexOf('log.append(summary)'));
  assert.match(show, /if \(run\.supervised\) return supervisorScreens\(\)\.then\(\(s\) => s\.finishTest\(summary, activeDeck \? activeDeck\.id : 'practice', /);
  // one function sends, another draws: a redraw never sends again
  const finish = screens.slice(screens.indexOf('async function finishTest'), screens.indexOf('function showTestResult'));
  assert.equal((finish.match(/apiSend\('POST', '\/supervisor\/results', payload\)/g) ?? []).length, 1);
  const draw = screens.slice(screens.indexOf('function showTestResult'), screens.indexOf('function showAllResults'));
  assert.match(draw, /`, 'tests', \(\) => showTestResult\(summary, payload, state, reason\)\);/);
  // a failed save says so and can be tried again
  assert.match(draw, /state === 'failed' \? `[\s\S]*?t\('This result was not saved\.'\)[\s\S]*?id="sv-save-again"/);
  // the name typed is never kept on the phone
  assert.doesNotMatch(screens, /localStorage|sessionStorage/);
});

test('stopping a supervised test goes back to the Tests tab', () => {
  assert.match(app, /const supervised = run\.supervised === true;/);
  assert.match(app, /if \(supervised\) staffScreen\(supervisorScreens, \(s\) => s\.showTests\(\)\);\s*else showDeckPicker\(sorterName\);/);
});

test('the supervisor lists and removes their own results; the owner reads everyone\'s', () => {
  assert.match(screens, /api\('\/supervisor\/results'\)/);
  assert.match(screens, /apiSend\('DELETE', `\/supervisor\/results\/\$\{result\.id\}`\)/);
  assert.match(screens, /<button id="sv-result-keep" class="primary"/);
  // the typed name is always escaped
  assert.match(screens, /<b>\$\{esc\(result\.tested_name\)\}<\/b>/);
  assert.match(owner, /<button id="owner-test-results" class="lab-choice"/);
  assert.match(owner, /api\('\/ranked\/owner\/test-results'\)/);
  assert.match(owner, /<b>\$\{esc\(result\.tested_name\)\}<\/b>/);
  // the owner only reads: nothing on that screen writes
  const ownerResults = owner.slice(owner.indexOf('function showOwnerTestResults'), owner.indexOf('// Accounts (#271)'));
  assert.doesNotMatch(ownerResults, /apiSend/);
  const es = createLanguage(null);
  es.set('es');
  assert.equal(
    es.text('A result is removed {days} days after the test. Only you and the app owner can see these.', { days: 90 }),
    'Un resultado se elimina 90 días después de la prueba. Solo tú y el dueño de la app pueden verlos.',
  );
});
