// =============================================================================
// controllers/settings.js — the ⚙ Settings drawer: account, followed leagues,
// favorite teams, region, the HNL (TheSportsDB) key, proxy and cache.
// =============================================================================

import { APP_CONFIG, REGIONS, getLeague, leaguesByGroup } from '../config.js';
import { clearResponseCache } from '../data/http.js';
import { clearCanadianListingCache } from '../data/canadian-listings.js';
import { signInGoogle, signOutUser, isConfigured as authConfigured } from '../auth/firebase.js';
import { getSettings, updateSettings } from '../store/settings.js';
import { isLeagueFollowed, toggleLeague, favoriteTeamList, setTeamFavorite } from '../store/favorites.js';
import { el } from '../util/dom.js';
import { logoImg } from '../ui/logo.js';
import { openSearch } from '../ui/search.js';
import { state, render } from '../core/state.js';
import { refreshCurrentView, afterFavoritesChanged } from './actions.js';
import { openPlayerFromSearch } from './detail.js';

async function doSignIn() { try { await signInGoogle(); } catch (e) { console.warn('[auth] sign-in failed', e); } }
async function doSignOut() { try { await signOutUser(); } catch (e) { console.warn('[auth] sign-out failed', e); } }

// Settings that change what gets fetched: drop cached responses and reload the
// active tab from the network.
function reloadEverything() {
  clearResponseCache();
  clearCanadianListingCache();
  render();
  refreshCurrentView({ showSkeleton: true, force: true });
}

export function openSettings() {
  const s = getSettings();
  const overlay = el('div', { class: 'overlay', onclick: (e) => { if (e.target === overlay) overlay.remove(); } });
  const drawer = el('div', { class: 'drawer', role: 'dialog', aria: { label: 'Settings' } });

  // ---- account / cloud sync ----
  const u = state.user;
  const accountBlock = el('div', { class: 'setting-group' }, [
    el('h3', {}, ['Account']),
    !authConfigured()
      ? el('p', { class: 'muted small' }, ['“Sign in with Google” isn’t set up yet — see the README → “Sign in with Google” to turn on cross-device sync. (The app works fully without it.)'])
      : (u
          ? el('div', {}, [
              el('p', { class: 'small' }, ['Signed in as ', el('strong', {}, [u.displayName || u.email || 'you'])]),
              el('p', { class: 'muted small' }, ['Your favorites & settings sync across your devices.']),
              el('button', { class: 'btn ghost', onclick: () => { overlay.remove(); doSignOut(); } }, ['Sign out']),
            ])
          : el('div', {}, [
              el('button', { class: 'btn', onclick: () => { overlay.remove(); doSignIn(); } }, ['Sign in with Google']),
              el('p', { class: 'muted small' }, ['Sync your favorites & settings across all your devices.']),
            ])),
  ]);

  // ---- search shortcut (also the header 🔍) ----
  const searchBlock = el('div', { class: 'setting-group' }, [
    el('button', {
      class: 'btn search-btn', onclick: () => { overlay.remove(); openSearch(afterFavoritesChanged, openPlayerFromSearch); },
    }, ['🔍  Search teams, players & leagues']),
    el('p', { class: 'muted small' }, ['Find and favorite any team or league directly — no need to wait for it on the schedule.']),
  ]);

  // ---- followed leagues, grouped; in-season first, off-season last + tagged ----
  const leagueGroups = el('div', { class: 'setting-group' }, [el('h3', {}, ['Followed leagues'])]);
  for (const [group, leagues] of leaguesByGroup()) {
    leagueGroups.appendChild(el('div', { class: 'group-label' }, [group]));
    const chips = el('div', { class: 'chips' });
    const ordered = leagues.slice().sort((a, b) => Number(state.offSeason.has(a.id)) - Number(state.offSeason.has(b.id)));
    for (const lg of ordered) {
      const off = state.offSeason.has(lg.id);
      chips.appendChild(el('button', {
        class: 'chip' + (isLeagueFollowed(lg.id) ? ' on' : '') + (off ? ' off' : ''),
        title: off ? 'No games in the next 30 days' : null,
        onclick: async (e) => {
          const chip = e.currentTarget; // (e.target may be the inner tag)
          await toggleLeague(lg.id);
          chip.classList.toggle('on');
          refreshCurrentView();
        },
      }, [lg.name, off ? el('span', { class: 'off-tag' }, ['Off-season']) : null]));
    }
    leagueGroups.appendChild(chips);
  }

  // ---- favorite teams ----
  const favTeams = favoriteTeamList();
  const favBlock = el('div', { class: 'setting-group' }, [
    el('h3', {}, ['Favorite teams']),
    favTeams.length
      ? el('div', { class: 'fav-team-list' }, favTeams.map((t) => el('div', { class: 'fav-team' }, [
          logoImg(t, { cls: 'logo sm', letters: 2, tag: 'span' }),
          el('span', { class: 'fav-team-name' }, [t.displayName]),
          el('span', { class: 'muted small' }, [getLeague(t.leagueId)?.short || '']),
          el('button', {
            class: 'btn ghost small', title: 'Remove',
            onclick: async (e) => {
              const row = e.currentTarget.closest('.fav-team');
              await setTeamFavorite(t, false);
              row.remove();
              afterFavoritesChanged();
            },
          }, ['Remove']),
        ])))
      : el('p', { class: 'muted small' }, ['Tap the ☆ next to any team to favorite it. Favorited teams are pinned to the top and highlighted.']),
  ]);

  // ---- region / language ----
  const regionSelect = el('select', { class: 'region-select', aria: { label: 'Region' } },
    REGIONS.map((r) => el('option', { value: r.code }, [r.label])));
  regionSelect.value = s.regionCode;
  regionSelect.addEventListener('change', async () => {
    await updateSettings({ regionCode: regionSelect.value });
    render();
    refreshCurrentView({ showSkeleton: true });
  });
  const regionBlock = el('div', { class: 'setting-group' }, [
    el('h3', {}, ['Region · language']),
    el('p', { class: 'muted small' }, ['Sets team-name spelling/language. US TV listings from ESPN are labelled separately. Watch in Canada uses free game-specific listings from TVEvents.org and the community NHL on Canadian TV schedule. Coverage varies; source details and regional restrictions appear with each listing. Canadian viewing info is shown regardless of this language setting.']),
    el('label', { class: 'field' }, [el('span', { class: 'small muted' }, ['Location']), regionSelect]),
  ]);

  // ---- Croatian HNL / TheSportsDB key ----
  const tsdbInput = el('input', { type: 'text', id: 'cfg-tsdb', placeholder: 'e.g. 1234567', value: s.tsdbKey || '' });
  const tsdbBlock = el('div', { class: 'setting-group' }, [
    el('h3', {}, ['Croatian HNL (TheSportsDB)']),
    el('p', { class: 'muted small' }, ['ESPN doesn’t carry the Croatian HNL, so it’s powered by TheSportsDB. It works out of the box on the free key. Heads up: TheSportsDB’s free tier caps the table at ~5 teams and the schedule at ~15 games, and has no live in-game scores — that’s their limit. A paid TheSportsDB key unlocks the full table/schedule + live; paste it below to use it. (Team/game drill-downs aren’t available for this league.)']),
    el('label', { class: 'field' }, [el('span', { class: 'small muted' }, ['TheSportsDB API key (optional — paid tier)']), tsdbInput]),
    el('button', {
      class: 'btn', onclick: async () => { await updateSettings({ tsdbKey: tsdbInput.value.trim() }); reloadEverything(); },
    }, ['Save & reload']),
  ]);

  // ---- CORS proxy ----
  const proxyEnabled = el('input', { type: 'checkbox', id: 'cfg-proxy' });
  if (s.useProxy) proxyEnabled.checked = true;
  const proxyUrl = el('input', { type: 'url', id: 'cfg-proxy-url', placeholder: 'https://your-proxy.workers.dev', value: s.proxyBase || '' });
  const proxyBlock = el('div', { class: 'setting-group' }, [
    el('h3', {}, ['CORS proxy (optional)']),
    el('p', { class: 'muted small' }, ['ESPN usually works directly. Enable this only if direct calls are blocked on your network. See README → “CORS proxy”.']),
    el('label', { class: 'row' }, [proxyEnabled, el('span', {}, ['Use proxy'])]),
    el('label', { class: 'field' }, [el('span', { class: 'small muted' }, ['Proxy base URL']), proxyUrl]),
    el('button', {
      class: 'btn', onclick: async () => { await updateSettings({ useProxy: proxyEnabled.checked, proxyBase: proxyUrl.value.trim() }); reloadEverything(); },
    }, ['Save & reload data']),
  ]);

  // ---- data / cache ----
  const dataBlock = el('div', { class: 'setting-group' }, [
    el('h3', {}, ['Data']),
    el('button', { class: 'btn ghost', onclick: reloadEverything }, ['Clear cached data']),
    el('p', { class: 'muted small' }, [`Source: ESPN public API · logos via ESPN/TheSportsDB · v${APP_CONFIG.version}`]),
  ]);

  drawer.append(
    el('div', { class: 'drawer-head' }, [
      el('h2', {}, ['Settings']),
      el('button', { class: 'btn ghost icon-btn', onclick: () => overlay.remove(), aria: { label: 'Close' } }, ['✕']),
    ]),
    accountBlock, searchBlock, leagueGroups, favBlock, regionBlock, tsdbBlock, proxyBlock, dataBlock,
  );
  overlay.appendChild(drawer);
  document.body.appendChild(overlay);
}
