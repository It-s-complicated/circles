import { Layer } from 'effect'
import { Access } from './Access.ts'
import { Atproto } from './Atproto.ts'
import { Circles } from './Circles.ts'
import { Identities } from './Identities.ts'
import { Index } from './Index.ts'
import { PublicSync } from './PublicSync.ts'
import { Records } from './Records.ts'
import { SpaceSync } from './SpaceSync.ts'
import { SpaceUpdates } from './SpaceUpdates.ts'

/**
 * Everything behind the API. Still open are `Agents` (how people sign in),
 * `Settings`, the database, the HTTP client and secure randomness.
 */
export const layer = Circles.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(Access.layer, Index.layer, PublicSync.layer)),
  Layer.provideMerge(SpaceSync.layer),
  Layer.provideMerge(SpaceUpdates.layer),
  Layer.provideMerge(Layer.mergeAll(Records.layer, Identities.layer, Atproto.layer)),
)
