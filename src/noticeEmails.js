// Sending a notice by email too, from the owner's notice board: the choice
// on the form, the look at the email before it leaves, and the numbers on
// each notice afterwards. Numbers only: no address ever reaches this page.
import { NOTICE_KINDS } from './emailNotices.js';

const PATH = '/ranked/owner/notice-emails';
const STARTERS = [
  { label: 'Time to train', title: 'Time to train', body: 'Five minutes of practice before the shift helps. Open Sort Quiz and pick a belt.' },
  { label: 'Quiz Cup', title: 'Quiz Cup is on', body: 'Play Quiz Cup in Sort Quiz and climb the board.' },
  { label: 'Start date', title: 'We start on [day]', body: 'We start on [day] at [time].' },
];

export function createNoticeEmails({ labPage, t, esc, api, apiSendOwner, stopQuizClock, toBoard, toForm }) {
  const label = (kind) => t(NOTICE_KINDS.find((one) => one.id === kind)?.label ?? '');

  let offered = false;

  // Empty and hidden until the server says emails are on.
  const startMarkup = () => '<div id="notice-start" hidden></div>';
  const choiceMarkup = () => '<div id="notice-email" class="mail-box" hidden></div>';

  // Fill both. The button changes its name with the tick, so nobody posts
  // thinking they will still see the email first.
  async function wire(view, draft, save) {
    offered = false;
    const state = await api(PATH);
    if (!state?.available || !view.isConnected) return;
    offered = true;
    const start = view.querySelector('#notice-start');
    const box = view.querySelector('#notice-email');
    start.innerHTML = `
      <p class="mail-label" id="notice-start-label">${esc(t('Start from'))}</p>
      <div class="mail-starts" role="group" aria-labelledby="notice-start-label">
        ${STARTERS.map((one) => `<button class="ghost" type="button" data-start>${esc(t(one.label))}</button>`).join('')}
      </div>
      <p class="notice" id="notice-start-said" role="status" hidden></p>`;
    box.innerHTML = `
      <label class="check-row">
        <input id="notice-by-email" type="checkbox"${draft?.byEmail ? ' checked' : ''}>
        <span class="check-box" aria-hidden="true"></span>
        <span class="check-label">${esc(t('Send by email too'))}</span>
      </label>
      <div id="notice-kinds" hidden>
        <p class="mail-label" id="notice-kinds-label">${esc(t('Kind of notice'))}</p>
        <div class="mail-kinds" role="group" aria-labelledby="notice-kinds-label">
          ${NOTICE_KINDS.map((one) => `<button type="button" class="sv-seg-btn" data-email-kind="${one.id}" aria-pressed="${one.id === draft?.kind}">${esc(t(one.label))}</button>`).join('')}
        </div>
      </div>`;
    const tick = box.querySelector('#notice-by-email');
    const paint = () => {
      box.querySelector('#notice-kinds').hidden = !tick.checked;
      save.textContent = t(tick.checked ? 'See the email' : 'Post the notice');
    };
    const kinds = box.querySelectorAll('[data-email-kind]');
    kinds.forEach((button) => button.addEventListener('click', () => {
      kinds.forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
    }));
    tick.addEventListener('change', paint);
    const title = view.querySelector('#notice-title');
    const body = view.querySelector('#notice-body');
    start.querySelectorAll('[data-start]').forEach((button, index) => button.addEventListener('click', () => {
      const typed = [title.value.trim(), body.value.trim()];
      // what the owner wrote is never replaced
      const free = !typed.some(Boolean) || STARTERS.some((one) => t(one.title) === typed[0] && t(one.body) === typed[1]);
      const said = start.querySelector('#notice-start-said');
      said.hidden = free;
      said.textContent = free ? '' : t('Clear the title and the text first.');
      if (!free) return;
      const one = STARTERS[index];
      title.value = t(one.title);
      body.value = t(one.body);
    }));
    paint();
    start.hidden = false;
    box.hidden = false;
  }

  function chosen(view) {
    if (!offered) return { byEmail: false, kind: null };
    return {
      byEmail: view.querySelector('#notice-by-email').checked,
      kind: view.querySelector('[data-email-kind][aria-pressed="true"]')?.dataset.emailKind ?? null,
    };
  }

  // Why this draft cannot be looked at yet, or null.
  function problem(draft) {
    if (!draft.kind) return t('Choose the kind of notice.');
    if (/\[[^\]]*\]/.test(`${draft.title} ${draft.body}`)) return t('Fill in the words in [brackets] first.');
    return null;
  }

  const asked = ({ title, body, audience, kind }) => ({ title, body, audience, kind });
  const look = (draft) => apiSendOwner('POST', `${PATH}/preview`, asked(draft));

  function emailMarkup(email) {
    return `
      <div class="mail-preview">
        <div class="mail-band">
          <img src="assets/apple-touch-icon.png" width="52" height="52" alt="">
          <p><b>Sort Quiz</b> ${esc(email.place)}</p>
          <img src="assets/email-sorter.png" width="44" height="83" alt="">
        </div>
        <div class="mail-card">
          <p class="mail-kind">${esc(email.label)}</p>
          <h2>${esc(email.title)}</h2>
          ${email.body ? `<p class="mail-body">${esc(email.body)}</p>` : ''}
          <span class="mail-open">${esc(email.button)}</span>
        </div>
        <div class="mail-why">${email.why.map((why) => `<p lang="${esc(why.lang)}">${esc(why.text)} <b>${esc(why.stop)}</b></p>`).join('')}</div>
      </div>`;
  }

  function showPreview(draft, found) {
    stopQuizClock();
    const { people, today, later, limit } = found;
    const one = people === 1;
    const post = later
      ? t('Send {today} now, {later} later', { today, later })
      : t(one ? 'Post and send to 1 person' : 'Post and send to {count} people', { count: people });
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Notice board'))}</p>
        <h1 class="lab-title">${esc(t('Check the email'))}</h1>
        <div class="mail-count"><b>${people}</b><span>${esc(t(one ? 'person will get this email' : 'people will get this email'))}
          <small>${esc(label(draft.kind))} · ${esc(t(draft.audience === 'everyone' ? 'players and supervisors' : 'supervisors'))}</small></span></div>
        ${later ? `<div class="board-notice"><h2>${esc(t('Not everybody gets it today'))}</h2>
          <p>${esc(t('The limit is {limit} emails a day. {today} go now and {later} go in the next days. You can cancel those until they leave.', { limit, today, later }))}</p></div>` : ''}
        ${people ? '' : `<p class="lab-intro">${esc(t('Nobody asked for this kind yet, so no email will leave.'))}</p>`}
        ${emailMarkup(found.email)}
        <button id="mail-test" class="ghost" type="button">${esc(t('Send me a test'))}</button>
        <p class="notice" id="mail-said" role="status" hidden></p>
        ${people ? `<button id="mail-post" class="primary" type="button">${esc(post)}</button>
        <p class="lab-intro">${esc(t('An email that was sent cannot be taken back.'))}</p>` : ''}
        ${later || !people ? `<button id="mail-board-only" class="ghost" type="button">${esc(t('Only post on the board'))}</button>` : ''}
        <button id="mail-back" class="ghost" type="button">${esc(t('Back to the notice'))}</button>
      </section>
    `, 'profile', () => showPreview(draft, found));
    const buttons = ['#mail-test', '#mail-post', '#mail-board-only', '#mail-back'].map((id) => view.querySelector(id)).filter(Boolean);
    const said = view.querySelector('#mail-said');
    async function ask(path, body, lost) {
      buttons.forEach((button) => { button.disabled = true; });
      said.hidden = true;
      const result = await apiSendOwner('POST', path, body);
      buttons.forEach((button) => { button.disabled = false; });
      if (result.ok) return true;
      said.hidden = false;
      said.classList.remove('done');
      said.textContent = result.status === 0 && lost ? lost : t(result.reason || 'That did not work. Nothing has been changed.');
      return false;
    }
    const notice = { title: draft.title, body: draft.body, pinned: draft.pinned, audience: draft.audience };
    view.querySelector('#mail-back').addEventListener('click', () => toForm(draft));
    view.querySelector('#mail-test').addEventListener('click', async () => {
      if (!await ask(`${PATH}/test`, asked(draft))) return;
      said.hidden = false;
      said.classList.add('done');
      said.textContent = t('Test sent to you. Look in spam too.');
    });
    view.querySelector('#mail-post')?.addEventListener('click', async () => {
      const done = await ask('/ranked/owner/notices', { ...notice, email_kind: draft.kind, email_ticket: found.ticket },
        t('No answer from the server. Press again: it will not post or send twice.'));
      if (done) toBoard(t('Notice posted. The emails leave in a few minutes.'));
    });
    view.querySelector('#mail-board-only')?.addEventListener('click', async () => {
      if (await ask('/ranked/owner/notices', notice)) toBoard(t('Notice posted.'));
    });
    return view;
  }

  // The numbers under each notice that was emailed, once they arrive.
  async function paintCounts(panel, notices) {
    const state = await api(PATH);
    if (!state?.counts || !panel.isConnected) return;
    panel.querySelectorAll('[data-mail-notice]').forEach((slot) => {
      const notice = notices[Number(slot.dataset.mailNotice)];
      const count = state.counts[notice?.id];
      if (!count || !(count.sent + count.failed + count.waiting)) return;
      const number = (n, word) => (n ? `<span><b>${n}</b> ${esc(t(word))}</span>` : '');
      slot.innerHTML = `
        <div class="mail-stats">${number(count.sent, 'sent by email')}${number(count.failed, 'failed')}${number(count.waiting, 'waiting')}</div>
        ${count.waiting ? `<button class="ghost danger" type="button">${esc(t('Cancel the {count} waiting', { count: count.waiting }))}</button>` : ''}`;
      slot.hidden = false;
      if (!count.waiting) return;
      const button = slot.querySelector('button');
      button.addEventListener('click', async () => {
        button.disabled = true;
        const result = await apiSendOwner('POST', `${PATH}/${notice.id}/cancel`);
        toBoard(result.ok ? t('Cancelled. Those emails will not be sent.') : (result.reason || t('That did not work. Nothing has been changed.')), !result.ok);
      });
    });
  }

  return { startMarkup, choiceMarkup, wire, chosen, problem, look, showPreview, paintCounts };
}
