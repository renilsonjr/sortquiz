// The supervisor's own screens (#569). A supervisor is a second kind of
// account, approved by the owner: Home, Tests, Social, Play, Profile.
//
// This file starts with the two screens the first slice (#564) needs: Play,
// which puts Quiz Cup, Handler and Versus behind one tab so the dock keeps
// five, and the Social tab's placeholder until Sort Social is built (#568).
export function createSupervisorScreens(deps) {
  const { labPage, t, esc, ICONS, stopQuizClock, showRanked, showHandler, showVersus } = deps;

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

  return { showPlay, showSocial };
}
