// =============================================================================
// controllers/myteams.js — the My Teams dashboard: one card per favorite team
// (record, standing, form, last result, next game).
// =============================================================================

import { getLeague } from '../config.js';
import { fetchScoreboard } from '../data/espn.js';
import { fetchTeamDetail } from '../data/team.js';
import { loadCanadianListings } from '../data/canadian-listings.js';
import { favoriteTeamList } from '../store/favorites.js';
import { refreshWatch } from '../ui/watch.js';
import { state, renderFor } from '../core/state.js';

// Loads cards for new favorites and drops removed ones. `reload` also refreshes
// the existing cards in place (each keeps showing until its new data arrives);
// `force` makes that refresh skip the cache (the ⟳ button).
export function loadMyTeams({ reload = false, force = false } = {}) {
  const favs = favoriteTeamList();
  const valid = new Set(favs.map((f) => f.favKey));
  for (const k of [...state.myteams.byKey.keys()]) if (!valid.has(k)) state.myteams.byKey.delete(k);
  for (const f of favs) {
    if (!state.myteams.byKey.has(f.favKey)) {
      state.myteams.byKey.set(f.favKey, { loading: true });
      loadOneMyTeam(f);
    } else if (reload) {
      loadOneMyTeam(f, { force });
    }
  }
  renderFor('myteams');
}

async function loadOneMyTeam(fav, { force = false } = {}) {
  const league = getLeague(fav.leagueId);
  if (!league) { state.myteams.byKey.set(fav.favKey, { error: true, loading: false }); return; }
  try {
    let team;
    let schedule;
    if (league.source === 'tsdb') {
      // No ESPN team endpoint — build the card from the league's season schedule.
      const r = await fetchScoreboard(league);
      schedule = r.games.filter((g) => g.home.teamId === fav.teamId || g.away.teamId === fav.teamId);
      team = { id: fav.teamId, name: fav.displayName, abbr: fav.abbr, logo: fav.logo, color: '', leagueId: fav.leagueId, sport: 'soccer', favKey: fav.favKey, record: '', standingSummary: '' };
    } else {
      ({ team, schedule } = await fetchTeamDetail(league, fav.teamId, { force }));
    }
    const now = Date.now();
    const finals = schedule.filter((g) => g.isFinal);
    const lastGame = finals[finals.length - 1] || null;
    const nextGame = schedule.find((g) => g.isLive || (!g.isFinal && Number.isFinite(g.startMs) && g.startMs >= now - 3 * 3600 * 1000)) || null;
    state.myteams.byKey.set(fav.favKey, { result: { team, lastGame, nextGame, recentForm: finals.slice(-5), schedule }, loading: false });
    if (nextGame) loadCanadianListings([nextGame], refreshWatch, { force });
  } catch {
    state.myteams.byKey.set(fav.favKey, { error: true, loading: false });
  }
  renderFor('myteams');
}

// Card data in favorites order (a not-yet-loaded favorite shows as loading).
export function myTeamsCards() {
  return favoriteTeamList().map((f) => ({ fav: f, ...(state.myteams.byKey.get(f.favKey) || { loading: true }) }));
}
