// =============================================================================
// controllers/detail.js — the team / player / game drill-down pages.
//
// state.detail is the page on screen; state.detailStack holds the pages to go
// Back to. A page keeps its loaded `result`, so Back is instant (no refetch).
// =============================================================================

import { APP_CONFIG, LEAGUES, getLeague } from '../config.js';
import { fetchTeamDetail } from '../data/team.js';
import { fetchTeamAdvancedStats } from '../data/teamstats.js';
import { fetchPlayerDetail } from '../data/player.js';
import { fetchGameSummary } from '../data/game.js';
import { loadCanadianListings } from '../data/canadian-listings.js';
import { refreshWatch } from '../ui/watch.js';
import { addMonths } from '../util/dates.js';
import { state, render, blankDetail } from '../core/state.js';

function pushDetail(next) {
  clearTimeout(state.gameTimer); state.gameTimer = null;
  if (state.detail.type) state.detailStack.push(state.detail);
  state.detail = next;
  render();
}

// Is this page still the one on screen? (A slow fetch must not overwrite a page
// the user has already left.)
function isCurrent(type, key, val) { return state.detail.type === type && state.detail[key] === val; }

export function openTeam(leagueId, teamId) {
  const league = getLeague(leagueId);
  if (!league || league.source === 'tsdb') return; // TheSportsDB leagues have no ESPN team page
  pushDetail({ ...blankDetail(), type: 'team', league, teamId, loading: true });
  fetchTeamDetail(league, teamId)
    .then((r) => { if (isCurrent('team', 'teamId', teamId)) { state.detail.result = r; state.detail.loading = false; render(); loadTeamAdvanced(league, teamId); } })
    .catch((e) => { if (isCurrent('team', 'teamId', teamId)) { state.detail.error = e; state.detail.loading = false; render(); } });
}

// Advanced/season stats are a second, lazy fetch that fills in once the team
// page has already painted.
function loadTeamAdvanced(league, teamId) {
  fetchTeamAdvancedStats(league, teamId)
    .then((adv) => { if (isCurrent('team', 'teamId', teamId) && state.detail.result) { state.detail.result.advanced = adv; render(); } })
    .catch(() => { /* panel just stays hidden */ });
}

// Team page: switch its schedule between a list and a month calendar; step months.
export function setTeamSchedView(v) { if (state.detail.type === 'team') { state.detail.schedView = v; render(); } }
export function teamCalStep(n) { if (state.detail.type === 'team') { state.detail.calMonth = addMonths(state.detail.calMonth, n); render(); } }

export function openPlayer(league, athleteId) {
  if (!league) return;
  pushDetail({ ...blankDetail(), type: 'player', league, athleteId, loading: true });
  fetchPlayerDetail(league, athleteId)
    .then((r) => { if (isCurrent('player', 'athleteId', athleteId)) { state.detail.result = r; state.detail.loading = false; render(); } })
    .catch((e) => { if (isCurrent('player', 'athleteId', athleteId)) { state.detail.error = e; state.detail.loading = false; render(); } });
}

// Map a player-search hit to a league object (a configured league when we have
// one, else a synthesized {sport, league} good enough for the player endpoints).
export function openPlayerFromSearch(p) {
  const known = LEAGUES.find((l) => l.sport === p.sport && l.league === p.leagueSlug) || getLeague(p.leagueSlug);
  const league = known || { id: p.leagueSlug || p.sport, sport: p.sport, league: p.leagueSlug, name: (p.leagueSlug || p.sport || '').toUpperCase() };
  openPlayer(league, p.athleteId);
}

export function openGame(game) {
  const league = getLeague(game.leagueId);
  if (!league || league.source === 'tsdb' || game.source === 'tsdb') return; // no ESPN game page
  pushDetail({ ...blankDetail(), type: 'game', league, gameId: game.id, loading: true });
  loadCanadianListings([game], refreshWatch);
  fetchGameSummary(league, game.id)
    .then((r) => { if (isCurrent('game', 'gameId', game.id)) { state.detail.result = r; state.detail.loading = false; render(); loadCanadianListings([r], refreshWatch); scheduleGameRefresh(); } })
    .catch((e) => { if (isCurrent('game', 'gameId', game.id)) { state.detail.error = e; state.detail.loading = false; render(); } });
}

// Refresh an open game page every ~10 s while it's in progress.
function scheduleGameRefresh() {
  clearTimeout(state.gameTimer);
  state.gameTimer = null;
  const d = state.detail;
  if (d.type !== 'game' || !d.result?.isLive) return;
  const gid = d.gameId;
  state.gameTimer = setTimeout(async () => {
    if (!isCurrent('game', 'gameId', gid)) return;
    try {
      const r = await fetchGameSummary(d.league, gid, { force: true });
      if (isCurrent('game', 'gameId', gid)) { state.detail.result = r; render(); }
    } catch { /* keep showing what we have */ }
    scheduleGameRefresh();
  }, APP_CONFIG.liveRefreshMs);
}

export function backFromDetail() {
  clearTimeout(state.gameTimer); state.gameTimer = null;
  state.detail = state.detailStack.pop() || blankDetail();
  render();
  scheduleGameRefresh(); // re-arm if we landed back on a live game
}

// Leaving the drill-down entirely (switching tabs).
export function clearDetail() {
  clearTimeout(state.gameTimer); state.gameTimer = null;
  state.detail = blankDetail();
  state.detailStack = [];
}
