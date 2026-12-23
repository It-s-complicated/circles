import type { Client } from '@atproto/lex'
import { Context, type Effect } from 'effect'
import type { Did, SignInRequired } from '#domain/Circle'

/** Acts on an account's PDS with the session of its last sign-in. */
export class Agents extends Context.Service<
  Agents,
  {
    /** Fails when the PDS ended the session, which also signs the account out here. */
    client(did: Did): Effect.Effect<Client, SignInRequired>
  }
>()('circles-effect/server/Agents') {}
