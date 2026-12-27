// The red numbers on the owner's tools (backend/auth/owner_news.py): how many
// things wait in each one, on the tool and on the way to it.
//
// The numbers are laid over a screen after it is drawn, so no screen waits
// for them, and a failed read leaves the ones already there.
const REFRESH_MS = 15000;

// The rows of Owner tools, and the tiles of the toolbox on Home.
const TOOL_ROWS = {
  messages: '#owner-messages', ties: '#owner-select', cases: '#owner-cases', accounts: '#owner-accounts',
  photos: '#owner-photos', supervisors: '#owner-supervisors', feedback: '#owner-feedback',
};
const HOME_TILES = { social: '#sv-go-social', changes: '#sv-go-changes' };

export function newsPlaces(counts) {
  const of = (tool) => (Number.isInteger(counts?.[tool]) && counts[tool] > 0 ? counts[tool] : 0);
  const sum = (tools) => Object.keys(tools).reduce((total, tool) => total + of(tool), 0);
  const [tools, home] = [sum(TOOL_ROWS), sum(HOME_TILES)];
  return [
    ...Object.entries({ ...TOOL_ROWS, ...HOME_TILES }).map(([tool, place]) => [place, of(tool)]),
    ['[data-nav="home"]', home],
    ['[data-nav="profile"]', tools],
    ['.lab-shell:has(.screen-profile) #top-settings', tools],
    ['#profile-owner', tools],
  ];
}

export function createOwnerNews({ api, apiSend, t, isOwner, root, now = () => Date.now() }) {
  let counts = null;
  let askedAt = -Infinity;
  let turn = 0;

  function paint() {
    if (!isOwner()) counts = null;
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
    if (!isOwner()) { counts = null; askedAt = -Infinity; return; }
    if (!force && now() - askedAt < REFRESH_MS) return;
    askedAt = now();
    turn += 1;
    const mine = turn;
    const body = await api('/ranked/owner/news');
    // an answer asked for before something changed is the old number
    if (mine !== turn || !body || !isOwner()) return;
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
