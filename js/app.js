// =============================================================================
// app.js — the composition root: boot, the header/tabs/status bar, and render()
// (which picks the right view for the current state). Data loading lives in
// controllers/*.js; the shared state lives in core/state.js.
// =============================================================================

import { APP_CONFIG, LEAGUES } from './config.js';
import { buildTeamIndex } from './data/teams.js';
import { fetchOffSeason } from './data/activity.js';
import { store, setAdapter, LocalStorageAdapter } from './store/store.js';
import { initAuth, FirestoreAdapter } from './auth/firebase.js';
import { loadSettings, getSettings, updateSettings } from './store/settings.js';
import {
  loadFavorites, followedLeagueIds, isLeagueFollowed, toggleLeague,
  favoriteTeamList, isTeamFavorite, hasAnyFavorites,
} from './store/favorites.js';
import { el, $, mount } from './util/dom.js';
import { timeAgo, relativeDayLabel } from './util/dates.js';
import { skeletonView } from './ui/skeleton.js';
import { buildTodayView, buildUpcomingView } from './ui/views.js';
import { errorState } from './ui/render.js';
import { buildTeamView } from './ui/team.js';
import { buildPlayerView } from './ui/player.js';
import { buildGameView } from './ui/game.js';
import { buildMyTeamsView } from './ui/myteams.js';
import { openSearch } from './ui/search.js';
import { startClockLoop } from './ui/clock.js';
import { state, setRenderer } from './core/state.js';
import {
  openTeam, setTeamSchedView, teamCalStep, openPlayer, openPlayerFromSearch, openGame,
  backFromDetail, clearDetail,
} from './controllers/detail.js';
import { loadView, flatten, upcomingWindow, aggregate, todayDateBar } from './controllers/scores.js';
import { loadTicker, renderTicker } from './controllers/ticker.js';
import { F1_OPTION, loadStandings, standingsAgg, buildStandingsTab } from './controllers/standings.js';
import { loadMyTeams, myTeamsCards } from './controllers/myteams.js';
import { refreshCurrentView, afterFavoritesChanged, onToggleTeam, toggleDetailTeamFav } from './controllers/actions.js';
import { openSettings } from './controllers/settings.js';

const VIEWS = ['myteams', 'today', 'upcoming', 'standings'];

// ---- render: draw whatever the state says is on screen -----------------------
function render() {
  const s = getSettings();
  renderHeader(s);
  const content = $('#content');
  const view = s.view;
  const d = state.detail;

  // team / player / game drill-down overlays whichever tab is active
  if (d.type === 'team') {
    mount(content, buildTeamView({
      result: d.result, loading: d.loading, error: d.error,
      schedView: d.schedView, calMonth: d.calMonth,
      onSetSchedView: setTeamSchedView, onTeamCalPrev: () => teamCalStep(-1), onTeamCalNext: () => teamCalStep(1),
      onSelectGame: openGame,
      onBack: backFromDetail,
      onSelectPlayer: (athleteId) => openPlayer(d.league, athleteId),
      onToggleFav: toggleDetailTeamFav,
      isFav: d.result ? isTeamFavorite(d.result.team.favKey) : false,
      onRetry: () => { backFromDetail(); openTeam(d.league.id, d.teamId); },
    }));
    return renderStatusBar(s, null);
  }
  if (d.type === 'player') {
    mount(content, buildPlayerView({
      result: d.result, loading: d.loading, error: d.error,
      backLabel: 'Back',
      onBack: backFromDetail,
      onRetry: () => { backFromDetail(); openPlayer(d.league, d.athleteId); },
    }));
    return renderStatusBar(s, null);
  }
  if (d.type === 'game') {
    mount(content, buildGameView({
      result: d.result, loading: d.loading, error: d.error,
      onBack: backFromDetail,
      onSelectPlayer: (athleteId) => openPlayer(d.league, athleteId),
      onRetry: () => { backFromDetail(); openGame({ leagueId: d.league.id, id: d.gameId }); },
    }));
    return renderStatusBar(s, null);
  }

  if (view === 'myteams') {
    mount(content, buildMyTeamsView({
      cards: myTeamsCards(),
      hasFavorites: favoriteTeamList().length > 0,
      onSelectTeam: openTeam,
      onSelectGame: openGame,
      onOpenSearch: () => openSearch(afterFavoritesChanged, openPlayerFromSearch),
    }));
    return renderStatusBar(s, null);
  }

  if (view === 'standings') {
    mount(content, buildStandingsTab());
    return renderStatusBar(s, standingsAgg());
  }

  // Today / Upcoming
  const map = view === 'today' ? state.today : state.upcoming;
  const bar = view === 'today' ? todayDateBar() : null; // date stepper (Today only)

  if (state.loadingView === view && map.size === 0) {
    mount(content, [bar, skeletonView(view === 'today' ? 6 : 8)].filter(Boolean));
    return renderStatusBar(s, null);
  }

  const agg = aggregate(map);
  if (agg.allFailed) {
    const sampleErr = [...map.values()].find((r) => r.error)?.error;
    const err = errorState(
      'ESPN endpoint unreachable',
      sampleErr?.message || 'Could not reach the scores API and no cached data is available.',
      { onRetry: () => loadView(view, { showSkeleton: true, force: true }), showProxyHint: !!sampleErr?.canRetryWithProxy },
    );
    mount(content, [bar, err].filter(Boolean));
    return renderStatusBar(s, agg);
  }

  let games = flatten(map);
  if (view === 'upcoming') games = upcomingWindow(games);
  const opts = {
    onToggleTeam, onOpenGame: openGame,
    favoritesOnly: s.favoritesOnly, hasFavorites: hasAnyFavorites(),
    dateLabel: relativeDayLabel(state.viewDate),
  };
  const node = view === 'today' ? buildTodayView(games, opts) : buildUpcomingView(games, opts);
  mount(content, [bar, node].filter(Boolean));
  renderStatusBar(s, agg);
}

function currentAgg() {
  const v = getSettings().view;
  if (v === 'standings') return standingsAgg();
  if (v === 'myteams') return null;
  return aggregate(v === 'today' ? state.today : state.upcoming);
}

// ---- header -----------------------------------------------------------------
function renderHeader(s) {
  const header = $('#app-header');
  if (!header) return;
  const liveCount = [...state.today.values()].reduce((n, r) => n + r.games.filter((g) => g.isLive).length, 0);

  mount(header, el('div', { class: 'header-inner' }, [
    el('div', { class: 'brand' }, [
      el('img', { class: 'brand-logo', src: 'icons/icon-192.png', alt: '' }),
      el('span', { class: 'brand-name' }, [APP_CONFIG.appName]),
      liveCount ? el('span', { class: 'live-pill' }, [el('span', { class: 'live-dot' }), `${liveCount} live`]) : null,
    ]),
    el('nav', { class: 'tabs' }, [
      tabButton('myteams', 'My Teams', s.view),
      tabButton('today', 'Today', s.view),
      tabButton('upcoming', 'Upcoming', s.view),
      tabButton('standings', 'Standings', s.view),
    ]),
    el('div', { class: 'header-actions' }, [
      state.installPrompt ? el('button', { class: 'btn ghost', title: 'Install app', onclick: doInstall }, ['⤓ Install']) : null,
      el('button', {
        class: 'btn ghost icon-btn', title: 'Search teams, players & leagues', aria: { label: 'Search teams, players and leagues' },
        onclick: () => openSearch(afterFavoritesChanged, openPlayerFromSearch),
      }, ['🔍']),
      el('button', {
        class: 'btn ghost icon-btn', title: 'Refresh now', aria: { label: 'Refresh' },
        onclick: () => { refreshCurrentView({ force: true }); loadTicker({ live: true }); },
      }, ['⟳']),
      el('button', {
        class: 'btn ghost toggle' + (s.favoritesOnly ? ' on' : ''),
        title: 'Show only favorites', aria: { pressed: String(s.favoritesOnly) },
        onclick: async () => { await updateSettings({ favoritesOnly: !s.favoritesOnly }); render(); },
      }, [s.favoritesOnly ? '★ Favorites' : '☆ Favorites']),
      el('button', { class: 'btn ghost icon-btn', title: 'Toggle theme', aria: { label: 'Toggle light/dark' }, onclick: toggleTheme },
        [s.theme === 'dark' ? '☀' : '☾']),
      el('button', { class: 'btn ghost icon-btn', title: 'Settings', aria: { label: 'Settings' }, onclick: openSettings }, ['⚙']),
    ]),
  ]));
}

function tabButton(id, label, active) {
  return el('button', {
    class: 'tab' + (active === id ? ' active' : ''),
    aria: { selected: String(active === id) },
    onclick: async () => {
      clearDetail(); // leaving any team/player/game page
      if (getSettings().view === id) { render(); return; }
      await updateSettings({ view: id });
      render();
      loadTab(id);
    },
  }, [label]);
}

// First load of a tab (cached data shows instantly; a fresh copy follows).
function loadTab(id) {
  if (id === 'myteams') return loadMyTeams();
  if (id === 'standings') return loadStandings();
  const map = id === 'today' ? state.today : state.upcoming;
  return loadView(id, { showSkeleton: map.size === 0 });
}

// ---- status / stale banner --------------------------------------------------
function renderStatusBar(s, agg) {
  const bar = $('#status-bar');
  if (!bar) return;
  const children = [];
  if (!navigator.onLine) children.push(el('span', { class: 'status-chip warn' }, ['● Offline — showing last saved data']));
  else if (agg && agg.anyStale) children.push(el('span', { class: 'status-chip warn' }, ['● Showing cached data (couldn’t reach ESPN)']));
  if (agg && agg.oldest) children.push(el('span', { class: 'status-chip muted' }, [`Updated ${timeAgo(agg.oldest)}`]));
  if (s.useProxy && s.proxyBase) children.push(el('span', { class: 'status-chip muted' }, ['via proxy']));
  mount(bar, children);
  bar.style.display = children.length ? '' : 'none';
}

// ---- theme ------------------------------------------------------------------
async function toggleTheme() {
  const theme = getSettings().theme === 'dark' ? 'light' : 'dark';
  await updateSettings({ theme });
  applyTheme(theme);
  render();
  renderTicker(); // logos + team-color stripes are theme-aware
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0d1117' : '#f5f7fa');
}

// ---- account / cloud sync (Firebase) ---------------------------------------
async function onUserChange(user) {
  const wasSignedIn = !!state.user;
  state.user = user;
  if (user) {
    await syncOnSignIn(user.uid);
  } else if (wasSignedIn) {
    setAdapter(new LocalStorageAdapter()); // signed out -> back to local
    await loadSettings(); await loadFavorites();
    applyTheme(getSettings().theme);
  }
  render();
  refreshCurrentView();
  loadTicker();
}

async function syncOnSignIn(uid) {
  setAdapter(new FirestoreAdapter(uid));
  // fresh cloud account: seed it from whatever is currently local
  const cloud = await store.get('followedLeagues', null);
  if (cloud === null) {
    await store.set('followedLeagues', followedLeagueIds());
    await store.set('favoriteTeams', favoriteTeamList());
    await store.set('settings', getSettings());
  }
  await loadSettings(); await loadFavorites();
  applyTheme(getSettings().theme);
}

// ---- PWA install ------------------------------------------------------------
async function doInstall() {
  const e = state.installPrompt;
  if (!e) return;
  e.prompt();
  await e.userChoice;
  state.installPrompt = null;
  render();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('[sw] registration failed', e));
  });
}

// ---- boot -------------------------------------------------------------------
async function boot() {
  setRenderer(render);
  await loadSettings();
  await loadFavorites();

  // First run: seed default follows so the app isn't empty.
  if (!getSettings().seeded) {
    for (const id of APP_CONFIG.defaultFollowedLeagues) {
      if (!isLeagueFollowed(id)) await toggleLeague(id); // eslint-disable-line no-await-in-loop
    }
    await updateSettings({ seeded: true });
  }
  // heal a stale persisted view (e.g. the old golf tab)
  if (!VIEWS.includes(getSettings().view)) await updateSettings({ view: 'today' });

  applyTheme(getSettings().theme);
  render();
  const bootView = getSettings().view;
  if (bootView === 'today' || bootView === 'upcoming') loadView(bootView, { showSkeleton: true });
  else loadTab(bootView);
  loadTicker(); // favorites ticker loads independently of the active tab

  // At idle: pre-warm the search index (cached a day) and the off-season tags.
  const prewarm = () => {
    buildTeamIndex().catch(() => {});
    fetchOffSeason([...LEAGUES, F1_OPTION])
      .then((ids) => { state.offSeason = ids; if (getSettings().view === 'standings') render(); })
      .catch(() => {});
  };
  if ('requestIdleCallback' in window) requestIdleCallback(prewarm, { timeout: 5000 });
  else setTimeout(prewarm, 3000);

  // refresh on regaining focus / connectivity
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { refreshCurrentView(); loadTicker(); }
  });
  window.addEventListener('online', () => { render(); refreshCurrentView(); loadTicker(); });
  window.addEventListener('offline', () => render());

  // keep "Updated Xs ago" honest
  setInterval(() => { if (document.visibilityState === 'visible') renderStatusBar(getSettings(), currentAgg()); }, 15000);

  startClockLoop(); // ticks live soccer clocks between refreshes

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.installPrompt = e;
    render();
  });

  registerServiceWorker();
  initAuth(onUserChange); // restores a signed-in session if Firebase is configured
}

boot();
