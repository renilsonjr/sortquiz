// The player's own screens: the profile and its history, support and
// tickets, the avatar, signing out other devices, changing the Quiz Code,
// deleting the account, and Settings.
//
// Everything the app already owns arrives through `deps` -- the page shell,
// the translator, the ways to reach the server, the badge pieces Home draws
// too -- the same arrangement src/ownerScreens.js and src/versus/ have. The
// signed-in account stays in app.js: these screens read it with account()
// and, when an account is deleted, drop it with forgetAccount().
import { createEmailNotices } from './emailNotices.js';
import { avatarEmoji } from './avatars.js';
import { headMarkup, lookStyle, parseLook } from './championLook.js';
import { PHOTO_SIDE, PHOTO_TYPES, openCrop } from './profilePhoto.js';
import { PASSWORD_MAX, PASSWORD_MIN, passwordProblem } from './ownerPassword.js';
import { milestones, weekSummary } from './profileWeek.js';
import { SECURITY_REPORT_URL } from './common.js';
import { seasonBubbleMarkup } from './seasonNotice.js';
import { top3HistoryRows, top3LossDay } from './top3.js';
import { practiceCountLabel } from './shiftLog.js';
import * as support from './support.js';
import { BELTS } from './belts.js';
import { COLOR_VISION_MODES, beltCss, beltLook, currentColorVision, setColorVision } from './colorVision.js';

export function createProfileScreens(deps) {
  const {
    labPage, t, esc, ICONS, language, backLink, log,
    api, apiSend, apiSendOwner, paintNews,
    account, forgetAccount, stopQuizClock,
    logout, signOut, showOwnerTools, showChartProgress, showDuelInvites,
    badgeArt, badgeProgress, badgeTrail, balanceLine, fillLaunchCallout,
  } = deps;

  // A Season 1 winner's animated profile. The drawing and the screen that
  // changes it are fetched here, so no other player downloads them.
  let championEditor;
  const loadChampionEditor = () => {
    championEditor ??= import('./championEditor.js').catch((error) => { championEditor = undefined; throw error; });
    return championEditor;
  };
  const championFace = (who) => avatarEmoji(who?.avatar)
    || `<b class="champ-letter">${esc((who?.username ?? '?').slice(0, 1).toUpperCase())}</b>`;
  const showChampionEditor = () => loadChampionEditor().then(({ createChampionEditor }) => createChampionEditor({
    labPage, t, esc, backLink, apiSend, account, face: championFace, back: () => showProfile(),
  })());

  function showProfile(tab = 'overview') {
    stopQuizClock();
    const look = parseLook(account()?.champion) ? account().champion : null;
    const view = labPage(`
      <section class="lab-screen screen-profile">
        <p class="lab-eyebrow">${esc(t('Profile'))}</p>
        ${tab !== 'overview' ? `
        <!-- #389: Settings names itself, like every other screen -- eyebrow
             for the section, title for the screen. It used to borrow the
             overview's header, so its h1 was the player's username and nothing
             on it said "Settings"; its own sub-screens (Sign out my other
             devices, Delete account) already use "Settings" as their eyebrow,
             so this completes that ladder. The identity card belongs to the
             overview, which Back goes to. -->
        ${/* #414: history had the same gap Settings had -- it borrowed the
              overview's header, so its h1 was the player's username and
              nothing said which history it was. "Quiz Cup history", not "Shift
              history": the Shift log is the practice list kept on the phone,
              and these are the Ranked attempts the server settled. */ ''}
        <h1 class="lab-title">${esc(t(tab === 'settings' ? 'Settings' : 'Quiz Cup history'))}</h1>` : `
        ${/* One card says who the player is and where they stand: the name,
              the balance, and the climb to the next badge. The points used to
              be a tile further down and again in the line under the badges,
              and the badge was drawn here and again in the row of five. */ ''}
        ${/* (#634) The card is a work badge: a slot for the lanyard, a band
              with the season's stamp, then the name, the tag, the badge,
              the balance and the climb, in ink on paper. */ ''}
        ${look ? `<div class="home-spot pf-hero champ-card" style="${lookStyle(look)}">
        ${headMarkup(look, { t, esc }, { main: true, name: account().username ?? '\u2026', face: championFace(account()), tag: account().tag ? `${t('Tag')} #${account().tag}` : '' })}
        <button id="champ-change" class="pf-pick" type="button">${esc(t('Change my look'))}</button>
        <div class="home-obj pf-ident-obj champ-badge" id="profile-badge"></div>` : `<div class="home-spot pf-hero sx-badge">
        <div class="sx-badge-band">
          <i class="sx-badge-slot" aria-hidden="true"></i>
          <span class="sx-badge-org"><b>${esc(t('Quiz Cup'))}</b><span data-season-name></span></span>
          <span class="sx-badge-stamp" data-season-stamp></span>
        </div>
        <div class="pf-ident">
          <div class="home-obj pf-ident-obj" id="profile-badge"></div>
          <div class="pf-ident-text">
            <span id="profile-avatar-mark" class="pf-avatar" aria-hidden="true"></span>
            <h1 class="lab-title" id="profile-name">${esc(account()?.username ?? '\u2026')}</h1>
            <p class="lab-intro" id="profile-tag">${account()?.tag ? esc(`${t('Tag')} #${account().tag}`) : ''}</p>
            ${/* The icon picker lived three taps away, in Settings, and a
                  player without an icon had nothing here to say one exists.
                  Shown only until they have chosen. */ ''}
            <button id="pf-pick-avatar" class="pf-pick" type="button" hidden>${esc(t('Choose a profile icon'))}</button>
          </div>
        </div>`}
        <div class="pf-standing" id="profile-standing"></div>
        </div>
        ${/* (#634) the season's notice follows the badge instead of leading the screen */ ''}
        ${seasonBubbleMarkup('launch-callout')}`}
        <div id="profile-panel"><p class="lab-intro">${esc(t('Loading\u2026'))}</p></div>
      </section>
    `, 'profile', () => showProfile(tab));

    // #389: the gear chip in the sub-header is the control that OPENS Settings.
    // On Settings itself it re-renders the screen you are already on, and now
    // that the screen says its own name, the word "Settings" appeared twice
    // 150px apart. The chip stays on the tabs it can still take you somewhere
    // from, and Back returns to the overview, where it is.
    if (tab === 'settings') view.querySelector('#top-settings')?.remove();

    const panel = view.querySelector('#profile-panel');
    fillProfile(view, panel, tab);
    fillLaunchCallout(view);  // #452: only the overview has the bubble
    if (look && tab === 'overview') {
      const change = view.querySelector('#champ-change');
      // Offline the card keeps its colors and its words; only the picture is missing.
      loadChampionEditor().then(({ playScene }) => playScene(view.querySelector('.champ-head'), look)).catch(() => {});
      change.addEventListener('click', () => {
        change.disabled = true;
        showChampionEditor().catch(() => { change.disabled = false; });
      });
    }
    return view;
  }

  // The name and tag come from the session the page already holds, so the
  // panel's own request starts at once instead of waiting behind /auth/me.
  // Only a session without them (which no entry path produces) asks the server.
  async function fillProfile(view, panel, tab) {
    // The player's own icon, beside their name, on every tab. It comes off
    // the session like the name does, so no request is made for it; empty
    // until they choose one, which leaves the header as it was before #272.
    paintProfileAvatar(view, account()?.avatar);
    if (!account()?.username || !account()?.tag) {
      api('/auth/me').then((me) => {
        if (!me) return;
        // Optional since #389: the Settings tab has a title of its own and no
        // identity card, so neither node is on the page there.
        const nameEl = view.querySelector('#profile-name');
        if (nameEl) nameEl.textContent = me.username;
        const tagEl2 = view.querySelector('#profile-tag');
        if (tagEl2) tagEl2.textContent = `${t('Tag')} #${me.tag}`;
        // the icon rides on the session like the name does, so this only
        // runs on the path that was already asking the server anyway (#272)
        if (account()) account().avatar = me.avatar;
        paintProfileAvatar(view, me.avatar);
      });
    }
    if (tab === 'overview') return fillOverview(panel);
    if (tab === 'history') await fillHistory(panel);
    else await fillSettings(panel);
    // History and Settings are sub-screens now (the mock profile has no tabs),
    // so give them a way back to the profile overview.
    // The same compact Back the picker uses (#331). It was a full-width ghost
    // button here too, which reads as a primary action above the content it is
    // supposed to be subordinate to.
    const back = document.createElement('div');
    back.innerHTML = backLink('profile-back');
    back.firstElementChild.addEventListener('click', () => showProfile('overview'));
    panel.prepend(back.firstElementChild);
    return undefined;
  }

  async function fillOverview(panel) {
    const entry = await api('/ranked/entry');
    if (!entry) {
      panel.innerHTML = `<p class="notice">${esc(t('Could not load your balance. Your points are safe.'))}</p>`;
      return;
    }
    // Profile laid out like the mock: badge, a stats grid, the climb, and a way
    // into history. Points come from the ledger; Best Ranked and Place come from
    // the account-private stats endpoint (#218). Practice leaves nothing on the
    // server, so Practices is the count of finished sessions in this device's
    // shift log, and the line under the grid says so (owner decision
    // 2026-11-22). A failed stats read leaves the two it feeds as a dash rather
    // than failing the whole screen.
    const DASH = '\u2014';
    // A player who has never played Ranked saw a dash under Best Ranked and
    // Place, which reads as something broken rather than "not yet". The two
    // cases are different and now look different: a read that FAILED still
    // shows the dash (the number exists, we could not fetch it), while a read
    // that succeeded and has nothing to show says so in words.
    const stats = await api('/ranked/profile/stats');
    const bestRanked = !stats ? DASH
      : stats.best_ranked ? `${stats.best_ranked.correct}/${stats.best_ranked.total}`
        : t('Not yet');
    const place = !stats ? DASH : stats.place != null ? `#${stats.place}` : t('Not yet');
    // "Not yet" / "Todavia no" at the 26px, weight-900 size the numbers use
    // overflows a quarter-width tile, so a worded value gets its own size.
    // The dash is not a word: it keeps the number size, as a placeholder.
    // The label reads first and the figure under it, so three tiles in a row
    // line their figures up even when a Spanish label takes two lines.
    const statCell = (value, label) => `<div class="pf-stat"><small>${esc(label)}</small><b${value === t('Not yet') ? ' class="words"' : ''}>${esc(value)}</b></div>`;
    // The badge sits beside the name in the card above the panel. Its name is
    // not added to the tag line any more: the climb line in the same card
    // already begins with it.
    const badgeSlot = panel.closest('.lab-screen')?.querySelector('#profile-badge');
    if (badgeSlot) {
      badgeSlot.innerHTML = `<span class="home-shine" aria-hidden="true"></span><img class="home-obj-badge" src="${badgeArt(entry.badge)}" alt="${esc(entry.badge)}">`;
    }
    const progress = badgeProgress(entry);
    // The balance, how far the badge has to go, and the five badges, in the
    // card that already carries the name.
    const standing = panel.closest('.lab-screen')?.querySelector('#profile-standing');
    if (standing) {
      standing.innerHTML = `
        <p class="lab-study-meta">${esc(t('Your balance'))}</p>
        <p class="profile-points">${language.number(entry.points)} <i>${esc(t('points'))}</i></p>
        ${progress === null ? '' : `<div class="profile-bar home-meter"><i style="width:${progress}%"></i></div>`}
        <p class="home-climb-note">${esc(balanceLine(entry))}</p>
        <div class="pf-badges">
          ${badgeTrail(entry.badge)}
        </div>`;
    }
    panel.innerHTML = `
      <section class="home-stripe">
      <p class="lab-eyebrow">${esc(t('Your numbers'))}</p>
      <div class="pf-stats">
        ${statCell(bestRanked, t('Best Quiz Cup'))}
        ${statCell(place, t('Place'))}
        ${statCell(log.available ? practiceCountLabel(log.all()) : DASH, t('Practices'))}
      </div>
      </section>
      <div id="pf-week"></div>
      <div id="pf-milestones"></div>
      ${entry.mode === 'promotion' ? `
      <div class="profile-promo">
        <h2>${esc(t('Promotion unlocked'))}</h2>
        <p>${esc(t('A perfect {n} out of {n} quiz moves you up. Start promotion is on the Quiz Cup screen; nothing starts from here.', { n: entry.questions ?? 15 }))}</p>
      </div>` : ''}
      <button id="pf-chart" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.chart}</span>
        <span><strong>${esc(t('Chart progress'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">→</span>
      </button>
      <button id="pf-history" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.history}</span>
        <span><strong>${esc(t('See history'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">→</span>
      </button>
    `;
    panel.querySelector('#pf-chart').addEventListener('click', showChartProgress);
    panel.querySelector('#pf-history').addEventListener('click', () => showProfile('history'));
    fillWeekAndMilestones(panel, entry, stats);
  }

  // The two cards under the numbers. They wait on two more reads (the
  // history and the chart progress), so they are filled after the rest of
  // the profile is on screen instead of holding it back. A read that fails
  // leaves its card out: a week drawn from half the data would be wrong.
  async function fillWeekAndMilestones(panel, entry, stats) {
    const [history, progress] = await Promise.all([api('/ranked/history'), api('/ranked/progress')]);
    if (!panel.isConnected) return;
    const weekBox = panel.querySelector('#pf-week');
    if (weekBox && history !== null) {
      const week = weekSummary(history, log.available ? log.all() : []);
      const letter = (start) => new Date(start).toLocaleDateString(language.locale, { weekday: 'narrow' });
      weekBox.innerHTML = `
        <section class="home-stripe">
          <p class="lab-eyebrow">${esc(t('Last 7 days'))}</p>
          <div class="pf-week">
            <div class="pf-week-nums">
              <div><b>${language.number(week.ranked)}</b><small>${esc(t('Quiz Cup quizzes'))}</small></div>
              <div><b>${language.number(week.practised)}</b><small>${esc(t('Practices'))}</small></div>
              <div><b>${language.number(week.daysPlayed)}</b><small>${esc(t('Days played'))}</small></div>
            </div>
            <ol class="pf-days" aria-label="${esc(t('{n} of the last 7 days', { n: week.daysPlayed }))}">
              ${week.days.map((played, index) => `<li${played ? ' class="on"' : ''}${index === 6 ? ' data-today' : ''} aria-hidden="true"><i></i>${esc(letter(week.starts[index]))}</li>`).join('')}
            </ol>
          </div>
        </section>`;
    }
    const mileBox = panel.querySelector('#pf-milestones');
    if (mileBox) {
      const { list, next, toGo } = milestones({ stats, entry, progress });
      mileBox.innerHTML = `
        <section class="home-stripe">
          <p class="lab-eyebrow">${esc(t('Milestones'))}</p>
          <div class="pf-miles">
            <ul>
              ${list.map((item) => `<li class="${item.earned ? 'on' : 'off'}"><i aria-hidden="true">${item.earned ? ICONS.verdictGood : ''}</i><span>${esc(t(item.label))}<span class="sr-only"> · ${esc(t(item.earned ? 'Reached' : 'Not yet'))}</span></span></li>`).join('')}
            </ul>
            ${next ? `<p class="pf-miles-next">${esc(t('Next:'))} <b>${esc(t(next.label))}</b>${toGo ? ` · ${esc(t(toGo === 1 ? '1 more route to go' : '{n} more routes to go', { n: toGo }))}` : ''}</p>` : ''}
          </div>
        </section>`;
    }
  }

  async function fillHistory(panel) {
    const [quizzes, top3] = await Promise.all([api('/ranked/history?phase=pre_season'), api('/ranked/top3')]);
    // points the top 3 rule took (#640) moved the balance too, so they are
    // listed among the quizzes, by date
    const rows = quizzes === null ? null : [...quizzes, ...top3HistoryRows(top3, 'pre_season')]
      .sort((a, b) => Date.parse(b.settled_at) - Date.parse(a.settled_at));
    if (rows === null) {
      panel.innerHTML = `<p class="notice">${esc(t('Could not load your history. Your attempts are safe.'))}</p>`;
      return;
    }
    if (rows.length === 0) {
      panel.innerHTML = `<p class="lab-intro">${esc(t('Only you can see this. Pre-Season results never count toward the official season.'))}</p>
        <p class="lab-intro">${esc(t('You played no Quiz Cup quizzes during Pre-Season, so there is nothing here.'))}</p>`;
      return;
    }
    panel.innerHTML = `
      <p class="lab-intro">${esc(t('Only you can see this. Pre-Season results never count toward the official season.'))}</p>
      <ul class="profile-history">
        ${rows.map((row) => {
          if (row.top3) {
            return `<li>
            <b>${esc(t('Top 3: 3 days without a quiz'))}</b>
            <span class="score">${row.adjustment}</span>
            <small>${esc(top3LossDay(row.settled_at, language.locale))}</small>
            <span class="status ended">${esc(t('Points lost'))}</span>
          </li>`;
          }
          const ended = row.final_outcome === 'launch_reset';
          return `<li class="${ended ? 'ended' : ''}">
            <b>${esc(t('Quiz Cup quiz'))}</b>
            <span class="score">${ended ? '\u2014' : (row.adjustment > 0 ? '+' : '') + row.adjustment}</span>
            <small>${esc(language.date(row.settled_at))}</small>
            <span class="status ${ended ? 'ended' : ''}">${esc(ended ? t('Ended at launch \u00b7 no score applied') : t('Completed'))}</span>
          </li>`;
        }).join('')}
      </ul>`;
  }

  // Support (#10, slice 5; the screen half of #26). Support holds Tickets and
  // nothing else, and a ticket exists only because the player asked for one.
  function showSupport() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Support'))}</p>
        <h1 class="lab-title">${esc(t('Tickets'))}</h1>
        <div id="support-panel"><p class="lab-intro">${esc(t('Loading\u2026'))}</p></div>
      </section>
    `, 'profile', showSupport);
    fillSupport(view.querySelector('#support-panel'));
    return view;
  }

  async function fillSupport(panel) {
    // #421: a ticket is about a Ranked attempt, so a player with none was sent
    // to a screen that could only say so and offer Cancel. This screen did not
    // know -- only showCreateTicket asked -- so it asks too, alongside the
    // request it already makes, costing no extra wall time.
    const [result, history] = await Promise.all([support.listTickets(), api('/ranked/history')]);
    if (!result || !result.ok) {
      panel.innerHTML = `<p class="notice">${esc(t('Could not load your tickets. Your tickets and your points are safe.'))}</p>`;
      return;
    }
    const tickets = result.data ?? [];
    // Fail open: `api` answers null for a request that did not land, and a
    // support screen must not lock its only action because a second request
    // failed. Locked only when we know there is nothing to write a ticket
    // about -- the same dashed, half-lit row the deck picker already uses.
    const canCreate = history === null || history.length > 0;
    // #420: the screen's job is "see your tickets, or open one", and the
    // retention policy used to outrank both: three paragraphs, 88 words, 284px
    // measured at 375x812 between the title and the only control. The list and
    // the action come first now; the policy keeps every word, below them.
    panel.innerHTML = `
      ${tickets.length === 0 ? `
        <p class="lab-intro">${esc(t('You have no tickets. Support only opens one when you ask for it: nothing here is created automatically, and a connection problem does not open a ticket by itself.'))}</p>
      ` : `<ul class="support-list">
        ${tickets.map((ticket) => `
        <li>
          <span class="support-pill ${ticket.closed_at ? 'closed' : 'open'}">${esc(support.outcomeLabel(ticket))}</span>
          <b>${esc(t('Quiz Cup quiz'))}</b>
          <small>${esc(language.date(ticket.opened_at))}</small>
          <span class="support-keep">${esc(support.retentionLine(ticket, (iso) => language.date(iso)))}</span>
        </li>`).join('')}
      </ul>`}
      ${canCreate ? `
      <button id="support-create" class="lab-choice lab-choice-quiz" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.createTicket}</span>
        <span><strong>${esc(t('Create ticket'))}</strong><small>${esc(t('About one of your own Quiz Cup attempts.'))}</small></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>` : `
      <div class="lab-choice locked">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.createTicket}</span>
        <span><strong>${esc(t('Create ticket'))}</strong><small>${esc(t('A ticket is about a Quiz Cup attempt, and you have none yet.'))}</small></span>
      </div>`}
      <p class="lab-intro">${esc(t('Only you can see your tickets. When a ticket is closed, its description and connection details are deleted 15 days later. Evidence shared with another case that is still open is kept until that case closes.'))}</p>
      <p class="lab-intro">${esc(t('Opening a ticket never changes your points or your access.'))}</p>
    `;
    panel.querySelector('#support-create')?.addEventListener('click', showCreateTicket);
  }

  async function showCreateTicket() {
    const history = await api('/ranked/history');
    const attempts = history ?? [];
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Support'))}</p>
        <h1 class="lab-title">${esc(t('Create ticket'))}</h1>
        ${attempts.length === 0 ? `
          <p class="lab-intro">${esc(t('A ticket is about a Quiz Cup attempt, and you have none yet.'))}</p>
        ` : `
        <label class="field">
          <span>${esc(t('Which attempt'))}</span>
          <select id="ticket-attempt">
            ${attempts.map((a) => `<option value="${a.attempt_id}">${esc(t('Quiz Cup quiz'))} \u00b7 ${esc(language.date(a.settled_at))} \u00b7 ${esc(a.final_outcome)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>${esc(t('What happened'))}</span>
          <textarea id="ticket-note" rows="4" placeholder="${esc(t('Anything that helps. You can leave this empty.'))}"></textarea>
        </label>
        <aside class="lab-disclaimer">
          <strong>${esc(t('Sent with your ticket'))}</strong> ${esc(t('The attempt you picked and the connection events recorded for it. Only you and the people reviewing your ticket can see them. Your tickets never appear on your profile or the leaderboard.'))}
        </aside>
        <p class="notice" id="ticket-error" hidden></p>
        <button id="ticket-send" class="primary" type="button">${esc(t('Send ticket'))}</button>
        `}
        <button id="ticket-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
      </section>
    `, 'profile', showCreateTicket);

    view.querySelector('#ticket-cancel').addEventListener('click', showSupport);
    const send = view.querySelector('#ticket-send');
    if (!send) return view;
    send.addEventListener('click', async () => {
      const error = view.querySelector('#ticket-error');
      error.hidden = true;
      send.disabled = true;
      const result = await support.createTicket(
        view.querySelector('#ticket-attempt').value,
        view.querySelector('#ticket-note').value,
      );
      if (result?.ok) return showTicketSent();
      error.textContent = result?.status === 409
        ? t('A ticket about this attempt is already open.')
        : t('Could not send the ticket. Nothing was sent.');
      error.hidden = false;
      send.disabled = false;
    });
    return view;
  }

  function showTicketSent() {
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Support'))}</p>
        <h1 class="lab-title">${esc(t('Ticket sent'))}</h1>
        <p class="lab-intro">${esc(t('Someone will look at it. You can close the app; nothing is waiting on you.'))}</p>
        <aside class="lab-disclaimer">${esc(t('This does not change your points or your access, whatever the outcome is.'))}</aside>
        <button id="ticket-back" class="ghost" type="button">${esc(t('Back'))}</button>
      </section>
    `, 'profile', showTicketSent);
    view.querySelector('#ticket-back').addEventListener('click', showSupport);
    return view;
  }

  // Account deletion (#10, slice 4). The wording is fixed by Decision 14 and
  // is reproduced exactly.
  const DELETE_QUESTION = 'Are you sure you want to proceed with deleting this account?';
  const DELETE_ACK = 'I agree to delete my account. I understand that deleting it before prizes are finalized removes this account from this season\u2019s competition.';
  const DELETE_CONSEQUENCE = 'After deletion is completed, your profile, email, quiz history and points are removed. A new account starts at 0 points / Iron.';
  const DELETE_DISCLOSURE = 'Your profile, email, quiz history and points are deleted. We keep only a private season-ineligibility record until prizes are finalized.';

  // An account may be signed in on five devices at once, on purpose
  // (auth.sessions.MAX_ACTIVE_SESSIONS). This is the player's own remedy when
  // they think somebody else has their Quiz Code: end the others, keep this
  // one. The server asks for the Quiz Code first, so a stolen session alone
  // cannot sign the real player out (#270).
  // The icon shown on the profile and the leaderboard (#272): a photo the
  // owner approved, or the animal the account kept from Season 1.
  function paintProfileAvatar(root, key) {
    const mark = root?.querySelector('#profile-avatar-mark');
    if (mark) mark.innerHTML = avatarEmoji(key) || (account()?.champion ? championFace(account()) : '');
    const pick = root?.querySelector('#pf-pick-avatar');
    if (pick) {
      pick.hidden = Boolean(avatarEmoji(key));
      pick.onclick = () => showAvatarPicker();
    }
  }

  function showAvatarPicker() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${/* #424: the way out was a full-width ghost, pixel-identical to the
              "No icon" button stacked right under it -- one clears your icon,
              the other leaves, and nothing said which. Same compact Back the
              deck picker and the leaderboard use, in the same place: first. */ ''}
        ${backLink('av-back')}
        <p class="lab-eyebrow">${esc(t('Profile'))}</p>
        <h1 class="lab-title">${esc(t('Profile icon'))}</h1>
        <p class="lab-intro">${esc(t('Shown on your profile and the leaderboard.'))}</p>
        <div id="av-mine"><p class="lab-intro" role="status">${esc(t('Loading\u2026'))}</p></div>
        <div class="av-crop" id="av-crop" hidden>
          <canvas id="av-canvas" width="${PHOTO_SIDE}" height="${PHOTO_SIDE}" tabindex="0" role="img" aria-label="${esc(t('Your photo. Drag it, or use the arrow keys, to move it.'))}"></canvas>
          <p class="auth-note">${esc(t('Drag the photo to move it.'))}</p>
          <label class="field" id="av-zoom-field"><span>${esc(t('Zoom'))}</span>
            <input id="av-zoom" type="range" min="1" max="4" step="0.01" value="1"></label>
          <div class="tc-acts">
            <button id="av-send" class="primary" type="button">${esc(t('Send'))}</button>
            <button id="av-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
          </div>
        </div>
        <p class="notice" id="av-said" role="status" hidden></p>
        <div id="av-pick">
          <input id="av-file" class="sr-only" type="file" accept="${PHOTO_TYPES.join(',')}" tabindex="-1" aria-hidden="true">
          <button id="av-choose" class="primary" type="button">${esc(t('Choose a photo'))}</button>
          <p class="auth-note">${esc(t('JPG, PNG or WebP, up to 10 MB and at least 256 × 256 pixels. You can send 3 photos a day.'))}</p>
          <p class="auth-note">${esc(t('The owner looks at every photo before others see it. Only people signed in see photos.'))}</p>
          <button id="av-none" class="ghost" type="button" hidden>${esc(t('No icon'))}</button>
        </div>
      </section>
    `, 'profile', () => showAvatarPicker());

    const at = (id) => view.querySelector(id);
    view.querySelector('#av-back').addEventListener('click', () => showProfile('settings'));
    const said = at('#av-said');
    const file = at('#av-file');
    const box = at('#av-mine');
    const tell = (text, done = false) => {
      said.hidden = !text;
      said.classList.toggle('done', done);
      said.textContent = text;
    };

    let have = null;
    const tile = (key, words) => `<button type="button" class="avatar-pick" data-avatar="${esc(key)}" aria-pressed="${have.avatar === key}"><span class="av-face" aria-hidden="true">${avatarEmoji(key)}</span><small>${esc(t(words))}</small></button>`;
    const paint = (state) => {
      if (!state) {
        box.innerHTML = `<p class="notice" role="status">${esc(t('Could not load your icon.'))}</p>`;
        return;
      }
      have = state;
      if (account()) account().avatar = have.avatar;
      box.innerHTML = `
        ${have.photo || have.legacy ? `<div class="avatar-grid" role="group" aria-label="${esc(t('Your icons'))}">
          ${have.photo ? tile(have.photo, 'Your photo') : ''}${have.legacy ? tile(have.legacy, 'Season 1 icon') : ''}</div>` : ''}
        ${have.waiting ? `<div class="av-wait"><span class="av-face" aria-hidden="true">${avatarEmoji(have.waiting)}</span>
          <p><b>${esc(t('Waiting for the owner'))}</b><br>${esc(t('Until then, others see the icon you have now.'))}</p>
          <button id="av-withdraw" class="pf-pick" type="button">${esc(t('Take it back'))}</button></div>` : ''}
        ${have.declined ? `<p class="lab-intro">${esc(t('Your last photo was not approved. You can send another one.'))}</p>` : ''}
        ${have.photo ? `<button id="av-delete" class="pf-pick" type="button">${esc(t('Delete my photo'))}</button>` : ''}`;
      at('#av-none').hidden = !have.avatar;
    };
    const failed = (result) => tell(result.reason ? t(result.reason) : t('That did not work.'));

    const save = async (key) => {
      const result = await apiSend('PUT', '/auth/avatar', { avatar: key });
      if (!result.ok) { failed(result); return; }
      paint({ ...have, avatar: key });
      tell(key === null ? t('Icon removed.') : t('Icon saved.'), true);
    };
    const change = async (method, path, done) => {
      const result = await apiSend(method, path);
      if (!result.ok) { failed(result); return; }
      paint(result.data);
      tell(t(done), true);
    };
    box.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.avatar) save(button.dataset.avatar);
      else if (button.id === 'av-withdraw') change('POST', '/profile-photo/withdraw', 'Your photo was taken back.');
      else if (button.id === 'av-delete') change('DELETE', '/profile-photo', 'Your photo was deleted.');
    });

    let crop = null;
    const closeCrop = () => {
      crop?.close();
      crop = null;
      at('#av-crop').hidden = true;
      at('#av-pick').hidden = false;
      file.value = '';
    };
    at('#av-choose').addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const picked = file.files?.[0];
      if (!picked) return;
      tell('');
      try {
        crop = await openCrop(picked, at('#av-canvas'));
      } catch (error) {
        closeCrop();
        tell(t(error.message));
        return;
      }
      const zoom = at('#av-zoom');
      zoom.max = String(crop.most);
      zoom.value = '1';
      at('#av-zoom-field').hidden = crop.most <= 1;
      at('#av-crop').hidden = false;
      at('#av-pick').hidden = true;
      at('#av-canvas').focus({ preventScroll: true });
    });
    at('#av-zoom').addEventListener('input', (event) => crop?.zoom(Number(event.target.value)));
    at('#av-cancel').addEventListener('click', () => { closeCrop(); tell(''); });
    at('#av-send').addEventListener('click', async () => {
      if (!crop) return;
      const send = at('#av-send');
      send.disabled = true;
      let image;
      try {
        image = await crop.encode();
      } catch (error) {
        tell(t(error.message));
        send.disabled = false;
        return;
      }
      const result = await apiSend('POST', '/profile-photo', { image });
      send.disabled = false;
      if (!result.ok) { failed(result); return; }
      closeCrop();
      paint(result.data);
      // the owner's own photo needs no answer
      tell(t(result.data.waiting ? 'Sent. The owner will look at it.' : 'Icon saved.'), true);
    });
    at('#av-none').addEventListener('click', () => save(null));
    api('/profile-photo').then((state) => { if (view.isConnected !== false) paint(state); });
    return view;
  }

  // Color vision (#532): how the player sees color. Kept on the device,
  // like the theme and the language. The eleven belts under the choices are
  // drawn in the setting that is chosen, so the player sees what they pick.
  const COLOR_VISION_TEXT = {
    standard: ['Standard', 'The colors as they have always been'],
    redgreen: ['Red-green', 'Protanopia and deuteranopia'],
    blueyellow: ['Blue-yellow', 'Tritanopia'],
    nocolor: ['No color', 'Shades and patterns only'],
  };
  // `onBack` and `tab` are for a guest, who comes here from Home (there is
  // no Profile to go back to); a signed-in player gets the defaults.
  function showColorVision(onBack = () => showProfile('settings'), tab = 'profile') {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${backLink('cv-back')}
        <p class="lab-eyebrow">${esc(t('Settings'))}</p>
        <h1 class="lab-title">${esc(t('Color vision'))}</h1>
        <p class="lab-intro">${esc(t('Choose how you see color. Belt names never change: only the shade and a pattern are added.'))}</p>
        <div class="cv-modes" role="group" aria-label="${esc(t('Color vision'))}">
          ${COLOR_VISION_MODES.map((mode) => `
            <button type="button" class="cv-mode" data-mode="${mode}" aria-pressed="false">
              <span class="cv-radio" aria-hidden="true"></span>
              <span><strong>${esc(t(COLOR_VISION_TEXT[mode][0]))}</strong><small>${esc(t(COLOR_VISION_TEXT[mode][1]))}</small></span>
            </button>`).join('')}
        </div>
        <p class="lab-eyebrow">${esc(t('The belts in this setting'))}</p>
        <div class="cv-belts" id="cv-belts" aria-hidden="true"></div>
        <p class="notice done" id="cv-said" role="status" hidden></p>
      </section>
    `, tab, () => showColorVision(onBack, tab));

    const paint = (mode) => {
      view.querySelectorAll('.cv-mode').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
      });
      view.querySelector('#cv-belts').innerHTML = BELTS
        // The name sits on a plate of the belt's own shade, so the pattern
        // never runs through the letters.
        .map((belt) => `<span class="cv-belt" style="${esc(beltCss(belt, mode))}"><b style="background-color:${esc(beltLook(belt, mode).bg)}">${esc(belt)}</b></span>`).join('');
    };
    paint(currentColorVision());
    view.querySelectorAll('.cv-mode').forEach((button) => {
      button.addEventListener('click', () => {
        paint(setColorVision(button.dataset.mode));
        const said = view.querySelector('#cv-said');
        said.hidden = false;
        said.textContent = t('Saved on this device.');
      });
    });
    view.querySelector('#cv-back').addEventListener('click', onBack);
    return view;
  }

  // The account's own request to be a supervisor (#564). Three states, read
  // from the server each time: nothing asked, waiting for the owner, or
  // already a supervisor. Asking changes nothing about the account; only the
  // owner's approval does, and only the owner can take that back.
  async function showSupervisorRequest(said = '') {
    stopQuizClock();
    const me = await api('/auth/me');
    const state = !me ? 'unknown' : me.supervisor ? 'approved' : me.supervisor_requested ? 'requested' : 'none';
    const line = {
      unknown: 'Could not reach the server. Nothing has been changed.',
      none: 'Supervisor accounts are approved by the app owner. Until then your account works as a regular player account.',
      requested: 'Your request is waiting for the app owner. Until then your account works as a regular player account.',
      approved: 'This account is a supervisor. To go back to a regular player account, ask the app owner.',
    }[state];
    const view = labPage(`
      <section class="lab-screen">
        ${backLink('sv-back')}
        <p class="lab-eyebrow">${esc(t('Settings'))}</p>
        <h1 class="lab-title">${esc(t('Supervisor account'))}</h1>
        <p class="lab-intro" id="sv-state">${esc(t(line))}</p>
        ${state === 'none' ? `<p class="lab-intro">${esc(t('Your points, badge and history do not change.'))}</p>` : ''}
        <p class="notice${said ? ' done' : ''}" id="sv-said" role="status"${said ? '' : ' hidden'}>${esc(said)}</p>
        ${state === 'none' ? `<button id="sv-ask" class="primary" type="button">${esc(t('Ask to be a supervisor'))}</button>` : ''}
        ${state === 'requested' ? `<button id="sv-withdraw" class="ghost" type="button">${esc(t('Cancel my request'))}</button>` : ''}
      </section>
    `, 'profile', () => showSupervisorRequest());
    view.querySelector('#sv-back').addEventListener('click', () => showProfile('settings'));
    const send = (button, method, done) => button?.addEventListener('click', async () => {
      button.disabled = true;
      const result = await apiSend(method, '/auth/supervisor-request');
      if (result.ok) return showSupervisorRequest(t(done));
      const note = view.querySelector('#sv-said');
      note.hidden = false;
      note.classList.remove('done');
      note.textContent = `${result.reason || t('That did not work.')} ${t('Nothing was changed.')}`;
      button.disabled = false;
      return null;
    });
    send(view.querySelector('#sv-ask'), 'POST', 'Request sent. The app owner will decide.');
    send(view.querySelector('#sv-withdraw'), 'DELETE', 'Request canceled.');
    return view;
  }

  function showSignOutOthers() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Settings'))}</p>
        <h1 class="lab-title">${esc(t('Sign out other devices'))}</h1>
        <p class="lab-intro">${esc(t('Ends every other phone or computer signed in to your account. This one stays.'))}</p>
        <p class="lab-intro">${esc(t('Your Quiz Code keeps working. Anyone using it elsewhere has to enter it again.'))}</p>
        <p class="lab-intro">${esc(t('If someone else knows your Quiz Code, change it in Settings.'))}</p>
        <p class="notice" id="signout-others-said" role="status" hidden></p>
        <button id="signout-others-go" class="primary" type="button">${esc(t('Sign out other devices'))}</button>
        <button id="signout-others-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
      </section>
    `, 'profile', showSignOutOthers);

    const said = view.querySelector('#signout-others-said');
    const go = view.querySelector('#signout-others-go');
    view.querySelector('#signout-others-cancel').addEventListener('click', () => showProfile('settings'));
    go.addEventListener('click', async () => {
      go.disabled = true;
      const result = await apiSendOwner('POST', '/auth/sessions/revoke-others');
      said.hidden = false;
      if (!result.ok) {
        said.classList.remove('done');
        said.textContent = `${result.reason || t('That did not work.')} ${t('Nothing was changed.')}`;
        go.disabled = false;
        return;
      }
      said.classList.add('done');
      const ended = result.data?.ended ?? 0;
      said.textContent = ended === 0
        ? t('No other device was signed in.')
        : t(ended === 1 ? '{count} other device was signed out.' : '{count} other devices were signed out.', { count: ended });
    });
    return view;
  }

  // Change my Quiz Code (owner decision 2026-11-25). Behind the same re-entry
  // gate as signing out other devices: a stolen session alone must not be
  // able to take the account by changing its code. The server ends every
  // other session and keeps this device signed in. The new code is shown
  // here once, next to the username, inside one form, so the browser can
  // offer to update the saved pair.
  function showChangeCode() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Settings'))}</p>
        <h1 class="lab-title">${esc(t('Change Quiz Code'))}</h1>
        <p class="lab-intro">${esc(t('You get a new Quiz Code. The old one stops working at once.'))}</p>
        <p class="lab-intro">${esc(t('Every other phone or computer signed in to your account is signed out. This one stays.'))}</p>
        <p class="notice" id="change-code-said" role="status" hidden></p>
        <button id="change-code-go" class="primary" type="button">${esc(t('Change Quiz Code'))}</button>
        <button id="change-code-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
        <div id="change-code-result"></div>
      </section>
    `, 'profile', showChangeCode);

    const said = view.querySelector('#change-code-said');
    const go = view.querySelector('#change-code-go');
    const cancel = view.querySelector('#change-code-cancel');
    cancel.addEventListener('click', () => showProfile('settings'));
    go.addEventListener('click', async () => {
      go.disabled = true;
      const result = await apiSendOwner('POST', '/auth/login-id/change');
      if (!result.ok || !result.data?.login_id) {
        said.hidden = false;
        said.classList.remove('done');
        said.textContent = `${result.reason || t('That did not work.')} ${t('Nothing was changed.')}`;
        go.disabled = false;
        return;
      }
      go.hidden = true;
      cancel.hidden = true;
      said.hidden = true;
      const box = view.querySelector('#change-code-result');
      box.innerHTML = `
        <form id="change-code-form" autocomplete="on">
          <p class="notice">${esc(t('Save this Quiz Code. It will not be shown again.'))}</p>
          <label class="field"><span>${esc(t('Username'))}</span>
            <input id="change-code-username" type="text" name="username" autocomplete="username" readonly value="${esc(account()?.username ?? '')}"></label>
          <div class="field">
            <span>${esc(t('Your new Quiz Code'))}</span>
            <div class="code-row">
              <input id="change-code-value" type="text" name="quiz-code" autocomplete="new-password" readonly value="${esc(result.data.login_id)}">
              <button id="change-code-copy" class="code-copy" type="button">${esc(t('Copy'))}</button>
            </div>
          </div>
          <p class="auth-note" id="change-code-copied" role="status"></p>
          <label class="check-row" for="change-code-saved">
            <input id="change-code-saved" type="checkbox">
            <span class="check-box" aria-hidden="true"></span>
            <span class="check-label">${esc(t('I saved my Quiz Code'))}</span>
          </label>
          <button id="change-code-done" class="primary" type="submit" disabled>${esc(t('Done'))}</button>
        </form>`;
      const formEl = box.querySelector('#change-code-form');
      const saved = box.querySelector('#change-code-saved');
      const done = box.querySelector('#change-code-done');
      const field = box.querySelector('#change-code-value');
      const copied = box.querySelector('#change-code-copied');
      saved.addEventListener('change', () => { done.disabled = !saved.checked; });
      box.querySelector('#change-code-copy').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(field.value);
          copied.textContent = t('Copied');
        } catch {
          field.select();
          copied.textContent = t('Could not copy. Select the code and copy it by hand.');
        }
      });
      // A password field is what a password manager looks for when the form
      // is submitted. The page does not navigate; it goes back to Settings.
      formEl.addEventListener('submit', (event) => {
        event.preventDefault();
        field.type = 'password';
        setTimeout(() => showProfile('settings'), 0);
      });
    });
    return view;
  }

  // Choose my own password (#612). The owner's alone at first; every
  // account's since 2026-12-25, and nobody has to. Behind the same re-entry gate
  // as changing the code; the server ends every other session and keeps
  // this device signed in. The password is typed here, sent once and shown
  // nowhere. One form with the username in it, so a password manager can
  // offer to save the pair.
  function showChoosePassword() {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Settings'))}</p>
        <h1 class="lab-title">${esc(t('Choose my own password'))}</h1>
        <p class="lab-intro">${esc(t('This is optional. Your password takes the place of your Quiz Code. The old code stops working at once.'))}</p>
        <p class="lab-intro">${esc(t('To go back to a Quiz Code, tap Change Quiz Code in Settings.'))}</p>
        <p class="lab-intro">${esc(t('Every other phone or computer signed in to your account is signed out. This one stays.'))}</p>
        <form id="choose-password-form" autocomplete="on">
          <label class="field"><span>${esc(t('Username'))}</span>
            <input id="choose-password-username" type="text" name="username" autocomplete="username" readonly value="${esc(account()?.username ?? '')}"></label>
          <label class="field"><span>${esc(t('New password'))}</span>
            <input id="choose-password-new" type="password" name="quiz-code" autocomplete="new-password" minlength="${PASSWORD_MIN}" maxlength="${PASSWORD_MAX}" spellcheck="false" autocapitalize="off"></label>
          <label class="field"><span>${esc(t('Type it again'))}</span>
            <input id="choose-password-repeat" type="password" autocomplete="new-password" maxlength="${PASSWORD_MAX}" spellcheck="false" autocapitalize="off"></label>
          <label class="check-row" for="choose-password-show">
            <input id="choose-password-show" type="checkbox">
            <span class="check-box" aria-hidden="true"></span>
            <span class="check-label">${esc(t('Show what I type'))}</span>
          </label>
          <p class="auth-note">${esc(t('12 to 64 characters. Capital letters and spaces count. Leave your username out.'))}</p>
          <p class="notice" id="choose-password-said" role="status" hidden></p>
          <button id="choose-password-go" class="primary" type="submit">${esc(t('Save password'))}</button>
          <button id="choose-password-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
        </form>
      </section>
    `, 'profile', showChoosePassword);

    const formEl = view.querySelector('#choose-password-form');
    const fresh = view.querySelector('#choose-password-new');
    const repeat = view.querySelector('#choose-password-repeat');
    const said = view.querySelector('#choose-password-said');
    const go = view.querySelector('#choose-password-go');
    const cancel = view.querySelector('#choose-password-cancel');
    const say = (text, done = false) => {
      said.hidden = false;
      said.classList.toggle('done', done);
      said.textContent = text;
    };
    view.querySelector('#choose-password-show').addEventListener('change', (event) => {
      const type = event.target.checked ? 'text' : 'password';
      fresh.type = type;
      repeat.type = type;
    });
    cancel.addEventListener('click', () => showProfile('settings'));
    formEl.addEventListener('submit', async (event) => {
      event.preventDefault();
      const problem = passwordProblem(fresh.value, repeat.value, account()?.username);
      if (problem) { say(t(problem)); return; }
      go.disabled = true;
      const result = await apiSendOwner('POST', '/auth/login-id/choose', { password: fresh.value });
      if (!result.ok) {
        say(`${result.reason || t('That did not work.')} ${t('Nothing was changed.')}`);
        go.disabled = false;
        return;
      }
      fresh.type = 'password';
      repeat.value = '';
      fresh.readOnly = true;
      repeat.closest('.field').hidden = true;
      view.querySelector('#choose-password-show').closest('.check-row').hidden = true;
      go.hidden = true;
      cancel.textContent = t('Done');
      cancel.className = 'primary';
      say(t('Your password is saved. From now on, type it where the app asks for your Quiz Code.'), true);
    });
    return view;
  }

  function showDeleteAccount() {
    stopQuizClock();
    // Reopening always starts clean: the box unchecked, the field empty, the
    // final action disabled. Decision 14 requires the reset.
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Settings'))}</p>
        <h1 class="lab-title">${esc(t(DELETE_QUESTION))}</h1>
        <p class="lab-intro">${esc(t(DELETE_CONSEQUENCE))}</p>
        <label class="delete-ack" for="delete-ack">
          <input type="checkbox" id="delete-ack">
          <span class="check-box" aria-hidden="true"></span>
          <span>${esc(t(DELETE_ACK))}</span>
        </label>
        <p class="lab-intro" id="delete-hint">${esc(t('Tick the box above to continue.'))}</p>
        <div id="delete-step2" hidden>
          <div class="delete-warn">
            <h2>${esc(t('This cannot be undone'))}</h2>
            <p>${esc(t('Once this is accepted there is no undo and no restore.'))}</p>
          </div>
          <label class="field">
            <span>${esc(t('Quiz Code'))}</span>
            <input id="delete-login-id" type="text" autocomplete="off" placeholder="ABCD-EFGH-JKLM-NPQR">
          </label>
          <p class="notice" id="delete-error" hidden></p>
        </div>
        <button id="delete-go" class="primary delete-danger" type="button" disabled>${esc(t('Delete account'))}</button>
        <button id="delete-cancel" class="ghost" type="button">${esc(t('Cancel'))}</button>
        <p class="lab-disclaimer">${esc(t(DELETE_DISCLOSURE))}</p>
      </section>
    `, 'profile', showDeleteAccount);

    const ack = view.querySelector('#delete-ack');
    const step2 = view.querySelector('#delete-step2');
    const go = view.querySelector('#delete-go');
    const hint = view.querySelector('#delete-hint');
    const error = view.querySelector('#delete-error');

    ack.addEventListener('change', () => {
      step2.hidden = !ack.checked;
      hint.hidden = ack.checked;
      go.disabled = !ack.checked;
    });
    view.querySelector('#delete-cancel').addEventListener('click', () => showProfile('settings'));
    go.addEventListener('click', async () => {
      error.hidden = true;
      go.disabled = true;
      const result = await deleteAccount(view.querySelector('#delete-login-id').value);
      if (result === 'accepted') return showDeletionAccepted();
      error.textContent = result;
      error.hidden = false;
      go.disabled = false;
    });
    return view;
  }

  async function deleteAccount(loginId) {
    let response;
    try {
      response = await fetch('/api/auth/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ login_id: loginId, acknowledge: true }),
      });
    } catch {
      return t('Could not reach the server. Nothing has been deleted.');
    }
    if (response.status === 202) return 'accepted';
    // One message for every refusal, so nobody learns which part was wrong.
    if (response.status === 409) return t('The owner account cannot be deleted.');
    if (response.status === 429) return t('Too many attempts. Wait a moment and try again.');
    return t('That did not work. Nothing has been deleted.');
  }

  function showDeletionAccepted() {
    forgetAccount();
    labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Account'))}</p>
        <h1 class="lab-title">${esc(t('Deletion accepted'))}</h1>
        <p class="lab-intro">${esc(t('You have been signed out and this account can no longer be used. Removing your data is under way.'))}</p>
        <aside class="lab-disclaimer">${esc(t('There is no undo and nothing to restore. A new account would start at 0 points and Iron, and cannot get this season\u2019s prizes back.'))}</aside>
      </section>
    `, 'home', showDeletionAccepted);
  }

  const emails = createEmailNotices({
    labPage, t, esc, ICONS, api, apiSend, stopQuizClock,
    toSettings: () => showProfile('settings'),
  });

  async function fillSettings(panel) {
    // The order the owner set on 2026-11-25, read top to bottom: the things
    // you change about yourself first, then the ways out, then the one that
    // ends the account. Owner tools sits above all of it, because on the one
    // account that has it, it is what that account is for.
    panel.innerHTML = `
      <button id="profile-owner" class="lab-choice" type="button" hidden>
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.owner}</span>
        <span><strong>${esc(t('Owner tools'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>` + `
      <button id="profile-avatar" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.avatar}</span>
        <span><strong>${esc(t('Profile icon'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-color-vision" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.colorVision}</span>
        <span><strong>${esc(t('Color vision'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-emails" class="lab-choice" type="button" hidden>
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.recoveryMessages}</span>
        <span><strong>${esc(t('Email notices'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-duels" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.duelInvites}</span>
        <span><strong>${esc(t('Duel invitations'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-supervisor" class="lab-choice" type="button" hidden>
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.owner}</span>
        <span><strong>${esc(t('Supervisor account'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-change-code" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.accessRecovery}</span>
        <span><strong>${esc(t('Change Quiz Code'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-choose-password" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.accessRecovery}</span>
        <span><strong>${esc(t('Choose my own password'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-signout-others" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.devices}</span>
        <span><strong>${esc(t('Sign out other devices'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-support" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.support}</span>
        <span><strong>${esc(t('Support'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-logout" class="lab-choice" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.logOut}</span>
        <span><strong>${esc(t('Log out'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <button id="profile-delete" class="lab-choice lab-choice-quiz" type="button">
        <span class="lab-choice-icon" aria-hidden="true">${ICONS.deleteAccount}</span>
        <span><strong>${esc(t('Delete account'))}</strong></span>
        <span class="lab-arrow" aria-hidden="true">\u2192</span>
      </button>
      <p class="profile-version" id="profile-version"></p>
      <p class="profile-security"><a class="security-badge-link" href="${SECURITY_REPORT_URL}" target="_blank" rel="noopener noreferrer"><img class="security-badge" src="assets/immuniweb-badge.png" width="150" height="50" alt="${esc(t('Security tested: grade A by ImmuniWeb'))}"></a></p>
      <p class="auth-footer"><a id="profile-privacy" class="auth-footer-link" href="assets/privacy/privacy-${language.code === 'es' ? 'es' : 'en'}.html" target="_blank" rel="noopener">${esc(t('Privacy'))}</a></p>
    `;
    emails.paintRow(panel.querySelector('#profile-emails'));
    panel.querySelector('#profile-duels').addEventListener('click', () => showDuelInvites());
    panel.querySelector('#profile-support').addEventListener('click', showSupport);
    panel.querySelector('#profile-logout').addEventListener('click', () => signOut());
    panel.querySelector('#profile-avatar').addEventListener('click', () => showAvatarPicker());
    panel.querySelector('#profile-signout-others').addEventListener('click', showSignOutOthers);
    panel.querySelector('#profile-change-code').addEventListener('click', showChangeCode);
    panel.querySelector('#profile-choose-password').addEventListener('click', showChoosePassword);
    panel.querySelector('#profile-color-vision').addEventListener('click', () => showColorVision());
    panel.querySelector('#profile-delete').addEventListener('click', showDeleteAccount);
    // One account in the whole app is the owner's. For everybody else the
    // row stays absent rather than disabled: a locked door still says there
    // is a room. The server refuses the calls regardless of this.
    // The version of the app actually serving this page (#274). Asked for
    // rather than written in, so it cannot drift from what is running; the
    // line stays empty if the server does not answer.
    // Fetched directly: /health sits outside /api, which is the prefix api()
    // adds, so api('/health') would ask for /api/health and get a 404.
    fetch('/health', { credentials: 'same-origin' })
      .then((answer) => (answer.ok ? answer.json() : null))
      .then((health) => {
        const line = panel.querySelector('#profile-version');
        if (line && health?.version) line.textContent = `${t('Version')} ${health.version}`;
      })
      .catch(() => {});
    const owner = panel.querySelector('#profile-owner');
    owner.addEventListener('click', showOwnerTools);
    // Asking for a supervisor account (#564). The owner decides those, so
    // the owner's own account has no row; everybody else can ask here, also
    // an account that did not tick the box when it signed up.
    const supervisor = panel.querySelector('#profile-supervisor');
    supervisor.addEventListener('click', () => showSupervisorRequest());
    const me = await api('/auth/me');
    if (me?.is_owner) owner.hidden = false;
    else if (me) supervisor.hidden = false;
    paintNews();
  }

  return { showProfile, showColorVision };
}
