// Spatial walks, the first and most trusted score: the meal test and the morning rush, the same
// routines as the inspector's meal_test.py and morning_rush.py. Here the kitchen stations come from
// the fixture layer, not from a convention, so the work triangle is the one the plan really has.

import { shortest, neighbors } from './graph.mjs';
import { dist } from './geometry.mjs';

/** True when the pantry is walk-through: it opens off a room other than the kitchen. */
export const viaPantry = (g) => !!g.nodes.Pantry && !!g.nodes.Garage && neighbors(g, 'Pantry').some((n) => n !== 'Kitchen' && n !== 'outside');

/** Two walks end to end, or null if either is missing. */
function join(a, b) {
  if (!a || !b) return null;
  const path = [...a.path, ...b.path.slice(1)];
  return { len: a.len + b.len, path, edges: [...a.edges, ...b.edges], minClear: Math.min(a.minClear, b.minClear), crossed: path.slice(1, -1) };
}

export function mealTest(g, fixtures) {
  const st = fixtures.find((f) => f.kind === 'stations');
  const kc = g.nodes.Kitchen?.center;
  const flags = [];
  const r = {};
  const gather = shortest(g, 'Pantry', 'Kitchen');
  r.gather = gather && st ? gather.len + dist(kc, st.fridge) : null;
  r.triangle = st ? st.legs.reduce((s, x) => s + x, 0) : null;
  const carry = shortest(g, 'Kitchen', 'Dining');
  r.hotCarry = carry && st ? dist(st.range, kc) + carry.len : null;
  r.hotCarryCrosses = carry ? carry.crossed : ['no route'];
  // A walk-through pantry (one that opens off another room as well as the kitchen) is where the
  // groceries are dropped on the way in (Chris, 2026-12-02), so the grocery route goes through it
  // even where a back hall is shorter.
  const grocery = viaPantry(g) ? join(shortest(g, 'Garage', 'Pantry'), shortest(g, 'Pantry', 'Kitchen')) : shortest(g, 'Garage', 'Kitchen');
  r.grocery = grocery ? grocery.len : null;
  r.groceryPath = grocery ? grocery.path : [];
  // Guests use the powder room off the foyer when the house has one, the hall bath otherwise.
  const guest = shortest(g, 'Entry', g.nodes.Powder ? 'Powder' : 'Hall Bath');
  r.guest = guest ? guest.len : null;
  r.guestSharesCarry = guest && carry ? guest.path.filter((n) => carry.path.includes(n)) : [];
  r.narrowest = Math.min(...[gather, carry, grocery].filter(Boolean).map((p) => p.minClear));
  if (r.hotCarryCrosses.length) flags.push(`The hot carry crosses ${r.hotCarryCrosses.join(', ')}.`);
  if (r.hotCarry > 25) flags.push(`The hot carry is ${r.hotCarry.toFixed(0)} ft, long for a two-handed carry.`);
  if (r.grocery == null || r.grocery > 35) flags.push(`The grocery route is ${r.grocery == null ? 'missing' : r.grocery.toFixed(0) + ' ft'}.`);
  if (r.narrowest < 36) flags.push(`A ${r.narrowest.toFixed(0)} in opening sits on a meal route.`);
  r.flags = flags;
  return r;
}

const PASSAGE = new Set(['Mudroom', 'Entry', 'Hall', 'Back Hall', 'Upper Hall', 'Stair', 'Stairwell']);

export function morningRush(g) {
  const leg = (a, b) => shortest(g, a, b);
  // The family leaves the way it comes home, through the garage (Chris, 2026-12-02); a house
  // without a garage leaves by the front door.
  const out = g.nodes.Garage ? 'Garage' : 'Entry';
  const A = [leg('Primary Bedroom', 'Primary Bath'), leg('Primary Bath', 'Kitchen'), leg('Kitchen', out)];
  const B = [leg('Bedroom 2', 'Hall Bath'), leg('Hall Bath', 'Kitchen'), leg('Kitchen', out)];
  const C = [leg('Bedroom 3', 'Kitchen'), leg('Kitchen', out)];
  const all = [...A, ...B, ...C];
  const flags = [];
  if (all.some((x) => !x)) return { ok: false, flags: ['A morning route is missing.'], a: null, b: null, c: null };
  const sum = (xs) => xs.reduce((s, x) => s + x.len, 0);
  const r = { a: sum(A), b: sum(B), c: sum(C), leave: A[2].len, narrowest: Math.min(...all.map((x) => x.minClear)) };
  if (B[0].path.includes('Living')) flags.push('Bedroom 2 reaches the hall bath through the living room.');
  // The mudroom is the family's way in and out (Chris, 2026-12-02), and a garage may open only into
  // a service room (A12), so passing through it is the route, not a detour. Any other room counts.
  const crossed = A[2].crossed.filter((n) => !PASSAGE.has(n));
  if (crossed.length) flags.push(`Leaving from the kitchen crosses ${crossed.join(', ')}.`);
  if (r.narrowest < 36) flags.push(`A ${r.narrowest.toFixed(0)} in door sits on a morning route.`);
  r.flags = flags;
  r.ok = !flags.length;
  return r;
}
