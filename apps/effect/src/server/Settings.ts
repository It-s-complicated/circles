import { Config, Context, Effect, Layer, Schema } from 'effect'

export interface Pds {
  /** Where browsers and DID documents have it. */
  readonly url: string
  /** Where this process reaches it. */
  readonly internalUrl: string
}

/** Where this app and the atproto services it uses are. */
export class Settings extends Context.Service<
  Settings,
  {
    /** The origin browsers use for this app. */
    readonly publicUrl: string
    /** Where this process reaches its own HTTP server. */
    readonly internalUrl: string
    /** The app's own PDS. It creates new accounts and resolves handles. */
    readonly pds: Pds
    /**
     * More PDSes whose public repos are indexed and whose people can sign in. This
     * process talks to these, to `pds` and to the PLC directory, and to no one else.
     */
    readonly otherPdses: ReadonlyArray<Pds>
    readonly plcUrl: string
  }
>()('circles-effect/server/Settings') {
  static readonly layer = Layer.effect(
    Settings,
    Effect.gen(function* () {
      const port = yield* Config.Port('PORT').pipe(Config.withDefault(3200))
      const local = `http://127.0.0.1:${port}`
      const pdsUrl = yield* Config.URL('PDS_URL')
      const others = yield* Config.Array(Schema.URLFromString, 'OTHER_PDS_URLS').pipe(
        Config.withDefault([]),
      )
      return Settings.of({
        publicUrl: (yield* Config.URL('PUBLIC_URL').pipe(Config.withDefault(new URL(local))))
          .origin,
        internalUrl: local,
        pds: {
          url: pdsUrl.origin,
          internalUrl: (yield* Config.URL('PDS_INTERNAL_URL').pipe(Config.withDefault(pdsUrl)))
            .origin,
        },
        otherPdses: others.map(({ origin }) => ({ url: origin, internalUrl: origin })),
        plcUrl: (yield* Config.URL('PLC_URL')).origin,
      })
    }),
  )
}

/** Every PDS this app follows, by the address that DID documents have. */
export const followedPdses = Settings.pipe(
  Effect.map(({ otherPdses, pds }) => new Map([pds, ...otherPdses].map((one) => [one.url, one]))),
)
