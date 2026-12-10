// The house model: the one record every generator step and every check reads and writes.
// A new project starts blank. Nothing about a site is assumed; the site stays null until the
// user enters one.

export const MODEL_SCHEMA = 'cw3-house/1';

export function createHouseModel(overrides = {}) {
  return {
    schema: MODEL_SCHEMA,
    project: { name: '', notes: '' },
    // site.northDeg: true north, in degrees clockwise from plan up (plan up is the back of the
    // house). 0 means the back faces north and the front door faces south. Left null until the
    // user enters the site; compass rules (compass bagua, south-facing living) wait for it.
    site: overrides.site || null,
    brief: {
      beds: 3,
      fullBaths: 2,
      heatedTarget: null, // each template's program sets its own (two-story 2,150 sf, ranch 1,850 sf)
      garageCars: 2,
      stories: 2,
      jurisdiction: '',
      county: '',
      ...(overrides.brief || {}),
    },
    // The default is the two-story house (Chris, 2026-12-02: start from the most common house
    // built); the one-story gallery ranch is the second option.
    template: overrides.template || 'two-story',
    // Japanese layout options (Chris, 2026-12-02): toggles, all off by default. They change the
    // layout; the scoring influence of Japanese planning is the separate layers.japanese switch.
    //   genkan  a flush tile genkan inside the front door with a shoe cabinet (getabako)
    //   engawa  a covered veranda along the back of the gathering rooms
    //   tatami  bedrooms and the office sized to whole tatami (about 3 by 6 ft) where they can be
    //   fireplace  a direct-vent gas fireplace on an outside wall of the living room, TV above the mantel
    options: { genkan: false, engawa: false, tatami: false, fireplace: false, ...(overrides.options || {}) },
    layers: { fengShui: true, japanese: true, ...(overrides.layers || {}) },
    program: null,
    adjacency: null,
    plan: null,
    review: null,
    score: null,
  };
}

/** A copy of the model with one step's result filled in; the input model is never changed. */
export function withStep(model, key, value) {
  return { ...model, [key]: value };
}
