import { el } from '../util/dom.js';
import { SCORE_SORTS, scoreFilterCount } from '../util/score-options.js';

const SPORTS = [['hockey', 'Hockey'], ['basketball', 'Basketball'], ['football', 'Football'], ['baseball', 'Baseball'], ['soccer', 'Soccer']];

export function scoreControls({ options, favoritesOnly, leagues, shown, total, open, onOpen, onChange, onReset }) {
  const count = scoreFilterCount(options, favoritesOnly);
  const select = (key, label, choices) => {
    const input = el('select', { id: `score-${key}`, onchange: (e) => onChange(key, e.target.value) },
      choices.map(([value, name]) => el('option', { value }, [name])));
    input.value = options[key];
    return el('label', { class: 'score-field', for: `score-${key}` }, [el('span', {}, [label]), input]);
  };
  const toggle = (key, label, checked) => el('label', { class: 'score-check' }, [
    el('input', { id: `score-${key}`, type: 'checkbox', checked, onchange: (e) => onChange(key, e.target.checked) }), label,
  ]);
  const eligible = leagues.filter((l) => options.sport === 'all' || l.sport === options.sport);
  const leagueChoices = [['all', 'All followed leagues'], ...eligible.map((l) => [l.id, l.name])];
  // Keep a saved selection visible even if it was subsequently unfollowed.
  if (!leagueChoices.some(([id]) => id === options.league)) leagueChoices.push([options.league, 'Previously selected league']);
  const details = el('details', {
    class: 'score-controls', open,
    ontoggle: (e) => { if (e.currentTarget.isConnected) onOpen(e.currentTarget.open); },
  }, [
    el('summary', {}, [el('span', {}, ['Sort & filter', count ? ` · ${count}` : '']), el('span', { class: 'score-count' }, [`${shown} of ${total} games`])]),
    el('div', { class: 'score-panel' }, [
      el('div', { class: 'score-fields' }, [
        select('sort', 'Sort by', SCORE_SORTS),
        select('sport', 'Sport', [['all', 'All sports'], ...SPORTS.filter(([id]) => leagues.some((l) => l.sport === id) || options.sport === id)]),
        select('league', 'League', leagueChoices),
        select('status', 'Match status', [['all', 'All statuses'], ['live', 'Live'], ['scheduled', 'Scheduled'], ['final', 'Finished']]),
      ]),
      el('div', { class: 'score-toggles' }, [
        toggle('favoritesOnly', 'Favorite teams only', favoritesOnly),
        toggle('canadaOnly', 'Canadian listing available', options.canadaOnly),
        el('button', { class: 'btn ghost small', onclick: onReset }, ['Reset sort & filters']),
      ]),
      el('p', { class: 'muted small' }, ['Filters apply to your followed leagues and favorite teams. Canadian listings may take a moment to load; availability does not guarantee access. Upcoming stays grouped by day.']),
    ]),
  ]);
  return details;
}
