// The house model: the one record every generator step and every check reads and writes.
// A new project starts blank. Nothing about a site is assumed; the site stays null until the
// user enters one.

export const MODEL_SCHEMA = 'cw3-house/1';

export function createHouseModel(overrides = {}) {
  return {
    schema: MODEL_SCHEMA,
    project: { name: '', notes: '' },
    site: null,
    brief: {
      beds: 3,
      fullBaths: 2,
      heatedTarget: 1850,
      garageCars: 2,
      stories: 1,
      jurisdiction: '',
      county: '',
      ...(overrides.brief || {}),
    },
    template: overrides.template || 'gallery-ranch',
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
