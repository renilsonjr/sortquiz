// Notices by email, in Settings: type an address, prove it with a code,
// choose the kinds, or turn it all off. The server decides everything; which
// screen opens follows from what it answers.
// what the owner can send a notice about
export const NOTICE_KINDS = [
  { id: 'work_schedule', label: 'Work schedule', detail: 'Hours and days' },
  { id: 'sort_changes', label: 'Sort changes', detail: 'A code that goes to another belt' },
  { id: 'training', label: 'Training & Quiz Cup', detail: 'Practice, the competition, start dates' },
  { id: 'news', label: 'News', detail: 'What is new in the app' },
];
// and the one the app sends by itself, first because it is about this person
export const KINDS = [
  { id: 'duels', label: 'Duel challenges', detail: 'When someone challenges you and the app is closed. Up to 3 a day.' },
  ...NOTICE_KINDS,
];
const PATH = '/email-notices';

export function createEmailNotices({ labPage, t, esc, ICONS, api, apiSend, stopQuizClock, toSettings }) {
  const head = (eyebrow, title) => `<p class="lab-eyebrow">${esc(t(eyebrow))}</p><h1 class="lab-title">${esc(t(title))}</h1>`;
  const said = (text = '') => `<p class="notice" id="email-said" role="status"${text ? '' : ' hidden'}>${esc(text)}</p>`;

  function say(view, text, done = false) {
    const line = view.querySelector('#email-said');
    line.hidden = false;
    line.classList.toggle('done', done);
    line.textContent = text;
  }

  // One request at a time from one button. The new state on success, else
  // null with the reason on the screen.
  async function ask(view, button, method, path, body) {
    button.disabled = true;
    const result = await apiSend(method, path, body);
    button.disabled = false;
    if (result.ok && result.data) return result.data;
    say(view, t(result.reason || 'That did not work.'));
    return null;
  }

  async function open() {
    const state = await api(PATH);
    if (!state) return showAway();
    return show(state);
  }

  function show(state) {
    if (state.waiting) return showCode(state);
    return state.address ? showKinds(state) : showAddress(state);
  }

  // Out of a change that was not finished: the address in use, if there is
  // one, still has its own screen.
  const leave = (state) => (state.address ? showKinds(state) : toSettings());

  function showAway() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${head('Settings', 'Email notices')}
        <p class="lab-intro" role="status">${esc(t('Could not load this. Try again in a moment.'))}</p>
        <button id="email-back" class="ghost" type="button">${esc(t('Back'))}</button>
      </section>
    `, 'profile', open);
    view.querySelector('#email-back').addEventListener('click', toSettings);
    return view;
  }

  function showAddress(state) {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${head('Settings', 'Email notices')}
        <p class="lab-intro">${esc(t('Get an email when there is something new. You choose what, and you can stop at any time.'))}</p>
        <form id="email-form" class="email-form" novalidate>
          <label class="field"><span>${esc(t('Your email'))}</span>
            <input id="email-address" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254"></label>
          ${said()}
          <button id="email-go" class="primary" type="submit">${esc(t('Send me a code'))}</button>
          <button id="email-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
        </form>
        <p class="lab-intro">${esc(t('Nobody in the app can see your email. It is deleted when you turn this off or delete your account.'))}</p>
      </section>
    `, 'profile', () => showAddress(state));
    view.querySelector('#email-cancel').addEventListener('click', () => leave(state));
    view.querySelector('#email-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const next = await ask(view, view.querySelector('#email-go'), 'POST', `${PATH}/code`, { address: view.querySelector('#email-address').value });
      if (next) show(next);
    });
    return view;
  }

  function showCode(state) {
    stopQuizClock();
    const { address, expired } = state.waiting;
    const view = labPage(`
      <section class="lab-screen">
        ${head('Email notices', 'Type the code')}
        <p class="lab-intro">${esc(t('We sent a 6-digit code to {address}. It works for 10 minutes.', { address }))}</p>
        <form id="email-form" class="email-form" novalidate>
          <label class="field"><span>${esc(t('Code'))}</span>
            <input id="email-code" class="email-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8"></label>
          ${said(expired ? t('That code no longer works. Ask for a new one.') : '')}
          <button id="email-go" class="primary" type="submit">${esc(t('Confirm'))}</button>
          <button id="email-again" class="ghost" type="button">${esc(t('Send a new code'))}</button>
          <button id="email-other" class="ghost" type="button">${esc(t('Use another email'))}</button>
          <button id="email-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
        </form>
        <p class="lab-intro">${esc(t('Nothing arrived? Look in spam. You can ask for up to 3 codes a day.'))}</p>
      </section>
    `, 'profile', () => showCode(state));
    view.querySelector('#email-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const next = await ask(view, view.querySelector('#email-go'), 'POST', `${PATH}/confirm`, { code: view.querySelector('#email-code').value });
      if (next) show(next);
    });
    view.querySelector('#email-again').addEventListener('click', async (event) => {
      const next = await ask(view, event.currentTarget, 'POST', `${PATH}/code`, { address });
      if (next) say(view, t('A new code is on its way.'), true);
    });
    view.querySelector('#email-cancel').addEventListener('click', () => leave(state));
    view.querySelector('#email-other').addEventListener('click', () => showAddress(state));
    return view;
  }

  function showKinds(state) {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${head('Settings', 'Email notices')}
        <div class="email-row">
          <span class="lab-choice-icon" aria-hidden="true">${ICONS.recoveryMessages}</span>
          <span><b>${esc(state.address)}</b><small>${esc(t('Confirmed'))}</small></span>
          <button id="email-change" class="ghost" type="button">${esc(t('Change'))}</button>
        </div>
        <p class="lab-eyebrow" id="email-kinds-label">${esc(t('Send me'))}</p>
        <div class="email-kinds" role="group" aria-labelledby="email-kinds-label">
          ${KINDS.map(({ id, label, detail }) => `
          <label class="check-row">
            <input type="checkbox" data-kind="${id}"${state.kinds[id] ? ' checked' : ''}>
            <span class="check-box" aria-hidden="true"></span>
            <span class="check-label">${esc(t(label))}<small>${esc(t(detail))}</small></span>
          </label>`).join('')}
        </div>
        ${said()}
        <button id="email-save" class="primary" type="button">${esc(t('Save'))}</button>
        <button id="email-off" class="ghost danger" type="button">${esc(t('Turn off and delete my email'))}</button>
        <button id="email-back" class="ghost" type="button">${esc(t('Back'))}</button>
      </section>
    `, 'profile', () => showKinds(state));
    view.querySelector('#email-back').addEventListener('click', toSettings);
    view.querySelector('#email-change').addEventListener('click', () => showAddress(state));
    view.querySelector('#email-save').addEventListener('click', async (event) => {
      const kinds = Object.fromEntries([...view.querySelectorAll('[data-kind]')].map((box) => [box.dataset.kind, box.checked]));
      const next = await ask(view, event.currentTarget, 'PUT', `${PATH}/kinds`, kinds);
      if (!next) return;
      // kept, so changing the language redraws what was saved
      state = next;
      const none = !Object.values(next.kinds).some(Boolean);
      say(view, t(none ? 'Saved. Nothing is ticked, so you get no emails.' : 'Saved.'), true);
    });
    view.querySelector('#email-off').addEventListener('click', async (event) => {
      const next = await ask(view, event.currentTarget, 'DELETE', PATH);
      if (next) toSettings();
    });
    return view;
  }

  // The row in Settings is absent, not disabled, where it is not offered.
  async function paintRow(row) {
    row.addEventListener('click', open);
    const state = await api(PATH);
    if (state?.available) row.hidden = false;
  }

  return { open, paintRow };
}
