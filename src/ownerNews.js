// The red numbers on the owner's tools (backend/auth/owner_news.py): how many
// things wait in each one, on the tool and on the way to it.
//
// A supervisor has one of them, the chat inside Sort Social (#667), and asks
// for that one alone.
//
// The numbers are laid over a screen after it is drawn, so no screen waits
// for them, and a failed read leaves the ones already there.
const REFRESH_MS = 15000;

// The rows of Owner tools, and the tiles of the toolbox on Home.
const TOOL_ROWS = {
  messages: '#owner-messages', ties: '#owner-select', cases: '#owner-cases', accounts: '#owner-accounts',
  photos: '#owner-photos', supervisors: '#owner-supervisors', feedback: '#owner-feedback',
};
const HOME_TILES = { changes: '#sv-go-changes' };
// Sort Social's two tabs. Together they are the number on the way in.
const SOCIAL_TABS = { social: '#social-tab-posts', chat: '#social-tab-chat' };
const CHAT_UNREAD = '/supervisor/social/messages/unread';

export function newsPlaces(counts) {
  const of = (tool) => (Number.isInteger(counts?.[tool]) && counts[tool] > 0 ? counts[tool] : 0);
  const sum = (tools) => Object.keys(tools).reduce((total, tool) => total + of(tool), 0);
  const [tools, home, social] = [sum(TOOL_ROWS), sum(HOME_TILES), sum(SOCIAL_TABS)];
  return [
    ...Object.entries({ ...TOOL_ROWS, ...HOME_TILES, ...SOCIAL_TABS }).map(([tool, place]) => [place, of(tool)]),
    ['#sv-go-social', social],
    ['[data-nav="social"]', social],
    ['[data-nav="home"]', home],
    ['[data-nav="profile"]', tools],
    ['.lab-shell:has(.screen-profile) #top-settings', tools],
    ['#profile-owner', tools],
  ];
}

export function createOwnerNews({ api, apiSend, t, isOwner, isSupervisor = () => false, root, now = () => Date.now() }) {
  // which numbers this account has, or null for a player and a guest
  const source = () => (isOwner() ? '/ranked/owner/news' : isSupervisor() ? CHAT_UNREAD : null);
  let counts = null;
  let countedFor = null;
  let askedAt = -Infinity;
  let turn = 0;

  function paint() {
    if (source() === null || source() !== countedFor) counts = null;
    for (const [place, n] of newsPlaces(counts)) {
      const target = root.querySelector(place);
      if (!target) continue;
      target.querySelector('.news-count')?.remove();
      if (!n) continue;
      const mark = root.ownerDocument.createElement('span');
      mark.className = 'news-count';
      mark.innerHTML = `<span aria-hidden="true">${n > 99 ? '99+' : n}</span><span class="sr-only">, ${n} ${t('new or waiting')}</span>`;
      const arrow = target.querySelector('.lab-arrow');
      if (arrow) arrow.before(mark);
      else target.append(mark);
    }
  }

  async function refresh({ force = false } = {}) {
    const path = source();
    if (path === null) { counts = null; askedAt = -Infinity; return; }
    if (!force && path === countedFor && now() - askedAt < REFRESH_MS) return;
    askedAt = now();
    if (path !== countedFor) counts = null;
    countedFor = path;
    turn += 1;
    const mine = turn;
    const body = await api(path);
    // an answer asked for before something changed is the old number
    if (mine !== turn || !body || source() !== path) return;
    counts = body;
    paint();
  }

  // Every screen passes here once it is drawn.
  function onScreen() {
    paint();
    refresh();
  }

  // The owner opened a list that only brings news.
  async function seen(tool) {
    if (!isOwner()) return;
    turn += 1;
    if (counts) counts = { ...counts, [tool]: 0 };
    paint();
    await apiSend('POST', `/ranked/owner/news/${tool}/seen`);
  }

  return { onScreen, paint, refresh, seen };
}
