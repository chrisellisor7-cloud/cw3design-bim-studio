// Scoring, only for plans that passed designReview. The order of trust is fixed: the spatial walks
// count most, sightlines next, daylight least. A vision model may give a second opinion elsewhere,
// but it never changes this score. Room proportion is a small fourth term, below daylight: the
// review already caps every habitable room at 1:1.62 (golden ratio), and among passing plans the
// score leans toward rooms near 1:1.3 (Chris, 2026-12-02). It never rejects a plan by itself.

import { HABITABLE_TYPES } from './program.mjs';
import { aspect } from './geometry.mjs';

// agreement: how many design foundations favor the plan's choices (foundations.mjs). Small on
// purpose: it tips close calls between plans that already pass every gate (Chris, 2026-12-02).
export const WEIGHTS = { walks: 0.5, sightlines: 0.2, daylight: 0.12, proportion: 0.1, agreement: 0.08 };
export const IDEAL_ASPECT = 1.3;

// 1 at 1:1.3, easing to 0.5 at a square room and 0.4 at the 1:1.62 cap.
export function proportionFit(r) {
  if (r <= IDEAL_ASPECT) return Math.max(0, 1 - 0.5 * ((IDEAL_ASPECT - r) / 0.3) ** 2);
  return Math.max(0, 1 - 0.6 * ((r - IDEAL_ASPECT) / 0.32) ** 2);
}

const band = (x, good, bad) => (x == null ? 0 : x <= good ? 1 : x >= bad ? 0 : 1 - (x - good) / (bad - good));

export function scorePlan({ meal, rush, furnished = null, sight, light, heated, rooms = [], fixtures = [], agreement = null, prefs = [] }) {
  const walkParts = {
    hotCarry: band(meal.hotCarry, 15, 30),
    grocery: band(meal.grocery, 25, 45),
    gather: band(meal.gather, 12, 24),
    triangle: meal.triangle == null ? 0 : meal.triangle <= 21 ? 1 : band(meal.triangle, 21, 26),
    morning: rush.a == null ? 0 : band(rush.a + rush.b + rush.c, 90, 160),
    guestApart: meal.guestSharesCarry.filter((n) => !['Kitchen', 'Dining'].includes(n)).length ? 0.5 : 1,
    clean: 1 - Math.min(1, (meal.flags.length + rush.flags.length) / 3),
    // How little the furniture adds to the daily routes: 1 when it adds nothing, 0 at a fifth longer.
    ...(furnished ? { furnished: Math.max(0, Math.min(1, (furnished.fit - 0.8) / 0.2)) } : {}),
  };
  const walks = 100 * avg(Object.values(walkParts));
  const sightParts = {
    entryView: Math.min(1, sight.entryView / Math.max(1, 0.2 * heated)),
    kitchenWatch: sight.kitchenWatch,
    entryPrivacy: 1 - Math.min(1, sight.privateDoorsSeen.length / 2),
  };
  // Toilet privacy through the open bath door (Chris, 2026-12-02): weighted heavily, counted twice.
  const toilets = fixtures.filter((f) => f.kind === 'toilet' && f.privacy);
  if (toilets.length) sightParts.bathPrivacy = Math.min(...toilets.map((t) => (t.privacy.direct ? 0 : t.privacy.score)));
  // Chris's front-door preferences: a bath opening onto the entry, or a toilet seen through the open
  // front door, is a guideline miss. Weighted three times so such plans rank well below the rest.
  const fd = prefs.filter((q) => q.id === 'bath-entry' || q.id === 'toilet-front-view');
  if (fd.length) sightParts.frontDoorBath = fd.every((q) => q.ok) ? 1 : 0;
  const sightW = { entryView: 1, kitchenWatch: 1, entryPrivacy: 1, bathPrivacy: 2, frontDoorBath: 3 };
  const sightlines = 100 * Object.entries(sightParts).reduce((s, [k, v]) => s + v * (sightW[k] || 1), 0) / Object.keys(sightParts).reduce((s, k) => s + (sightW[k] || 1), 0);
  const daylight = 100 * avg(Object.values(light).map((d) => Math.min(1, d.df / d.target)));
  const propParts = Object.fromEntries(rooms.filter((r) => HABITABLE_TYPES.has(r.type)).map((r) => [r.name, proportionFit(aspect(r.rect))]));
  const proportion = 100 * avg(Object.values(propParts));
  const agree = agreement ? agreement.score : 50;
  const total = WEIGHTS.walks * walks + WEIGHTS.sightlines * sightlines + WEIGHTS.daylight * daylight + WEIGHTS.proportion * proportion + WEIGHTS.agreement * agree;
  const prefMisses = prefs.filter((q) => !q.ok).map((q) => q.id);
  return { total, prefMisses, walks, sightlines, daylight, proportion, agreement: agree, parts: { walkParts, sightParts, propParts, agreement: agreement?.rows || [] } };
}

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
