// The Home question and the owner's Feedback screen (src/feedbackCard.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const { modules: [{ feedbackCardMarkup, feedbackSummaryMarkup, COMMENT_MAX }], cleanup } = await loadAppModules(['src/feedbackCard.js']);
after(cleanup);
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const owner = readFileSync(new URL('../src/ownerScreens.js', import.meta.url), 'utf8');
const rules = readFileSync(new URL('../backend/feedback/answers.py', import.meta.url), 'utf8');
const deps = {
  t: (key, values = {}) => key.replace(/\{(\w+)\}/g, (_, name) => values[name]),
  esc: (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  language: { date: () => '12/6/2026' },
};
const count = (html, piece) => html.split(piece).length - 1;

test('the recommendation question goes from 0 to 10 and says it is about the app', () => {
  const html = feedbackCardMarkup('recommend', deps);
  assert.equal(count(html, 'class="fb-mark"'), 11);
  assert.match(html, /data-mark="0"/);
  assert.match(html, /data-mark="10"/);
  assert.match(html, /recommend Sort Quiz to a new employee/);
  assert.match(html, /This is about the app, not about the label system\./);
  assert.match(html, /<textarea class="fb-comment" maxlength="500"/);
  assert.equal(COMMENT_MAX, Number(rules.match(/COMMENT_MAX = (\d+)/)[1]));
});

test('the readiness question goes from 1 to 5 and has no comment', () => {
  for (const ask of ['ready_first', 'ready_later']) {
    const html = feedbackCardMarkup(ask, deps);
    assert.equal(count(html, 'class="fb-mark"'), 5);
    assert.doesNotMatch(html, /data-mark="0"/);
    assert.doesNotMatch(html, /textarea/);
    assert.match(html, /How ready do you feel to sort today\?/);
  }
});

test('nothing can be sent before a number is picked, and no thanks is always there', () => {
  const html = feedbackCardMarkup('recommend', deps);
  assert.match(html, /class="primary fb-send" disabled/);
  assert.match(html, /class="ghost fb-skip">No thanks</);
  assert.equal(feedbackCardMarkup('something-else', deps), '');
});

test('Home asks the server which question is due, for a signed-in player only', () => {
  assert.match(app, /\$\{signedIn\(\) \? '<section class="home-stripe" id="home-feedback" hidden><\/section>' : ''\}/);
  assert.match(app, /if \(signedIn\(\)\) fillHomeFeedback\(view\.querySelector\('#home-feedback'\)\);/);
  const fill = app.slice(app.indexOf('async function fillHomeFeedback('), app.indexOf('async function fillHomeNotices('));
  assert.match(fill, /await api\('\/feedback\/prompt'\)/);
  assert.match(fill, /if \(!body\?\.ask \|\| !section\.isConnected\) return;/);
});

const summary = {
  recommend: { answers: 4, skipped: 1, promoters: 2, passives: 1, detractors: 1, average: 7.2, nps: 25 },
  comments: [{ score: 9, comment: '<b>Helped</b>', created_at: 'x' }],
  readiness: { first_answers: 3, first_average_all: 2.3, pairs: 2, first_average: 2, later_average: 4, later_after_days: 21 },
};

test('the owner reads the score, the split, the comments and the before and after', () => {
  const html = feedbackSummaryMarkup(summary, deps);
  assert.match(html, /<small>NPS<\/small><b>\+25<\/b><span>4 answers<\/span>/);
  assert.match(html, /class="fb-pro" style="width:50%"/);
  assert.match(html, /1 said no thanks/);
  assert.match(html, /&lt;b&gt;Helped&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>Helped<\/b>/);
  assert.match(html, /From 2 to 4, among 2 people who answered both times\./);
  assert.match(html, /Answers carry no names\./);
});

test('an empty summary says so instead of showing a score', () => {
  const html = feedbackSummaryMarkup({
    recommend: { answers: 0, skipped: 0, promoters: 0, passives: 0, detractors: 0, average: null, nps: null },
    comments: [],
    readiness: { first_answers: 0, first_average_all: null, pairs: 0, first_average: null, later_average: null, later_after_days: 21 },
  }, deps);
  assert.match(html, /No answers yet\./);
  assert.match(html, /No before and after yet\./);
  assert.doesNotMatch(html, /NPS/);
});

test('a negative score is shown with its sign', () => {
  const html = feedbackSummaryMarkup({ ...summary, recommend: { ...summary.recommend, nps: -10 } }, deps);
  assert.match(html, /<b>-10<\/b>/);
});

test('the owner has a way in, and the screen reads the owner route', () => {
  assert.match(owner, /<button id="owner-feedback" class="lab-choice" type="button">/);
  assert.match(owner, /await api\('\/feedback\/summary'\)/);
});
