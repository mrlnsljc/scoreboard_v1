// "Where to watch in Canada". Cards get one compact line (nothing when there is
// no channel); the game page gets the full section with its source.
// A listing describes carriage, not subscription entitlement: keep channel names
// intact (TSN 3 is not TSN+, Sportsnet is not Sportsnet+).
import { el } from '../util/dom.js';
import { canadianListing, loadCanadianListings } from '../data/canadian-listings.js';

const channelText = (c) => (c.scope && c.scope !== 'National' ? `${c.name} (${c.scope})` : c.name);

// Empty lines stay in the page, hidden, so refreshWatch() can fill them in later.
export function canadianLine(game) {
  if (!game) return null;
  const { channels } = canadianListing(game);
  const node = el('div', { class: 'watch-line', hidden: channels.length ? null : '' }, [`Canada TV: ${channels.map(channelText).join(' / ')}`]);
  node.rebuild = () => canadianLine(game);
  return node;
}

export function canadianSection(game) {
  const l = canadianListing(game);
  const status = {
    loading: 'Checking Canadian listings…',
    unavailable: 'Canadian listings couldn’t be loaded.',
    unsupported: 'No Canadian listings source for this league or date.',
  }[l.status] || 'No Canadian channel listed yet.';
  const node = el('section', { class: 'watch-ca', aria: { label: 'Watch in Canada' } }, [
    el('div', { class: 'watch-heading' }, ['Watch in Canada']),
    l.channels.length
      ? el('div', { class: 'watch-channels' }, l.channels.map((c) => el('span', { class: 'watch-channel' }, [c.name, c.scope ? el('small', {}, [c.scope]) : null])))
      : el('div', { class: 'muted' }, [status]),
    el('p', { class: 'watch-info' }, [
      ...(l.source ? ['Listed by ', el('a', { href: l.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, [l.source]),
        l.sourceAt ? `, updated ${new Date(l.sourceAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : '', l.stale ? ' (may be out of date). ' : '. '] : []),
      'Blackouts may apply. ',
      el('a', { href: 'https://sports.justwatch.com/ca', target: '_blank', rel: 'noopener noreferrer' }, ['Canadian sports guide ↗']),
    ]),
    l.status !== 'unsupported' ? el('button', { class: 'btn ghost small', onclick: async (e) => {
      e.currentTarget.disabled = true;
      await loadCanadianListings([game], undefined, { force: true });
      refreshWatch();
    } }, ['Recheck']) : null,
  ]);
  node.rebuild = () => canadianSection(game);
  return node;
}

// Listings arrive long after the scores: update them in place, so a page being
// read (sorted tables, open menus) is never redrawn for them.
export function refreshWatch() {
  document.querySelectorAll('.watch-line, .watch-ca').forEach((n) => n.replaceWith(n.rebuild()));
}
