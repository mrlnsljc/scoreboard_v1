const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const when = Date.parse('2026-12-07T00:00:00Z');
const game = { leagueId: 'nhl', startMs: when, home: { abbr: 'MTL', displayName: 'Montréal Canadiens' }, away: { abbr: 'OTT', displayName: 'Ottawa Senators' } };
const nhl = () => ({ country: 'CA', updatedAt: new Date(when).toISOString(), teams: [
  { abbrev: 'MTL', name: 'Montreal Canadiens' }, { abbrev: 'OTT', name: 'Ottawa Senators' },
], games: [{ start: new Date(when).toISOString(), home: 'MTL', away: 'OTT', tv: [{ network: 'TSN2', market: 'H' }, { network: 'TSN5', market: 'A' }, { network: 'TVAS', market: 'N' }] }] });
const nflGame = (day = 6) => ({ leagueId: 'nfl', startMs: Date.parse(`2026-12-${String(day).padStart(2, '0')}T18:00:00Z`), home: { displayName: 'Atlanta Falcons' }, away: { displayName: 'Detroit Lions' } });
const tvRow = { league: 'NFL', home_team: 'Atlanta Falcons', away_team: 'Detroit Lions', kickoff_utc: '2026-12-06T18:00:00Z', tv_channels: ['DAZN Canada', 'CBS (Usa)'], market_odds: { home: 1.5 }, score: { final: '12:20' } };
const tv = () => ({ ok: true, meta: { date_et: '2026-12-06', generated_utc: new Date(when).toISOString() }, matches: [tvRow] });

async function harness() {
  let now = when, response = nhl(), fail = false;
  const requests = [], storage = {};
  const localStorage = {
    getItem: (k) => storage[k] ?? null,
    setItem: (k, v) => { storage[k] = v; },
    removeItem: (k) => { delete storage[k]; },
  };
  const context = vm.createContext({ URLSearchParams, Intl, AbortController, console,
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } },
    localStorage: new Proxy(localStorage, { ownKeys: () => Object.keys(storage), getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }) }),
    setTimeout: (fn, ms) => { if (ms === 12000) return 0; now += ms; return setTimeout(fn, 0); }, clearTimeout,
    fetch: async (url) => {
      requests.push({ url, at: now });
      if (fail) throw new Error('offline');
      return { ok: true, json: async () => response };
    },
  });
  const mod = new vm.SourceTextModule(fs.readFileSync(path.join(root, 'js/data/canadian-listings.js'), 'utf8'), { context });
  await mod.link(() => { throw new Error('Unexpected dependency'); });
  await mod.evaluate();
  return { api: mod.namespace, requests, storage, setResponse: (v) => { response = v; }, fail: () => { fail = true; }, advance: (ms) => { now += ms; } };
}
const plain = (x) => JSON.parse(JSON.stringify(x));

test('only explicitly Canadian channels; never confuse TSN Malta or MSG Sportsnet', async () => {
  const { api } = await harness();
  assert.deepEqual(plain(api.canadianChannels(['TSN 3 (Can)', 'TSN+ (Can)', 'TSN 3 (Can)', 'TSN Malta 3 (Mlt)', 'MSG Sportsnet (Usa)', 'DAZN Canada', 'DAZN (Ger)', 'fubo Sports Network 2 DRM (Can)', 'Crave (Canada)', 'Prime Video', 'ESPN+ (Usa)', null])), [
    { name: 'TSN 3', scope: '' }, { name: 'TSN+', scope: '' }, { name: 'DAZN', scope: '' }, { name: 'Crave', scope: '' },
  ]);
});

test('NHL matching uses teams and time, independent from ESPN event IDs', async () => {
  const { api } = await harness();
  assert.ok(api.matchNHLGame(game, nhl()));
  assert.equal(api.matchNHLGame({ ...game, startMs: when + 86400000 }, nhl()), null);
  assert.equal(api.matchNHLGame({ ...game, home: game.away, away: game.home }, nhl()), null);
  const ambiguous = nhl(); ambiguous.games.push(ambiguous.games[0]);
  assert.equal(api.matchNHLGame(game, ambiguous), null);
  assert.equal(api.matchNHLGame(game, { ...nhl(), country: 'US' }), null);
});

test('regional and national coverage is preserved, without inventing a streaming package', async () => {
  const h = await harness();
  await h.api.loadCanadianListings([game]);
  assert.deepEqual(plain(h.api.canadianListing(game).channels), [
    { name: 'TSN 2', scope: 'MTL regional' }, { name: 'TSN 5', scope: 'OTT regional' }, { name: 'TVA Sports', scope: 'National' },
  ]);
  assert.equal(h.api.canadianListing(game).stale, false);
});

test('TV matching rejects wrong competitions, times, opponents, reversed and duplicate fixtures', async () => {
  const { api } = await harness();
  assert.equal(api.matchTVGame(nflGame(), [tvRow]), tvRow);
  for (const change of [{ league: 'NCAA' }, { kickoff_utc: '2026-12-07T18:00:00Z' }, { home_team: 'Chicago Bears', away_team: 'Green Bay Packers' }, { home_team: 'Detroit Lions', away_team: 'Atlanta Falcons' }]) {
    assert.equal(api.matchTVGame(nflGame(), [{ ...tvRow, ...change }]), null);
  }
  assert.equal(api.matchTVGame(nflGame(), [tvRow, tvRow]), null);
  const respelled = { ...tvRow, away_team: 'Detroit' };
  assert.equal(api.matchTVGame(nflGame(), [respelled]), respelled, 'one exact side at the same time is the same game');
});

test('lookup day is Eastern, including UTC midnight and DST', async () => {
  const { api } = await harness();
  assert.equal(api.easternDay(when), '2026-12-06');
  assert.equal(api.easternDay(Date.parse('2026-07-01T03:30:00Z')), '2026-06-30');
});

test('deduplicates simultaneous lookups and caches subsequent score refreshes', async () => {
  const h = await harness();
  await Promise.all([h.api.loadCanadianListings([game, game]), h.api.loadCanadianListings([game])]);
  await h.api.loadCanadianListings([game]);
  assert.equal(h.requests.length, 1);
});

test('failed refresh keeps old timestamps and visibly marks cached listings stale', async () => {
  const h = await harness();
  await h.api.loadCanadianListings([game]);
  const original = h.api.canadianListing(game);
  h.advance(3600000); h.fail();
  await h.api.loadCanadianListings([game]);
  const cached = h.api.canadianListing(game);
  assert.equal(cached.stale, true);
  assert.equal(cached.fetchedAt, original.fetchedAt);
  assert.equal(cached.sourceAt, original.sourceAt);
  assert.equal(cached.channels.length, 3);
  await h.api.loadCanadianListings([game]);
  assert.equal(h.requests.length, 2, 'failure cooldown prevents request loops');
});

test('old upstream snapshot stays stale even after a successful fetch', async () => {
  const h = await harness();
  h.setResponse({ ...nhl(), updatedAt: '2026-12-01T00:00:00Z' });
  await h.api.loadCanadianListings([game]);
  assert.equal(h.api.canadianListing(game).stale, true);
});

test('missing data and failed requests never invent Canadian channels', async () => {
  const h = await harness();
  h.fail(); await h.api.loadCanadianListings([game]);
  assert.equal(h.api.canadianListing(game).status, 'unavailable');
  assert.equal(h.api.canadianListing(game).channels.length, 0);
});

test('TV queries are league scoped, paced and strip odds/scores from storage', async () => {
  const h = await harness(); h.setResponse(tv());
  await h.api.loadCanadianListings([nflGame()]);
  h.setResponse({ ...tv(), meta: { ...tv().meta, date_et: '2026-12-07' } });
  await h.api.loadCanadianListings([nflGame(7)]);
  assert.ok(h.requests[1].at - h.requests[0].at >= 5000);
  const url = new URL(h.requests[0].url);
  assert.equal(url.searchParams.get('league'), 'NFL');
  assert.equal(url.searchParams.get('date'), '2026-12-06');
  assert.deepEqual(plain(h.api.canadianListing(nflGame()).channels), [{ name: 'DAZN', scope: '' }]);
  assert.ok(!Object.values(h.storage).join('').includes('market_odds'));
  assert.ok(!Object.values(h.storage).join('').includes('12:20'));
});

test('provider pacing survives reload timestamps and clearing cached listings', async () => {
  const h = await harness(); h.setResponse(tv());
  h.storage['sb:watch:tv-last-request'] = String(when - 1000);
  await h.api.loadCanadianListings([nflGame()]);
  assert.ok(h.requests[0].at >= when + 4000);
  h.api.clearCanadianListingCache();
  assert.ok(h.storage['sb:watch:tv-last-request']);
  await h.api.loadCanadianListings([nflGame()]);
  assert.ok(h.requests[1].at - h.requests[0].at >= 5000);
});

test('wrong provider date/schema cannot replace a valid cache', async () => {
  const h = await harness(); h.setResponse(tv());
  await h.api.loadCanadianListings([nflGame()]); h.advance(7 * 3600000);
  h.setResponse({ ...tv(), meta: { ...tv().meta, date_et: '2026-12-08' } });
  await h.api.loadCanadianListings([nflGame()]);
  assert.equal(h.api.canadianListing(nflGame()).stale, true);
  assert.equal(h.api.canadianListing(nflGame()).channels[0].name, 'DAZN');
});

test('unsupported and out-of-window games make no requests', async () => {
  const h = await harness();
  const future = { ...nflGame(), startMs: when + 20 * 86400000 };
  await h.api.loadCanadianListings([future, { ...game, leagueId: 'unknown' }, { ...game, startMs: NaN }]);
  assert.equal(h.requests.length, 0);
  assert.equal(h.api.canadianListing(future).status, 'unsupported');
});

test('clearing cached data allows fresh lookups', async () => {
  const h = await harness(); await h.api.loadCanadianListings([game]);
  h.api.clearCanadianListingCache();
  assert.equal(Object.keys(h.storage).length, 0);
  assert.equal(h.api.canadianListing(game).channels.length, 0);
  await h.api.loadCanadianListings([game]);
  assert.equal(h.requests.length, 2);
});

test('all app modules parse and every reachable local module is precached', async () => {
  const seen = new Map();
  const context = vm.createContext({});
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  function moduleFor(file) {
    if (seen.has(file)) return seen.get(file);
    const module = new vm.SourceTextModule(fs.readFileSync(file, 'utf8'), { identifier: file, context });
    seen.set(file, module); return module;
  }
  await moduleFor(path.join(root, 'js/app.js')).link((specifier, parent) => moduleFor(path.resolve(path.dirname(parent.identifier), specifier)));
  for (const file of seen.keys()) assert.ok(sw.includes(`'./${path.relative(root, file)}'`), `Missing precache: ${file}`);
});
