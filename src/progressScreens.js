// Chart progress on screen: the one bar on Home, and the detailed screen the
// bar and the Profile both open. The numbers come from the server, counted
// from the player's own Ranked answers; nothing here changes them.
//
// Everything the app already owns arrives through `deps`, the same
// arrangement src/profileScreens.js and src/versus/ have.
import { beltList, known, needsWork, rowKey, rowShare } from './chartProgress.js';

export function createProgressScreens(deps) {
  const { labPage, t, esc, language, backLink, api, weakSpots } = deps;

  // A row as the chart names it. "*" is the chart's own mark for every
  // state, so those rows are named by their code alone; the rules that hold
  // for any state say so in words.
  function rowName(row) {
    const code = row.code.startsWith('ends ')
      ? t('ends in {suffix}', { suffix: row.code.slice(5) })
      : row.code;
    if (row.state === '*') return code;
    if (row.state === 'Any state') return `${language.state('Any state')} · ${code}`;
    return `${row.state} ${code}`;
  }

  const STATUS_WORD = {
    strong: 'Strong', learning: 'Getting there', weak: 'Needs work', new: 'Not rated yet',
  };
  function statusWord(status) {
    return t(STATUS_WORD[status] ?? STATUS_WORD.new);
  }

  function meter(percent) {
    return `<div class="profile-bar home-meter"><i style="width:${Math.max(0, Math.min(100, percent))}%"></i></div>`;
  }

  // Home: one bar. The line under it names the row to work on when there is
  // one, and otherwise says how many rows are mastered.
  async function fillHomeCard(box, onOpen) {
    if (!box) return;
    const progress = await api('/ranked/progress');
    if (!progress || !box.isConnected) return;
    const worst = needsWork(progress.rows, 1)[0];
    const line = worst
      ? `<span class="cp-dot is-${esc(worst.status)}" aria-hidden="true"></span>${esc(t('Needs work: {row}', { row: rowName(worst) }))}`
      : esc(t('{n} of {total} chart rows', { n: progress.mastered, total: progress.total }));
    box.innerHTML = `
      <button id="home-chart-open" class="cp-card" type="button">
        <span class="cp-head"><strong>${esc(t('Chart mastered'))}</strong><b class="cp-pct">${progress.percent}%</b></span>
        ${meter(progress.percent)}
        <span class="cp-line">${line}<span class="lab-arrow" aria-hidden="true">→</span></span>
      </button>`;
    box.hidden = false;
    box.querySelector('#home-chart-open').addEventListener('click', onOpen);
  }

  function rowMarkup(row) {
    const belts = beltList(row);
    const rated = row.status !== 'new';
    return `
      <li class="cp-row is-${esc(row.status)}" data-row="${esc(rowKey(row))}">
        <span class="cp-row-name"><b>${esc(rowName(row))}</b>${belts ? `<small>${esc(belts)}</small>` : ''}</span>
        <span class="cp-bar" aria-hidden="true"><i style="width:${rated ? rowShare(row) : 0}%"></i></span>
        <span class="cp-row-n">${row.seen ? `${row.correct}/${row.seen}` : '—'}<span class="sr-only"> · ${esc(statusWord(row.status))}</span></span>
      </li>`;
  }

  function listCard(title, rows) {
    return rows.length ? `
      <section class="home-stripe">
        <p class="lab-eyebrow">${esc(title)}</p>
        <ul class="cp-rows">${rows.map(rowMarkup).join('')}</ul>
      </section>` : '';
  }

  // The way from "these rows need work" to working on them: a short Practice
  // round on those rows. It says why it is recommended, in the player's own
  // numbers, and that Practice costs nothing. Absent when no row needs work
  // or no Practice card covers the ones that do.
  function weakSpotsMarkup(round) {
    if (!round) return '';
    const worst = round.rows[0];
    return `
      <section class="home-stripe">
        <p class="lab-eyebrow">${esc(t('Practice'))}</p>
        <div class="home-spot cp-round">
          <p class="cp-why">${esc(t('You missed {missed} of your {seen} Ranked answers on {row}.', {
            missed: worst.seen - worst.correct, seen: worst.seen, row: rowName(worst),
          }))}</p>
          <div class="cp-chips">${round.rows.map((row) => `<span class="cp-chip">${esc(rowName(row))}</span>`).join('')}</div>
          <button id="cp-practice" class="primary" type="button">${esc(t('Practice my weak spots'))} <span aria-hidden="true">→</span></button>
          <p class="home-climb-note">${esc(t('{n} questions. Practice never changes Ranked points.', { n: round.cards.length }))}</p>
        </div>
      </section>`;
  }

  // `back` is where the Back goes: the screen that opened this one.
  function showProgress(back, tab = 'profile') {
    const view = labPage(`
      <section class="lab-screen screen-progress">
        ${backLink('cp-back')}
        <p class="lab-eyebrow">${esc(t('Profile'))}</p>
        <h1 class="lab-title tab-title">${esc(t('Chart progress'))}</h1>
        <div id="cp-panel"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
      </section>
    `, tab, () => showProgress(back, tab));
    view.querySelector('#cp-back').addEventListener('click', back);
    fillProgress(view.querySelector('#cp-panel'));
    return view;
  }

  async function fillProgress(panel) {
    const progress = await api('/ranked/progress');
    if (!panel.isConnected) return;
    if (!progress) {
      panel.innerHTML = `<p class="notice">${esc(t('Could not load your chart progress.'))}</p>`;
      return;
    }
    const legend = ['strong', 'learning', 'weak', 'new'].map((status) => `
      <span><i class="cp-dot is-${status}" aria-hidden="true"></i>${esc(statusWord(status))}</span>`).join('');
    const cells = progress.digits.map((digit) => `
      <span class="cp-cell is-${esc(digit.status)}" role="img" aria-label="${esc(`${digit.digit}: ${statusWord(digit.status)}`)}">${esc(digit.digit)}</span>`).join('');
    const empty = progress.answers === 0;
    const round = empty ? null : weakSpots?.round(progress.rows) ?? null;
    panel.innerHTML = `
      <div class="home-spot cp-summary">
        <span class="cp-head"><strong>${esc(t('Chart mastered'))}</strong><b class="cp-pct">${progress.percent}%</b></span>
        ${meter(progress.percent)}
        <p class="home-climb-note">${esc(t('{n} of {total} chart rows', { n: progress.mastered, total: progress.total }))} · ${esc(t('{n} Ranked answers', { n: language.number(progress.answers) }))}</p>
      </div>
      ${empty ? `
      <div class="board-notice">
        <h2>${esc(t('No Ranked answers yet'))}</h2>
        <p>${esc(t('A chart row is rated after {n} Ranked answers. Practice does not count here.', { n: progress.min_answers }))}</p>
      </div>` : `
      <section class="home-stripe">
        <p class="lab-eyebrow">${esc(t('ZIP codes by first digit'))}</p>
        <div class="cp-digits">
          <div class="cp-strip">${cells}</div>
          <div class="cp-legend">${legend}</div>
        </div>
      </section>
      ${listCard(t('Needs work'), needsWork(progress.rows))}
      ${weakSpotsMarkup(round)}
      ${listCard(t('You know these'), known(progress.rows))}`}
      <section class="home-stripe">
        <p class="lab-eyebrow">${esc(t('All chart rows'))}</p>
        <button id="cp-all-open" class="lab-choice" type="button" aria-expanded="false">
          <span><strong>${esc(t('Show all {n} rows', { n: progress.total }))}</strong></span>
          <span class="lab-arrow" aria-hidden="true">→</span>
        </button>
        <ul class="cp-rows" id="cp-all" hidden></ul>
      </section>
      ${empty ? '' : `<p class="lab-intro tab-intro">${esc(t('A chart row is rated after {n} Ranked answers. Practice does not count here.', { n: progress.min_answers }))}</p>`}
    `;
    // 132 rows are drawn only when asked for: most visits read the summary
    // and the two short lists and leave.
    panel.querySelector('#cp-practice')?.addEventListener('click', () => weakSpots.start(round));
    const open = panel.querySelector('#cp-all-open');
    open.addEventListener('click', () => {
      const all = panel.querySelector('#cp-all');
      all.innerHTML = progress.rows.map(rowMarkup).join('');
      all.hidden = false;
      open.remove();
    });
  }

  return { fillHomeCard, showProgress };
}
