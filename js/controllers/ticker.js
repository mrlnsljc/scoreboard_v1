// =============================================================================
// controllers/ticker.js — the thin, always-visible header strip of your favorite
// teams' games (live first, then next up, then the most recent final).
//
// Independent of the active tab: it reads a cached week of each favorite
// league's scoreboard and re-polls every ~10 s while a favorite is live (then
// only today's small scoreboard is fetched fresh).
// =============================================================================

import { APP_CONFIG, getLeague } from '../config.js';
import { fetchScoreboard } from '../data/espn.js';
import { favoriteTeamList } from '../store/favorites.js';
import { el, $, mount } from '../util/dom.js';
import { yyyymmdd, yyyymmddRange, addDays, formatLocalTime } from '../util/dates.js';
import { logoImg } from '../ui/logo.js';
import { state } from '../core/state.js';
import { openGame } from './detail.js';

// The one game worth showing for a team: live > next up > latest final.
function pickTickerGame(games) {
  if (!games.length) return null;
  const live = games.filter((g) => g.isLive).sort((a, b) => (a.startMs || 0) - (b.startMs || 0));
  if (live.length) return live[0];
  const now = Date.now();
  const upcoming = games.filter((g) => !g.isFinal && Number.isFinite(g.startMs) && g.startMs >= now - 3 * 3600 * 1000)
    .sort((a, b) => a.startMs - b.startMs);
  if (upcoming.length) return upcoming[0];
  const finals = games.filter((g) => g.isFinal).sort((a, b) => (a.startMs || 0) - (b.startMs || 0));
  return finals[finals.length - 1] || null;
}

// `live`: a re-poll while a favorite is playing — the week comes from the cache
// and only today's scoreboard is fetched fresh.
export async function loadTicker({ live = false } = {}) {
  const favs = favoriteTeamList();
  if (!favs.length) { state.ticker.picks = []; clearTimeout(state.ticker.timer); renderTicker(); return; }
  const leagues = [...new Set(favs.map((f) => f.leagueId))].map(getLeague).filter(Boolean);
  const week = yyyymmddRange(new Date(), addDays(new Date(), 7));
  const today = yyyymmdd(new Date());
  const results = await Promise.allSettled(leagues.map(async (lg) => {
    const [wk, td] = await Promise.all([fetchScoreboard(lg, week), fetchScoreboard(lg, today, { force: live })]);
    const byId = new Map(wk.games.map((g) => [g.id, g]));
    td.games.forEach((g) => byId.set(g.id, g)); // today's fresh copy wins
    return [...byId.values()];
  }));
  const games = [];
  results.forEach((r) => { if (r.status === 'fulfilled') games.push(...r.value); });

  const picks = [];
  for (const f of favs) {
    const g = pickTickerGame(games.filter((x) => x.home.favKey === f.favKey || x.away.favKey === f.favKey));
    if (g) picks.push({ fav: f, game: g });
  }
  const phase = (g) => (g.isLive ? 0 : g.isPre ? 1 : 2); // live, upcoming, finals
  picks.sort((a, b) => phase(a.game) - phase(b.game) || (a.game.startMs || 0) - (b.game.startMs || 0));
  state.ticker.picks = picks;
  renderTicker();
  scheduleTickerRefresh();
}

function scheduleTickerRefresh() {
  clearTimeout(state.ticker.timer);
  state.ticker.timer = null;
  if (!state.ticker.picks.some((p) => p.game.isLive)) return; // only poll while live
  state.ticker.timer = setTimeout(() => loadTicker({ live: true }), APP_CONFIG.liveRefreshMs);
}

function tickerChip({ fav, game }) {
  const meHome = game.home.favKey === fav.favKey;
  const me = meHome ? game.home : game.away;
  const opp = meHome ? game.away : game.home;
  let score = '';
  if (game.isLive) score = `${me.score}-${opp.score}`;
  else if (game.isFinal) score = `${game.isDraw ? 'D' : me.winner ? 'W' : 'L'} ${me.score}-${opp.score}`;
  else score = Number.isFinite(game.startMs) ? formatLocalTime(new Date(game.startMs)) : '';

  return el('button', {
    class: 'ticker-chip' + (game.isLive ? ' live' : '') + (game.isFinal ? ' final' : ''),
    title: `${me.displayName} ${meHome ? 'vs' : '@'} ${opp.displayName}`,
    onclick: () => openGame(game),
  }, [
    logoImg({ logo: me.logo || fav.logo }, { cls: 'tk-logo', fallback: 'none' }),
    el('span', { class: 'tk-abbr' }, [me.abbr || me.displayName]),
    el('span', { class: 'tk-vs muted' }, [meHome ? 'vs' : '@']),
    el('span', { class: 'tk-abbr' }, [opp.abbr || opp.displayName]),
    game.isLive ? el('span', { class: 'live-dot' }) : null,
    el('span', { class: 'tk-score' }, [score]),
  ]);
}

// Draws the strip (separate from the main render; hidden with no favorites).
export function renderTicker() {
  const bar = $('#ticker');
  if (!bar) return;
  const { picks } = state.ticker;
  if (!picks.length) { bar.style.display = 'none'; bar.replaceChildren(); return; }
  bar.style.display = '';
  mount(bar, el('div', { class: 'ticker-track' }, [
    el('span', { class: 'tk-label', aria: { hidden: 'true' } }, ['★']),
    ...picks.map(tickerChip),
  ]));
}
