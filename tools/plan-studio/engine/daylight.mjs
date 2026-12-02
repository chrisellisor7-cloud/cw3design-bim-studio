// Daylight, the third score: an average daylight factor per habitable room from the BRE formula
// DF = W T theta / (A (1 - R^2)). The site is blank, so the sky angle assumes no obstruction;
// a real site lowers these numbers. Targets: 2 percent for living, dining and kitchen and
// 1 percent for bedrooms and the office (BS 8206-2 guidance).

import { area, width, depth } from './geometry.mjs';
import { HEAD } from './openings.mjs';

const T = 0.68;      // double low-e glass transmittance
const THETA = 80;    // degrees of visible sky, unobstructed site
const R = 0.5;       // average interior reflectance
const GLASS = 0.7;   // glass as a share of the rough opening
const CEILING = 9;   // ft

export function daylight(rooms, plan) {
  const out = {};
  for (const r of rooms.filter((q) => q.habitable)) {
    const rough = plan.windows.filter((w) => w.room === r.name).reduce((s, w) => s + w.w * (w.head - w.sill), 0)
      + plan.doors.filter((d) => d.kind === 'slider' && d.rooms.includes(r.name)).reduce((s, d) => s + d.w * HEAD, 0);
    const A = 2 * area(r.rect) + 2 * (width(r.rect) + depth(r.rect)) * CEILING;
    const df = (rough * GLASS * T * THETA) / (A * (1 - R * R));
    const target = ['living', 'dining', 'kitchen'].includes(r.type) ? 2 : 1;
    out[r.name] = { df, target };
  }
  return out;
}
