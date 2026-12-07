// Canadian viewing information is independent of scores. No API keys or proxy.
// Sources and reuse terms: see README → Canadian viewing listings.
const NHL_URL = 'https://raw.githubusercontent.com/kkuepper/nhl-calendar/main/site/data/schedule.json';
const TV_URL = 'https://tvevents.org/api/v1/matches';
const PREFIX = 'sb:watch:v1:';
const PACE_KEY = 'sb:watch:tv-last-request';
const HOUR = 3600000;
const memory = new Map();
const pending = new Map();
let tvQueue = Promise.resolve();
let lastTVRequest = 0;
let generation = 0;

// Explicit competition aliases, never substring/fuzzy matching across leagues.
const COMPETITIONS = {
  // No NBA: the source has no Canadian channels for it (0 of 41 games, Dec 2026).
  // To retry: nba: ['basketball', ['NBA']]
  nfl: ['7', ['NFL']], mlb: ['baseball', ['MLB']],
  'eng.1': ['soccer', ['English Premier League']],
  'esp.1': ['soccer', ['Spanish LaLiga', 'Spanish La Liga']],
  'ger.1': ['soccer', ['German Bundesliga']],
  'ita.1': ['soccer', ['Italian Serie A']],
  'uefa.champions': ['soccer', ['UEFA Champions League']],
  'uefa.europa': ['soccer', ['UEFA Europa League']],
  'uefa.europa.conf': ['soccer', ['UEFA Conference League', 'UEFA Europa Conference League']],
  'cro.1': ['soccer', ['Croatian HNL', 'Croatian 1 HNL']],
  'uefa.nations': ['soccer', ['UEFA Nations League']],
  'fifa.worldq.uefa': ['soccer', ['FIFA World Cup qualification UEFA']],
  'fifa.friendly': ['soccer', ['International Friendly', 'International Friendly Matches']],
};

const normal = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Only known name equivalents; don't strip arbitrary words or match nicknames.
const TEAM_ALIASES = {
  manchesterunited: 'manunited', manchesterunitedfc: 'manunited',
  manchestercity: 'mancity', manchestercityfc: 'mancity',
  tottenhamhotspur: 'tottenham', wolverhamptonwanderers: 'wolves',
  asroma: 'roma', athleticclub: 'athleticbilbao', sportingcp: 'sportinglisbon', feyenoordrotterdam: 'feyenoord',
  nottinghamforest: 'nottmforest', internazionalemilano: 'intermilan', internazionale: 'intermilan',
};
const teamName = (v) => TEAM_ALIASES[normal(v)] || normal(v);
const namesOf = (side) => [side?.displayName, side?.name].filter(Boolean).map(teamName);
const startOf = (g) => Number.isFinite(g.startMs) ? g.startMs : Date.parse(g.dateUTC || '');
const leagueOf = (g) => g.leagueId || g.league?.id;

// Provider dates are Eastern calendar dates, even on a device elsewhere.
export function easternDay(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

function requestFor(game) {
  const start = startOf(game);
  if (!Number.isFinite(start)) return null;
  if (leagueOf(game) === 'nhl') return { key: 'nhl', source: 'nhl', url: NHL_URL };
  const competition = COMPETITIONS[leagueOf(game)];
  if (!competition) return null;
  const day = easternDay(start);
  const daysAway = (Date.parse(day) - Date.parse(easternDay(Date.now()))) / 86400000;
  if (daysAway < -30 || daysAway > 14) return null;
  const [sport, leagues] = competition;
  const query = new URLSearchParams({ sport, date: day, league: leagues[0], limit: '250' });
  return { key: `${leagueOf(game)}:${day}`, source: 'tv', day, url: `${TV_URL}?${query}` };
}

// Require explicit Canadian tagging. TSN Malta and MSG Sportsnet are NOT Canada.
export function canadianChannels(channels) {
  if (!Array.isArray(channels)) return [];
  return [...new Set(channels.filter((c) => typeof c === 'string' && !/\bDRM\b/.test(c) && // "… 2 DRM" = duplicate technical feeds
    (/\((?:can|ca|canada)\)\s*$/i.test(c) || /\bCanada\s*$/i.test(c)))
    .map((c) => c.replace(/\s*\((?:can|ca|canada)\)\s*$/i, '').replace(/\s+Canada\s*$/i, '').trim())
    .filter(Boolean))].map((name) => ({ name, scope: '' }));
}

export function matchTVGame(game, rows) {
  const competition = COMPETITIONS[leagueOf(game)];
  if (!competition) return null;
  const leagues = competition[1].map(normal);
  const home = namesOf(game.home), away = namesOf(game.away);
  const matches = (Array.isArray(rows) ? rows : []).filter((r) => r && leagues.includes(normal(r.league)) &&
    Math.abs(Date.parse(r.kickoff_utc) - startOf(game)) <= 20 * 60000 &&
    // One exact side is enough: a team can't play two games at the same time,
    // and spellings differ between sources (FC Cologne / Köln).
    (home.includes(teamName(r.home_team)) || away.includes(teamName(r.away_team))));
  // Ambiguity is not evidence; don't choose the first similar fixture.
  return matches.length === 1 ? matches[0] : null;
}

const NHL_CODES = { SJ: 'SJS', LA: 'LAK', NJ: 'NJD', TB: 'TBL', WSH: 'WSH', MON: 'MTL' };
const NHL_NAMES = { SN: 'Sportsnet', SN1: 'Sportsnet One', SN360: 'Sportsnet 360', SNO: 'Sportsnet Ontario', SNE: 'Sportsnet East', SNW: 'Sportsnet West', SNP: 'Sportsnet Pacific', TVAS: 'TVA Sports', TVAS2: 'TVA Sports 2', Prime: 'Prime Video', 'SN+': 'Sportsnet+' };

export function matchNHLGame(game, data) {
  if (data.country !== 'CA' || !Array.isArray(data.games) || !Array.isArray(data.teams)) return null;
  const code = (side) => {
    const abbr = String(side?.abbr || '').toUpperCase();
    const mapped = NHL_CODES[abbr] || abbr;
    const candidates = data.teams.filter((t) => t.abbrev === mapped || namesOf(side).includes(teamName(t.name)) || namesOf(side).includes(teamName(t.nameFr)));
    return candidates.length === 1 ? candidates[0].abbrev : null;
  };
  const home = code(game.home), away = code(game.away);
  if (!home || !away) return null;
  const matches = data.games.filter((r) => r.home === home && r.away === away && Math.abs(Date.parse(r.start) - startOf(game)) <= 20 * 60000);
  return matches.length === 1 ? matches[0] : null;
}

function nhlChannels(row) {
  return (Array.isArray(row.tv) ? row.tv : []).filter((b) => b && typeof b.network === 'string').map((b) => ({
    name: NHL_NAMES[b.network] || b.network.replace(/^TSN([1-5])$/, 'TSN $1'),
    scope: b.market === 'N' ? 'National' : b.market === 'H' ? `${row.home} regional` : b.market === 'A' ? `${row.away} regional` : 'Coverage area unknown',
  })).filter((b, i, all) => all.findIndex((other) => other.name === b.name && other.scope === b.scope) === i);
}

function read(spec) {
  if (memory.has(spec.key)) return memory.get(spec.key);
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + spec.key));
    const valid = spec.source === 'nhl' ? saved?.data?.country === 'CA' && Array.isArray(saved.data.teams) && Array.isArray(saved.data.games) : Array.isArray(saved?.data?.matches);
    if (valid && Number.isFinite(saved.fetchedAt) && Date.now() - saved.fetchedAt < 7 * 24 * HOUR) {
      memory.set(spec.key, saved);
      return saved;
    }
  } catch { /* unavailable storage */ }
  return null;
}

function ttl(game) { return Math.abs(startOf(game) - Date.now()) < 6 * HOUR ? HOUR / 2 : 6 * HOUR; }

// Retain only schedule/broadcast fields; no odds, predictions, or provider scores.
function validate(data, spec) {
  if (spec.source === 'nhl') {
    if (data?.country !== 'CA' || !Array.isArray(data.games) || !Array.isArray(data.teams) || !Number.isFinite(Date.parse(data.updatedAt))) throw new Error('Invalid NHL listings');
    return { country: 'CA', updatedAt: data.updatedAt, teams: data.teams.map(({ abbrev, name, nameFr }) => ({ abbrev, name, nameFr })),
      games: data.games.map(({ home, away, start, tv }) => ({ home, away, start, tv: Array.isArray(tv) ? tv : [] })) };
  }
  if (data?.ok !== true || data.meta?.date_et !== spec.day || !Array.isArray(data.matches) || !Number.isFinite(Date.parse(data.meta.generated_utc))) throw new Error('Invalid TV listings');
  return { updatedAt: data.meta.generated_utc, truncated: data.matches.length >= 250,
    matches: data.matches.map(({ league, home_team, away_team, kickoff_utc, tv_channels }) => ({ league, home_team, away_team, kickoff_utc, tv_channels })) };
}

function save(spec, entry) {
  memory.set(spec.key, entry);
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
    // Bound this cache independently from the scoreboard cache.
    const oldest = keys.sort((a, b) => {
      try { return JSON.parse(localStorage.getItem(a)).fetchedAt - JSON.parse(localStorage.getItem(b)).fetchedAt; } catch { return 0; }
    });
    while (oldest.length >= 48) localStorage.removeItem(oldest.shift());
    localStorage.setItem(PREFIX + spec.key, JSON.stringify({ data: entry.data, fetchedAt: entry.fetchedAt }));
  } catch { /* cache is optional */ }
}

async function fetchSpec(spec, epoch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    // Own timestamped cache: SW must not silently substitute an older response.
    const response = await fetch(spec.url, { signal: controller.signal, cache: 'no-store', credentials: 'omit' });
    if (!response.ok) throw new Error(`Listings unavailable (${response.status})`);
    const data = validate(await response.json(), spec);
    if (epoch === generation) save(spec, { data, fetchedAt: Date.now() });
  } catch {
    if (epoch === generation) memory.set(spec.key, { ...read(spec), failedAt: Date.now() });
  } finally { clearTimeout(timer); }
}

function load(spec, game, force) {
  if (pending.has(spec.key)) return pending.get(spec.key);
  const cached = read(spec);
  // Failure cooldown and minimum refresh interval prevent render/poll storms.
  if (cached?.failedAt && Date.now() - cached.failedAt < 60000) return Promise.resolve();
  if (cached?.data && Date.now() - cached.fetchedAt < (force ? 60000 : ttl(game))) return Promise.resolve();
  const epoch = generation;
  const run = async () => {
    if (epoch !== generation) return;
    const pacedFetch = async () => {
      try {
        const sharedTime = Number(localStorage.getItem(PACE_KEY));
        if (Number.isFinite(sharedTime) && sharedTime <= Date.now()) lastTVRequest = Math.max(lastTVRequest, sharedTime);
      } catch { /* use in-memory pacing if storage is unavailable */ }
      const delay = Math.max(0, 5100 - (Date.now() - lastTVRequest));
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (epoch !== generation) return;
      lastTVRequest = Date.now();
      try { localStorage.setItem(PACE_KEY, String(lastTVRequest)); } catch { /* optional */ }
      await fetchSpec(spec, epoch);
    };
    if (spec.source !== 'tv') return fetchSpec(spec, epoch);
    // Web Locks serialize tabs on the same origin. Keep the timestamp through
    // reloads/cache clears, so each new page doesn't reset the provider's limit.
    if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request('sb-canadian-tv', pacedFetch);
    return pacedFetch();
  };
  const task = (spec.source === 'tv' ? (tvQueue = tvQueue.then(run, run)) : run())
    .finally(() => { if (pending.get(spec.key) === task) pending.delete(spec.key); })
    .then(() => true); // true = something was fetched
  pending.set(spec.key, task);
  return task;
}

export function loadCanadianListings(games, onUpdate = () => {}, { force = false } = {}) {
  const groups = new Map();
  for (const game of games) {
    const spec = requestFor(game);
    if (spec && (!groups.has(spec.key) || ttl(game) < ttl(groups.get(spec.key).game))) groups.set(spec.key, { spec, game });
  }
  return Promise.all([...groups.values()].map(async ({ spec, game }) => {
    if (await load(spec, game, force)) onUpdate();
  }));
}

export function canadianListing(game) {
  const spec = requestFor(game);
  if (!spec) return { status: 'unsupported', channels: [] };
  const entry = read(spec);
  const base = { channels: [], source: spec.source === 'nhl' ? 'NHL on Canadian TV (community)' : 'TVEvents.org',
    sourceUrl: spec.source === 'nhl' ? 'https://kkuepper.github.io/nhl-calendar/' : 'https://tvevents.org/sports-api.php' };
  if (!entry?.data) return { ...base, status: pending.has(spec.key) ? 'loading' : entry?.failedAt ? 'unavailable' : 'unknown' };
  const sourceAt = Date.parse(entry.data.updatedAt);
  const stale = Boolean(entry.failedAt) || Date.now() - entry.fetchedAt > ttl(game) || Date.now() - sourceAt > (spec.source === 'nhl' ? 48 : 6) * HOUR;
  const row = spec.source === 'nhl' ? matchNHLGame(game, entry.data) : matchTVGame(game, entry.data.matches);
  return { ...base, status: 'loaded', channels: row ? (spec.source === 'nhl' ? nhlChannels(row) : canadianChannels(row.tv_channels)) : [],
    stale, fetchedAt: entry.fetchedAt, sourceAt, truncated: entry.data.truncated };
}

export function clearCanadianListingCache() {
  generation++;
  memory.clear();
  pending.clear();
  try { Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k)); } catch { /* unavailable */ }
}
