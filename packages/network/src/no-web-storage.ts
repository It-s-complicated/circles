// Import it before `@atproto/dev-env`. Something in there looks for the `localStorage`
// of a browser, and Node's own only answers with a warning that it isn't set up.
Reflect.deleteProperty(globalThis, 'localStorage')
