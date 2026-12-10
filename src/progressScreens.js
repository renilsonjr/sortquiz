// Chart progress on screen: the one bar on Home, and the detailed screen the
// bar and the Profile both open. The numbers come from the server, counted
// from the player's own Ranked answers; nothing here changes them.
//
// Everything the app already owns arrives through `deps`, the same
// arrangement src/profileScreens.js and src/versus/ have.
import { STATUSES, beltList, groupRows, needsWork, rowKey, rowShare } from './chartProgress.js';

export function createProgressScreens(deps) {
  const { labPage, t, esc, language, backLink, api, weakSpots } = deps;

  // A row as the chart names it. "*" is the chart's own mark for every
  // state, so those rows are named by their code alone.
  function rowName(row) {
    const code = row.code.startsWith('ends ')
      ? t('ends in {suffix}', { suffix: row.code.slice(5) })
      : row.code;
    if (row.state === '*') return code;
    // A rule about the address, not the routing code: "OH 452 · KY address".
    if (row.state.endsWith(' address')) {
      return `${code} · ${t('{state} address', { state: row.state.slice(0, -' address'.length) })}`;
    }
    return `${row.state} ${code}`;
  }

  // How many rows of a group are listed before "Show all" is offered.
  const LIST_PREVIEW = 5;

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
    // No Ranked answer yet: "0%" over an empty bar and "0 of 132" say
    // nothing a new player can act on. The card invites instead, and still
    // opens the same screen.
    if (progress.answers === 0) {
      box.innerHTML = `
      <button id="home-chart-open" class="cp-card" type="button">
        <span class="cp-head"><strong>${esc(t('Learn the chart'))}</strong></span>
        <span class="cp-line">${esc(t('{total} routes. We keep track of the ones you know.', { total: progress.total }))}<span class="lab-arrow" aria-hidden="true">→</span></span>
      </button>`;
      box.hidden = false;
      box.querySelector('#home-chart-open').addEventListener('click', onOpen);
      return;
    }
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
          <p class="cp-why">${esc(t('You missed {missed} of your {seen} Quiz Cup answers on {row}.', {
            missed: worst.seen - worst.correct, seen: worst.seen, row: rowName(worst),
          }))}</p>
          <div class="cp-chips">${round.rows.map((row) => `<span class="cp-chip">${esc(rowName(row))}</span>`).join('')}</div>
          <button id="cp-practice" class="primary" type="button">${esc(t('Practice my weak spots'))} <span aria-hidden="true">→</span></button>
          <p class="home-climb-note">${esc(t('{n} questions. Practice never changes Quiz Cup points.', { n: round.cards.length }))}</p>
        </div>
      </section>`;
  }

  // The Practice tab: the same round, offered where a player goes to
  // practise. It used to be reachable only from the bottom of Chart
  // progress, two taps from the tab whose whole job it is. The card names
  // the rows, so the player sees what the round is before starting it, and
  // stays out of the way (hidden, no gap) for a guest or when nothing
  // needs work.
  async function fillPracticeCard(box) {
    if (!box) return;
    const progress = await api('/ranked/progress');
    if (!progress || !box.isConnected || progress.answers === 0) return;
    const round = weakSpots?.round(progress.rows) ?? null;
    if (!round) return;
    box.innerHTML = `
      <div class="home-spot pw-card">
        <p class="pw-kicker">${esc(t('Made for you'))}</p>
        <h2 class="pw-title">${esc(t('The routes you miss most'))}</h2>
        <ul class="pw-rows">${round.rows.map((row) => `
          <li><b>${esc(rowName(row))}</b><small>${esc(beltList(row))}</small></li>`).join('')}
        </ul>
        <button id="pw-start" class="primary" type="button">${esc(t('Practice my weak spots'))} <span aria-hidden="true">→</span></button>
        <p class="home-climb-note">${esc(t('{n} questions. Practice never changes Quiz Cup points.', { n: round.cards.length }))}</p>
      </div>`;
    box.hidden = false;
    box.querySelector('#pw-start').addEventListener('click', () => weakSpots.start(round));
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
    const empty = progress.answers === 0;
    const round = empty ? null : weakSpots?.round(progress.rows) ?? null;
    const groups = groupRows(progress.rows);
    // One bar for the whole chart, cut where the four groups meet. Each part
    // is as wide as its share of the rows, so the bar and the counts under it
    // say the same thing twice: once to the eye, once in numbers.
    const parts = STATUSES.filter((status) => groups[status].length).map((status) => `
      <i class="is-${status}" style="flex:${groups[status].length}"></i>`).join('');
    const summary = STATUSES.map((status) => `${groups[status].length} ${statusWord(status)}`).join(', ');
    const buttons = STATUSES.map((status) => `
      <button class="cp-group" type="button" data-group="${status}" aria-pressed="false"${groups[status].length ? '' : ' disabled'}>
        <i class="cp-dot is-${status}" aria-hidden="true"></i>
        <span><b>${groups[status].length}</b><small>${esc(statusWord(status))}</small></span>
      </button>`).join('');
    panel.innerHTML = `
      <div class="home-spot cp-summary">
        <span class="cp-head"><strong>${esc(t('Chart mastered'))}</strong><b class="cp-pct">${progress.percent}%</b></span>
        ${meter(progress.percent)}
        <p class="home-climb-note">${esc(t('{n} of {total} chart rows', { n: progress.mastered, total: progress.total }))} · ${esc(t('{n} Quiz Cup answers', { n: language.number(progress.answers) }))}</p>
      </div>
      ${empty ? `
      <div class="board-notice">
        <h2>${esc(t('No Quiz Cup answers yet'))}</h2>
        <p>${esc(t('A chart row is rated after {n} Quiz Cup answers. Practice does not count here.', { n: progress.min_answers }))}</p>
      </div>` : ''}
      <section class="home-stripe">
        <p class="lab-eyebrow">${esc(t('Your {n} chart rows', { n: progress.total }))}</p>
        <div class="cp-chart">
          <div class="cp-split" role="img" aria-label="${esc(summary)}">${parts}</div>
          <div class="cp-groups">${buttons}</div>
        </div>
      </section>
      <section class="home-stripe" id="cp-list" hidden></section>
      ${weakSpotsMarkup(round)}
      ${empty ? '' : `<p class="lab-intro tab-intro">${esc(t('A chart row is rated after {n} Quiz Cup answers. Practice does not count here.', { n: progress.min_answers }))}</p>`}
    `;
    panel.querySelector('#cp-practice')?.addEventListener('click', () => weakSpots.start(round));
    // A group's rows are drawn when its button is pressed, and pressing it
    // again puts them away. One list at a time: the four groups together are
    // the whole chart, and nobody reads 132 rows at once.
    const list = panel.querySelector('#cp-list');
    const split = panel.querySelector('.cp-split');
    function show(status, all = false) {
      for (const button of panel.querySelectorAll('.cp-group')) {
        button.setAttribute('aria-pressed', String(button.dataset.group === status));
      }
      split.dataset.focus = status ?? '';
      if (!status) {
        list.hidden = true;
        list.innerHTML = '';
        return;
      }
      // A long group shows its first rows and offers the rest, so what
      // follows the list (the practice card) stays within reach.
      const rows = groups[status];
      const short = !all && rows.length > LIST_PREVIEW + 1;
      list.innerHTML = `
        <p class="lab-eyebrow">${esc(statusWord(status))} · ${esc(t('{n} rows', { n: rows.length }))}</p>
        <ul class="cp-rows">${(short ? rows.slice(0, LIST_PREVIEW) : rows).map(rowMarkup).join('')}</ul>
        ${short ? `<button id="cp-list-all" class="lab-choice" type="button">
          <span><strong>${esc(t('Show all {n} rows', { n: rows.length }))}</strong></span>
          <span class="lab-arrow" aria-hidden="true">→</span>
        </button>` : ''}`;
      list.hidden = false;
      list.querySelector('#cp-list-all')?.addEventListener('click', () => show(status, true));
    }
    for (const button of panel.querySelectorAll('.cp-group')) {
      button.addEventListener('click', () => {
        show(button.getAttribute('aria-pressed') === 'true' ? null : button.dataset.group);
      });
    }
    // The screen opens on what to work on, when there is something: it is
    // the list the practice card under it is about.
    if (groups.weak.length) show('weak');
  }

  return { fillHomeCard, fillPracticeCard, showProgress };
}
