import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const { modules: [{ createLanguage }], cleanup } = await loadAppModules(['src/i18n.js']);
after(cleanup);

// Home opens on the Quiz Cup card now (the poster left the screen). Read the
// actual home source, so a copy edit that loses the prize or its Spanish
// entry is caught here.
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const home = app.slice(app.indexOf('function showStart()'), app.indexOf('async function fillLaunchCallout'));
const prize = app.slice(app.indexOf('function prizeLine('), app.indexOf('function boardNotice('));

test('Home no longer carries the poster', () => {
  assert.doesNotMatch(home, /home-podium\.jpg/);
});

test('Home states the prize in English and Spanish', () => {
  // This used to read the sentence under the Quiz Cup card's title -- "15
  // questions, ten seconds each. The top 3 win a UPS hat." -- which the
  // owner had removed as repetition. What it was guarding is that Home
  // says what the prize IS, in both languages, and Home still does: the
  // prize line carries the cap picture with "UPS hat" over who wins it.
  // The evidence moved again when the leaderboard came to Home: the line
  // is prizeLine() now, shared with Quiz Cup, and it names the podium.
  // The "Play for the podium" title went with the label cuts: the gold
  // eyebrow one line above already says Quiz Cup, so the title repeated the
  // place and said no fact. The eyebrow is now the guard.
  assert.ok(home.includes("t('Quiz Cup')"), 'Home should name the Quiz Cup block');
  assert.ok(home.includes('${prizeLine({ howTo: true })}'), 'Home should show the prize line');
  // On Home it is the way to the rules: it opens the player manual.
  // #634: the line is the hero's kraft slip (season.js slipMarkup), still a
  // link to the manual with the "how to win" words.
  assert.match(prize, /if \(howTo\) \{\s*return slipMarkup\(null, faceCtx\(\), \{\s*id: 'home-hat-howto', how: true, href: manualHref\(\), prizeKey: key, prize,\s*strong: t\(prize\.howTo\), small: t\('Prize for the podium: 1st, 2nd and 3rd'\),/);
  // which prize is the season's (#621): the words come from src/prize.js
  assert.ok(prize.includes('t(prize.howTo)') && prize.includes('t(prize.name)'));
  assert.ok(prize.includes("t('Prize for the podium: 1st, 2nd and 3rd')"));
  const language = createLanguage();
  assert.equal(language.text('UPS hat'), 'UPS hat');
  language.set('es');
  assert.match(language.text('UPS hat'), /Gorra de UPS/);
  assert.equal(language.text('How to win a free hat'), 'Cómo ganar una gorra gratis');
  assert.match(language.text('Prize for the podium: 1st, 2nd and 3rd'), /podio/);
});

test('the prize tile shows the cut-out cap, inside a phone download budget', () => {
  assert.match(prize, /src="\$\{esc\(prize\.image\)\}"/);
  const svg = readFileSync(new URL('../assets/prize-hat.svg', import.meta.url), 'utf8');
  assert.match(svg, /<clipPath id="cap">/, 'the cap is clipped out of the photo');
  // The page's policy allows images from itself and data: only, so the photo
  // must be embedded rather than fetched from anywhere else.
  assert.doesNotMatch(svg, /href="https?:/);
  assert.ok(svg.length <= 64 * 1024, `Prize artwork is ${svg.length} bytes`);
});

test('the meter fills through the current badge, and Challenger has none', () => {
  const body = app.slice(app.indexOf('function badgeProgress(entry)'), app.indexOf('async function fillHomeIdentity'));
  const BADGE_CAP = { Iron: 1000, Bronze: 2000, Silver: 3000, Gold: 4000 };
  const badgeProgress = new Function('BADGE_CAP', `${body}; return badgeProgress;`)(BADGE_CAP);
  assert.equal(badgeProgress({ badge: 'Bronze', points: 1416 }), 42);
  assert.equal(badgeProgress({ badge: 'Iron', points: 0 }), 0);
  assert.equal(badgeProgress({ badge: 'Iron', points: -30 }), 0, 'a negative total shows an empty meter');
  assert.equal(badgeProgress({ badge: 'Gold', points: 4000 }), 100);
  assert.equal(badgeProgress({ badge: 'Challenger', points: 5200 }), null);
});

test('the Quiz Cup card carries the balance, the badge, the meter and the button', () => {
  // "Your climb" used to be a block of its own two stripes down. The card
  // now says all of it, so a regression that splits them again shows here.
  const hero = home.slice(home.indexOf('home-split-hero'), home.indexOf('home-split-board'));
  for (const hook of ['id="home-ident"', 'id="home-badge"', 'id="home-progress"', 'id="home-ranked"']) {
    assert.ok(hero.includes(hook), `the Quiz Cup stripe should hold ${hook}`);
  }
  assert.ok(hero.indexOf('id="home-progress"') < hero.indexOf('id="home-ranked"'), 'the meter sits above the button');
  // #634: the card ends in the kraft slip: the prize and the days left
  assert.ok(hero.indexOf('id="home-ranked"') < hero.indexOf('${prizeLine({ howTo: true })}'), 'the slip closes the card');
  assert.doesNotMatch(home, /home-split-climb|Your climb/);
  const fill = app.slice(app.indexOf('async function fillHomeIdentity'), app.indexOf('// The season bubble (#452;'));
  for (const hook of ['#home-ident', '#home-badge', '#home-progress']) assert.ok(fill.includes(hook));
});

test('Home offers the three ways to practise in one row, in both languages', () => {
  const row = home.slice(home.indexOf('home-trio'), home.indexOf("t('Your sessions')"));
  const order = ['id="home-handler"', 'id="home-practice"', 'id="home-study"'].map((id) => row.indexOf(id));
  assert.ok(order.every((at) => at > 0) && order[0] < order[1] && order[1] < order[2]);
  for (const label of ['Handler', 'Practice', 'Chart']) assert.ok(row.includes(`t('${label}')`));
  const css = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(css, /\.home-trio \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/);
  const language = createLanguage();
  language.set('es');
  assert.equal(language.text('Chart'), 'Tabla');
});

// ------------------------------------------------ the leaderboard on Home

test('Home shows the leaderboard: the prize, the podium and the way to the full board', () => {
  // #634: the prize is the hero's slip, above the board's stripe; the stripe
  // is the podium, then the button.
  const stripe = home.slice(home.indexOf('home-stripe home-board'), home.indexOf('home-split-actions'));
  assert.ok(stripe.includes("t('Leaderboard')"));
  const order = [home.indexOf('${prizeLine({ howTo: true })}'), home.indexOf('id="home-podium"'), home.indexOf('id="home-board-open"')];
  assert.ok(order.every((at) => at > 0) && order[0] < order[1] && order[1] < order[2], 'prize, then podium, then the button');
  assert.match(home, /#home-board-open'\)\.addEventListener\('click', showLeaderboard\)/);
});

test('a guest sees the prize on Home but no podium, because the standings need an account', () => {
  // #634: the slip closes the hero after the guest/signed-in branch has
  // ended, so both see it; the board's stripe is drawn for a signed-in player only.
  const hero = home.slice(home.indexOf('home-split-hero'), home.indexOf('home-split-board'));
  assert.ok(hero.indexOf('id="home-signin"') > 0 && hero.indexOf('id="home-signin"') < hero.indexOf('${prizeLine({ howTo: true })}'), 'the prize line is outside the signed-in branch');
  assert.match(home, /\$\{signedIn\(\) \? `<section class="home-stripe home-board home-split-board">[\s\S]*id="home-podium"[\s\S]*<\/section>` : ''\}/, 'the podium is inside it');
});

test("Home's podium is the leaderboard's podium, without the Pre-Season sentence", () => {
  const fill = app.slice(app.indexOf('async function fillHomePodium'), app.indexOf('async function fillHomeIdentity'));
  assert.match(fill, /api\('\/ranked\/leaderboard'\)/);
  assert.match(fill, /boardPodium\(board\)/);
  assert.match(fill, /if \(!hasPodium\) return;/, 'fewer than three players: no podium yet');
  // Owner decision 2026-11-29: the sentence is on the leaderboard screen and
  // Home does not repeat it.
  assert.doesNotMatch(fill, /pre_season|These standings win no prize/);
  const board = app.slice(app.indexOf('async function fillLeaderboard'));
  assert.match(board.slice(0, board.indexOf('\n}\n')), /boardPodium\(board\)/);
});

test('the leaderboard opens from Home and goes back to Home', () => {
  const screen = app.slice(app.indexOf('function showLeaderboard()'), app.indexOf('function prizeLine('));
  assert.match(screen, /`, 'home', showLeaderboard\);/);
  assert.match(screen, /#board-back'\)\.addEventListener\('click', showStart\)/);
});

test('Ranked shows the prize where the leaderboard link was', () => {
  const fill = app.slice(app.indexOf('async function fillRanked'));
  const loaded = fill.slice(fill.indexOf('const seasonName ='), fill.indexOf('\n}\n'));
  // #634: the prize card (season.js) for the season's prize key
  assert.ok(loaded.includes("t('Prize')") && loaded.includes('${prizeCard(ctx, { prizeKey: season.prize ?? keptPrize(), prize: prizeOf(season.prize ?? keptPrize()) })}'));
  assert.doesNotMatch(loaded, /ranked-board/, 'the leaderboard link left the loaded Quiz Cup screen');
});
