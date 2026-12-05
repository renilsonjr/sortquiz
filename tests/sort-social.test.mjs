// Sort Social (#568): the feed supervisors and the owner share.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLanguage } from '../src/i18n.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/app.js');
const owner = read('../src/ownerScreens.js');
const screens = read('../src/supervisorScreens.js');
const page = read('../index.html');
const social = screens.slice(screens.indexOf('// Sort Social (#568)'), screens.indexOf('return { showHome'));

test('the placeholder is gone and the screen talks to the server', () => {
  assert.doesNotMatch(screens, /Sort Social is being built/);
  assert.doesNotMatch(screens, /Being built/);
  assert.match(social, /api\(`\/supervisor\/social\/posts\$\{next \? `\?before=\$\{encodeURIComponent\(next\)\}` : ''\}`\)/);
  assert.match(social, /apiSend\('POST', '\/supervisor\/social\/posts', \{ body: body\.value, visibility: draft\.visibility \}\)/);
  assert.match(social, /apiSend\(post\.liked \? 'DELETE' : 'PUT', `\/supervisor\/social\/posts\/\$\{post\.id\}\/like`\)/);
  assert.match(social, /apiSend\('POST', `\/supervisor\/social\/posts\/\$\{post\.id\}\/replies`/);
});

test('nothing a person typed is ever put on the page as markup', () => {
  // every ${...} that carries somebody's words goes through esc()
  for (const raw of ['${post.body}', '${reply.body}', '${item.body}', '${post.author}', '${reply.author}', '${item.author}', '${draft.body}']) {
    assert.ok(!social.includes(raw), `unescaped ${raw}`);
  }
  assert.match(social, /<p class="sv-body">\$\{esc\(post\.body\)\}<\/p>/);
  assert.match(social, /<span class="sv-body">\$\{esc\(reply\.body\)\}<\/span>/);
});

test('the limits on the page match the ones the server keeps', () => {
  const rules = read('../backend/auth/social.py');
  assert.match(rules, /^POST_MAX = 500$/m);
  assert.match(rules, /^REPLY_MAX = 300$/m);
  assert.match(social, /id="social-body" rows="3" maxlength="500"/);
  assert.match(social, /class="sv-reply-text" type="text" maxlength="300"/);
});

test('a post is Public or Only I can see, and the page says a private one is still stored', () => {
  assert.match(social, /data-visibility="public" aria-pressed/);
  assert.match(social, /data-visibility="private" aria-pressed/);
  assert.ok(social.includes("t('Only you will see this in the app. It is still stored on the server.')"));
  // a private post has no likes and no replies to show
  assert.match(social, /\$\{isPublic \? `\s*<button class="ghost sv-like"/);
  assert.match(social, /\$\{isPublic \? '<div class="sv-replies" hidden><\/div>' : ''\}/);
});

test('removing asks first, and uses the owner path so a fresh Quiz Code can be asked for', () => {
  assert.match(social, /function confirmRemove\(/);
  assert.match(social, /apiSendOwner\('DELETE', path\)/);
  assert.match(social, /id="social-keep" class="primary"/);
  assert.match(social, /\$\{post\.can_remove \? `<button class="ghost sv-post-remove"/);
});

test('older posts come a page at a time, by scrolling or by the button', () => {
  assert.match(social, /IntersectionObserver/);
  assert.match(social, /id="social-more-btn"/);
  assert.match(social, /more\.hidden = next === null/);
});

test('the owner reaches Sort Social from Owner tools and gets a way back', () => {
  assert.match(owner, /id="owner-social"/);
  assert.match(owner, /#owner-social'\)\.addEventListener\('click', \(\) => showSocial\(showOwnerTools\)\)/);
  assert.match(app, /showSocial: \(back\) => staffScreen\(supervisorScreens, \(s\) => s\.showSocial\(\{ back \}\)\)/);
  assert.match(social, /const tab = back \? 'profile' : 'social'/);
  assert.match(app, /apiSendOwner, backLink, avatarEmoji,\n\s*account: \(\) => session/);
});

test('the styles sit before the Handler block and keep day gold readable', () => {
  const at = page.indexOf('.sv-compose {');
  assert.ok(at > 0 && at < page.indexOf('Handler, the conveyor mini-game (#395)'));
  assert.match(page, /\.sv-like\[aria-pressed="true"\] \{ border-color: var\(--gold-ring\); color: var\(--gold-ring\); \}/);
  assert.match(page, /\.sv-replies\[hidden\] \{ display: none; \}/);
});

test('Sort Social speaks Spanish', () => {
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Only I can see'), 'Solo yo la veo');
  assert.equal(es.text('{n} replies', { n: 3 }), '3 respuestas');
  assert.equal(es.text('Only you will see this in the app. It is still stored on the server.'), 'Solo tú la verás en la app. Aun así se guarda en el servidor.');
});
