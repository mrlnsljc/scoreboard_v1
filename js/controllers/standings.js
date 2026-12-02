// =============================================================================
// controllers/standings.js — everything on the Standings tab: the league
// tables, stat leaders, playoff brackets and month calendar for each league,
// plus the special Golf (majors archive) and F1 entries in the league picker.
// =============================================================================

import { LEAGUES, getLeague } from '../config.js';
import { fetchScoreboard } from '../data/espn.js';
import { fetchStandings } from '../data/standings.js';
import { fetchLeaders, expandCategory } from '../data/leaders.js';
import { fetchMajorByYear, MAJOR_LABELS, MAJOR_SHORT } from '../data/golf.js';
import { fetchRacing } from '../data/racing.js';
import { fetchBracket, defaultBracketSeason, resolveBracketSeason, bracketSeasonLabel } from '../data/bracket.js';
import { getSettings } from '../store/settings.js';
import { followedLeagueIds } from '../store/favorites.js';
import { el } from '../util/dom.js';
import { isSameLocalDay, yyyymmddRange, startOfMonth, endOfMonth, addMonths } from '../util/dates.js';
import { buildStandingsView, buildLeadersExpandModal } from '../ui/standings.js';
import { leaguePicker } from '../ui/leaguePicker.js';
import { buildGolfArchive } from '../ui/golf.js';
import { buildRacingView } from '../ui/racing.js';
import { buildBracketView } from '../ui/bracket.js';
import { buildCalendarView } from '../ui/calendar.js';
import { state, render } from '../core/state.js';
import { openTeam, openPlayer, openGame } from './detail.js';

// Golf and F1 aren't team leagues, so they're special picker entries with their
// own views rather than rows in the LEAGUES registry. (F1's sport/league let the
// picker show its logo and the off-season check find it.)
const GOLF_OPTION = { id: 'golf', name: '⛳ Golf — Majors' };
export const F1_OPTION = { id: 'f1', name: 'F1 — Motorsport', sport: 'racing', league: 'f1' };
const standingsLeagues = () => [...LEAGUES, GOLF_OPTION, F1_OPTION];

const onStandingsTab = () => getSettings().view === 'standings';

// First visit: pick a sensible league (first followed one), then load it.
export function loadStandings() {
  const st = state.standings;
  if (!st.selectedId) {
    st.selectedId = followedLeagueIds().find((id) => getLeague(id)) || standingsLeagues()[0]?.id || null;
  }
  return refreshStandings();
}

// Reload what's on screen (⟳, returning to the app) WITHOUT changing the user's
// league or mode.
export function refreshStandings() {
  const st = state.standings;
  if (st.selectedId === 'golf') return loadGolfArchive();
  if (st.selectedId === 'f1') return loadRacing();
  if (st.mode === 'leaders') return loadLeaders();
  if (st.mode === 'bracket') { state.bracket.result = null; return loadBracket(); }
  if (st.mode === 'calendar') return loadCalendarMonth(true);
  return loadStandingsLeague(st.selectedId, { skeleton: true });
}

async function loadStandingsLeague(id, { skeleton = false } = {}) {
  const st = state.standings;
  const league = getLeague(id);
  if (!league) return;
  st.loading = skeleton && (!st.result || st.result.league.id !== id);
  st.error = null;
  if (onStandingsTab()) render();
  try {
    st.result = await fetchStandings(league, st.season);
    st.season = st.result.season; // sync to whatever season actually loaded
  } catch (e) {
    st.error = e; st.result = null;
  }
  st.loading = false;
  if (onStandingsTab()) render();
}

function selectStandingsLeague(id) {
  const st = state.standings;
  st.selectedId = id;
  if (id === 'golf') { loadGolfArchive(); render(); return; }
  if (id === 'f1') { loadRacing(); render(); return; }
  st.season = null;   // back to the current season when switching leagues
  st.result = null;   // drop the previous league's table
  st.leaders = null;  // leaders are per-league
  st.sortIndex = null; st.sortDir = 'desc'; // back to the league's default sort
  if (st.mode === 'leaders') loadLeaders();
  else if (st.mode === 'bracket') { Object.assign(state.bracket, { result: null, leagueId: null, season: null }); loadBracket(); }
  else if (st.mode === 'calendar') { Object.assign(state.calendar, { games: [], leagueId: null }); loadCalendarMonth(true); }
  else loadStandingsLeague(id, { skeleton: true });
}

function selectStandingsSeason(year) {
  const st = state.standings;
  st.season = year;
  if (st.mode === 'leaders') { st.leaders = null; loadLeaders(); }
  else loadStandingsLeague(st.selectedId, { skeleton: true });
}

function setStandingsMode(mode) {
  const st = state.standings;
  if (st.mode === mode) return;
  st.mode = mode;
  render();
  if (mode === 'leaders' && !st.leaders) loadLeaders();
  else if (mode === 'bracket') loadBracket();
  else if (mode === 'calendar') loadCalendarMonth();
  else if (mode === 'teams' && !st.result) loadStandingsLeague(st.selectedId, { skeleton: true });
}

function sortStandings(i) {
  const st = state.standings;
  const effective = st.sortIndex != null ? st.sortIndex : (st.result?.defaultSortIndex ?? 0);
  st.sortDir = (i === effective) ? (st.sortDir === 'asc' ? 'desc' : 'asc') : 'desc';
  st.sortIndex = i;
  render();
}

function setStandingsScope(scope) {
  state.standings.scope = scope;
  render();
}

// ---- golf archive (major -> year) -------------------------------------------
function loadGolfArchive() {
  const ga = state.golfArchive;
  if (!ga.years.length) {
    const cur = new Date().getFullYear();
    ga.years = Array.from({ length: 6 }, (_, i) => cur - i); // this year .. 5 back
  }
  MAJOR_LABELS.forEach((label) => {
    if (!ga.byMajor[label]) ga.byMajor[label] = { year: ga.years[0], leaderboard: null, loading: false, error: null };
    if (!ga.byMajor[label].leaderboard && !ga.byMajor[label].loading) loadMajorYear(label, ga.byMajor[label].year);
  });
}

async function loadMajorYear(label, year) {
  const ga = state.golfArchive;
  ga.byMajor[label] = { year, leaderboard: ga.byMajor[label]?.leaderboard || null, loading: true, error: null };
  const onGolf = () => onStandingsTab() && state.standings.selectedId === 'golf';
  if (onGolf()) render();
  try {
    const r = await fetchMajorByYear(label, year);
    ga.byMajor[label] = { year, leaderboard: r.leaderboard, loading: false, error: null };
  } catch (e) {
    ga.byMajor[label] = { year, leaderboard: null, loading: false, error: e };
  }
  if (onGolf()) render();
}

// ---- F1 ---------------------------------------------------------------------
async function loadRacing() {
  const rc = state.racing;
  rc.loading = !rc.result;
  rc.error = null;
  const onF1 = () => onStandingsTab() && state.standings.selectedId === 'f1';
  if (onF1()) render();
  try { rc.result = await fetchRacing(F1_OPTION); } catch (e) { rc.error = e; rc.result = null; }
  rc.loading = false;
  if (onF1()) render();
}

// ---- month calendar ---------------------------------------------------------
async function loadCalendarMonth(force = false) {
  const league = getLeague(state.standings.selectedId);
  if (!league) return; // golf/f1 have no month grid
  const cal = state.calendar;
  const sameMonth = cal.leagueId === league.id && isSameLocalDay(cal.loadedMonth || new Date(0), cal.monthDate);
  if (cal.games.length && sameMonth && !force && !cal.error) return;
  cal.loading = true; cal.error = null; cal.leagueId = league.id;
  const onCal = () => onStandingsTab() && state.standings.mode === 'calendar';
  if (onCal()) render();
  try {
    const r = await fetchScoreboard(league, yyyymmddRange(startOfMonth(cal.monthDate), endOfMonth(cal.monthDate)));
    cal.games = r.games; cal.loadedMonth = new Date(cal.monthDate);
  } catch (e) { cal.error = e; cal.games = []; }
  cal.loading = false;
  if (onCal()) render();
}

function showMonth(monthDate) {
  state.calendar.monthDate = monthDate;
  state.calendar.games = [];
  loadCalendarMonth(true);
}

// ---- playoff / knockout bracket ---------------------------------------------
async function loadBracket() {
  const league = getLeague(state.standings.selectedId);
  if (!league) return; // golf/f1 have no bracket
  const b = state.bracket;
  if (b.season != null && b.result && b.leagueId === league.id && b.loadedSeason === b.season && !b.error) return; // cached
  b.loading = true; b.error = null; b.leagueId = league.id;
  const onBracket = () => onStandingsTab() && state.standings.mode === 'bracket';
  if (onBracket()) render();
  try {
    if (b.season == null) b.season = await resolveBracketSeason(league); // ESPN-driven default
    b.result = await fetchBracket(league, b.season);
    b.loadedSeason = b.season;
    b.season = b.result.season;
  } catch (e) { b.error = e; b.result = null; }
  b.loading = false;
  if (onBracket()) render();
}

function selectBracketSeason(year) {
  state.bracket.season = year;
  state.bracket.result = null;
  loadBracket();
}

// Recent seasons in the bracket's picker (this year back 8), labelled the way
// fans say them ("2025-26").
function bracketSeasonOptions(league) {
  const y = new Date().getFullYear();
  return Array.from({ length: 9 }, (_, i) => y - i)
    .map((yr) => ({ year: yr, label: league ? bracketSeasonLabel(league, yr) : String(yr) }));
}

// ---- stat leaders -----------------------------------------------------------
async function loadLeaders() {
  const st = state.standings;
  const league = getLeague(st.selectedId);
  if (!league) return;
  // ESPN's no-season ("all-time") leaders form is empty for soccer, so always use
  // a season there. Other sports keep the Season/All-time choice.
  const allTime = league.sport === 'soccer' ? false : st.leadersAllTime;
  // Leaders are season-scoped: discover the current season if we don't have one
  // (soccer too — without a season it would hit the empty all-time form).
  if (!st.season && !allTime) {
    try { const s = await fetchStandings(league); st.season = s.season; if (!st.result) st.result = s; } catch { /* ignore */ }
  }
  st.leadersLoading = !st.leaders;
  if (onStandingsTab()) render();
  try {
    st.leaders = await fetchLeaders(league, st.season, { allTime });
    // The current season can be empty (e.g. soccer's not-yet-played season):
    // walk back a couple of seasons until one actually has published leaders.
    if (!allTime && st.season && st.leaders && !st.leaders.categories.length) {
      for (let back = 1; back <= 2; back++) {
        // eslint-disable-next-line no-await-in-loop
        const alt = await fetchLeaders(league, st.season - back, { allTime: false }).catch(() => null);
        if (alt && alt.categories.length) { st.leaders = alt; st.season -= back; break; }
      }
    }
  } catch (e) { st.leaders = null; st.error = e; }
  st.leadersLoading = false;
  if (onStandingsTab()) render();
}

function setLeadersAllTime(allTime) {
  const st = state.standings;
  if (st.leadersAllTime === allTime) return;
  st.leadersAllTime = allTime;
  st.leaders = null;
  loadLeaders();
}

// Expand a leaders category to its full top 50 in a modal.
async function openLeadersExpand(category) {
  const league = state.standings.leaders?.league;
  if (!league) return;
  const modal = buildLeadersExpandModal({
    title: category.name,
    hsSlug: league.sport === 'soccer' ? 'soccer' : league.league,
    rows: category.rows, // instant top 5 while the rest resolve
    onSelectPlayer: (id) => openPlayer(league, id),
  });
  document.body.appendChild(modal.overlay);
  try { modal.update(await expandCategory(category)); } catch { modal.update(category.rows); }
}

// ---- status bar summary + the tab's view ------------------------------------
export function standingsAgg() {
  const st = state.standings;
  const r = st.result;
  if (st.selectedId === 'golf' || st.selectedId === 'f1' || !r) return null;
  return { anyStale: !!r.stale, anyData: !!r.groups.length, oldest: r.fetchedAt || 0, allFailed: false };
}

function pickerBar(selectedId) {
  return el('div', { class: 'standings-bar' }, [
    el('span', { class: 'small muted' }, ['League']),
    leaguePicker({ leagues: standingsLeagues(), selectedId, onSelect: selectStandingsLeague, offSeason: state.offSeason }),
  ]);
}

// Builds the whole Standings tab for whatever league/mode is selected.
export function buildStandingsTab() {
  const st = state.standings;

  if (st.selectedId === 'golf') {
    const ga = state.golfArchive;
    const majors = MAJOR_LABELS.map((label) => {
      const m = ga.byMajor[label] || {};
      return { label, short: MAJOR_SHORT[label] || label, year: m.year || ga.years[0], leaderboard: m.leaderboard, loading: m.loading, error: m.error };
    });
    return buildGolfArchive({ leagueSelect: pickerBar('golf'), years: ga.years, majors, onSelectYear: loadMajorYear });
  }

  if (st.selectedId === 'f1') {
    const rc = state.racing;
    return buildRacingView({ leagueSelect: pickerBar('f1'), result: rc.result, loading: rc.loading, error: rc.error, onRetry: loadRacing });
  }

  const league = getLeague(st.selectedId);
  return buildStandingsView({
    leagues: standingsLeagues(),
    selectedId: st.selectedId,
    mode: st.mode,
    scope: st.scope,
    result: st.result,
    leaders: st.leaders,
    loading: st.loading,
    leadersLoading: st.leadersLoading,
    error: st.error,
    sortIndex: st.sortIndex,
    sortDir: st.sortDir,
    seasons: st.result?.seasons,
    activeSeason: st.season ?? st.result?.season,
    leadersAllTime: st.leadersAllTime,
    offSeason: state.offSeason,
    bracketNode: st.mode === 'bracket' ? buildBracketView({
      result: state.bracket.result, loading: state.bracket.loading, error: state.bracket.error,
      seasons: bracketSeasonOptions(league),
      season: state.bracket.season ?? defaultBracketSeason(league?.sport || 'basketball'),
      onSelectSeason: selectBracketSeason,
      onSelectGame: openGame,
      onRetry: () => { state.bracket.result = null; loadBracket(); },
    }) : null,
    calendarNode: st.mode === 'calendar' ? buildCalendarView({
      monthDate: state.calendar.monthDate, games: state.calendar.games, loading: state.calendar.loading,
      onPrev: () => showMonth(addMonths(state.calendar.monthDate, -1)),
      onNext: () => showMonth(addMonths(state.calendar.monthDate, 1)),
      onToday: () => showMonth(startOfMonth(new Date())),
      onSelectGame: openGame,
    }) : null,
    onSelectLeague: selectStandingsLeague,
    onSelectSeason: selectStandingsSeason,
    onSelectTeam: (teamId) => openTeam(st.selectedId, teamId),
    onSelectPlayer: (athleteId, lg) => openPlayer(lg || league, athleteId),
    onSetMode: setStandingsMode,
    onSetAllTime: setLeadersAllTime,
    onSetScope: setStandingsScope,
    onExpandCategory: openLeadersExpand,
    onSort: sortStandings,
    onRetry: refreshStandings,
  });
}
