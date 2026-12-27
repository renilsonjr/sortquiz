// Versus -- invitations and the rematch (#674). Pick a player and a game,
// wait for the answer, and see the challenges other players send. The server
// keeps an ordinary room for the player who was asked, so everything after a
// yes is the room and the duel that already existed.
//
// The phone asks for challenges only while Home, Versus or a result is on the
// page and awake. No other screen asks, so a challenge can never show during a
// quiz or a duel.
import { reactionArt } from './reactionArt.js';

export const INVITE_POLL_MS = 15000;
export const REMATCH_POLL_MS = 3000;
export const REMATCH_LISTEN_MS = 60000;

const PAIR = 5;   // the two parcels that high-five
const FLEX = 4;   // the strong one

export function clockLeft(until, now = Date.now()) {
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function createInvites({ labPage, t, esc, client, account, language, backLink, every, face, GAME_NAME, gameIcon, showVersus, showRoom }) {
  const deadline = left => Date.now() + left * 1000;
  const refusal = answer => t(answer.data?.detail && answer.status !== 422 ? answer.data.detail : 'That did not work. Try again in a moment.');

  function tick(view) {
    view.querySelectorAll('[data-until]').forEach(node => {
      const text = clockLeft(Number(node.dataset.until));
      if (node.textContent !== text) node.textContent = text;
    });
  }
  // Whether the emails are on for everybody. What the player who challenges
  // reads follows from this alone, never from what the other one chose.
  let byEmail = false;

  const clock = until => `<span data-until="${until}">${clockLeft(until)}</span>`;

  function cardMarkup(invite, until) {
    const name = invite.from.username;
    const title = invite.rematch ? t('{name} wants a rematch', { name }) : t('{name} challenges you', { name });
    return `
      <section class="iv-card iv-live home-spot" data-invite="${esc(invite.id)}">
        ${reactionArt(invite.rematch ? FLEX : PAIR)}
        <div role="status"><h2>${esc(title)}</h2><p>${esc(t(GAME_NAME[invite.game]))}<span aria-hidden="true"> · ${clock(until)}</span></p></div>
        <div class="iv-two">
          <button type="button" class="primary" data-iv-play>${esc(t('Play'))}</button>
          <button type="button" class="ghost" data-iv-later>${esc(t('Not now'))}</button>
        </div>
      </section>`;
  }

  // One that was over before it was seen. The hour is this phone's own.
  function missedMarkup(missed) {
    const hour = new Date(missed.at).toLocaleTimeString(language.locale, { hour: 'numeric', minute: '2-digit' });
    return `
      <section class="iv-card home-spot" data-missed="${esc(missed.id)}">
        ${reactionArt(PAIR)}
        <div role="status"><h2>${esc(t('{name} challenged you', { name: missed.from.username }))}</h2><p>${esc(t('{game} · {hour} · it is over', { game: t(GAME_NAME[missed.game]), hour }))}</p></div>
        <div class="iv-two">
          <button type="button" class="primary" data-iv-back>${esc(t('Challenge back'))}</button>
          <button type="button" class="ghost" data-iv-close>${esc(t('Close'))}</button>
        </div>
      </section>`;
  }

  async function take(view, invite, onRefused) {
    const answer = await client.acceptInvite(invite.id);
    if (!view.isConnected) return;
    if (answer.ok) showRoom(answer.data);
    else onRefused(answer.status === 409 ? t('That challenge is over.') : t('That did not work. Try again in a moment.'));
  }

  // ---------------------------------------------- a challenge that arrives

  // The place on Home and in Versus where a challenge shows. It asks once at
  // once, then every fifteen seconds, and not while the phone sleeps.
  function watch(view, slot) {
    let shown = null;
    let until = 0;
    let missedId = null;
    let said = false;   // a line that answers a tap stays until something newer
    const handled = new Set();

    const clear = () => { shown = missedId = null; said = false; slot.innerHTML = ''; };

    function quiet(text, action = null) {
      shown = missedId = null;
      said = true;
      slot.innerHTML = `<div class="iv-quiet"><span role="status">${esc(text)}</span>${action ? `<button type="button" class="iv-text">${esc(action.label)}</button>` : ''}</div>`;
      slot.querySelector('button')?.addEventListener('click', async event => {
        event.currentTarget.disabled = true;
        const answer = await action.run();
        if (!view.isConnected) return;
        if (answer.ok) action.done();
        else quiet(t('That did not work. Try again in a moment.'), action);
      });
    }

    function declined(name) {
      quiet(t('You said not now.'), {
        label: t('Stop their invitations'),
        run: () => client.stopInvites(name),
        done: () => quiet(t('{name} cannot invite you now.', { name }), {
          label: t('Undo'), run: () => client.allowInvites(name), done: clear,
        }),
      });
    }

    function showMissed(missed) {
      missedId = missed.id;
      slot.innerHTML = missedMarkup(missed);
      const [back, close] = slot.querySelectorAll('button');
      back.addEventListener('click', async () => {
        back.disabled = close.disabled = true;
        const answer = await client.sendInvite(missed.from.username, missed.game);
        if (!view.isConnected) { if (answer.ok) client.leaveRoom(answer.data.id); return; }
        if (answer.ok) opened(answer.data);
        else { handled.add(missed.id); quiet(refusal(answer)); }
      });
      close.addEventListener('click', () => {
        handled.add(missed.id);
        client.closeMissed(missed.id);
        clear();
      });
    }

    function show(invite) {
      missedId = null;
      said = false;
      shown = invite;
      until = deadline(invite.seconds_left);
      slot.innerHTML = cardMarkup(invite, until);
      const [play, later] = slot.querySelectorAll('button');
      const over = text => { handled.add(invite.id); quiet(text); };
      play.addEventListener('click', () => { play.disabled = later.disabled = true; take(view, invite, over); });
      later.addEventListener('click', () => {
        handled.add(invite.id);
        client.declineInvite(invite.id);
        declined(invite.from.username);
      });
    }

    async function ask() {
      if (globalThis.document?.hidden) return;
      const answer = await client.invites();
      if (!view.isConnected || !answer.ok) return;
      const next = answer.data.invites.find(invite => !handled.has(invite.id));
      byEmail = answer.data.by_email === true;
      if (slot.querySelector('button:disabled')) return;
      if (next) { if (next.id !== shown?.id) show(next); return; }
      if (shown) clear();
      const missed = answer.data.missed;
      if (missed && !handled.has(missed.id)) { if (!said && missed.id !== missedId) showMissed(missed); }
      else if (missedId) clear();
    }

    ask();
    every(view, ask, INVITE_POLL_MS);
    every(view, async () => {
      if (!shown) return;
      if (Date.now() >= until) { clear(); return; }
      tick(slot);
    }, 500);
  }

  // ------------------------------------------------------ who to challenge

  function personRow(player, detail) {
    const line = player.resting ? t('Invited 3 times today. Try tomorrow.') : detail;
    return `<li><button type="button" class="vs-seat iv-person" data-who="${esc(player.username)}"${player.resting ? ' disabled' : ''}>${face(player)}<span class="vs-seat-name"><b>${esc(player.username)}</b><small>${esc(line)}</small></span><span class="lab-arrow" aria-hidden="true">→</span></button></li>`;
  }

  function showPeople() {
    const view = labPage(`
      <section class="lab-screen screen-versus">
        ${backLink('iv-back')}
        <p class="lab-eyebrow">${esc(t('Versus'))}</p>
        <h1 class="lab-title">${esc(t('Who do you want to play?'))}</h1>
        <div id="iv-people" class="iv-groups"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
        <section class="home-stripe">
          <p class="lab-eyebrow">${esc(t('Find a player'))}</p>
          <form id="iv-find" class="iv-find" novalidate>
            <label class="field"><span>${esc(t('Exact username'))}</span>
              <input id="iv-name" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="24"></label>
            <button class="primary" type="submit">${esc(t('Find'))}</button>
          </form>
          <p class="notice" id="iv-error" role="alert" hidden></p>
        </section>
      </section>
    `, 'versus', showPeople);
    view.querySelector('#iv-back').addEventListener('click', () => showVersus());
    const error = view.querySelector('#iv-error');
    const fail = text => { error.textContent = text; error.hidden = false; };
    view.querySelector('#iv-find').addEventListener('submit', async event => {
      event.preventDefault();
      const name = view.querySelector('#iv-name').value.trim();
      if (!name) { fail(t('Type a username first.')); return; }
      const answer = await client.findPlayer(name);
      if (!view.isConnected) return;
      if (!answer.ok) fail(refusal(answer));
      else if (answer.data.resting) fail(t('Invited 3 times today. Try tomorrow.'));
      else showGames(answer.data);
    });
    fillPeople(view);
    return view;
  }

  async function fillPeople(view) {
    const answer = await client.invitePeople();
    if (!view.isConnected) return;
    const box = view.querySelector('#iv-people');
    if (!answer.ok) {
      box.innerHTML = `<p class="lab-intro" role="status">${esc(t('Could not load this. Try again in a moment.'))}</p>`;
      return;
    }
    const { recent, top } = answer.data;
    byEmail = answer.data.by_email === true;
    const group = (title, rows) => (rows.length === 0 ? '' : `
      <section class="home-stripe"><p class="lab-eyebrow">${esc(title)}</p><ul class="iv-people">${rows.join('')}</ul></section>`);
    box.innerHTML = group(t('Played recently'), recent.map(player => personRow(player,
      player.duels === 1 ? t('1 duel together') : t('{n} duels together', { n: player.duels }))))
      + group(t('Top of Versus'), top.map(player => personRow(player,
        player.wins === 1 ? t('1 win') : t('{n} wins', { n: player.wins }))));
    const known = new Map([...recent, ...top].map(player => [player.username, player]));
    box.querySelectorAll('[data-who]').forEach(button => button.addEventListener('click', () => showGames(known.get(button.dataset.who))));
  }

  function showGames(player) {
    const tile = game => `
      <button class="home-short" type="button" data-iv-game="${game}">
        <span class="home-short-ic is-solid" aria-hidden="true">${gameIcon(game)}</span>
        <strong>${esc(t(GAME_NAME[game]))}</strong>
      </button>`;
    const view = labPage(`
      <section class="lab-screen screen-versus">
        ${backLink('iv-back')}
        <p class="lab-eyebrow">${esc(t('Versus'))}</p>
        <h1 class="lab-title">${esc(t('Pick the duel'))}</h1>
        <div class="iv-against home-spot"><div>${face(account() ?? { username: '?' })}<b>${esc(t('You'))}</b></div><span>VS</span><div>${face(player)}<b>${esc(player.username)}</b></div></div>
        <div class="home-shortcuts">${tile('quiz')}${tile('handler')}</div>
        <p class="iv-note">${esc(t(byEmail ? 'They see it in the app, or by email if they asked for that. It waits 5 minutes.' : 'They see it only with the app open. It waits 5 minutes.'))}</p>
        <p class="notice" id="iv-error" role="alert" hidden></p>
      </section>
    `, 'versus', () => showGames(player));
    view.querySelector('#iv-back').addEventListener('click', showPeople);
    const buttons = view.querySelectorAll('[data-iv-game]');
    buttons.forEach(button => button.addEventListener('click', async () => {
      buttons.forEach(b => { b.disabled = true; });
      const answer = await client.sendInvite(player.username, button.dataset.ivGame);
      if (!view.isConnected) { if (answer.ok) client.leaveRoom(answer.data.id); return; }
      if (answer.ok) { opened(answer.data); return; }
      buttons.forEach(b => { b.disabled = false; });
      const error = view.querySelector('#iv-error');
      error.textContent = refusal(answer);
      error.hidden = false;
    }));
    return view;
  }

  // The room the server answered with. When the other player had already
  // challenged this one, both are in it and there is nothing to wait for.
  const opened = room => (room.state === 'full' ? showRoom(room) : showWait({ room, until: deadline(room.seconds_left) }));

  // -------------------------------------------------------------- the wait

  // The invitation this phone is waiting on, and the screen that shows it.
  // Going to any other screen takes it back: nobody should say yes to a
  // player who has left. A redraw (language) hands it to the new screen.
  let held = null;
  function hold(view, roomId, onAnswer) {
    held = { view, roomId };
    const timer = setInterval(async () => {
      if (held?.view !== view) { clearInterval(timer); return; }
      if (!view.isConnected) { clearInterval(timer); held = null; client.leaveRoom(roomId); return; }
      const answer = await client.readRoom(roomId);
      if (held?.view !== view || !view.isConnected) return;
      if (!answer.ok && answer.status !== 404) return;
      const room = answer.data;
      if (answer.ok && room.state === 'waiting') return;
      clearInterval(timer);
      held = null;
      if (answer.ok && (room.state === 'full' || room.match_id)) showRoom(room);
      else onAnswer(answer.ok && room.invited?.answer === 'declined');
    }, 1000);
  }
  const letGo = () => { held = null; };

  async function openLink(view, game) {
    letGo();
    const answer = await client.createRoom(game);
    if (!view.isConnected) return;
    if (answer.ok) showRoom(answer.data);
    else showVersus(t('The room could not be opened. Try again in a moment.'));
  }

  function showWait(wait) {
    const { room, until } = wait;
    const name = room.invited.username;
    const view = labPage(`
      <section class="lab-screen screen-versus">
        <p class="lab-eyebrow">${esc(t(GAME_NAME[room.game]))}</p>
        <h1 class="lab-title" role="status">${esc(t('Waiting for {name}', { name }))}</h1>
        <div class="iv-wait iv-live home-spot">
          ${reactionArt(PAIR)}
          <p class="iv-clock" role="timer">${clock(until)}</p>
          <p class="iv-note">${esc(t(byEmail ? 'They see it in the app, or by email if they asked for that.' : 'They see your challenge if the app is open.'))}</p>
        </div>
        <button id="iv-cancel" class="ghost" type="button">${esc(t('Cancel the challenge'))}</button>
        <div class="iv-or">
          <p class="iv-note">${esc(t('Not in the app right now?'))}</p>
          <button id="iv-link" class="ghost" type="button">${esc(t('Open a room and send a link'))}</button>
        </div>
      </section>
    `, 'versus', () => showWait(wait));
    hold(view, room.id, saidNo => showOver(room, saidNo));
    every(view, async () => tick(view), 500);
    view.querySelector('#iv-cancel').addEventListener('click', async event => {
      event.currentTarget.disabled = true;
      letGo();
      await client.leaveRoom(room.id);
      if (view.isConnected) showVersus();
    });
    view.querySelector('#iv-link').addEventListener('click', event => { event.currentTarget.disabled = true; openLink(view, room.game); });
    return view;
  }

  function showOver(room, saidNo) {
    const name = room.invited.username;
    const view = labPage(`
      <section class="lab-screen screen-versus">
        <p class="lab-eyebrow">${esc(t(GAME_NAME[room.game]))}</p>
        <h1 class="lab-title" role="status">${esc(saidNo ? t('{name} can’t play right now', { name }) : t('No answer from {name}', { name }))}</h1>
        <p class="lab-intro">${esc(t('Try again later, or send a link.'))}</p>
        <button id="iv-other" class="primary" type="button">${esc(t('Challenge someone else'))}</button>
        <button id="iv-link" class="ghost" type="button">${esc(t('Open a room and send a link'))}</button>
        <button id="iv-lobby" class="ghost" type="button">${esc(t('Back to Versus'))}</button>
      </section>
    `, 'versus', () => showOver(room, saidNo));
    view.querySelector('#iv-other').addEventListener('click', showPeople);
    view.querySelector('#iv-link').addEventListener('click', event => { event.currentTarget.disabled = true; openLink(view, room.game); });
    view.querySelector('#iv-lobby').addEventListener('click', () => showVersus());
    return view;
  }

  // ----------------------------------------------------------- the rematch

  // One duel's rematch, kept across a redraw of the same result.
  let again = null;

  function mountRematch(view, slot, state) {
    const name = state.opponent.username;
    if (again?.matchId !== state.id) {
      again = { matchId: state.id, room: null, until: 0, said: '', listenUntil: Date.now() + REMATCH_LISTEN_MS, handled: new Set() };
    }
    const mine = again;
    let shown = null;
    let until = 0;

    function idle(said = '') {
      shown = null;
      mine.said = said;
      slot.innerHTML = `${said ? `<p class="iv-said" role="status">${esc(said)}</p>` : ''}<button type="button" class="primary" data-iv-again>${esc(t('Rematch'))}</button>`;
      const button = slot.querySelector('button');
      button.addEventListener('click', async () => {
        button.disabled = true;
        const answer = await client.sendInvite(name, state.game, true);
        if (!view.isConnected) { if (answer.ok) client.leaveRoom(answer.data.id); return; }
        if (!answer.ok) { idle(refusal(answer)); return; }
        if (answer.data.state === 'full') { showRoom(answer.data); return; }
        mine.room = answer.data;
        mine.until = deadline(answer.data.seconds_left);
        sent();
      });
    }

    function sent() {
      shown = null;
      slot.innerHTML = `<p class="iv-said"><span role="status">${esc(t('Waiting for {name}', { name }))}</span> <span aria-hidden="true">${clock(mine.until)}</span></p><button type="button" class="ghost">${esc(t('Cancel'))}</button>`;
      const room = mine.room;
      hold(view, room.id, saidNo => {
        mine.room = null;
        idle(saidNo ? t('{name} can’t play right now', { name }) : t('No answer from {name}', { name }));
      });
      slot.querySelector('button').addEventListener('click', () => {
        letGo();
        mine.room = null;
        client.leaveRoom(room.id);
        idle();
      });
    }

    function received(invite) {
      shown = invite;
      until = deadline(invite.seconds_left);
      slot.innerHTML = cardMarkup(invite, until);
      const [play, later] = slot.querySelectorAll('button');
      play.addEventListener('click', () => {
        play.disabled = later.disabled = true;
        mine.handled.add(invite.id);
        take(view, invite, idle);
      });
      later.addEventListener('click', () => { mine.handled.add(invite.id); client.declineInvite(invite.id); idle(); });
    }

    if (mine.room) sent(); else idle(mine.said);
    async function listen() {
      if (mine.room || Date.now() >= mine.listenUntil || globalThis.document?.hidden) return;
      const answer = await client.invites();
      if (!view.isConnected || !answer.ok || mine.room || slot.querySelector('button:disabled')) return;
      const next = answer.data.invites.find(invite => invite.from.username === name && !mine.handled.has(invite.id));
      if (next && next.id !== shown?.id) received(next);
      else if (!next && shown) idle();
    }
    listen();
    every(view, listen, REMATCH_POLL_MS);
    every(view, async () => {
      if (shown && Date.now() >= until) idle();
      tick(slot);
    }, 500);
  }

  // -------------------------------------------------------------- Settings

  function showPreferences(back) {
    const view = labPage(`
      <section class="lab-screen screen-versus">
        ${backLink('iv-back')}
        <p class="lab-eyebrow">${esc(t('Settings'))}</p>
        <h1 class="lab-title">${esc(t('Duel invitations'))}</h1>
        <div id="iv-prefs" class="iv-groups"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
        <p class="notice" id="iv-error" role="alert" hidden></p>
      </section>
    `, 'profile', () => showPreferences(back));
    view.querySelector('#iv-back').addEventListener('click', back);
    const box = view.querySelector('#iv-prefs');
    const error = view.querySelector('#iv-error');

    function paint(prefs) {
      box.innerHTML = `
        <div class="email-kinds"><label class="check-row">
          <input type="checkbox" id="iv-on"${prefs.on ? ' checked' : ''}>
          <span class="check-box" aria-hidden="true"></span>
          <span class="check-label">${esc(t('Coworkers can challenge me'))}<small>${esc(t('A challenge shows up on Home and in Versus, never during a quiz or a duel.'))}</small></span>
        </label></div>
        <p class="iv-note">${esc(t('If you turn this off, nobody is told.'))}</p>
        <section class="home-stripe"><p class="lab-eyebrow">${esc(t('Stopped'))}</p>${prefs.stopped.length === 0
          ? `<p class="iv-note">${esc(t('Nobody. You can stop someone right after you say not now.'))}</p>`
          : `<ul class="iv-people">${prefs.stopped.map(player => `<li class="vs-seat">${face(player)}<span class="vs-seat-name">${esc(player.username)}</span><button type="button" class="iv-text" data-allow="${esc(player.username)}">${esc(t('Allow again'))}</button></li>`).join('')}</ul>`}
        </section>`;
      const change = async (control, work) => {
        control.disabled = true;
        const answer = await work();
        if (!view.isConnected) return;
        error.hidden = answer.ok;
        if (!answer.ok) error.textContent = t('That did not work. Try again in a moment.');
        paint(answer.ok ? answer.data : prefs);
      };
      const on = box.querySelector('#iv-on');
      on.addEventListener('change', () => change(on, () => client.setInvites(on.checked)));
      box.querySelectorAll('[data-allow]').forEach(button => button.addEventListener('click', () => change(button, () => client.allowInvites(button.dataset.allow))));
    }

    client.invitePreferences().then(answer => {
      if (!view.isConnected) return;
      if (answer.ok) paint(answer.data);
      else box.innerHTML = `<p class="lab-intro" role="status">${esc(t('Could not load this. Try again in a moment.'))}</p>`;
    });
    return view;
  }

  const openRow = () => `
    <button id="iv-open" class="lab-choice iv-open" type="button">
      ${reactionArt(PAIR)}
      <span><strong>${esc(t('Challenge a coworker'))}</strong><small>${esc(t('Pick who, and they see it in the app'))}</small></span>
      <span class="lab-arrow" aria-hidden="true">→</span>
    </button>`;

  return { watch, openRow, showPeople, mountRematch, showPreferences };
}
