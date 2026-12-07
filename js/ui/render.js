// =============================================================================
// ui/render.js — pure-ish view components that turn normalized Games into DOM.
// No data fetching here; callbacks are passed in from app.js.
// =============================================================================

import { el } from '../util/dom.js';
import { formatLocalTime } from '../util/dates.js';
import { isTeamFavorite } from '../store/favorites.js';
import { isTickable, tickingClock } from './clock.js';
import { logoImg } from './logo.js';
import { canadianLine } from './watch.js';

// ---- favorite star ----------------------------------------------------------
function favStar(side, onToggleTeam) {
  const active = isTeamFavorite(side.favKey);
  const btn = el('button', {
    class: 'star' + (active ? ' on' : ''),
    title: active ? `Unfavorite ${side.displayName}` : `Favorite ${side.displayName}`,
    aria: { label: active ? `Unfavorite ${side.displayName}` : `Favorite ${side.displayName}`, pressed: String(active) },
    onclick: (e) => { e.stopPropagation(); onToggleTeam(side); },
  }, [active ? '★' : '☆']);
  return btn;
}

// ---- status badge -----------------------------------------------------------
function statusBadge(game) {
  if (game.isLive) {
    return el('span', { class: 'badge live' }, [
      el('span', { class: 'live-dot' }),
      isTickable(game) ? tickingClock(game) : (game.statusDetail || 'LIVE'),
    ]);
  }
  if (game.isFinal) {
    return el('span', { class: 'badge final' }, [game.statusDetail || 'Final']);
  }
  // scheduled -> show local start time (ESPN's shortDetail is in a fixed zone)
  const t = Number.isFinite(game.startMs) ? formatLocalTime(new Date(game.startMs)) : (game.statusDetail || 'Scheduled');
  return el('span', { class: 'badge sched' }, [t]);
}

// ---- one team row -----------------------------------------------------------
function teamRow(side, game, onToggleTeam) {
  const showScore = !game.isPre; // hide "0" before tip-off
  const isWinner = game.isFinal && side.winner;
  const cls = 'team-row' + (isWinner ? ' winner' : '') + (game.isFinal && !side.winner && !game.isDraw ? ' loser' : '');

  return el('div', { class: cls }, [
    logoImg(side, { cls: 'logo' }),
    el('div', { class: 'team-meta' }, [
      el('span', { class: 'team-name' }, [side.displayName || 'TBD']),
      side.record ? el('span', { class: 'team-record' }, [side.record]) : null,
    ]),
    favStar(side, onToggleTeam),
    el('div', { class: 'team-score' }, [showScore ? (side.score || '0') : '']),
  ]);
}

// ---- game card --------------------------------------------------------------
// ---- team-color stripe ------------------------------------------------------
// Relative luminance (0 black → 1 white) of a #rrggbb color.
function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return 0.5;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// The team's color, or its alternate when the main one would vanish against the
// current theme (near-black on dark — Bruins, Capitals — or near-white on light).
function stripeColor(side) {
  const dark = document.documentElement.dataset.theme !== 'light';
  const options = [side.color, side.altColor].filter(Boolean);
  return options.find((c) => (dark ? luminance(c) > 0.05 : luminance(c) < 0.85)) || options[0] || '';
}

// ---- game card --------------------------------------------------------------
export function gameCard(game, { onToggleTeam, onOpenGame, showLeague = false, pinned = false } = {}) {
  const followed = pinned; // pinned cards are favorite-involving -> highlight
  // Left stripe split between the two teams' colors (away on top, home below —
  // matching the rows). Decoration only: "live" is the red border + LIVE badge.
  const awayColor = stripeColor(game.away);
  const homeColor = stripeColor(game.home);
  // TheSportsDB-powered leagues (HNL) have no ESPN game page, so those cards
  // aren't clickable.
  const openable = onOpenGame && game.source !== 'tsdb';
  const card = el('div', {
    class: 'card game-card' + (game.isLive ? ' is-live' : '') + (followed ? ' pinned' : '') + (openable ? ' clickable' : ''),
    dataset: { gameId: game.id, leagueId: game.leagueId },
    style: { '--away-color': awayColor || null, '--home-color': homeColor || null },
    onclick: openable ? () => onOpenGame(game) : undefined,
  }, [
    (awayColor || homeColor) ? el('span', { class: 'team-stripe', aria: { hidden: 'true' } }) : null,
    el('div', { class: 'card-top' }, [
      showLeague ? el('span', { class: 'league-tag' }, [game.league.short]) : null,
      game.note ? el('span', { class: 'note-tag', title: game.note }, [game.note]) : null,
      el('span', { class: 'spacer' }),
      statusBadge(game),
    ]),
    // Away on top, home on the bottom (standard "AWAY @ HOME").
    teamRow(game.away, game, onToggleTeam),
    teamRow(game.home, game, onToggleTeam),
    (game.broadcast || game.venue) ? el('div', { class: 'card-foot' }, [
      game.broadcast ? el('span', { class: 'foot-item' }, [`${game.source === 'tsdb' ? 'TV' : 'US TV'}: ${game.broadcast}`]) : null,
      (game.broadcast && game.venue) ? el('span', { class: 'foot-sep' }, ['·']) : null,
      game.venue ? el('span', { class: 'foot-item muted' }, [game.venue]) : null,
    ]) : null,
    canadianLine(game),
  ]);
  return card;
}

// ---- form guide (last-5 W/L/D pills) ----------------------------------------
// Given a team's normalized schedule + its teamId, render up to 5 pills for the
// most recent finished games (oldest → newest), color-coded W/L/D. Returns null
// if there's nothing finished to show.
export function formPills(schedule, teamId, { max = 5 } = {}) {
  const finals = (schedule || []).filter((g) => g.isFinal && (g.home?.teamId === teamId || g.away?.teamId === teamId));
  const last = finals.slice(-max);
  if (!last.length) return null;
  const pills = last.map((g) => {
    const me = g.home.teamId === teamId ? g.home : g.away;
    const opp = g.home.teamId === teamId ? g.away : g.home;
    const res = g.isDraw ? 'D' : (me.winner ? 'W' : 'L');
    const cls = res === 'W' ? 'win' : res === 'L' ? 'loss' : 'draw';
    const score = (me.score !== '' && opp.score !== '') ? `${me.score}-${opp.score}` : '';
    return el('span', { class: `form-pill ${cls}`, title: `${res} ${score} vs ${opp.abbr || opp.displayName}`.trim() }, [res]);
  });
  return el('div', { class: 'form-guide', aria: { label: 'Recent form, last 5 games' } }, pills);
}

// ---- section -----------------------------------------------------------------
export function section(title, cards, { sub = '', accent = false } = {}) {
  const head = el('div', { class: 'section-head' + (accent ? ' accent' : '') }, [
    el('h2', {}, [title]),
    sub ? el('span', { class: 'section-sub' }, [sub]) : null,
    el('span', { class: 'count' }, [String(cards.length)]),
  ]);
  const grid = el('div', { class: 'card-grid' });
  cards.forEach((c) => grid.appendChild(c));
  return el('section', { class: 'sec' }, [head, grid]);
}

// ---- "‹ Back" bar for the team / player / game drill-down pages --------------
export function backBar(label, onBack) {
  return el('button', { class: 'back-bar', onclick: onBack }, ['‹ ', label]);
}

// ---- generic empty / error / banner blocks ----------------------------------
export function emptyState(title, msg) {
  return el('div', { class: 'empty' }, [
    el('div', { class: 'empty-emoji', aria: { hidden: 'true' } }, ['🗓️']),
    el('div', { class: 'empty-title' }, [title]),
    msg ? el('div', { class: 'empty-msg' }, [msg]) : null,
  ]);
}

export function errorState(title, msg, { onRetry, showProxyHint } = {}) {
  return el('div', { class: 'empty error' }, [
    el('div', { class: 'empty-emoji', aria: { hidden: 'true' } }, ['⚠️']),
    el('div', { class: 'empty-title' }, [title]),
    msg ? el('div', { class: 'empty-msg' }, [msg]) : null,
    showProxyHint ? el('div', { class: 'empty-msg hint' }, [
      'If this is a CORS/network block, enable the proxy in Settings (⚙) — see the README.',
    ]) : null,
    onRetry ? el('button', { class: 'btn', onclick: onRetry }, ['Retry']) : null,
  ]);
}
