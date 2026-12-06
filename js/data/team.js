// =============================================================================
// data/team.js — team detail: header (name/logo/record/standing) + roster +
// schedule. CORS status (verified 2026-12):
//   teams/{id}/schedule -> { team:{ displayName, logo, color, recordSummary, standingSummary },
//                            season:{ year, type }, events:[ <scoreboard-shaped events> ] }  ✓ open
//   teams/{id}/roster   -> { athletes:[{ id, displayName, jersey, position, headshot }] }     ✓ open
//   teams/{id}          -> ✗ no longer sends CORS headers (Dec 2026), so it is NOT used:
//                          the header comes from the schedule's `team` block instead.
//   core …/seasons/{y}/types/{t}/teams/{id}/record -> home/road splits                     ✓ open
// =============================================================================

import { getJSON } from './http.js';
import { getRegion } from '../config.js';
import { getSettings } from '../store/settings.js';
import { teamFavKey } from '../store/favorites.js';
import { normalizeEvent } from './espn.js';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const CORE = 'https://sports.core.api.espn.com/v2/sports';

// Home/road record splits (best effort; soccer has none).
async function fetchRecordSplits(league, teamId, season) {
  if (!season?.year || !season?.type) return {};
  try {
    const url = `${CORE}/${league.sport}/leagues/${league.league}/seasons/${season.year}/types/${season.type}/teams/${teamId}/record?lang=en&region=us`;
    const { data } = await getJSON(url, { cacheKey: `record:${league.id}:${teamId}:${season.year}:${season.type}`, ttlMs: 60 * 60 * 1000 });
    const by = {};
    (data?.items || []).forEach((i) => { by[i.type] = i.summary; });
    return by;
  } catch { return {}; }
}

// `force` refetches the schedule (where live scores come from); the roster and
// record splits change slowly enough to stay cached.
export async function fetchTeamDetail(league, teamId, { force = false } = {}) {
  const { region, lang } = getRegion(getSettings().regionCode);
  const q = `region=${region}&lang=${lang}`;
  const base = `${SITE}/${league.sport}/${league.league}/teams/${teamId}`;
  const [ros, sch] = await Promise.allSettled([
    getJSON(`${base}/roster?${q}`, { cacheKey: `roster:${league.id}:${teamId}`, ttlMs: 24 * 3600 * 1000 }),
    // short TTL: My Teams shows live scores from this feed
    getJSON(`${base}/schedule?${q}`, { cacheKey: `schedule:${league.id}:${teamId}:${region}`, ttlMs: 2 * 60 * 1000, force }),
  ]);
  const schData = sch.status === 'fulfilled' ? sch.value.data : null;

  // ---- header (from the schedule's team block) ----
  const t = schData?.team || {};
  const splits = await fetchRecordSplits(league, String(t.id || teamId), schData?.season);
  const id = String(t.id || teamId);
  const team = {
    id, name: t.displayName || t.name || '', abbr: t.abbreviation || '',
    logo: t.logo || '', color: t.color ? `#${t.color}` : '', leagueId: league.id, sport: league.sport,
    favKey: teamFavKey(league.sport, id),
    record: t.recordSummary || splits.total || '', recordHome: splits.home || '', recordRoad: splits.road || '',
    standingSummary: t.standingSummary || '',
  };

  // ---- roster (flatten position-grouped rosters too) ----
  let roster = [];
  if (ros.status === 'fulfilled') {
    const arr = ros.value.data?.athletes || [];
    const flat = arr.flatMap((a) => (a.items ? a.items : [a]));
    roster = flat.map((p) => ({
      id: String(p.id), name: p.displayName || p.fullName || '', jersey: p.jersey || '',
      pos: (p.position || {}).abbreviation || (p.position || {}).name || '',
      headshot: (p.headshot || {}).href || '', height: p.displayHeight || '', weight: p.displayWeight || '',
      age: p.age || '', injured: !!(p.injuries && p.injuries.length),
    }));
  }

  // ---- schedule (reuse the game normalizer) ----
  let schedule = [];
  if (schData) {
    schedule = (schData.events || [])
      .map((ev) => { try { return normalizeEvent(ev, league); } catch { return null; } })
      .filter(Boolean)
      .sort((a, b) => (a.startMs || 0) - (b.startMs || 0));
  }

  const fetchedAt = (sch.status === 'fulfilled' && sch.value.fetchedAt) || Date.now();
  const stale = [ros, sch].some((r) => r.status === 'fulfilled' && r.value.stale);
  const error = sch.status === 'rejected' ? sch.reason : null;
  return { league, team, roster, schedule, fetchedAt, stale, error };
}
