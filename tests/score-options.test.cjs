const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const modulePath = path.resolve(__dirname, '../js/util/score-options.js');
async function api() {
  const mod = new vm.SourceTextModule(fs.readFileSync(modulePath, 'utf8'));
  await mod.link(() => {}); await mod.evaluate(); return mod.namespace;
}
const games = [
  { id: 'a', sport: 'hockey', leagueId: 'nhl', league: { name: 'NHL' }, startMs: 300, isLive: true, fav: false, canada: true },
  { id: 'b', sport: 'soccer', leagueId: 'eng.1', league: { name: 'Premier League' }, startMs: 100, isFinal: true, fav: true, canada: false },
  { id: 'c', sport: 'basketball', leagueId: 'nba', league: { name: 'NBA' }, startMs: 200, isPre: true, fav: true, canada: true },
  { id: 'd', sport: 'soccer', leagueId: 'eng.1', league: { name: 'Premier League' }, startMs: NaN, isPre: true, fav: false, canada: false },
];
const ids = (rows) => Array.from(rows, (g) => g.id);
const predicates = { isFavorite: (g) => g.fav, hasCanadianListing: (g) => g.canada };

test('filters compose and do not mutate source games', async () => {
  const a = await api();
  assert.deepEqual(ids(a.filterScoreGames(games, { sport: 'soccer' })), ['b', 'd']);
  assert.deepEqual(ids(a.filterScoreGames(games, { league: 'nba', status: 'scheduled', canadaOnly: true }, { ...predicates, favoritesOnly: true })), ['c']);
  assert.deepEqual(ids(a.filterScoreGames(games, { sport: 'soccer', canadaOnly: true }, predicates)), []);
  assert.deepEqual(ids(a.filterScoreGames(games, { status: 'live' })), ['a']);
  assert.deepEqual(ids(a.filterScoreGames(games, { status: 'final' })), ['b']);
  assert.deepEqual(ids(games), ['a', 'b', 'c', 'd']);
});

test('time sorts cross leagues and keep unknown times last in both directions', async () => {
  const a = await api();
  assert.deepEqual(ids(games.slice().sort(a.compareScoreGames('time'))), ['b', 'c', 'a', 'd']);
  assert.deepEqual(ids(games.slice().sort(a.compareScoreGames('latest'))), ['a', 'c', 'b', 'd']);
});

test('live, league and favorite ordering implement their labels', async () => {
  const a = await api();
  assert.deepEqual(ids(games.slice().sort(a.compareScoreGames('live'))), ['a', 'c', 'd', 'b']);
  assert.deepEqual(ids(games.slice().sort(a.compareScoreGames('league'))), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids(games.slice().sort(a.compareScoreGames('favorites', predicates.isFavorite))), ['b', 'c', 'a', 'd']);
});

test('saved malformed options fall back safely; filter count excludes sorting', async () => {
  const a = await api();
  assert.equal(a.scoreOptions(null).sort, 'default');
  assert.equal(a.scoreOptions({ sort: 'oops', status: 'oops', canadaOnly: 'false' }).status, 'all');
  assert.equal(a.scoreOptions({ canadaOnly: 'false' }).canadaOnly, false);
  assert.equal(a.scoreFilterCount({ sort: 'latest' }), 0);
  assert.equal(a.scoreFilterCount({ sport: 'soccer', league: 'eng.1', status: 'live', canadaOnly: true }, true), 5);
  assert.equal(a.filterScoreGames(games, a.SCORE_DEFAULTS).length, 4);
});
