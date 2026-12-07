export const SCORE_DEFAULTS = Object.freeze({ sort: 'default', sport: 'all', league: 'all', status: 'all', canadaOnly: false });
export const SCORE_SORTS = [
  ['default', 'Recommended'], ['time', 'Start time · earliest'], ['latest', 'Start time · latest'],
  ['live', 'Live first'], ['league', 'League · A–Z'], ['favorites', 'Favorites first'],
];

export function scoreOptions(value) {
  const v = value && typeof value === 'object' ? value : {};
  return {
    sort: SCORE_SORTS.some(([key]) => key === v.sort) ? v.sort : 'default',
    sport: ['all', 'hockey', 'basketball', 'football', 'baseball', 'soccer'].includes(v.sport) ? v.sport : 'all',
    league: typeof v.league === 'string' ? v.league : 'all',
    status: ['all', 'live', 'scheduled', 'final'].includes(v.status) ? v.status : 'all',
    canadaOnly: v.canadaOnly === true,
  };
}

export function scoreFilterCount(options, favoritesOnly = false) {
  const o = scoreOptions(options);
  return Number(o.sport !== 'all') + Number(o.league !== 'all') + Number(o.status !== 'all') + Number(o.canadaOnly) + Number(favoritesOnly);
}

export function filterScoreGames(games, options, { favoritesOnly = false, isFavorite = () => false, hasCanadianListing = () => false } = {}) {
  const o = scoreOptions(options);
  return games.filter((g) =>
    (o.sport === 'all' || (g.sport || g.league?.sport) === o.sport) &&
    (o.league === 'all' || g.leagueId === o.league) &&
    (o.status === 'all' || (o.status === 'live' && g.isLive) || (o.status === 'scheduled' && g.isPre) || (o.status === 'final' && g.isFinal)) &&
    (!favoritesOnly || isFavorite(g)) && (!o.canadaOnly || hasCanadianListing(g)));
}

export function compareScoreGames(sort, isFavorite = () => false) {
  const time = (g) => Number.isFinite(g.startMs) ? g.startMs : Infinity;
  const chronological = (a, b) => time(a) === time(b) ? 0 : time(a) < time(b) ? -1 : 1;
  const phase = (g) => g.isLive ? 0 : g.isPre ? 1 : 2;
  return (a, b) => {
    // Unknown times always go last, including descending order.
    const known = Number(!Number.isFinite(a.startMs)) - Number(!Number.isFinite(b.startMs));
    if (sort === 'time' || sort === 'latest') return known || (sort === 'latest' ? -chronological(a, b) : chronological(a, b));
    if (sort === 'league') return (a.league?.name || a.leagueId || '').localeCompare(b.league?.name || b.leagueId || '') || chronological(a, b);
    if (sort === 'favorites') return Number(isFavorite(b)) - Number(isFavorite(a)) || chronological(a, b);
    return phase(a) - phase(b) || chronological(a, b);
  };
}
