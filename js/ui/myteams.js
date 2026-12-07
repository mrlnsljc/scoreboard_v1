// =============================================================================
// ui/myteams.js — "My Teams" dashboard: each favorite team's record + standing +
// last result + next game, all at a glance. Tap a team or a game to drill in.
// =============================================================================

import { el } from '../util/dom.js';
import { formatLocalDay, formatLocalTime } from '../util/dates.js';
import { emptyState, formPills } from './render.js';
import { downloadTeamICS } from '../util/ics.js';
import { logoImg } from './logo.js';
import { canadianLine } from './watch.js';

function gameLine(label, game, teamId, onSelectGame) {
  if (!game) return el('div', { class: 'mt-line muted' }, [el('span', { class: 'mt-line-label' }, [label]), el('span', {}, ['—'])]);
  const me = game.home.teamId === teamId ? game.home : game.away;
  const opp = game.home.teamId === teamId ? game.away : game.home;
  const home = game.home.teamId === teamId;
  const oppName = opp.abbr || opp.displayName;
  let txt;
  if (game.isFinal) {
    const tag = game.isDraw ? 'D' : (me.winner ? 'W' : 'L');
    txt = `${tag} ${me.score}-${opp.score} ${home ? 'vs' : '@'} ${oppName}`;
  } else if (game.isLive) {
    txt = `LIVE ${me.score}-${opp.score} ${home ? 'vs' : '@'} ${oppName}`;
  } else {
    const when = Number.isFinite(game.startMs) ? `${formatLocalDay(new Date(game.startMs))} · ${formatLocalTime(new Date(game.startMs))}` : '';
    txt = `${home ? 'vs' : '@'} ${oppName} · ${when}`;
  }
  return el('button', { class: 'mt-line link', onclick: () => onSelectGame(game) }, [
    el('span', { class: 'mt-line-label' }, [label]),
    el('span', { class: game.isLive ? 'mt-live' : '' }, [txt]),
  ]);
}

export function buildMyTeamsView({ cards, hasFavorites, onSelectTeam, onSelectGame, onOpenSearch }) {
  const wrap = el('div', { class: 'sections' });

  if (!hasFavorites) {
    wrap.appendChild(emptyState('No favorite teams yet', 'Tap the ☆ on any team, or use search to add some — they’ll show up here at a glance.'));
    wrap.appendChild(el('div', { style: { textAlign: 'center', marginTop: '-8px' } }, [
      el('button', { class: 'btn', onclick: onOpenSearch }, ['🔍  Search teams']),
    ]));
    return wrap;
  }

  const grid = el('div', { class: 'card-grid' });
  for (const c of cards) {
    if (c.loading || !c.result) {
      grid.appendChild(el('div', { class: 'card mt-card' }, [
        el('div', { class: 'mt-head' }, [
          logoImg(c.fav, { cls: 'mt-logo', letters: 2 }), // saved logo while the card loads
          el('span', { class: 'mt-name' }, [c.fav.displayName]),
        ]),
        el('p', { class: 'muted small' }, [c.error ? 'Couldn’t load.' : 'Loading…']),
      ]));
      continue;
    }
    const t = c.result.team;
    const sched = c.result.schedule || [];
    grid.appendChild(el('div', { class: 'card mt-card' + (t.color ? ' accented' : ''), style: t.color ? { '--team-accent': t.color } : null }, [
      el('div', { class: 'mt-head' }, [
        logoImg(t, { cls: 'mt-logo' }),
        el('button', { class: 'mt-name link-team', onclick: () => onSelectTeam(t.leagueId, t.id) }, [t.name]),
        el('span', { class: 'spacer' }),
        sched.length ? el('button', { class: 'mt-ics', title: 'Add schedule to calendar (.ics)', aria: { label: `Add ${t.name} schedule to calendar` }, onclick: (e) => { e.stopPropagation(); downloadTeamICS(t, sched); } }, ['⤓']) : null,
      ]),
      el('div', { class: 'mt-sub' }, [
        t.record ? el('span', { class: 'rec' }, [t.record]) : null,
        t.standingSummary ? el('span', { class: 'muted small' }, [t.standingSummary]) : null,
      ]),
      formPills(sched, t.id),
      gameLine('Last', c.result.lastGame, t.id, onSelectGame),
      gameLine('Next', c.result.nextGame, t.id, onSelectGame),
      canadianLine(c.result.nextGame),
    ]));
  }
  wrap.appendChild(grid);
  return wrap;
}
