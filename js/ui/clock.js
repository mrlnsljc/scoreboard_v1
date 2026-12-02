// =============================================================================
// ui/clock.js — live soccer clock that ticks every second between refreshes.
//
// Soccer's clock never stops (stoppage is added at the end of each half), so
// counting up from ESPN's reported elapsed seconds is accurate. Hockey,
// basketball and football clocks stop on every whistle and ESPN doesn't say when,
// so those keep ESPN's own value (refreshed every ~10 s) rather than a countdown
// that would keep running through a timeout.
//
// Safety rails: no ticking at halftime/breaks or during stoppage time (ESPN's
// "45'+2'" text is shown instead), and the count never runs past the end of the
// current half or more than 2 minutes beyond ESPN's last report — so a dropped
// connection can't leave a clock running on its own.
// =============================================================================

import { el } from '../util/dom.js';

const PAUSED = /HALFTIME|HALF_TIME|END|BREAK|PENALT|SHOOTOUT|DELAY|SUSPEND|POSTPONE|CANCEL|FINAL/;
const HALF_ENDS = [2700, 5400, 6300, 7200]; // 45', 90', 105', 120' in seconds

// Game-like objects from espn.js (cards) or game.js (game page) both work:
// { sport, isLive, clockSec, clockAt, displayClock, statusName }
export function isTickable(g) {
  return !!g && g.sport === 'soccer' && g.isLive
    && Number.isFinite(g.clockSec) && g.clockSec > 0
    && /^\d+'$/.test(String(g.displayClock || '').trim()) // plain "67'" — not stoppage "90'+3'"
    && !PAUSED.test(g.statusName || '');
}

const fmt = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function update(span) {
  const base = Number(span.dataset.base);
  const at = Number(span.dataset.at);
  const halfEnd = HALF_ENDS.find((t) => base < t) ?? base;
  const now = base + (Date.now() - at) / 1000;
  span.textContent = fmt(Math.min(now, base + 120, halfEnd));
}

// A "67:12"-style span that the shared 1-second loop keeps counting up.
export function tickingClock(g) {
  const span = el('span', { class: 'tick-clock', dataset: { base: String(g.clockSec), at: String(g.clockAt || Date.now()) } });
  update(span);
  return span;
}

// One interval for the whole app; it only touches clocks currently on screen.
let loop = null;
export function startClockLoop() {
  if (loop) return;
  loop = setInterval(() => document.querySelectorAll('.tick-clock').forEach(update), 1000);
}
