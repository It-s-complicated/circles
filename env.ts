import * as v from 'valibot'

const origin = v.pipe(
  v.string(),
  v.guard(
    (value: string): value is `${'http' | 'https'}://${string}` =>
      URL.canParse(value) && new URL(value).origin === value,
    'must be an origin, without a path',
  ),
)

// Validated when the server boots. `pnpm dev` and the preview set all of them.
export default {
  server: {
    /** Where browsers reach the app. Loopback must be 127.0.0.1: atproto OAuth refuses localhost redirects. */
    APP_ORIGIN: origin,
    /** The PDS whose public repos are indexed, and which resolves handles. */
    PDS_URL: origin,
    PLC_URL: origin,
    DATABASE_PATH: v.optional(v.pipe(v.string(), v.nonEmpty()), 'data/index.db'),
    /**
     * `true` when the PLC and PDS run on this machine. Lets the server fetch
     * from loopback addresses, which it otherwise refuses for hosts that other
     * people's identities name.
     */
    LOCAL_NETWORK: v.optional(
      v.pipe(
        v.picklist(['true', 'false']),
        v.transform((value) => value === 'true'),
      ),
      'false',
    ),
  },
  client: {},
}
