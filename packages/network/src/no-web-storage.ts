// Import it before `@atproto/dev-env`. That brings in GrowthBook, which looks for the
// `localStorage` of a browser. Node's own only answers with a warning that it isn't set up.
Reflect.deleteProperty(globalThis, 'localStorage')
