// =============================================================================
// data/season.js — ESPN's own "current season" pointer for each league, so the
// app never guesses seasons from the calendar. (Guessing broke every autumn for
// NBA/NHL, whose seasons are filed under the year they END: in Dec 2026 the
// current NBA season is "2027".) When a league rolls over, ESPN flips this
// pointer and everything that uses it follows automatically.
//
//   GET sports.core.api.espn.com/v2/sports/{sport}/leagues/{league}/season
//     -> { year, startDate, endDate, type:{ type: 1 pre | 2 regular | 3 post | 4 off, name } }
//   Soccer competitions report their own phase id (e.g. 14308) instead of 1–4.
// =============================================================================

import { getJSON } from './http.js';

const CORE = 'https://sports.core.api.espn.com/v2/sports';
const SEASON_TTL = 12 * 3600 * 1000;

export const PHASE = { PRE: 1, REGULAR: 2, POST: 3, OFF: 4 };

// -> { year, phase (1–4 or null for soccer-style ids), phaseName, start, end }
export async function getCurrentSeason(league) {
  const url = `${CORE}/${league.sport}/leagues/${league.league}/season`;
  const res = await getJSON(url, { cacheKey: `season:${league.sport}:${league.league}`, ttlMs: SEASON_TTL });
  const d = res.data || {};
  const t = Number(d.type?.type ?? d.type?.id);
  return {
    year: Number(d.year) || new Date().getFullYear(),
    phase: [1, 2, 3, 4].includes(t) ? t : null,
    phaseName: d.type?.name || '',
    start: d.startDate ? Date.parse(d.startDate) : NaN,
    end: d.endDate ? Date.parse(d.endDate) : NaN,
  };
}

// The season year as fans say it.
//   NBA/NHL are filed under the year they end   → 2027 = "2026-27"
//   club soccer is filed under the year it starts → 2026 = "2026-27"
//   NFL (start year), MLB, F1, golf, international soccer → plain year
export function seasonLabel(league, year) {
  const yy = (n) => String(n).slice(2);
  if (league.sport === 'basketball' || league.sport === 'hockey') return `${year - 1}-${yy(year)}`;
  if (league.sport === 'soccer' && !league.intl) return `${year}-${yy(year + 1)}`;
  return String(year);
}
