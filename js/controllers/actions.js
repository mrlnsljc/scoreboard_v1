// =============================================================================
// controllers/actions.js — actions used from many places: "refresh whatever is
// on screen" and what happens after a favorite / follow changes.
// =============================================================================

import { getSettings } from '../store/settings.js';
import { toggleTeam } from '../store/favorites.js';
import { state, render } from '../core/state.js';
import { loadView } from './scores.js';
import { loadMyTeams } from './myteams.js';
import { refreshStandings } from './standings.js';
import { loadTicker } from './ticker.js';

// Reload the active tab in place (⟳, returning to the app, settings changes).
// `force` skips the response cache; `showSkeleton` blanks Today/Upcoming first.
export function refreshCurrentView({ showSkeleton = false, force = false } = {}) {
  const v = getSettings().view;
  if (v === 'myteams') return loadMyTeams({ reload: true, force });
  if (v === 'standings') return refreshStandings();
  return loadView(v, { showSkeleton, force });
}

// Favorites/follows decide what gets fetched (e.g. favoriting a team in an
// unfollowed league), so redraw now and reload the view + ticker behind it.
export function afterFavoritesChanged() {
  render();
  refreshCurrentView();
  loadTicker();
}

// The ☆ on a game card.
export async function onToggleTeam(side) {
  await toggleTeam({
    favKey: side.favKey, teamId: side.teamId, sport: side.sport, leagueId: side.leagueId,
    name: side.name, displayName: side.displayName, logo: side.logo, abbr: side.abbr,
  });
  afterFavoritesChanged();
}

// The ☆ on a team page.
export async function toggleDetailTeamFav() {
  const t = state.detail.result?.team;
  if (!t) return;
  await toggleTeam({ favKey: t.favKey, teamId: t.id, sport: t.sport, leagueId: t.leagueId, name: t.name, displayName: t.name, logo: t.logo, abbr: t.abbr });
  render();
  loadTicker();
}
