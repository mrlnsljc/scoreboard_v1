// =============================================================================
// core/state.js — the single in-memory app state, plus a "please redraw" hook.
//
// Controllers (controllers/*.js) load data, update `state`, then call render().
// app.js registers the real renderer at boot via setRenderer(). Routing redraws
// through here means no controller ever imports app.js (no circular imports).
// =============================================================================

import { startOfMonth } from '../util/dates.js';

// A blank team/player/game drill-down page.
export const blankDetail = () => ({
  type: null, league: null, teamId: null, athleteId: null, gameId: null,
  result: null, loading: false, error: null,
  schedView: 'table', calMonth: startOfMonth(new Date()), // team page: list | month calendar
});

export const state = {
  // Today / Upcoming: Map<leagueId, { games, stale, error, fetchedAt }>
  today: new Map(),
  upcoming: new Map(),
  loadingView: null,     // which view is mid initial-load
  scoreMenuOpen: false,
  refreshTimer: null,    // live auto-refresh handle
  installPrompt: null,   // captured beforeinstallprompt event
  viewDate: new Date(),  // the day shown on the Today tab (steppable)

  // Standings tab. mode: teams | leaders | bracket | calendar.
  // selectedId 'golf' / 'f1' show their own special views.
  standings: {
    selectedId: null, season: null, mode: 'teams', scope: 'grouped', leadersAllTime: false,
    result: null, leaders: null, loading: false, leadersLoading: false, error: null, sortIndex: null, sortDir: 'desc',
  },
  golfArchive: { years: [], byMajor: {} }, // byMajor[label] = { year, leaderboard, loading, error }
  racing: { result: null, loading: false, error: null },
  bracket: { result: null, loading: false, error: null, leagueId: null, season: null, loadedSeason: null },
  calendar: { monthDate: startOfMonth(new Date()), leagueId: null, games: [], loading: false, error: null },

  myteams: { byKey: new Map() }, // favKey -> { result, loading, error }

  // team / player / game drill-down (overlays the active tab when type !== null)
  detail: blankDetail(),
  detailStack: [],               // pages to go Back to
  gameTimer: null,               // live refresh for an open in-progress game page

  ticker: { picks: [], timer: null }, // header strip of favorite teams' games
  offSeason: new Set(),          // league ids with no games in the next 30 days
  user: null,                    // signed-in Firebase user (null = signed out / not configured)
};

let renderer = () => {};
export function setRenderer(fn) { renderer = fn; }
export function render() { renderer(); }
// New data for a tab arrived in the background: redraw only if that tab is on
// screen, and leave whatever the user is operating (filters, pages) alone.
export function renderFor(view) { renderer(view); }
