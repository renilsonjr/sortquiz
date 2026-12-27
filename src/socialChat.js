// The chat inside Sort Social (#667): one room for supervisors and the owner.
//
// The phone asks for the newest page every few seconds while the chat is on
// screen and the phone is awake. What the server answers replaces what is
// shown for that stretch of the room, so a message somebody removed goes too.
// Every word somebody typed goes through esc(): nothing here is ever markup.

export const CHAT_POLL_MS = 5000;
export const MESSAGE_MAX = 300;
const PATH = '/supervisor/social/messages';

// What the phone knows of the room, with no DOM and no network.
export function createRoom() {
  let known = new Map();
  let more = false;

  const ids = () => [...known.keys()].sort((a, b) => a - b);

  // The newest page. Inside its stretch it is the whole truth: what is
  // missing from it was removed. Older pages already loaded stay, unless
  // there is a hole between them and this one.
  function newest(page) {
    const fresh = new Map(page.messages.map((message) => [message.id, message]));
    const from = page.messages[0]?.id ?? Infinity;
    const last = ids().at(-1);
    const joined = !page.more || last === undefined || last >= from;
    const older = page.more && joined ? [...known].filter(([id]) => id < from) : [];
    if (older.length === 0) more = page.more;
    known = new Map([...older, ...fresh]);
  }

  function older(page) {
    known = new Map([...page.messages.map((message) => [message.id, message]), ...known]);
    more = page.more;
  }

  return {
    newest,
    older,
    add: (message) => { known.set(message.id, message); },
    drop: (id) => { known.delete(id); },
    list: () => ids().map((id) => known.get(id)),
    more: () => more,
  };
}

// One name for a message for as long as this phone tries to send it, so a
// second try finds the first one instead of writing it twice.
export function messageKey(source = globalThis.crypto) {
  if (typeof source.randomUUID === 'function') return source.randomUUID();
  const bytes = source.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function createSocialChat(deps) {
  const { labPage, t, esc, language, api, apiSend, apiSendOwner, account, avatarEmoji, stopQuizClock, socialHead, wireSocialHead } = deps;

  // What was typed and not sent, kept while the page is open and only for
  // the account that typed it.
  let draft = { who: null, text: '', waiting: [] };

  const day = (value) => new Date(value).toDateString();
  function dayLabel(value) {
    const when = new Date(value);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (day(when) === day(new Date())) return t('Today');
    if (day(when) === day(yesterday)) return t('Yesterday');
    return when.toLocaleDateString(language.locale, { month: 'short', day: 'numeric' });
  }
  const clock = (value) => new Date(value).toLocaleTimeString(language.locale, { hour: 'numeric', minute: '2-digit' });

  function askRow(message) {
    return `<div class="ch-ask" role="group" aria-label="${esc(t('Remove this message for everyone?'))}">
          <p>${esc(t('Remove this message for everyone?'))}${message.mine ? '' : `<small>${esc(t('It may ask for your Quiz Code first.'))}</small>`}</p>
          <button class="primary" type="button" data-keep="${message.id}">${esc(t('Keep it'))}</button>
          <button class="ghost owner-danger" type="button" data-remove="${message.id}">${esc(t('Remove'))}</button>
        </div>`;
  }

  function messageRow(message, { first, asking }) {
    const face = avatarEmoji(message.author_avatar) || esc(message.author.slice(0, 1).toUpperCase());
    return `
      <li class="ch-m${message.mine ? ' mine' : ''}${first ? ' first' : ''}" data-message="${message.id}">
        ${message.mine || !first ? '' : `<span class="sv-face" aria-hidden="true">${face}</span>`}
        <div class="ch-col">
          ${message.mine ? '' : `<span class="${first ? 'ch-by' : 'sr-only'}"><b>${esc(message.author)}</b>${message.author_is_owner ? ` <small>${esc(t('Owner'))}</small>` : ''}</span>`}
          <div class="ch-row">
            <div class="ch-b">${esc(message.body)} &nbsp;<time datetime="${esc(message.created_at)}">${esc(clock(message.created_at))}</time></div>
            ${message.can_remove ? `<button class="ch-dots" type="button" data-dots="${message.id}" aria-expanded="${asking}" aria-label="${esc(t('Message options'))}">⋯</button>` : ''}
          </div>
          ${asking ? askRow(message) : ''}
        </div>
      </li>`;
  }

  function waitingRow(item) {
    return `
      <li class="ch-m mine first${item.failed ? '' : ' ch-sending'}">
        <div class="ch-col">
          <div class="ch-row"><div class="ch-b">${esc(item.body)}</div></div>
          ${item.failed ? `<button class="ch-fail" type="button" data-retry="${esc(item.key)}">${esc(t('Not sent. Try again'))}</button>` : ''}
        </div>
      </li>`;
  }

  function showChat({ back = null } = {}) {
    stopQuizClock();
    const who = account()?.username ?? null;
    if (draft.who !== who) draft = { who, text: '', waiting: [] };
    const mine = draft;
    const view = labPage(`
      <section class="lab-screen screen-chat">
        ${socialHead('chat', back)}
        <p class="ch-off" id="chat-off" role="status" hidden></p>
        <div class="ch-wrap">
          <ul class="ch-list" id="chat-list" tabindex="0" aria-label="${esc(t('Messages'))}"><li class="ch-empty" role="status">${esc(t('Loading…'))}</li></ul>
          <button class="ch-jump" id="chat-jump" type="button" hidden><span aria-hidden="true">↓</span> ${esc(t('New message'))}</button>
        </div>
        <p class="sr-only" id="chat-heard" role="status"></p>
        <div class="ch-compose">
          <div class="ch-line">
            <label class="sr-only" for="chat-box">${esc(t('Write a message'))}</label>
            <textarea id="chat-box" rows="1" maxlength="${MESSAGE_MAX}" enterkeyhint="send" aria-describedby="chat-rule" placeholder="${esc(t('Write a message'))}">${esc(mine.text)}</textarea>
            <button class="primary" id="chat-send" type="button">${esc(t('Send'))}</button>
          </div>
          <p class="ch-foot"><span id="chat-rule">${esc(t('No customer names, addresses or tracking numbers.'))}</span><output id="chat-left" for="chat-box"></output></p>
        </div>
      </section>
    `, back ? 'profile' : 'social', () => showChat({ back }));
    wireSocialHead(view, back);

    const list = view.querySelector('#chat-list');
    const off = view.querySelector('#chat-off');
    const jump = view.querySelector('#chat-jump');
    const heard = view.querySelector('#chat-heard');
    const box = view.querySelector('#chat-box');
    const sendButton = view.querySelector('#chat-send');
    const left = view.querySelector('#chat-left');

    const room = createRoom();
    let started = false;
    let readAtOpen = 0;
    let marked = 0;
    let asking = null;
    let drawn = '';
    let loadingOlder = false;
    // Goes up with every write. A read that left before one is an old
    // picture of the room, and is thrown away.
    let turn = 0;

    const atEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    // the line takes its height from the room, so whoever was at the end of
    // the room is kept there
    const say = (words) => {
      const end = atEnd();
      off.hidden = !words;
      off.textContent = words;
      if (end) list.scrollTop = list.scrollHeight;
    };

    // -- drawing the room ------------------------------------------------
    function paint({ toEnd = false } = {}) {
      if (!started) return;
      const messages = room.list();
      let html = room.more()
        ? `<li class="ch-older"><button class="ghost" id="chat-older" type="button">${esc(t('Earlier messages'))}</button></li>`
        : `<li class="ch-note">${esc(t('Only supervisors and the app owner are here. Messages are removed after 30 days.'))}</li>`;
      let lastDay = null;
      let lastAuthor = null;
      let marker = readAtOpen === 0;
      for (const message of messages) {
        if (day(message.created_at) !== lastDay) {
          lastDay = day(message.created_at);
          lastAuthor = null;
          html += `<li class="ch-day">${esc(dayLabel(message.created_at))}</li>`;
        }
        if (!marker && message.id > readAtOpen && !message.mine) {
          marker = true;
          lastAuthor = null;
          html += `<li class="ch-new">${esc(t('New'))}</li>`;
        }
        html += messageRow(message, { first: message.author !== lastAuthor, asking: asking === message.id });
        lastAuthor = message.author;
      }
      html += mine.waiting.map(waitingRow).join('');
      if (messages.length === 0 && mine.waiting.length === 0) {
        html += `<li class="ch-empty"><b>${esc(t('No messages yet'))}</b>${esc(t('Say hello to the other supervisors.'))}</li>`;
      }
      if (html !== drawn) {
        const stay = !toEnd && !atEnd();
        const top = list.scrollTop;
        const focused = list.contains(document.activeElement) ? document.activeElement.dataset : null;
        drawn = html;
        list.innerHTML = html;
        list.scrollTop = stay ? top : list.scrollHeight;
        // the list was rebuilt under a keyboard or a screen reader
        const again = Object.entries(focused ?? {})[0];
        if (again) list.querySelector(`[data-${again[0]}="${again[1]}"]`)?.focus({ preventScroll: true });
      } else if (toEnd) list.scrollTop = list.scrollHeight;
      if (atEnd()) jump.hidden = true;
    }

    // -- hearing from the server ---------------------------------------------
    let busy = false;
    async function refresh() {
      if (busy || document.hidden) return;
      busy = true;
      const asked = turn;
      const page = await api(PATH);
      busy = false;
      if (!view.isConnected || asked !== turn) return;
      if (!page) {
        say(t('No connection. New messages will show when it is back.'));
        if (!started) list.innerHTML = '';
        return;
      }
      say('');
      const before = room.list().at(-1)?.id ?? 0;
      const first = !started;
      const end = first || atEnd();
      if (first) { readAtOpen = page.read; marked = page.read; }
      started = true;
      room.newest(page);
      mine.waiting = mine.waiting.filter((item) => !page.messages.some((message) => message.key === item.key));
      const arrived = first ? [] : page.messages.filter((message) => message.id > before && !message.mine);
      paint({ toEnd: end });
      if (arrived.length) {
        const last = arrived.at(-1);
        heard.textContent = `${last.author}: ${last.body}`;
        if (!end) jump.hidden = false;
      }
      const newest = page.messages.at(-1)?.id ?? 0;
      if (newest > marked) {
        const sent = await apiSend('POST', `${PATH}/read`, { up_to: newest });
        if (sent.ok) marked = Math.max(marked, newest);
      }
    }

    async function loadOlder() {
      const oldest = room.list()[0]?.id;
      if (loadingOlder || oldest === undefined) return;
      loadingOlder = true;
      const page = await api(`${PATH}?before=${oldest}`);
      loadingOlder = false;
      if (!view.isConnected) return;
      if (!page) { say(t('Could not load the earlier messages. Try again in a moment.')); return; }
      const height = list.scrollHeight;
      const top = list.scrollTop;
      room.older(page);
      paint();
      // what the reader was looking at stays where it was
      list.scrollTop = top + list.scrollHeight - height;
      list.focus({ preventScroll: true });
    }

    const onWake = () => {
      if (!view.isConnected) { document.removeEventListener('visibilitychange', onWake); return; }
      refresh();
    };
    document.addEventListener('visibilitychange', onWake);
    const timer = setInterval(() => {
      if (view.isConnected) refresh();
      else { clearInterval(timer); document.removeEventListener('visibilitychange', onWake); }
    }, CHAT_POLL_MS);

    // -- writing -----------------------------------------------------------
    function fit() {
      mine.text = box.value;
      box.style.height = 'auto';
      box.style.height = `${box.scrollHeight + 2}px`;
      const room4 = MESSAGE_MAX - box.value.length;
      left.textContent = room4 <= 60 ? language.number(room4) : '';
      left.classList.toggle('low', room4 <= 15);
      sendButton.disabled = !box.value.trim();
    }

    async function deliver(item) {
      item.failed = false;
      paint({ toEnd: true });
      const sent = await apiSend('POST', PATH, { body: item.body, key: item.key });
      turn += 1;
      if (sent.ok) {
        mine.waiting = mine.waiting.filter((other) => other !== item);
        room.add(sent.data);
      } else if (sent.status === 0 || sent.status >= 500) {
        item.failed = true;
      } else {
        // the server said no: the words go back to be changed or sent later
        mine.waiting = mine.waiting.filter((other) => other !== item);
        if (!mine.text.trim()) mine.text = item.body;
        if (view.isConnected) {
          box.value = mine.text;
          fit();
          say(sent.reason || t('That did not work.'));
        }
      }
      if (view.isConnected) paint({ toEnd: sent.ok });
    }

    function send() {
      const body = box.value.trim();
      if (!body) return;
      const item = { key: messageKey(), body, failed: false };
      mine.waiting.push(item);
      box.value = '';
      fit();
      say('');
      box.focus();
      deliver(item);
    }

    box.addEventListener('input', fit);
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      send();
    });
    sendButton.addEventListener('click', send);
    jump.addEventListener('click', () => { list.scrollTop = list.scrollHeight; jump.hidden = true; });
    list.addEventListener('scroll', () => { if (atEnd()) jump.hidden = true; }, { passive: true });

    // -- one listener for every message -----------------------------------------
    list.addEventListener('click', async (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.id === 'chat-older') { loadOlder(); return; }
      const { dots, keep, remove, retry } = button.dataset;
      if (retry) {
        const item = mine.waiting.find((other) => other.key === retry);
        if (item) deliver(item);
      } else if (dots || keep) {
        const id = Number(dots ?? keep);
        asking = dots && asking !== id ? id : null;
        paint();
        const row = list.querySelector(`[data-message="${id}"]`);
        row?.scrollIntoView({ block: 'nearest' });
        row?.querySelector(asking ? '[data-keep]' : '[data-dots]')?.focus({ preventScroll: true });
      } else if (remove) {
        const id = Number(remove);
        button.disabled = true;
        // the owner's power over somebody else's words may ask for the Quiz
        // Code; apiSendOwner answers that and is harmless otherwise
        const gone = await apiSendOwner('DELETE', `${PATH}/${id}`);
        turn += 1;
        if (!view.isConnected) return;
        asking = null;
        if (gone.ok || gone.status === 404) room.drop(id);
        else say(`${gone.reason || t('That did not work.')} ${t('Nothing was changed.')}`);
        paint();
      }
    });

    // The phone's keyboard covers the page instead of shrinking it, so the
    // room is given the height that is left and the dock steps aside.
    const seen = globalThis.visualViewport;
    if (seen) {
      const refit = () => {
        if (!view.isConnected) { seen.removeEventListener('resize', refit); return; }
        const typing = document.activeElement === box && globalThis.innerHeight - seen.height > 120;
        const end = atEnd();
        view.classList.toggle('chat-typing', typing);
        if (typing) view.style.setProperty('--chat-height', `${seen.height}px`);
        else view.style.removeProperty('--chat-height');
        if (typing) globalThis.scrollTo(0, 0);
        if (end) list.scrollTop = list.scrollHeight;
      };
      seen.addEventListener('resize', refit);
    }

    fit();
    refresh();
    return view;
  }

  return { showChat };
}
