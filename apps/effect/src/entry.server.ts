import { Layer } from 'effect'
import { SecureRandom } from 'effect/crypto'
import { FetchHttpClient } from 'effect/http'
import { ApiRoutes } from './server/ApiHandlers.ts'
import * as Database from './server/Database.ts'
import { RequestLogs } from './server/Logs.ts'
import { OAuth } from './server/OAuth.ts'
import { Pages } from './server/Pages.ts'
import { SecurityHeaders } from './server/Security.ts'
import * as Services from './server/Services.ts'
import { Sessions } from './server/Sessions.ts'
import { Settings } from './server/Settings.ts'
import { SignInRoutes } from './server/SignInRoutes.ts'
import { SpaceUpdateRoutes } from './server/SpaceUpdates.ts'

// The quick switch exists in `pnpm dev` only. A build replaces the
// condition with false and drops the import with everything behind it.
const dev = import.meta.env.QUICK_SWITCH ? await import('./server/DevSignIn.ts') : undefined

const SignIn = dev === undefined ? OAuth.layer : dev.DevAgents.pipe(Layer.provideMerge(OAuth.layer))

const Platform = Layer.mergeAll(
  Database.layer,
  Settings.layer,
  FetchHttpClient.layer,
  SecureRandom.layerWebCrypto,
)

export default Layer.mergeAll(
  ApiRoutes,
  SignInRoutes,
  SpaceUpdateRoutes,
  Pages,
  SecurityHeaders,
  RequestLogs,
  dev === undefined ? Layer.empty : dev.DevSignInRoutes,
).pipe(
  Layer.provide(Services.layer),
  Layer.provide(SignIn),
  Layer.provide(Sessions.layer),
  Layer.provide(Platform),
)

/** Every page depends on who is looking, so none is rendered ahead. */
export const prerender = []
