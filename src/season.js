// season.js (#634) — the season's face.
//
// Every piece that says "this is Season N" is drawn here, so the screens
// only place them: the stamp, the kraft slip (the prize and the days left),
// the dates slip, what one quiz is made of, and the prize card.
//
// A NEW SEASON CHANGES THREE THINGS AND NO SCREEN:
//   1. the tokens in index.html, the rule marked "Season tokens (#633, #634)"
//      (--season-*: the kraft, the tape, the paper, the ink, the stamp's seal);
//   2. the stamp: nothing to draw, its number and dates come from the server
//      (seasonFacts below); a season that wants another seal swaps STAMP;
//   3. the prize picture: one line in PRIZE_ART.
//
// Nothing here fetches, keeps state or moves. Every function returns markup.

import { seasonStamp, mystery, smallBox, conveyor } from './art.js';

const ZONE = 'America/New_York';   // where the season's dates are set (seasonNotice.js)
const DAY = 86400000;

// 2. The stamp. One function for every season; the words are the app's.
const STAMP = seasonStamp;

// 3. The prize pictures that are drawn (inline SVG, both themes). A prize
// with no drawing here falls back to the image file src/prize.js names.
const PRIZE_ART = {
  mystery,
};

const digits = (text) => {
  const m = /(\d+)/.exec(String(text ?? ''));
  return m ? Number(m[1]) : null;
};
const time = (value) => {
  const ms = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(ms) ? null : ms;
};

// What the season is, from whichever read the screen already has:
// /ranked/season, /ranked/season/notice or a leaderboard. Null when the read
// failed: a screen then shows no face instead of an invented one.
export function seasonFacts(src, { now = Date.now() } = {}) {
  if (!src) return null;
  const pre = src.phase === 'pre_season' || src.started === false;
  const number = pre
    ? (src.number ?? src.next_number ?? null)
    : (src.number ?? digits(src.label ?? src.season_label));
  const start = time(src.started_at ?? src.announced_start);
  const end = time(src.closes_at ?? src.announced_end);
  const facts = { pre, number, start, end, prize: src.prize ?? null, ended: false, left: null, total: null, gone: null, toGo: null };
  if (pre) {
    if (start !== null && start > now) facts.toGo = Math.ceil((start - now) / DAY);
    return facts;
  }
  if (start !== null && end !== null && end > start) {
    facts.total = Math.ceil((end - start) / DAY);
    facts.ended = now >= end;
    // Before the first day the whole season is still ahead.
    facts.left = facts.ended ? 0 : Math.min(facts.total, Math.ceil((end - now) / DAY));
    facts.gone = facts.total - facts.left;
  } else if (end !== null) {
    facts.ended = now >= end;
    facts.left = facts.ended ? 0 : Math.ceil((end - now) / DAY);
  }
  return facts;
}

const dayMonth = (ms, locale, month) => new Date(ms).toLocaleDateString(locale, { month, day: 'numeric', timeZone: ZONE });
// "JAN 14 – FEB 28" / "14 ENE – 28 FEB": the stamp's lower ring.
export function shortRange(facts, locale) {
  if (!facts || facts.start === null || facts.end === null) return '';
  const one = (ms) => dayMonth(ms, locale, 'short').replace(/\./g, '').toUpperCase();
  return `${one(facts.start)} – ${one(facts.end)}`;
}
// "January 14 – February 28" / "14 de enero – 28 de febrero".
export function longRange(facts, locale) {
  if (!facts || facts.start === null || facts.end === null) return '';
  return `${dayMonth(facts.start, locale, 'long')} – ${dayMonth(facts.end, locale, 'long')}`;
}

// The season's name in the app's language: "Season 2" / "Temporada 2", and
// in the Pre-Season before it "Pre-Season 2" (the first one has no number,
// as in app.js seasonTitle).
export function seasonName(facts, { t }) {
  if (!facts || facts.number === null) return t(facts?.pre ? 'Pre-Season' : 'Season');
  if (facts.pre) return facts.number > 1 ? `${t('Pre-Season')} ${facts.number}` : t('Pre-Season');
  return `${t('Season')} ${facts.number}`;
}

// What a leaderboard is called: "Season 2 Pre-Season" before Season 2, so it
// is not taken for Season 1's; then the season's own label. Takes a
// leaderboard read or a season read. '' when there is no season to name.
export function boardTitle(src, { t }) {
  if (!src?.phase) return '';
  if (src.phase !== 'pre_season') return src.season_label ?? src.label ?? '';
  return src.pre_season_number > 1
    ? t('Season {n} Pre-Season', { n: src.pre_season_number })
    : t('Pre-Season');
}

// "Points go back to 0 on January 14.": only in a Pre-Season whose season has
// an announced start still ahead.
export function resetLine(facts, { t, locale }) {
  if (!facts?.pre || !facts.toGo) return '';
  return t('Points go back to 0 on {date}.', { date: dayMonth(facts.start, locale, 'long') });
}

// The finished season's winners, congratulated on Home. `face` draws a
// player's icon or initial. '' when nobody won, so no empty card is shown.
export function winnersCard(board, { t, esc }, { prize, face }) {
  const winners = board.rows.filter((row) => row.hat);
  if (winners.length === 0) return '';
  return `
    <img class="cg-prize" src="${esc(prize.image)}" alt="">
    <p class="lab-eyebrow">${esc(t('{season} winners', { season: board.season_label }))}</p>
    <h2>${esc(t('Congratulations!'))}</h2>
    ${winners.length === 3 ? `<p class="cg-line">${esc(t(prize.won))}</p>` : ''}
    <ol class="cg-faces">${winners.map((row) => `
      <li><span class="cg-face">${face(row)}<i>${row.place}</i></span><b>${esc(row.username)}</b></li>`).join('')}
    </ol>`;
}

// The stamp. `dates` puts the dates on its lower ring (96 px and up);
// without them it is the two-line form that still reads at 44 px.
export function stampMarkup(facts, ctx, { dates = false, cls = '' } = {}) {
  if (!facts || facts.number === null) return '';
  const { t, esc, locale } = ctx;
  const bottom = dates ? shortRange(facts, locale) : '';
  const name = seasonName(facts, ctx);
  return `<span class="sx-stamp${facts.pre ? ' is-coming' : ''}${cls ? ` ${cls}` : ''}" role="img" aria-label="${esc(name)}">${
    STAMP({ top: t('Season').toUpperCase(), big: String(facts.number), bottom })}</span>`;
}

// The days, as the big figure of a slip: "46 / days left", or in a
// Pre-Season "33 / days to go". Empty when the dates are not known.
export function daysMarkup(facts, { t, esc, number }) {
  if (!facts) return '';
  const cell = (n, words) => `<span class="sx-days"><b>${esc(number(n))}</b><small>${esc(words)}</small></span>`;
  if (facts.pre) return facts.toGo ? cell(facts.toGo, t(facts.toGo === 1 ? 'day to go' : 'days to go')) : '';
  if (facts.ended) return `<span class="sx-days is-words"><small>${esc(t('Season over'))}</small></span>`;
  if (facts.left === null) return '';
  return cell(facts.left, t(facts.left === 1 ? 'day left' : 'days left'));
}

// The prize picture for a prize key (src/prize.js). `prize` is prizeOf(key).
// A phone that has not been told the season's prize yet (key null) shows no
// picture until the read answers, rather than last season's.
export function prizeArt(key, prize, esc) {
  if (!key) return '';
  const draw = PRIZE_ART[key];
  return draw ? draw() : `<img src="${esc(prize.image)}" alt="">`;
}

// The kraft slip: a strip of cardboard with a piece of tape, the prize on
// the left and the days on the right. Home's hero ends in it (there it is
// also the link to the manual), the podium stands on it.
//   words: { strong, small }   href: when it is a link
export function slipMarkup(facts, ctx, { prizeKey, prize, strong, small, href = '', id = '', how = false } = {}) {
  const { esc } = ctx;
  const tag = href ? 'a' : 'div';
  const link = href ? ` href="${esc(href)}" target="_blank" rel="noopener"` : '';
  return `<${tag}${id ? ` id="${esc(id)}"` : ''} class="home-prize sx-slip${href ? ' home-prize-link' : ''}"${how ? ' data-prize-how' : ''}${link}>
      <span class="sx-slip-art" data-prize-art data-prize-key="${esc(prizeKey ?? '')}" aria-hidden="true">${prizeArt(prizeKey, prize, esc)}</span>
      <span class="sx-slip-words"><span class="sx-slip-title"><strong data-prize-name>${esc(strong)}</strong>${href ? '<span class="lab-arrow" aria-hidden="true">→</span>' : ''}</span><small>${esc(small)}</small></span>
      <span class="sx-slip-days" data-season-days>${daysMarkup(facts, ctx)}</span>
    </${tag}>`;
}

// What one quiz is, shown: a pile of boxes for each difficulty on a strip of
// conveyor, each with what a right and a wrong answer are worth, and the
// bonus as the gold box. `questions` is the season's quiz length (9, or 15
// in Season 1, which has no bonus).
const TICK = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.4 5 8.8l4.6-5.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CROSS = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
export function quizAnatomy({ t, esc }, { questions = 9 } = {}) {
  const each = Math.round(questions / 3);
  const bonus = questions !== 15;
  const pile = (n, state) => `<span class="sx-pile" style="--per:${n > 4 ? 3 : 2}" aria-hidden="true">${
    Array.from({ length: n }, () => `<i>${smallBox({ state })}</i>`).join('')}</span>`;
  const worth = (up, down) => `<span class="sx-worth"><b class="up">${TICK}+${up}</b><b class="down">${CROSS}${down === 0 ? '0' : `−${down}`}</b></span>`;
  const col = (name, up, down, cls = '', n = each, state = 'plain') => `
      <li class="sx-col${cls}">${pile(n, state)}<span class="sx-col-tag"><strong>${esc(name)}</strong>${worth(up, down)}</span></li>`;
  const said = [
    t('{n} questions: {each} Easy, {each} Medium, {each} Hard.', { n: questions, each }),
    t('Easy: +10 right, -15 wrong.'), t('Medium: +20 right, -10 wrong.'), t('Hard: +30 right, -5 wrong.'),
    bonus ? t('After question 5 comes a bonus question: +20 right, and nothing lost if you miss. 20 seconds.') : '',
  ].filter(Boolean).join(' ');
  return `
    <section class="sx-quiz">
      <p class="sx-quiz-head"><strong>${esc(t('One quiz'))}</strong><span>${esc(t('{n} questions · 10 seconds each', { n: questions }))}</span></p>
      <p class="sr-only">${esc(said)}</p>
      <ol class="sx-cols${bonus ? ' has-bonus' : ''}" aria-hidden="true">
        ${col(t('Easy'), 10, 15)}${col(t('Medium'), 20, 10)}${col(t('Hard'), 30, 5)}${
          bonus ? col(t('Bonus'), 20, 0, ' is-bonus', 1, 'star') : ''}
        <li class="sx-belt">${conveyor({ width: 318 })}</li>
      </ol>
    </section>`;
}

// The prize as something to want: the picture large in an open box, its
// name, and the three places that win it.
export function prizeCard({ t, esc }, { prizeKey, prize }) {
  return `
    <div class="home-prize sx-prize">
      <span class="sx-prize-art" data-prize-art data-prize-key="${esc(prizeKey ?? '')}" aria-hidden="true">${prizeArt(prizeKey, prize, esc)}</span>
      <span class="sx-prize-words">
        <strong data-prize-name>${esc(t(prize.name))}</strong>
        <small>${esc(t('Prize for the podium: 1st, 2nd and 3rd'))}</small>
        <span class="sx-places" aria-hidden="true"><i>1</i><i>2</i><i>3</i></span>
      </span>
    </div>`;
}

// The season's dates on a paper slip: the stamp with its dates, the range
// in words, a strip with one tick a day (the days gone are inked), and the
// sentence the app already says about the season.
export function datesSlip(facts, ctx, { line = '', closes = '' } = {}) {
  const { esc, locale } = ctx;
  const range = longRange(facts, locale);
  const track = facts && !facts.pre && facts.total
    ? `<span class="sx-track" style="--gone:${facts.gone};--total:${facts.total}" aria-hidden="true"><i></i></span>` : '';
  return `
    <div class="sx-paper sx-dates">
      ${stampMarkup(facts, ctx, { dates: true })}
      <div class="sx-dates-words">
        ${range ? `<strong>${esc(range)}</strong>` : ''}
        ${track}
        <span class="sx-dates-days">${daysMarkup(facts, ctx)}</span>
      </div>
      ${line ? `<p class="sx-dates-line">${esc(line)}</p>` : ''}
      ${closes ? `<p class="sx-dates-line sx-dates-closes">${esc(closes)}</p>` : ''}
    </div>`;
}
