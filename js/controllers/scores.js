// =============================================================================
// controllers/scores.js — the Today and Upcoming tabs: which leagues to fetch,
// loading them, the live-only refresh loop, and the Today date bar.
// =============================================================================

import { APP_CONFIG, getLeague } from '../config.js';
import { fetchScoreboard } from '../data/espn.js';
import { enrichMissingLogos } from '../data/logos.js';
import { loadCanadianListings } from '../data/canadian-listings.js';
import { getSettings } from '../store/settings.js';
import { followedLeagueIds, favoriteTeamList, isLeagueFollowed, isTeamFavorite } from '../store/favorites.js';
import { el } from '../util/dom.js';
import {
  yyyymmdd, yyyymmddRange, addDays, isSameLocalDay, relativeDayLabel, formatLocalDay, localDayKey, parseLocalDate,
} from '../util/dates.js';
import { refreshWatch } from '../ui/watch.js';
import { state, render, renderFor } from '../core/state.js';

export const isViewingToday = () => isSameLocalDay(state.viewDate, new Date());

// Followed leagues PLUS the leagues of any favorited teams (so e.g. a favorited
// Croatia shows up even if you don't "follow" the whole competition).
function fetchLeagueSet() {
  const ids = new Set(followedLeagueIds());
  for (const t of favoriteTeamList()) if (t.leagueId) ids.add(t.leagueId);
  // Fall back to the default set if the user somehow follows nothing.
  if (ids.size === 0) APP_CONFIG.defaultFollowedLeagues.forEach((id) => ids.add(id));
  return [...ids].map(getLeague).filter(Boolean);
}

// Followed-league games show in full; an unfollowed league's games show only if
// they involve a favorite team.
function keepGame(g) {
  if (isLeagueFollowed(g.leagueId)) return true;
  return g.home && (isTeamFavorite(g.home.favKey) || isTeamFavorite(g.away.favKey));
}

// `force` skips the response cache (live polling, the ⟳ button).
function fetchTodayLeague(league, { force = false } = {}) {
  // "Today" is really a single-day view driven by state.viewDate, so past days
  // (finished games) and other days can be browsed with the date bar.
  return fetchScoreboard(league, yyyymmdd(state.viewDate), { force });
}

function fetchUpcomingLeague(league, { force = false } = {}) {
  const start = new Date();
  return fetchScoreboard(league, yyyymmddRange(start, addDays(start, APP_CONFIG.upcomingDays)), { force });
}

// Listings only change which games show when that filter is on.
function onListings() {
  const s = getSettings();
  if (s.scoreOptions?.canadaOnly) renderFor(s.view); else refreshWatch();
}

// Load an entire view (parallel across leagues).
export async function loadView(view, { showSkeleton = true, force = false } = {}) {
  const leagues = fetchLeagueSet();
  const map = view === 'today' ? state.today : state.upcoming;

  if (showSkeleton && map.size === 0) {
    state.loadingView = view;
    render();
  }

  const fetcher = view === 'today' ? fetchTodayLeague : fetchUpcomingLeague;
  const results = await Promise.allSettled(leagues.map((lg) => fetcher(lg, { force })));

  // rebuild the map fresh so unfollowed leagues drop out
  const next = new Map();
  results.forEach((res, i) => {
    const league = leagues[i];
    if (res.status === 'fulfilled') {
      next.set(league.id, { games: res.value.games, stale: res.value.stale, error: res.value.error, fetchedAt: res.value.fetchedAt });
    } else {
      // total failure with no cache -> record the error for the banner/empty state
      next.set(league.id, { games: [], stale: true, error: res.reason, fetchedAt: 0 });
    }
  });
  if (view === 'today') state.today = next; else state.upcoming = next;
  state.loadingView = null;
  renderFor(view);

  // Opportunistically fill any missing logos from TheSportsDB, then re-render.
  enrichMissingLogos(flatten(next)).then((changed) => { if (changed) renderFor(view); });
  // Viewing info loads separately, so a slow listing provider never holds up scores.
  loadCanadianListings(flatten(next), onListings, { force });

  scheduleLiveRefresh();
}

// A results map -> one filtered, de-duplicated game list.
export function flatten(map) {
  const out = [];
  const seen = new Set();
  for (const { games } of map.values()) {
    for (const g of games) {
      if (seen.has(g.id) || !keepGame(g)) continue;
      seen.add(g.id);
      out.push(g);
    }
  }
  return out;
}

// For the Upcoming window, keep games from ~now forward (drop already-finished).
export function upcomingWindow(games) {
  const lo = Date.now() - 2 * 3600 * 1000; // keep in-progress
  const hi = Date.now() + (APP_CONFIG.upcomingDays + 1) * 86400 * 1000;
  return games.filter((g) => Number.isFinite(g.startMs) && g.startMs >= lo && g.startMs <= hi);
}

// Summary of a results map for the status bar / error state.
export function aggregate(map) {
  let anyStale = false; let anyData = false; let oldest = Infinity; let errors = 0; let total = 0;
  for (const r of map.values()) {
    total++;
    if (r.games.length) anyData = true;
    if (r.stale) anyStale = true;
    if (r.error) errors++;
    if (r.fetchedAt) oldest = Math.min(oldest, r.fetchedAt);
  }
  return { anyStale, anyData, oldest: oldest === Infinity ? 0 : oldest, allFailed: total > 0 && errors === total && !anyData, errors };
}

// ---- live-only refresh loop -------------------------------------------------
// Refresh every ~10 s ONLY while something is live, and only the leagues that
// actually have a live game. Nothing live -> no timer at all.
function scheduleLiveRefresh() {
  clearTimeout(state.refreshTimer);
  state.refreshTimer = null;
  if (getSettings().view !== 'today') return; // live polling is a Today concern
  if (!isViewingToday()) return;               // not while browsing another day

  const liveLeagueIds = [];
  for (const [lid, r] of state.today) if (r.games.some((g) => g.isLive)) liveLeagueIds.push(lid);
  if (!liveLeagueIds.length) return;

  state.refreshTimer = setTimeout(async () => {
    const leagues = liveLeagueIds.map(getLeague).filter(Boolean);
    const results = await Promise.allSettled(leagues.map((lg) => fetchTodayLeague(lg, { force: true })));
    results.forEach((res, i) => {
      if (res.status !== 'fulfilled') return;
      state.today.set(leagues[i].id, { games: res.value.games, stale: res.value.stale, error: res.value.error, fetchedAt: res.value.fetchedAt });
    });
    renderFor('today');
    loadCanadianListings(flatten(state.today), onListings);
    scheduleLiveRefresh(); // re-arm based on the new live set
  }, APP_CONFIG.liveRefreshMs);
}

// ---- Today date bar: step days, jump to a date, back to today ---------------
export function todayDateBar() {
  const label = relativeDayLabel(state.viewDate); // Today / Yesterday / date
  const full = formatLocalDay(state.viewDate);

  // Jump-to-date: a native date input so any day is one tap away.
  const picker = el('input', {
    type: 'date', class: 'date-input', value: localDayKey(state.viewDate),
    min: localDayKey(addDays(new Date(), -APP_CONFIG.maxPastDays)),
    max: localDayKey(addDays(new Date(), 366)),
    title: 'Jump to a date', aria: { label: 'Jump to a date' },
  });
  picker.addEventListener('change', () => { const d = parseLocalDate(picker.value); if (d) goToDate(d); });

  return el('div', { class: 'date-bar' }, [
    el('button', { class: 'btn ghost icon-btn', title: 'Previous day', aria: { label: 'Previous day' }, onclick: () => stepDay(-1) }, ['‹']),
    el('div', { class: 'date-label' }, [
      el('span', { class: 'date-main' }, [label]),
      label !== full ? el('span', { class: 'date-sub' }, [full]) : null,
    ]),
    el('button', { class: 'btn ghost icon-btn', title: 'Next day', aria: { label: 'Next day' }, onclick: () => stepDay(1) }, ['›']),
    el('label', { class: 'date-jump', title: 'Jump to a date' }, [el('span', { class: 'date-jump-ico', aria: { hidden: 'true' } }, ['📅']), picker]),
    !isViewingToday() ? el('button', { class: 'btn ghost small jump-today', onclick: () => goToDate(new Date()) }, ['Jump to today']) : null,
  ]);
}

function stepDay(n) {
  goToDate(addDays(state.viewDate, n));
}

// Show a given day (clamped to how far back browsing is allowed).
function goToDate(date) {
  if (!date) return;
  const minDate = addDays(new Date(), -APP_CONFIG.maxPastDays);
  if (date < minDate) date = minDate;
  if (isSameLocalDay(date, state.viewDate)) return;
  state.viewDate = date;
  state.today = new Map(); // drop the previous day's data so a skeleton shows
  loadView('today', { showSkeleton: true });
}
