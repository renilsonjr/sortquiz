// The supervisor's own screens (#569). A supervisor is a second kind of
// account, approved by the owner: Home, Tests, Social, Play, Profile.
//
// Play (#564) puts Quiz Cup, Handler and Versus behind one tab so the dock
// keeps five. Home (#565) is a welcome and the notice board the owner
// writes. The Social tab is a placeholder until Sort Social is built (#568).
export function createSupervisorScreens(deps) {
  const {
    labPage, t, esc, ICONS, language, api, account,
    stopQuizClock, showTests, showRanked, showHandler, showVersus,
  } = deps;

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
            <button id="sv-go-tests" class="sv-tile" type="button"><b>${esc(t('Give a test'))}</b><small>${esc(t('The Practice tests'))}</small></button>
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

  return { showHome, showPlay, showSocial };
}
