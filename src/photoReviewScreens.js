// Profile photos, the owner's side (backend/auth/profile_photos.py): the
// ones waiting, on Home, and every one in use, in Owner tools.
import { avatarEmoji } from './avatars.js';

export function createPhotoReviewScreens(deps) {
  const { labPage, t, esc, api, apiSendOwner, backLink, stopQuizClock } = deps;
  const PATH = '/ranked/owner/profile-photos';

  const act = (one, action, words, kind) => `<button class="${kind}" type="button" data-photo="${action}" data-id="${esc(one.id)}">${esc(t(words))}</button>`;
  const card = (one) => `<article class="sv-card ph-card${one.status === 'waiting' ? ' tc-need' : ''}">
      <div class="ph-who"><span class="ph-face">${avatarEmoji(one.id, t('Photo of {name}', { name: one.username }))}</span>
        <div><b>${esc(one.username)}</b><small>#${esc(one.tag)}</small></div></div>
      <div class="${one.status === 'waiting' ? 'tc-acts' : 'ph-one'}">${one.status === 'waiting'
        ? act(one, 'approve', 'Approve', 'primary') + act(one, 'decline', 'Decline', 'ghost')
        : act(one, 'remove', 'Remove photo', 'ghost')}</div></article>`;

  const SAID = {
    approve: 'Approved. Everybody sees the new photo of {name}.',
    decline: 'Declined. The photo of {name} was deleted.',
    remove: 'Removed. The photo of {name} was deleted.',
  };

  async function decide(one, action) {
    const sent = await apiSendOwner('POST', `${PATH}/${one.id}/${action}`);
    if (sent.ok) return { text: t(SAID[action], { name: one.username }) };
    return { bad: true, text: sent.reason ? t(sent.reason) : `${t('That did not work.')} ${t('Nothing was changed.')}` };
  }

  const notice = (said) => (said ? `<p class="notice${said.bad ? '' : ' tc-said'}" role="status">${esc(said.text)}</p>` : '');

  // Fills `box` with what `draw` makes of the list, and answers its buttons.
  async function run(box, draw) {
    let list = null;
    let busy = false;
    const load = async (said) => {
      const body = await api(PATH);
      if (!box.isConnected) return;
      if (body) list = body.photos;
      draw(list, said);
    };
    box.addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-photo]');
      const one = button && list?.find((each) => each.id === button.dataset.id);
      if (!one || busy) return;
      busy = true;
      button.disabled = true;
      const said = await decide(one, button.dataset.photo);
      if (box.isConnected) await load(said);
      busy = false;
    });
    await load();
  }

  // The owner's Home: only when a photo is waiting.
  function fillWaiting(box) {
    return run(box, (list, said) => {
      const waiting = (list ?? []).filter((one) => one.status === 'waiting');
      box.hidden = !waiting.length && !said;
      box.innerHTML = box.hidden ? '' : `
        <div class="oh-sec-head"><h2>${esc(t('New profile photos'))}${waiting.length ? ` <span class="tc-count">${waiting.length}</span>` : ''}</h2></div>
        ${notice(said)}<div class="sv-stack">${waiting.map(card).join('')}</div>`;
    });
  }

  function showPhotos(back) {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen screen-owner">
        ${backLink('ph-back')}
        <p class="lab-eyebrow">${esc(t('Owner tools'))}</p>
        <h1 class="lab-title">${esc(t('Profile photos'))}</h1>
        <p class="lab-intro">${esc(t('Others see a photo only after you approve it. You can remove it at any time.'))}</p>
        <div id="ph-list"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
      </section>
    `, 'profile', () => showPhotos(back));
    view.querySelector('#ph-back').addEventListener('click', back);
    const box = view.querySelector('#ph-list');
    run(box, (list, said) => {
      box.innerHTML = notice(said) + (list === null
        ? `<p class="notice" role="status">${esc(t('Could not load this. Try again later.'))}</p>`
        : list.length ? `<div class="sv-stack">${list.map(card).join('')}</div>` : `<p class="lab-intro">${esc(t('No photos yet.'))}</p>`);
    });
    return view;
  }

  return { fillWaiting, showPhotos };
}
