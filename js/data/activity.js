// =============================================================================
// data/activity.js — which leagues are in their off-season (no games in the
// next 30 days), for the "Off-season" tags in the league picker and Settings.
//
// One tiny request per league: ESPN's core API returns just a COUNT of events in
// a date range (limit=1), and works the same for every sport — F1 included.
//   GET sports.core.api.espn.com/v2/sports/{sport}/leagues/{league}/events
//       ?dates=YYYYMMDD-YYYYMMDD&limit=1   ->  { count }
// TheSportsDB leagues (HNL) ask for their next scheduled match instead.
// Cached 6 h, so this costs nothing on most launches.
// =============================================================================

import { getJSON } from './http.js';
import { fetchTsdbNextEventMs } from './tsdb-league.js';
import { yyyymmddRange, addDays } from '../util/dates.js';

const CORE = 'https://sports.core.api.espn.com/v2/sports';
const WINDOW_DAYS = 30;
const TTL = 6 * 3600 * 1000;

async function isOffSeason(league) {
  if (league.source === 'tsdb') {
    const next = await fetchTsdbNextEventMs(league);
    return next == null || next > Date.now() + WINDOW_DAYS * 86400000;
  }
  const range = yyyymmddRange(new Date(), addDays(new Date(), WINDOW_DAYS));
  const res = await getJSON(`${CORE}/${league.sport}/leagues/${league.league}/events?dates=${range}&limit=1`, {
    cacheKey: `activity:${league.id}`, ttlMs: TTL,
  });
  return Number(res.data?.count) === 0;
}

// -> Set of league ids that are off-season. Leagues that can't be checked (no
// sport/league slug, network error) are simply left untagged.
export async function fetchOffSeason(leagues) {
  const checkable = leagues.filter((l) => l.source === 'tsdb' || (l.sport && l.league));
  const results = await Promise.allSettled(checkable.map(isOffSeason));
  return new Set(checkable.filter((l, i) => results[i].status === 'fulfilled' && results[i].value).map((l) => l.id));
}
