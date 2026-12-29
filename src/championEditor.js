// The screen where a Season 1 winner chooses how their profile looks, and the
// animation on the profile itself (owner, 2026-12-28).
//
// Fetched only for a winner (src/profileScreens.js imports it on demand) and
// for the owner, who may try every choice without saving one (`preview`).
import {
  SCENES, TITLES, MOTIONS, CROWNS, COLORS,
  headMarkup, lookStyle, lookText, lookTitle, palette, parseLook, ringClass,
} from './championLook.js';
import { HEIGHT, drawScene, playScene } from './championScenes.js';

export { playScene };

const SMALL_WIDTH = HEIGHT * 0.75;
const FIRST_LOOK = 'form-0-champion-full-plain'; // the server's DEFAULT_LOOK

export function createChampionEditor({ labPage, t, esc, backLink, apiSend, account, face, back, preview: trying = false }) {
  return function showChampionEditor() {
    const who = account();
    let chosen = parseLook(trying ? FIRST_LOOK : who?.champion);
    if (!chosen) { back(); return; }
    let stop = () => {};
    const words = { t, esc };
    const look = () => lookText(chosen);
    const group = (part, title, list) => `
        <h2 class="champ-h" id="champ-h-${part}">${esc(title)}</h2>
        <div class="champ-chips" role="group" aria-labelledby="champ-h-${part}">
          ${list.map(([key, name]) => `<button type="button" data-part="${part}" data-pick="${key}">${esc(t(name))}</button>`).join('')}
        </div>`;
    const view = labPage(`
      <section class="lab-screen">
        ${backLink('champ-back')}
        <p class="lab-eyebrow">${esc(t(trying ? 'Owner' : 'Profile'))}</p>
        <h1 class="lab-title">${esc(t(trying ? 'Winners’ profiles' : 'Change my look'))}</h1>
        ${trying ? `<p class="lab-intro">${esc(t('Try what the Season 1 winners can choose, with your own name. Nothing is saved, and nobody else sees it.'))}</p>` : ''}
        <div class="champ-card" id="champ-preview"></div>
        <h2 class="champ-h" id="champ-h-scene">${esc(t('Scene'))}</h2>
        <div class="champ-scenes" role="group" aria-labelledby="champ-h-scene">
          ${SCENES.map(([key, name]) => `<button type="button" data-part="scene" data-pick="${key}"><span><canvas aria-hidden="true"></canvas></span>${esc(t(name))}</button>`).join('')}
        </div>
        <h2 class="champ-h" id="champ-h-color">${esc(t('Color'))}</h2>
        <div class="champ-colors" role="group" aria-labelledby="champ-h-color">
          ${COLORS.map((key) => `<button type="button" data-part="color" data-pick="${key}" aria-label="${esc(t('Color {n}', { n: Number(key) + 1 }))}"></button>`).join('')}
        </div>
        ${group('title', t('Title'), TITLES)}
        ${group('crown', t('Crown'), CROWNS)}
        ${group('motion', t('Motion'), MOTIONS)}
        <p class="auth-note">${esc(t('If your phone is set to reduce motion, the picture stays still.'))}</p>
        ${trying ? `<h2 class="champ-h">${esc(t('On the leaderboard'))}</h2>
        <div id="board-panel"><ol class="board" id="champ-row"></ol></div>` : `<button id="champ-save" class="primary" type="button">${esc(t('Save'))}</button>
        <p class="notice" id="champ-said" role="status" hidden></p>`}
      </section>
    `, 'profile', () => showChampionEditor());

    const said = view.querySelector('#champ-said');
    const preview = view.querySelector('#champ-preview');
    const buttons = [...view.querySelectorAll('[data-part]')];
    const paint = () => {
      stop();
      preview.setAttribute('style', lookStyle(look()));
      preview.innerHTML = headMarkup(look(), words, { name: who.username, face: face(who) });
      stop = playScene(preview.querySelector('.champ-head'), look());
      const row = view.querySelector('#champ-row');
      if (row) {
        row.innerHTML = `<li class="board-champ" style="${lookStyle(look())}">
          <span class="board-place">1</span>
          <span class="board-who"><b><span class="board-avatar${ringClass(look())}" aria-hidden="true">${face(who)}</span>${esc(who.username)}</b>
            <span class="champ-line">${esc(lookTitle(look(), t))}</span></span>
        </li>`;
      }
      for (const button of buttons) {
        const { part, pick } = button.dataset;
        button.setAttribute('aria-pressed', String(chosen[part] === pick));
        if (part === 'color') {
          const [accent, , deep] = palette(lookText({ ...chosen, color: pick }));
          button.setAttribute('style', `background:linear-gradient(135deg,${accent} 50%,${deep} 50%)`);
        }
        if (part === 'scene') {
          drawScene([button.querySelector('canvas')], lookText({ ...chosen, scene: pick }), 6, SMALL_WIDTH);
        }
      }
    };
    for (const button of buttons) {
      button.addEventListener('click', () => {
        chosen = { ...chosen, [button.dataset.part]: button.dataset.pick };
        if (said) said.hidden = true;
        paint();
      });
    }
    view.querySelector('#champ-back').addEventListener('click', back);
    if (!trying) {
      const save = view.querySelector('#champ-save');
      save.addEventListener('click', async () => {
        const wanted = look();
        save.disabled = true;
        const result = await apiSend('PUT', '/auth/champion', { look: wanted });
        save.disabled = false;
        if (result.ok) who.champion = wanted;
        said.hidden = false;
        said.classList.toggle('done', result.ok);
        said.textContent = result.ok ? t('Look saved.') : result.reason ? t(result.reason) : t('That did not work.');
      });
    }
    paint();
  };
}
