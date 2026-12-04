// The supervisor's own screens (#569). A supervisor is a second kind of
// account, approved by the owner: Home, Tests, Social, Play, Profile.
//
// Play (#564) puts Quiz Cup, Handler and Versus behind one tab so the dock
// keeps five. Home (#565) is a welcome and the notice board the owner
// writes. The Social tab is a placeholder until Sort Social is built (#568).
export function createSupervisorScreens(deps) {
  const {
    labPage, t, esc, ICONS, language, api, apiSend, backLink, account,
    stopQuizClock, testRows, flashTestRows, startTest, clockText, missedMarkup,
    showRanked, showHandler, showVersus,
  } = deps;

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

  // One notice, as the owner typed it. The text is escaped and its line
  // breaks are kept by the stylesheet (.sv-body), so a list of hours stays
  // a list. Shared with nobody: the owner's screen draws its own rows.
  function noticeCard(notice) {
    return `
        <article class="sv-card">
          <div class="sv-notice-head"><b>${esc(notice.title)}</b>${notice.pinned ? `<span class="sv-pin">${esc(t('Pinned'))}</span>` : ''}</div>
          ${notice.body ? `<p class="sv-body">${esc(notice.body)}</p>` : ''}
          <span class="sv-meta">${esc(t('Posted {date}', { date: language.date(notice.created_at) }))}</span>
        </article>`;
  }

  // A supervisor's Home (#565): no balance and no leaderboard. A welcome by
  // name, the notice board, and the two things a supervisor comes here for.
  function showHome() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen home-screen sv-home">
        <h1 class="sr-only">${esc(t('Home'))}</h1>
        <div class="home-hello">
          <p class="home-hello-name">${esc(t('Welcome, {name}', { name: account()?.username ?? '' }))}</p>
        </div>
        <p class="sv-role-line"><span class="sv-role">${esc(t('Supervisor'))}</span></p>
        <section class="home-stripe">
          <p class="lab-eyebrow">${esc(t('Notice board'))}</p>
          <div class="sv-stack" id="sv-notices"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
        </section>
        <section class="home-stripe">
          <p class="lab-eyebrow">${esc(t('Your tools'))}</p>
          <div class="sv-two">
            <button id="sv-go-tests" class="sv-tile" type="button"><b>${esc(t('Give a test'))}</b><small>${esc(t('Flash tests and Practice tests'))}</small></button>
            <button id="sv-go-social" class="sv-tile" type="button"><b>${esc(t('Sort Social'))}</b><small>${esc(t('Being built'))}</small></button>
          </div>
        </section>
        <aside class="lab-disclaimer" aria-label="${esc(t('Independent practice'))}">
          <strong>${esc(t('Made by RJ.'))}</strong> ${esc(t('Not affiliated with or endorsed by UPS. This practice does not replace any required UPS test or training. Follow your current worksite chart and instructions.'))}
        </aside>
      </section>
    `, 'home', showHome);
    view.querySelector('#sv-go-tests').addEventListener('click', () => showTests());
    view.querySelector('#sv-go-social').addEventListener('click', () => showSocial());
    fillNotices(view.querySelector('#sv-notices'));
    return view;
  }

  // Asked for every time Home opens, so a notice the owner just wrote is
  // there without a new deploy and without signing in again.
  async function fillNotices(box) {
    const body = await api('/supervisor/notices');
    if (!box.isConnected) return;
    if (!body) {
      box.innerHTML = `<p class="lab-intro" role="status">${esc(t('Could not load the notices. Try again in a moment.'))}</p>`;
      return;
    }
    const notices = body.notices ?? [];
    box.innerHTML = notices.length === 0
      ? `<p class="lab-intro">${esc(t('No notices yet.'))}</p>`
      : notices.map(noticeCard).join('');
  }

  function showPlay() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Supervisor'))}</p>
        <h1 class="lab-title tab-title">${esc(t('Play'))}</h1>
        <p class="lab-intro">${esc(t('You can play like everyone else. Supervisors earn points and badges, but do not compete for the hats.'))}</p>
        <button id="play-cup" class="lab-choice lab-choice-quiz" type="button">
          <span class="lab-choice-icon" aria-hidden="true">${ICONS.ranked}</span>
          <span><strong>${esc(t('Quiz Cup'))}</strong><small>${esc(t('15 questions for points.'))}</small></span>
          <span class="lab-arrow" aria-hidden="true">→</span>
        </button>
        <button id="play-handler" class="lab-choice lab-choice-quiz" type="button">
          <span class="lab-choice-icon" aria-hidden="true">${ICONS.handler}</span>
          <span><strong>${esc(t('Handler'))}</strong><small>${esc(t('One minute on the belt'))}</small></span>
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
    view.querySelector('#play-versus').addEventListener('click', () => showVersus());
    return view;
  }

  // Sort Social is the last slice (#568). Until it exists the tab says so,
  // in one sentence, and offers nothing that looks like it can be pressed.
  function showSocial() {
    stopQuizClock();
    return labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Supervisor'))}</p>
        <h1 class="lab-title tab-title">${esc(t('Sort Social'))}</h1>
        <div class="board-notice" role="status"><p>${esc(t('Sort Social is being built. Nothing can be posted yet.'))}</p></div>
      </section>
    `, 'social', showSocial);
  }

  return { showHome, showTests, finishTest, showPlay, showSocial };
}
