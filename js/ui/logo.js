// =============================================================================
// ui/logo.js — the one place images of teams, leagues and people are drawn
// (replaces ~16 hand-rolled <img>+onerror copies across the UI).
//
//  • logoImg(): team & league logos. In dark theme it uses ESPN's dark-background
//    version of the logo (/500-dark/ — exists for every ESPN team, club, country
//    and league logo; identical file when a logo doesn't need one). Dark marks
//    like the Capitals' become visible. Falls back to the normal logo, then to a
//    letter monogram — never a broken-image icon.
//  • photoImg(): headshots & flags (no dark swap). Falls back to an initial or
//    simply disappears.
// =============================================================================

import { el } from '../util/dom.js';

const ESPN_LOGO = /a\.espncdn\.com\/i\/(?:teamlogos|leaguelogos)\/.+?\/500\//;
const isDark = () => document.documentElement.dataset.theme !== 'light';

// Candidate URLs, best first.
function logoSources(url) {
  if (!url) return [];
  if (isDark() && ESPN_LOGO.test(url)) return [url.replace('/500/', '/500-dark/'), url];
  return [url];
}

// <img> that walks through `srcs` on error, then swaps in `fallback()` (or
// removes itself if that returns null).
function imgWithFallback(srcs, { cls, lazy, fallback }) {
  if (!srcs.length) return fallback();
  let i = 0;
  const img = el('img', {
    class: cls, src: srcs[0], alt: '', decoding: 'async', referrerpolicy: 'no-referrer', loading: lazy ? 'lazy' : null,
  });
  img.addEventListener('error', () => {
    i += 1;
    if (i < srcs.length) { img.src = srcs[i]; return; }
    const f = fallback();
    if (f) img.replaceWith(f); else img.remove();
  });
  return img;
}

// Team/league logo.
//   entity: { logo, abbr?, name?, displayName?, color? }
//   cls: class for both the <img> and the monogram; letters: monogram length;
//   tag: monogram element; fallback: 'mono' | 'none'
export function logoImg(entity, { cls = 'logo', letters = 3, tag = 'div', fallback = 'mono', lazy = true } = {}) {
  const e = entity || {};
  const mono = () => {
    if (fallback === 'none') return null;
    const text = String(e.abbr || e.name || e.displayName || '?').slice(0, letters).toUpperCase();
    return el(tag, { class: `${cls} mono`, style: e.color ? { background: e.color } : null, aria: { hidden: 'true' } }, [text]);
  };
  return imgWithFallback(logoSources(e.logo), { cls, lazy, fallback: mono });
}

// Headshot or flag. `text`: initial to show if it fails ('' + fallback 'none' = vanish).
export function photoImg(url, { cls, text = '', tag = 'div', fallback = 'mono', lazy = true } = {}) {
  const mono = () => (fallback === 'none' ? null : el(tag, { class: `${cls} mono`, aria: { hidden: 'true' } }, [text]));
  return imgWithFallback(url ? [url] : [], { cls, lazy, fallback: mono });
}
