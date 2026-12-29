// The supervisor's own screens (#569). A supervisor is a second kind of
// account, approved by the owner: Home, Tests, Social, Play, Profile.
//
// Play (#564) puts Quiz Cup, Handler and Versus behind one tab so the dock
// keeps five. Home (#565) is a welcome and the notice board the owner
// writes. Tests (#566, #567) is where a supervisor gives a test. Social
// (#568) is what supervisors and the owner share: a chat (#667, in
// socialChat.js) and the feed of posts. Car check and
// Employee check, two tools on Home, live in supervisorChecks.js.
import { createSupervisorChecks } from './supervisorChecks.js';
import { createChartChangeScreens } from './chartChangeScreens.js';
import { createPhotoReviewScreens } from './photoReviewScreens.js';
import { noticeBoardMarkup } from './noticeBoard.js';
import { createSocialChat } from './socialChat.js';

export function createSupervisorScreens(deps) {
  const {
    labPage, t, esc, ICONS, language, api, apiSend, apiSendOwner, backLink, account, avatarEmoji, newsSeen,
    stopQuizClock, testRows, flashTestRows, startTest, clockText, missedMarkup,
    showRanked, showHandler, showLoader, showVersus, watchDuelInvites, storage,
    isOwner, fillPodium, showLeaderboard, showOwnerNotices, showSortChart, refreshChart,
  } = deps;

  const checks = createSupervisorChecks({
    labPage, t, esc, language, api, apiSend, backLink, stopQuizClock, storage,
    showHome: () => showHome(),
  });

  const changes = createChartChangeScreens({
    labPage, t, esc, language, api, apiSend, apiSendOwner, backLink, stopQuizClock,
    isOwner, refreshChart, showHome: () => showHome(),
  });

  const photos = createPhotoReviewScreens({ labPage, t, esc, api, apiSendOwner, backLink, stopQuizClock });

  // Who is being tested, kept while the page is open so the supervisor
  // types it once for a person who takes two tests. Never stored on the
  // phone: the result goes to the server and the name goes with it.
  let testedName = '';

  const timeOfDay = (value) => {
    const when = new Date(value);
    return Number.isNaN(when.getTime())
      ? ''
      : when.toLocaleTimeString(language.locale, { hour: 'numeric', minute: '2-digit' });
  };
  const isToday = (value) => new Date(value).toDateString() === new Date().toDateString();

  // One line of a results list: who, which test and when, and the score.
  // `when` is the time for today's list and the full date for the others.
  function resultRow(result, when, extra = '') {
    return `
          <li>
            <span class="who"><b>${esc(result.tested_name)}</b><small>${esc(language.deckLabel(result.test_label))} · ${esc(when)}${result.supervisor ? ` · ${esc(t('by {name}', { name: result.supervisor }))}` : ''}</small></span>
            <span class="sv-score">${result.correct}/${result.total}</span>${extra}
          </li>`;
  }

  async function fillToday(box) {
    const body = await api('/supervisor/results');
    if (!box.isConnected) return;
    if (!body) {
      box.innerHTML = `<p class="lab-intro" role="status">${esc(t('Could not load the results. Try again in a moment.'))}</p>`;
      return;
    }
    const today = (body.results ?? []).filter((result) => isToday(result.created_at));
    box.innerHTML = today.length === 0
      ? `<p class="lab-intro">${esc(t('Nobody tested yet today.'))}</p>`
      : `<ul class="sv-log">${today.map((result) => resultRow(result, timeOfDay(result.created_at))).join('')}</ul>`;
  }

  // The Tests tab (#566). The supervisor types who is being tested, picks
  // a test and hands over the phone. Nothing starts without a name: a
  // result with nobody's name on it is of no use to anyone.
  function showTests() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen screen-practice">
        <p class="lab-eyebrow">${esc(t('Supervisor'))}</p>
        <h1 class="lab-title tab-title">${esc(t('Tests'))}</h1>
        <p class="lab-intro tab-intro">${esc(t('Type the name, pick a test and hand over the phone. The result is saved to your account.'))}</p>
        <label class="field"><span>${esc(t('Who is being tested?'))}</span>
          <input id="sv-tested" type="text" autocomplete="off" maxlength="40" value="${esc(testedName)}"></label>
        <p class="notice" id="sv-tested-said" role="status" hidden></p>
        <section class="home-stripe">
          <p class="lab-eyebrow">${esc(t('Flash tests'))}</p>
          <p class="lab-intro">${esc(t('5 questions, 15 seconds each. Each one drills a common missort.'))}</p>
          <div class="decks decks-card">${flashTestRows()}</div>
        </section>
        <section class="home-stripe">
          <p class="lab-eyebrow">${esc(t('Practice tests'))}</p>
          <div class="decks decks-card">${testRows()}</div>
        </section>
        <section class="home-stripe">
          <p class="lab-eyebrow">${esc(t('Today’s results'))}</p>
          <div id="sv-today"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
          <button id="sv-all-results" class="lab-choice" type="button">
            <span class="lab-choice-icon" aria-hidden="true">${ICONS.results}</span>
            <span><strong>${esc(t('All results'))}</strong></span>
            <span class="lab-arrow" aria-hidden="true">→</span>
          </button>
        </section>
      </section>
    `, 'tests', showTests);
    const field = view.querySelector('#sv-tested');
    field.addEventListener('input', () => { testedName = field.value; });
    view.querySelectorAll('.lab-choice[data-deck]').forEach((button) => {
      button.addEventListener('click', () => {
        const name = field.value.trim().replace(/\s+/g, ' ');
        if (!name) {
          const said = view.querySelector('#sv-tested-said');
          said.hidden = false;
          said.textContent = t('Type who is being tested first.');
          field.focus();
          return;
        }
        testedName = name;
        startTest(button.dataset.deck, name);
      });
    });
    view.querySelector('#sv-all-results').addEventListener('click', () => showAllResults());
    fillToday(view.querySelector('#sv-today'));
    return view;
  }

  // A test just ended. The result is sent once, here, and the screen is
  // drawn with what the server said; redrawing it (a language change) must
  // never send it again, which is why sending and drawing are two functions.
  async function finishTest(summary, testKey, kind = 'practice') {
    const payload = {
      tested_name: summary.name,
      kind,
      test_key: testKey,
      test_label: summary.deck ?? testKey,
      correct: summary.correct,
      total: summary.total,
      total_ms: Math.max(0, Math.round(summary.totalMs)),
    };
    showTestResult(summary, payload, 'saving');
    const result = await apiSend('POST', '/supervisor/results', payload);
    showTestResult(summary, payload, result.ok ? 'saved' : 'failed', result.ok ? '' : (result.reason || ''));
  }

  function showTestResult(summary, payload, state, reason = '') {
    const view = labPage(`
      <section class="lab-screen screen-results">
        <h1 class="sr-only">${esc(t('Test result'))}</h1>
        <div class="score-line">
          <div class="who">${esc(summary.name)}</div>
          <div class="stat"><div class="big">${summary.correct}/${summary.total}</div><div class="label">${esc(t('Score'))}</div></div>
          <div class="stat"><div class="big">${clockText(summary.totalMs)}</div><div class="label">${esc(t('Time'))}</div></div>
        </div>
        ${summary.deck ? `<div class="deckname">${esc(language.deckLabel(summary.deck))}</div>` : ''}
        ${state === 'saving' ? `<p class="notice" role="status">${esc(t('Saving the result…'))}</p>` : ''}
        ${state === 'saved' ? `<p class="notice done" role="status">${esc(t('Saved to your account.'))}</p>` : ''}
        ${state === 'failed' ? `
        <p class="warn" role="status">${esc(t('This result was not saved.'))}${reason ? ` ${esc(reason)}` : ''}</p>
        <button id="sv-save-again" class="primary" type="button">${esc(t('Try saving again'))}</button>` : ''}
        <button id="sv-next" class="${state === 'failed' ? 'ghost' : 'primary'}" type="button">${esc(t('Test the next person'))} <span aria-hidden="true">→</span></button>
        <button id="sv-same" class="ghost" type="button">${esc(t('Same person, another test'))}</button>
        ${missedMarkup(summary)}
        ${state === 'saved' ? `
        <section class="home-stripe">
          <p class="lab-eyebrow">${esc(t('Today’s results'))}</p>
          <div id="sv-today"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
        </section>` : ''}
      </section>
    `, 'tests', () => showTestResult(summary, payload, state, reason));
    view.querySelector('#sv-next').addEventListener('click', () => { testedName = ''; showTests(); });
    view.querySelector('#sv-same').addEventListener('click', () => { testedName = summary.name; showTests(); });
    view.querySelector('#sv-save-again')?.addEventListener('click', async (event) => {
      event.currentTarget.disabled = true;
      const result = await apiSend('POST', '/supervisor/results', payload);
      showTestResult(summary, payload, result.ok ? 'saved' : 'failed', result.ok ? '' : (result.reason || ''));
    });
    const today = view.querySelector('#sv-today');
    if (today) fillToday(today);
    return view;
  }

  // Everything the server still holds for this supervisor, newest first.
  // A result can be removed here: a name typed wrong, or a person who asks.
  function showAllResults(message = '', bad = false) {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${backLink('sv-results-back')}
        <p class="lab-eyebrow">${esc(t('Tests'))}</p>
        <h1 class="lab-title">${esc(t('All results'))}</h1>
        ${message ? `<div class="board-notice${bad ? ' board-notice-bad' : ''}" role="status"><p>${esc(message)}</p></div>` : ''}
        <div id="sv-all"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
      </section>
    `, 'tests', () => showAllResults(message, bad));
    view.querySelector('#sv-results-back').addEventListener('click', () => showTests());
    fillAllResults(view.querySelector('#sv-all'));
    return view;
  }

  async function fillAllResults(box) {
    const body = await api('/supervisor/results');
    if (!box.isConnected) return;
    if (!body) {
      box.innerHTML = `<div class="board-notice board-notice-bad"><p>${esc(t('Could not load the results. Try again in a moment.'))}</p></div>`;
      return;
    }
    const results = body.results ?? [];
    const kept = `<p class="lab-intro">${esc(t('A result is removed {days} days after the test. Only you and the app owner can see these.', { days: body.kept_days }))}</p>`;
    if (results.length === 0) {
      box.innerHTML = `${kept}<p class="lab-intro">${esc(t('No results yet.'))}</p>`;
      return;
    }
    box.innerHTML = `${kept}<ul class="sv-log">${results.map((result, index) => resultRow(
      result,
      language.dateTime(result.created_at),
      `<button class="ghost sv-result-remove" type="button" data-index="${index}">${esc(t('Remove'))}</button>`,
    )).join('')}</ul>`;
    box.querySelectorAll('.sv-result-remove').forEach((button) => {
      button.addEventListener('click', () => confirmRemoveResult(results[Number(button.dataset.index)]));
    });
  }

  function confirmRemoveResult(result) {
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Tests'))}</p>
        <h1 class="lab-title">${esc(t('Remove this result?'))}</h1>
        <ul class="sv-log">${resultRow(result, language.dateTime(result.created_at))}</ul>
        <p class="lab-intro">${esc(t('It is removed for you and for the app owner. It cannot be brought back.'))}</p>
        <button id="sv-result-keep" class="primary" type="button">${esc(t('Keep the result'))}</button>
        <button id="sv-result-go" class="ghost owner-danger" type="button">${esc(t('Remove the result'))}</button>
      </section>
    `, 'tests', () => confirmRemoveResult(result));
    view.querySelector('#sv-result-keep').addEventListener('click', () => showAllResults());
    view.querySelector('#sv-result-go').addEventListener('click', async (event) => {
      event.currentTarget.disabled = true;
      const sent = await apiSend('DELETE', `/supervisor/results/${result.id}`);
      showAllResults(
        sent.ok ? t('Result removed.') : `${sent.reason || t('That did not work.')} ${t('Nothing was changed.')}`,
        !sent.ok,
      );
    });
    return view;
  }

  // Home's six pictures, one per tool, drawn for this screen (owner,
  // 2026-12-04). They take the theme's own ink, panel and gold, so they
  // follow day and night; each tile adds one colour of its own (--tint).
  const ART = {
    // a clipboard with ticked answers, and the stopwatch that times them
    test: `<svg class="ill" viewBox="0 0 108 80" aria-hidden="true">
      <rect class="paper" x="22" y="12" width="44" height="58" rx="7"/>
      <rect class="gold" x="34" y="7" width="20" height="11" rx="4"/>
      <path class="ink" d="m30 31 3.5 3.5 6-7M30 45l3.5 3.5 6-7"/>
      <rect class="soft" x="45" y="28" width="15" height="5" rx="2.5"/><rect class="soft" x="45" y="42" width="15" height="5" rx="2.5"/>
      <rect class="soft" x="30" y="56" width="10" height="5" rx="2.5"/><rect class="soft" x="45" y="56" width="15" height="5" rx="2.5"/>
      <circle class="gold" cx="78" cy="50" r="17"/><path class="ink" d="M78 28v5M72 27h12M78 41v9l6 4"/>
    </svg>`,
    // two people, one standing behind the other, and the chat they share
    talk: `<svg class="ill" viewBox="0 0 108 80" aria-hidden="true">
      <circle class="gold" cx="27" cy="33" r="9"/><path class="gold" d="M10 70a17 16 0 0 1 34 0z"/>
      <circle class="paper" cx="47" cy="40" r="11"/><path class="paper" d="M26 76a21 19 0 0 1 42 0z"/>
      <path class="tint" d="M69 6h27a7 7 0 0 1 7 7v15a7 7 0 0 1-7 7H82l-9 8v-8h-4a7 7 0 0 1-7-7V13a7 7 0 0 1 7-7z"/>
      <circle class="dark" cx="73" cy="20.500" r="2.600"/><circle class="dark" cx="82.500" cy="20.500" r="2.600"/><circle class="dark" cx="92" cy="20.500" r="2.600"/>
    </svg>`,
    // three package cars, parked in order
    cars: `<svg class="ill" viewBox="0 0 108 80" aria-hidden="true">
      <path class="ink" d="M6 66h96"/>
      <g><path class="tint" d="M8 40h20a4 4 0 0 1 4 4v16H8z"/><path class="paper" d="M32 48h5l4 6v6h-9z"/><circle class="dark" cx="15" cy="62" r="4"/><circle class="dark" cx="34" cy="62" r="4"/><text class="num" x="20" y="54">12</text></g>
      <g transform="translate(34 -6)"><path class="tint" d="M8 40h20a4 4 0 0 1 4 4v16H8z"/><path class="paper" d="M32 48h5l4 6v6h-9z"/><circle class="dark" cx="15" cy="62" r="4"/><circle class="dark" cx="34" cy="62" r="4"/><text class="num" x="20" y="54">47</text></g>
      <g transform="translate(68 -12)"><path class="gold" d="M8 40h20a4 4 0 0 1 4 4v16H8z"/><path class="paper" d="M32 48h5l4 6v6h-9z"/><circle class="dark" cx="15" cy="62" r="4"/><circle class="dark" cx="34" cy="62" r="4"/><text class="num" x="20" y="54">90</text></g>
      <path class="ink" d="M14 22h58m-7-6 7 6-7 6"/>
    </svg>`,
    // a list of people, two already ticked, and the clock on the wall
    cards: `<svg class="ill" viewBox="0 0 108 80" aria-hidden="true">
      <rect class="paper" x="10" y="10" width="64" height="62" rx="8"/>
      <circle class="tint" cx="23" cy="25" r="6"/><rect class="soft" x="33" y="22" width="20" height="6" rx="3"/><rect class="tint" x="58" y="19" width="11" height="11" rx="3.5"/><path class="ink" d="m60.5 24.5 2.3 2.3 4-4.6"/>
      <circle class="gold" cx="23" cy="41" r="6"/><rect class="soft" x="33" y="38" width="16" height="6" rx="3"/><rect class="tint" x="58" y="35" width="11" height="11" rx="3.5"/><path class="ink" d="m60.5 40.500 2.3 2.3 4-4.600"/>
      <circle class="paper" cx="23" cy="57" r="6"/><rect class="soft" x="33" y="54" width="22" height="6" rx="3"/><rect class="paper" x="58" y="51" width="11" height="11" rx="3.5"/>
      <circle class="gold" cx="86" cy="26" r="15"/><path class="ink" d="M86 17v9l6 4"/>
    </svg>`,
    // someone new, the star that marks them, and how far along the pack they are
    hires: `<svg class="ill" viewBox="0 0 108 80" aria-hidden="true">
      <circle class="tint" cx="32" cy="24" r="12"/><path class="tint" d="M10 66a22 20 0 0 1 44 0z"/>
      <path class="gold" d="m82 5 4.200 8.600 9.400 1.300-6.800 6.600 1.600 9.400L82 26.500l-8.400 4.400 1.600-9.400-6.800-6.600 9.400-1.300z"/>
      <rect class="paper" x="60" y="44" width="42" height="12" rx="6"/><path class="gold" d="M66 44h18v12H66a6 6 0 0 1 0-12z"/>
      <path class="ink" d="M10 72h92"/>
    </svg>`,
    // the chart itself: a sheet of routes, each ending in its belt's colour
    chart: `<svg class="ill" viewBox="0 0 108 80" aria-hidden="true">
      <rect class="paper" x="16" y="8" width="76" height="64" rx="8"/>
      <rect class="gold" x="24" y="16" width="60" height="9" rx="4.500"/>
      <rect class="soft" x="24" y="33" width="34" height="6" rx="3"/><rect class="tint" x="66" y="31" width="18" height="10" rx="5"/>
      <rect class="soft" x="24" y="46" width="26" height="6" rx="3"/><rect class="gold" x="66" y="44" width="18" height="10" rx="5"/>
      <rect class="soft" x="24" y="59" width="30" height="6" rx="3"/><rect class="tint" x="66" y="57" width="18" height="10" rx="5"/>
    </svg>`,
    // the same sheet with a clock on it: a belt that is different for now
    change: `<svg class="ill" viewBox="0 0 108 80" aria-hidden="true">
      <rect class="paper" x="12" y="10" width="62" height="60" rx="8"/>
      <rect class="soft" x="20" y="20" width="22" height="6" rx="3"/><rect class="tint" x="50" y="18" width="17" height="10" rx="5"/>
      <rect class="soft" x="20" y="37" width="18" height="6" rx="3"/><rect class="gold" x="50" y="35" width="17" height="10" rx="5"/>
      <rect class="soft" x="20" y="54" width="22" height="6" rx="3"/><rect class="tint" x="50" y="52" width="17" height="10" rx="5"/>
      <circle class="gold" cx="82" cy="50" r="17"/><path class="ink" d="M82 40v10l7 4"/>
    </svg>`,
  };
  const tool = (id, tint, art, name, blurb) => `
            <button id="${id}" class="oh-tool ${tint}" type="button"><span class="oh-art">${art}</span><b>${esc(name)}</b><small>${esc(blurb)}</small></button>`;

  // Home for a supervisor and for the owner (owner, 2026-12-04): a hello,
  // the notice board, then the toolbox with a picture per tool. The owner
  // also gets the way to write a notice and the Quiz Cup podium between the
  // two; a supervisor has no leaderboard here (#565).
  function showHome() {
    stopQuizClock();
    const owner = isOwner();
    const me = account() ?? {};
    const name = me.username ?? '';
    const view = labPage(`
      <section class="lab-screen home-screen sv-home">
        <h1 class="sr-only">${esc(t('Home'))}</h1>
        <div class="oh-hello">
          <span class="oh-face" aria-hidden="true">${avatarEmoji(me.avatar) || esc(name.slice(0, 1).toUpperCase())}</span>
          <div>
            <p class="oh-name">${esc(t('Hi, {name}', { name }))} <span class="sv-role">${esc(owner ? t('Owner') : t('Supervisor'))}</span></p>
            <p class="oh-line" id="oh-line" hidden></p>
          </div>
        </div>
        <div id="home-duel" class="iv-slot"></div>
        ${owner ? '<section class="oh-sec" id="oh-changes" hidden></section><section class="oh-sec" id="oh-photos" hidden></section>' : ''}
        <section class="oh-sec">
          <div class="oh-sec-head"><h2>${esc(t('Notice board'))}</h2>${owner ? `<button id="oh-new-notice" class="oh-link oh-link-gold" type="button">+ ${esc(t('New notice'))}</button>` : ''}</div>
          <div class="sv-stack" id="sv-notices"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
        </section>
        ${owner ? `
        <section class="oh-sec">
          <div class="oh-sec-head"><h2>${esc(t('Quiz Cup leaderboard'))}</h2><button id="oh-board-open" class="oh-link" type="button">${esc(t('See everyone'))} <span aria-hidden="true">→</span></button></div>
          <p class="oh-line" data-board-name hidden></p>
          <div id="home-podium" hidden></div>
        </section>` : ''}
        <section class="oh-sec">
          <div class="oh-sec-head"><h2>${esc(t('Your toolbox'))}</h2></div>
          <div class="oh-tools">${
            tool('sv-go-tests', 't-test', ART.test, t('Quick test'), t('Hand over your phone for a 5-question or full test'))
            }${tool('sv-go-social', 't-talk', ART.talk, t('Sort Social'), owner ? t('Posts from your supervisors') : t('Talk with the other supervisors'))
            }${tool('sv-go-cars', 't-cars', ART.cars, t('Car check'), t('Type the car numbers, put them in order'))
            }${tool('sv-go-employees', 't-cards', ART.cards, t('Time cards'), t('Tick who arrived, times in and out, notes'))
            }${tool('sv-go-hires', 't-hires', ART.hires, t('New hires'), t('Start dates and training pack days'))
            }${tool('sv-go-chart', 't-chart', ART.chart, t('Sort chart'), t('States, ZIP ranges and belts for every service'))
            }${tool('sv-go-changes', 't-change', ART.change, t('Temporary change'), owner ? t('Answer requests, or change a belt yourself') : t('Ask to move a code to another belt for a few days'))}
          </div>
        </section>
        <aside class="lab-disclaimer" aria-label="${esc(t('Independent practice'))}">
          <strong>${esc(t('Made by RJ.'))}</strong> ${esc(t('Not affiliated with or endorsed by UPS. This practice does not replace any required UPS test or training. Follow your current worksite chart and instructions.'))}
        </aside>
      </section>
    `, 'home', showHome);
    view.querySelector('#sv-go-tests').addEventListener('click', () => showTests());
    view.querySelector('#sv-go-social').addEventListener('click', () => showSocial());
    view.querySelector('#sv-go-cars').addEventListener('click', () => checks.showCarCheck());
    view.querySelector('#sv-go-employees').addEventListener('click', () => checks.showEmployeeCheck());
    view.querySelector('#sv-go-hires').addEventListener('click', () => checks.showNewHires());
    view.querySelector('#sv-go-chart').addEventListener('click', () => showSortChart(showHome));
    view.querySelector('#sv-go-changes').addEventListener('click', () => changes.showChanges());
    if (owner) {
      changes.fillWaiting(view.querySelector('#oh-changes'));
      photos.fillWaiting(view.querySelector('#oh-photos'));
      view.querySelector('#oh-new-notice').addEventListener('click', () => showOwnerNotices());
      view.querySelector('#oh-board-open').addEventListener('click', () => showLeaderboard());
      fillPodium(view.querySelector('#home-podium'));
    }
    watchDuelInvites(view);
    fillNotices(view.querySelector('#sv-notices'));
    fillTodayLine(view.querySelector('#oh-line'));
    return view;
  }

  // The line under the name: how many tests this account gave today. It
  // stays hidden when the read fails or nothing was given; a zero says
  // nothing a person needs first thing on Home.
  async function fillTodayLine(line) {
    const body = await api('/supervisor/results');
    if (!body || !line.isConnected) return;
    const today = (body.results ?? []).filter((result) => isToday(result.created_at)).length;
    if (today === 0) return;
    line.textContent = t('Tests given today: {n}', { n: today });
    line.hidden = false;
  }

  async function fillNotices(box) {
    const body = await api('/supervisor/notices');
    if (!box.isConnected) return;
    if (!body) {
      box.innerHTML = `<p class="lab-intro" role="status">${esc(t('Could not load the notices. Try again in a moment.'))}</p>`;
      return;
    }
    const notices = body.notices ?? [];
    if (notices.length === 0) {
      box.innerHTML = `<p class="lab-intro">${esc(t('No notices yet.'))}</p>`;
      return;
    }
    box.innerHTML = noticeBoardMarkup(notices, { t, esc, language });
  }

  function showPlay() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Supervisor'))}</p>
        <h1 class="lab-title tab-title">${esc(t('Play'))}</h1>
        <p class="lab-intro">${esc(t('You can play like everyone else. Supervisors earn points and badges, but do not compete for the prizes.'))}</p>
        <button id="play-cup" class="lab-choice lab-choice-quiz" type="button">
          <span class="lab-choice-icon" aria-hidden="true">${ICONS.ranked}</span>
          <span><strong>${esc(t('Quiz Cup'))}</strong><small>${esc(t('A quiz for points.'))}</small></span>
          <span class="lab-arrow" aria-hidden="true">→</span>
        </button>
        <button id="play-handler" class="lab-choice lab-choice-quiz" type="button">
          <span class="lab-choice-icon" aria-hidden="true">${ICONS.handler}</span>
          <span><strong>${esc(t('Handler'))}</strong><small>${esc(t('One minute on the belt'))}</small></span>
          <span class="lab-arrow" aria-hidden="true">→</span>
        </button>
        <button id="play-loader" class="lab-choice lab-choice-quiz" type="button">
          <span class="lab-choice-icon" aria-hidden="true">${ICONS.loader}</span>
          <span><strong>${esc(t('Loader'))}</strong><small>${esc(t('One minute at the truck'))}</small></span>
          <span class="lab-arrow" aria-hidden="true">→</span>
        </button>
        <button id="play-versus" class="lab-choice lab-choice-quiz" type="button">
          <span class="lab-choice-icon" aria-hidden="true">${ICONS.versus}</span>
          <span><strong>${esc(t('Versus'))}</strong><small>${esc(t('A duel against one other player.'))}</small></span>
          <span class="lab-arrow" aria-hidden="true">→</span>
        </button>
      </section>
    `, 'play', showPlay);
    view.querySelector('#play-cup').addEventListener('click', () => showRanked());
    view.querySelector('#play-handler').addEventListener('click', () => showHandler());
    view.querySelector('#play-loader').addEventListener('click', () => showLoader());
    view.querySelector('#play-versus').addEventListener('click', () => showVersus());
    return view;
  }

  // Sort Social (#568): a closed feed for supervisors and the owner. A post
  // is Public (every member reads it) or Only I can see (its author alone,
  // not even the owner). Replies and likes belong to public posts. Every
  // word somebody typed goes through esc(): nothing here is ever markup.
  //
  // `back` is for the owner, who has no Social tab: the owner comes in from
  // Owner tools and gets a way back there.
  let draft = { body: '', visibility: 'public' };

  const face = (who) => `<span class="sv-face" aria-hidden="true">${avatarEmoji(who.author_avatar) || esc(who.author.slice(0, 1).toUpperCase())}</span>`;
  const byline = (item) => `${item.author_is_owner ? `${esc(t('Owner'))} · ` : ''}${esc(language.dateTime(item.created_at))}`;
  const repliesLabel = (n) => (n === 0 ? t('Reply') : n === 1 ? t('1 reply') : t('{n} replies', { n }));

  function postCard(post) {
    const isPublic = post.visibility === 'public';
    return `
      <article class="sv-card sv-post" data-post="${esc(post.id)}">
        <div class="sv-post-head">
          ${face(post)}
          <span class="who"><b>${esc(post.author)}</b><small>${byline(post)}</small></span>
          ${isPublic ? '' : `<span class="sv-pin">${esc(t('Only I can see'))}</span>`}
        </div>
        <p class="sv-body">${esc(post.body)}</p>
        <div class="sv-post-acts">
          ${isPublic ? `
          <button class="ghost sv-like" type="button" aria-pressed="${post.liked ? 'true' : 'false'}">${esc(t('Like'))} · <span class="sv-like-n">${post.likes}</span></button>
          <button class="ghost sv-replies-open" type="button" aria-expanded="false">${esc(repliesLabel(post.replies))}</button>` : ''}
          ${post.can_remove ? `<button class="ghost sv-post-remove" type="button">${esc(t('Remove'))}</button>` : ''}
        </div>
        ${isPublic ? '<div class="sv-replies" hidden></div>' : ''}
      </article>`;
  }

  //
  // Two tabs, one way in: Social opens on the chat.
  function socialHead(active, back) {
    return `${back ? backLink('social-back') : ''}
        <div class="so-head">
          <h1 class="lab-title tab-title">${esc(t('Sort Social'))}</h1>
          <span class="sv-seg" role="group" aria-label="${esc(t('Sort Social'))}">
            <button type="button" class="sv-seg-btn" id="social-tab-posts" aria-pressed="${active === 'posts'}">${esc(t('Posts'))}</button>
            <button type="button" class="sv-seg-btn" id="social-tab-chat" aria-pressed="${active === 'chat'}">${esc(t('Chat'))}</button>
          </span>
        </div>`;
  }
  function wireSocialHead(view, back) {
    if (back) view.querySelector('#social-back').addEventListener('click', back);
    view.querySelector('#social-tab-posts').addEventListener('click', () => showPosts({ back }));
    view.querySelector('#social-tab-chat').addEventListener('click', () => chat.showChat({ back }));
  }
  const chat = createSocialChat({
    labPage, t, esc, language, api, apiSend, apiSendOwner, account, avatarEmoji, stopQuizClock,
    socialHead, wireSocialHead,
  });
  const showSocial = ({ back = null } = {}) => chat.showChat({ back });

  function showPosts({ back = null, said = '', bad = false } = {}) {
    stopQuizClock();
    const tab = back ? 'profile' : 'social';
    const again = (extra = {}) => showPosts({ back, ...extra });
    const view = labPage(`
      <section class="lab-screen">
        ${socialHead('posts', back)}
        ${said ? `<div class="board-notice${bad ? ' board-notice-bad' : ''}" role="status"><p>${esc(said)}</p></div>` : ''}
        <div class="sv-compose">
          <label class="sr-only" for="social-body">${esc(t('New post'))}</label>
          <textarea id="social-body" rows="3" maxlength="500" placeholder="${esc(t('What should the app test next?'))}">${esc(draft.body)}</textarea>
          <div class="sv-compose-row">
            <span class="sv-seg" role="group" aria-label="${esc(t('Who can see this post'))}">
              <button type="button" class="sv-seg-btn" data-visibility="public" aria-pressed="${draft.visibility === 'public'}">${esc(t('Public'))}</button>
              <button type="button" class="sv-seg-btn" data-visibility="private" aria-pressed="${draft.visibility === 'private'}">${esc(t('Only I can see'))}</button>
            </span>
            <button id="social-post" class="primary sv-post-btn" type="button">${esc(t('Post'))}</button>
          </div>
          <p class="sv-meta" id="social-who"></p>
          <p class="notice" id="social-said" role="status" hidden></p>
        </div>
        <div id="social-feed" class="sv-stack"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
        <div id="social-more" hidden><button id="social-more-btn" class="ghost" type="button">${esc(t('Load more'))}</button></div>
      </section>
    `, tab, () => again());
    newsSeen('social');
    wireSocialHead(view, back);

    // -- writing a post ------------------------------------------------
    const body = view.querySelector('#social-body');
    const who = view.querySelector('#social-who');
    const composeSaid = view.querySelector('#social-said');
    const paintVisibility = () => {
      view.querySelectorAll('[data-visibility]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.visibility === draft.visibility));
      });
      who.textContent = draft.visibility === 'public'
        ? t('Every supervisor and the app owner will see this.')
        : t('Only you will see this in the app. It is still stored on the server.');
    };
    paintVisibility();
    body.addEventListener('input', () => { draft.body = body.value; });
    view.querySelectorAll('[data-visibility]').forEach((button) => {
      button.addEventListener('click', () => { draft.visibility = button.dataset.visibility; paintVisibility(); });
    });
    const postButton = view.querySelector('#social-post');
    postButton.addEventListener('click', async () => {
      if (!body.value.trim()) {
        composeSaid.hidden = false;
        composeSaid.textContent = t('Write something first.');
        body.focus();
        return;
      }
      postButton.disabled = true;
      const result = await apiSend('POST', '/supervisor/social/posts', { body: body.value, visibility: draft.visibility });
      if (!result.ok) {
        composeSaid.hidden = false;
        composeSaid.textContent = `${result.reason || t('That did not work.')} ${t('Nothing was changed.')}`;
        postButton.disabled = false;
        return;
      }
      draft = { body: '', visibility: draft.visibility };
      again({ said: t('Posted.') });
    });

    // -- the feed, a page at a time --------------------------------------
    const feed = view.querySelector('#social-feed');
    const more = view.querySelector('#social-more');
    const posts = new Map();
    let next = null;
    let loading = false;
    let started = false;
    async function loadPage() {
      if (loading || (started && next === null)) return;
      loading = true;
      const page = await api(`/supervisor/social/posts${next ? `?before=${encodeURIComponent(next)}` : ''}`);
      loading = false;
      if (!feed.isConnected) return;
      if (!page) {
        if (!started) feed.innerHTML = `<p class="lab-intro" role="status">${esc(t('Could not load Sort Social. Try again in a moment.'))}</p>`;
        return;
      }
      if (!started) feed.innerHTML = '';
      started = true;
      for (const post of page.posts ?? []) posts.set(post.id, post);
      feed.insertAdjacentHTML('beforeend', (page.posts ?? []).map(postCard).join(''));
      if (posts.size === 0) feed.innerHTML = `<p class="lab-intro">${esc(t('Nothing posted yet. Be the first.'))}</p>`;
      next = page.next ?? null;
      more.hidden = next === null;
    }
    view.querySelector('#social-more-btn').addEventListener('click', loadPage);
    // scrolling near the end asks for the next page; the button is the same
    // thing for a browser without the observer, or a reader who prefers it
    if (typeof IntersectionObserver === 'function') {
      new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadPage();
      }, { rootMargin: '300px' }).observe(more);
    }
    loadPage();

    // -- replies ---------------------------------------------------------
    async function fillReplies(card, post) {
      const box = card.querySelector('.sv-replies');
      const found = await api(`/supervisor/social/posts/${post.id}/replies`);
      if (!box.isConnected) return;
      if (!found) {
        box.innerHTML = `<p class="lab-intro" role="status">${esc(t('Could not load the replies. Try again in a moment.'))}</p>`;
        return;
      }
      const list = found.replies ?? [];
      post.replies = list.length;
      card.querySelector('.sv-replies-open').textContent = repliesLabel(list.length);
      box.innerHTML = `
        ${list.length ? `<ul class="sv-thread">${list.map((reply, index) => `
          <li>
            ${face(reply)}
            <span class="who"><b>${esc(reply.author)}</b><small>${byline(reply)}</small><span class="sv-body">${esc(reply.body)}</span></span>
            ${reply.can_remove ? `<button class="ghost sv-reply-remove" type="button" data-index="${index}">${esc(t('Remove'))}</button>` : ''}
          </li>`).join('')}</ul>` : ''}
        <div class="sv-reply-row">
          <label class="sr-only" for="reply-${esc(post.id)}">${esc(t('Write a reply'))}</label>
          <input id="reply-${esc(post.id)}" class="sv-reply-text" type="text" maxlength="300" autocomplete="off" placeholder="${esc(t('Write a reply'))}">
          <button class="ghost sv-reply-send" type="button">${esc(t('Send'))}</button>
        </div>
        <p class="notice sv-reply-said" role="status" hidden></p>`;
      const text = box.querySelector('.sv-reply-text');
      const send = async () => {
        if (!text.value.trim()) { text.focus(); return; }
        box.querySelector('.sv-reply-send').disabled = true;
        const result = await apiSend('POST', `/supervisor/social/posts/${post.id}/replies`, { body: text.value });
        if (result.ok) { fillReplies(card, post); return; }
        const note = box.querySelector('.sv-reply-said');
        note.hidden = false;
        note.textContent = `${result.reason || t('That did not work.')} ${t('Nothing was changed.')}`;
        box.querySelector('.sv-reply-send').disabled = false;
      };
      box.querySelector('.sv-reply-send').addEventListener('click', send);
      text.addEventListener('keydown', (event) => { if (event.key === 'Enter') send(); });
      box.querySelectorAll('.sv-reply-remove').forEach((button) => {
        button.addEventListener('click', () => confirmRemove({
          back,
          title: t('Remove this reply?'),
          item: list[Number(button.dataset.index)],
          path: `/supervisor/social/replies/${list[Number(button.dataset.index)].id}`,
          done: t('Reply removed.'),
        }));
      });
    }

    // one listener for every card, so the pages added later need no wiring
    feed.addEventListener('click', async (event) => {
      const button = event.target.closest('button');
      const card = event.target.closest('.sv-post');
      if (!button || !card) return;
      const post = posts.get(card.dataset.post);
      if (!post) return;
      if (button.classList.contains('sv-like')) {
        button.disabled = true;
        const result = await apiSend(post.liked ? 'DELETE' : 'PUT', `/supervisor/social/posts/${post.id}/like`);
        button.disabled = false;
        if (!result.ok || !result.data) return;
        post.liked = result.data.liked;
        post.likes = result.data.likes;
        button.setAttribute('aria-pressed', String(post.liked));
        button.querySelector('.sv-like-n').textContent = post.likes;
      } else if (button.classList.contains('sv-replies-open')) {
        const box = card.querySelector('.sv-replies');
        const open = box.hidden;
        box.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        if (open) {
          box.innerHTML = `<p class="lab-intro" role="status">${esc(t('Loading…'))}</p>`;
          fillReplies(card, post);
        }
      } else if (button.classList.contains('sv-post-remove')) {
        confirmRemove({
          back,
          title: t('Remove this post?'),
          item: post,
          path: `/supervisor/social/posts/${post.id}`,
          done: t('Post removed.'),
          note: post.visibility === 'public' ? t('Its replies and likes go with it.') : '',
        });
      }
    });
    return view;
  }

  // Removing asks first, and the easy button keeps it. The owner removing
  // somebody else's words is an owner power, so the server may ask for the
  // Quiz Code again; apiSendOwner answers that and is harmless otherwise.
  function confirmRemove({ back, title, item, path, done, note = '' }) {
    const tab = back ? 'profile' : 'social';
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Sort Social'))}</p>
        <h1 class="lab-title">${esc(title)}</h1>
        <article class="sv-card">
          <div class="sv-post-head">${face(item)}<span class="who"><b>${esc(item.author)}</b><small>${byline(item)}</small></span></div>
          <p class="sv-body">${esc(item.body)}</p>
        </article>
        <p class="lab-intro">${note ? `${esc(note)} ` : ''}${esc(t('It cannot be brought back.'))}</p>
        <button id="social-keep" class="primary" type="button">${esc(t('Keep it'))}</button>
        <button id="social-go" class="ghost owner-danger" type="button">${esc(t('Remove'))}</button>
      </section>
    `, tab, () => confirmRemove({ back, title, item, path, done, note }));
    view.querySelector('#social-keep').addEventListener('click', () => showPosts({ back }));
    view.querySelector('#social-go').addEventListener('click', async (event) => {
      event.currentTarget.disabled = true;
      const sent = await apiSendOwner('DELETE', path);
      showPosts({
        back,
        said: sent.ok ? done : `${sent.reason || t('That did not work.')} ${t('Nothing was changed.')}`,
        bad: !sent.ok,
      });
    });
    return view;
  }

  return { showHome, showTests, finishTest, showPlay, showSocial };
}
