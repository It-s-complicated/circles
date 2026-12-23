import { Config, Context, Effect, Layer } from 'effect'

/** Where this app and the atproto services it uses are. */
export class Settings extends Context.Service<
  Settings,
  {
    /** The origin browsers use for this app. */
    readonly publicUrl: string
    /** Where this process reaches its own HTTP server. */
    readonly internalUrl: string
    /** The PDS whose public repos are indexed and whose handles can sign in. */
    readonly pdsUrl: string
    /** Where this process reaches that PDS, when it isn't `pdsUrl`. */
    readonly pdsInternalUrl: string
    readonly plcUrl: string
    /**
     * Lets requests to hosts named by DID documents go to private and loopback
     * addresses. Only for a local network, where every host is one.
     */
    readonly allowPrivateHosts: boolean
  }
>()('circles-effect/server/Settings') {
  static readonly layer = Layer.effect(
    Settings,
    Effect.gen(function* () {
      const port = yield* Config.Port('PORT').pipe(Config.withDefault(3200))
      const local = `http://127.0.0.1:${port}`
      const pdsUrl = yield* Config.URL('PDS_URL')
      return Settings.of({
        publicUrl: (yield* Config.URL('PUBLIC_URL').pipe(Config.withDefault(new URL(local))))
          .origin,
        internalUrl: local,
        pdsUrl: pdsUrl.origin,
        pdsInternalUrl: (yield* Config.URL('PDS_INTERNAL_URL').pipe(Config.withDefault(pdsUrl)))
          .origin,
        plcUrl: (yield* Config.URL('PLC_URL')).origin,
        allowPrivateHosts: yield* Config.Boolean('ALLOW_PRIVATE_HOSTS').pipe(
          Config.withDefault(false),
        ),
      })
    }),
  )
}
