// The season's face (#634): the pieces src/season.js draws for Home, the
// Quiz Cup start, the leaderboard, the profile and Practice. They are pure
// markup, so they are read here as the screens would place them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const { modules: [season, { createLanguage }, { escapeHtml }], cleanup } =
  await loadAppModules(['src/season.js', 'src/i18n.js', 'src/common.js']);
test.after(cleanup);
const { seasonFacts, seasonName, stampMarkup, daysMarkup, slipMarkup, datesSlip, quizAnatomy, prizeCard, prizeArt, shortRange, longRange, boardTitle, resetLine, winnersCard } = season;

const DAY = 86400000;
// Season 2 as /ranked/season says it: 2026-12-26 to 2027-02-09.
const start = Date.parse('2026-12-26T05:00:00Z');
const end = Date.parse('2027-02-09T05:00:00Z');
const open = { phase: 'season', number: 2, label: 'Season 2', started_at: new Date(start).toISOString(), closes_at: new Date(end).toISOString(), prize: 'mystery' };
const pre = { phase: 'pre_season', started: false, next_number: 2, announced_start: new Date(start).toISOString(), announced_end: new Date(end).toISOString() };

function ctx(code = 'en') {
  const language = createLanguage();
  language.set(code);
  return { t: (k, v) => language.text(k, v), esc: escapeHtml, locale: language.locale, number: (n) => language.number(n), language };
}

test('days left counts whole days to the end, and never more than the season has', () => {
  assert.equal(seasonFacts(open, { now: start + 10 * DAY }).left, 35);
  assert.equal(seasonFacts(open, { now: start + 10 * DAY + 1 }).left, 35, 'part of a day still counts as a day');
  assert.equal(seasonFacts(open, { now: start - 5 * DAY }).left, 45, 'before day one the whole season is ahead');
  const done = seasonFacts(open, { now: end });
  assert.equal(done.ended, true);
  assert.equal(done.left, 0);
  const mid = seasonFacts(open, { now: start + 10 * DAY });
  assert.equal(mid.total, 45);
  assert.equal(mid.gone, 10);
  assert.equal(mid.number, 2);
  assert.equal(mid.pre, false);
});

test('a failed read draws no face, rather than an invented one', () => {
  assert.equal(seasonFacts(null), null);
  assert.equal(stampMarkup(null, ctx()), '');
  assert.equal(daysMarkup(null, ctx()), '');
  // a season with no number has no stamp either
  assert.equal(stampMarkup(seasonFacts({ phase: 'season' }), ctx()), '');
  // a label is enough for the number
  assert.equal(seasonFacts({ phase: 'season', label: 'Season 3' }).number, 3);
});

test('the stamp says the season in both languages, with its dates on the ring when asked', () => {
  const facts = seasonFacts(open, { now: start + DAY });
  const en = stampMarkup(facts, ctx('en'), { dates: true });
  assert.match(en, /^<span class="sx-stamp" role="img" aria-label="Season 2">/);
  assert.match(en, />SEASON</);
  assert.match(en, />2</);
  assert.ok(en.includes(shortRange(facts, 'en-US')) && shortRange(facts, 'en-US').includes('DEC 26'));
  const es = stampMarkup(facts, ctx('es'));
  assert.match(es, /aria-label="Temporada 2"/);
  assert.match(es, />TEMPORADA</);
  assert.equal(stampMarkup(facts, ctx('en')).includes('DEC'), false, 'the small stamp has no dates');
  assert.match(longRange(facts, ctx('es').locale), /diciembre/);
});

test('days left and days to go, in English and Spanish', () => {
  const facts = seasonFacts(open, { now: start + 10 * DAY });
  assert.match(daysMarkup(facts, ctx('en')), /<b>35<\/b><small>days left<\/small>/);
  assert.match(daysMarkup(facts, ctx('es')), /<b>35<\/b><small>días restantes<\/small>/);
  const last = seasonFacts(open, { now: end - DAY / 2 });
  assert.match(daysMarkup(last, ctx('en')), /<b>1<\/b><small>day left<\/small>/);
  assert.match(daysMarkup(seasonFacts(open, { now: end + DAY }), ctx('es')), /Temporada terminada/);
  const coming = seasonFacts(pre, { now: start - 3 * DAY });
  assert.match(daysMarkup(coming, ctx('en')), /<b>3<\/b><small>days to go<\/small>/);
  assert.match(daysMarkup(coming, ctx('es')), /días para empezar/);
});

test('Pre-Season: the stamp is the season to come, greyed, and nothing counts down to a prize', () => {
  const facts = seasonFacts(pre, { now: start - 3 * DAY });
  assert.equal(facts.pre, true);
  assert.equal(facts.number, 2);
  assert.equal(facts.left, null);
  assert.equal(seasonName(facts, ctx('en')), 'Pre-Season 2');
  assert.equal(seasonName(seasonFacts({ phase: 'pre_season', number: 1 }), ctx('en')), 'Pre-Season');
  assert.match(stampMarkup(facts, ctx('en')), /^<span class="sx-stamp is-coming"/);
  // the dates slip has no day-by-day strip before the season has days
  assert.doesNotMatch(datesSlip(facts, ctx('en')), /sx-track/);
  assert.match(datesSlip(seasonFacts(open, { now: start + 10 * DAY }), ctx('en')), /--gone:10;--total:45/);
});

test('the kraft slip is the prize, the days, and the manual link on Home', () => {
  const c = ctx('en');
  const prize = { name: 'Mystery prize', howTo: 'How to win', image: 'assets/x.svg' };
  const link = slipMarkup(seasonFacts(open, { now: start + 10 * DAY }), c, {
    id: 'home-hat-howto', how: true, href: 'a"b.pdf', prizeKey: 'mystery', prize, strong: 'How to <win>', small: 'podium',
  });
  assert.match(link, /^<a id="home-hat-howto" class="home-prize sx-slip home-prize-link" data-prize-how href="a&quot;b\.pdf" target="_blank" rel="noopener">/);
  assert.ok(link.includes('How to &lt;win&gt;'), 'words are escaped');
  assert.match(link, /data-season-days><span class="sx-days"><b>35<\/b>/);
  assert.match(link, /<\/a>$/);
  const plain = slipMarkup(null, c, { prizeKey: 'mystery', prize, strong: 'x', small: 'y' });
  assert.match(plain, /^<div class="home-prize sx-slip"/);
  assert.doesNotMatch(plain.split('\n')[0], /href=/);
  assert.doesNotMatch(plain, /lab-arrow/);
});

test('a prize is drawn when the season has a drawing, else its file; none before the read', () => {
  const esc = escapeHtml;
  assert.match(prizeArt('mystery', {}, esc), /^<svg/);
  assert.equal(prizeArt('mug', { image: 'assets/mug.svg' }, esc), '<img src="assets/mug.svg" alt="">');
  assert.equal(prizeArt(null, { image: 'assets/prize-hat.svg' }, esc), '', 'no last-season picture while unknown');
  const card = prizeCard(ctx('es'), { prizeKey: 'mystery', prize: { name: 'Season', image: '' } });
  assert.match(card, /<strong data-prize-name>Temporada<\/strong>/);
  assert.match(card, /<i>1<\/i><i>2<\/i><i>3<\/i>/);
});

test('one quiz: three piles of three and the bonus box, said in full for a screen reader', () => {
  const nine = quizAnatomy(ctx('en'), { questions: 9 });
  assert.equal((nine.match(/<li class="sx-col/g) ?? []).length, 4);
  assert.equal((nine.match(/<li class="sx-col is-bonus">/g) ?? []).length, 1);
  assert.match(nine, /\+10[\s\S]*−15[\s\S]*\+20[\s\S]*−10[\s\S]*\+30[\s\S]*−5[\s\S]*\+20[\s\S]*>0</);
  assert.match(nine, /<p class="sr-only">9 questions: 3 Easy, 3 Medium, 3 Hard\./);
  assert.match(nine, /bonus question/);
  assert.match(nine, /aria-hidden="true"/);
  // Season 1's fifteen had no bonus
  const fifteen = quizAnatomy(ctx('en'), { questions: 15 });
  assert.doesNotMatch(fifteen, /is-bonus|has-bonus/);
  const es = quizAnatomy(ctx('es'), { questions: 9 });
  assert.match(es, /Una prueba/);
  assert.match(es, /9 preguntas · 10 segundos cada una/);
});

test('every new word has its Spanish', () => {
  const language = createLanguage();
  language.set('es');
  for (const key of ['One quiz', '{n} questions · 10 seconds each', 'days left', 'day left', 'days to go', 'day to go', 'Season over', 'questions']) {
    assert.notEqual(language.text(key), key, `no Spanish for: ${key}`);
  }
});

test('a new season is tokens + stamp + prize drawing: each said once, in one place', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const src = readFileSync(new URL('../src/season.js', import.meta.url), 'utf8');
  assert.match(src, /\nconst STAMP = /);
  assert.match(src, /\nconst PRIZE_ART = \{/);
  // one token rule and its Day twin: every --season-* is declared there and nowhere else
  const at = html.indexOf('/* Season tokens (#633, #634)');
  assert.notEqual(at, -1);
  const rule = html.slice(at, html.indexOf('/* Quiz Cup, one screen (#633)', at));
  const night = rule.slice(rule.indexOf(':root {'), rule.indexOf('}'));
  const day = rule.slice(rule.indexOf('html[data-theme="day"] {'));
  const names = [...night.matchAll(/(--season-[\w-]+):/g)].map((m) => m[1]);
  assert.ok(names.length >= 15);
  for (const name of names) assert.ok(day.includes(`${name}:`), `${name} has no Day value`);
  const declared = [...html.matchAll(/(--season-[\w-]+):/g)].length;
  assert.equal(declared, names.length * 2, 'a --season-* token is declared outside the one rule');
  // the season's face never loops and never animates everything
  const face = html.slice(html.indexOf("/* The season's face (#634)"), html.indexOf("/* end of the season's face (#634) */"));
  assert.ok(face.length > 1000);
  assert.doesNotMatch(face, /infinite|transition: all/);
  assert.match(html, /<link rel="modulepreload" href="src\/season\.js">/);
});

// --- The leaderboard's name, and the finished season's winners on Home ---

const words = ctx();

test('a Pre-Season board is named with the season it leads to', () => {
  assert.equal(boardTitle({ phase: 'pre_season', season_label: null, pre_season_number: 2 }, words), 'Season 2 Pre-Season');
  assert.equal(boardTitle({ phase: 'pre_season', pre_season_number: null }, words), 'Pre-Season');
});

test('an official board carries the season\'s own label, and no season has no name', () => {
  assert.equal(boardTitle({ phase: 'official', season_label: 'Season 2' }, words), 'Season 2');
  assert.equal(boardTitle({ phase: null, season_label: null }, words), '');
  assert.equal(boardTitle(null, words), '');
});

test('the reset date is said only in a Pre-Season with an announced start ahead', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const pre = seasonFacts({ phase: 'pre_season', announced_start: '2027-01-14T05:00:00Z' }, { now });
  assert.equal(resetLine(pre, words), 'Points go back to 0 on January 14.');
  assert.equal(resetLine(seasonFacts({ phase: 'pre_season' }, { now }), words), '');
  assert.equal(resetLine(seasonFacts({ phase: 'official', label: 'Season 2', started_at: '2027-01-14T05:00:00Z' }, { now }), words), '');
  assert.equal(resetLine(null, words), '');
});

const row = (place, username, hat = true) => ({ place, username, hat, avatar: null });
const prize = { image: 'assets/prize-hat.svg', won: 'These three won the UPS hats.' };
const card = (rows) => winnersCard({ season_label: 'Season 1', rows }, words, { prize, face: (r) => r.username[0] });

test('the winners card names the three who won, in place order, and nobody else', () => {
  const html = card([row(1, 'Ana'), row(2, 'Bo'), row(3, 'Cy', false), row(4, 'Di')]);
  assert.match(html, /Season 1 winners/);
  assert.match(html, /Congratulations!/);
  assert.match(html, /These three won the UPS hats\./);
  assert.ok(html.indexOf('Ana') < html.indexOf('Bo') && html.indexOf('Bo') < html.indexOf('Di'));
  assert.doesNotMatch(html, /Cy/);
  assert.match(html, /<i>4<\/i>/, 'the place they really ended on');
});

test('fewer than three winners are not called three, and none draws no card', () => {
  assert.doesNotMatch(card([row(1, 'Ana')]), /These three/);
  assert.equal(card([row(1, 'Ana', false)]), '');
});

test('a username is escaped on the winners card', () => {
  assert.doesNotMatch(card([row(1, '<b>x')]), /<b><b>x/);
});
