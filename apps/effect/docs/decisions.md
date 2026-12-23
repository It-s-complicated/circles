# Decisions

Choices that aren't obvious from the code, and what would change them.

- **Overrides, channels, reactions and rich text aren't used.** They're in `garden.msg` and the space type declares them, but v1 has no screen for them. The sync still keeps what it needs to stay correct when they're there.
- **`effect-tsgo vp`, not plain `vp`, for checks.** The type-aware Effect rules live in Effect's build of the TypeScript compiler. Plain `vp check` stops with "Unknown plugin". `pnpm check:rules` proves the rules run.
- **Lint starts from Effect's `strict` preset**, with every rule an error, plus the optional rules listed in `vite.config.ts`. Left out on purpose: rules that prefer `effect/Array` or `effect/String` over built-in methods, one import style over another, and "no static layer on a service", which the official examples contradict. `async-function` is out because the atproto SDKs are Promise-based at the boundary.
- **Static `layer` on the service class** as in Effect's own examples, one file per service.
- **Service methods have no `*NoDeps` twins.** Everything is wired in `src/server/Services.ts`, and tests replace only how people sign in.
- **Access tests use a real PLC directory and PDS**, not fakes. What matters most is what the space host answers, and a fake would only repeat our assumptions about it.
- **Spaces are new in atproto** and the packages are 0.x. All versions are exact.
- **One PDS.** Signing in with an account from any other PDS is refused, as its public records would never reach the index. More PDSes would need a relay in place of the one firehose.
- **The seed writes a circle's group record last**, and skips circles that have one. So a run that was stopped halfway gets completed, and a finished circle keeps every change people made to it.
- **Our own page handler instead of `HtmlServerHttp.layerHttp`.** That layer shares its services between requests, and a page here depends on who is asking. `src/server/Pages.ts` gives every render its own HTTP client with that request's cookie. Effect's docs point to this for per-request services.
- **Pages read the API over HTTP**, also on the server. It costs a round trip on the same machine, and leaves one place that decides what a viewer may see.
- **The quick switch depends on Vite's command, not on `NODE_ENV` or a mode**, because `vp build --mode development` would turn `import.meta.env.DEV` on.
- **The local network uses atproto's `dev-env` package**, with its stand-ins for Bluesky services and its DNS lookups switched off, so nothing leaves the machine. Its PLC directory only keeps data in memory, so `local/LocalNetwork.ts` writes the operations to a file and replays them.
- **No optimistic comments or threads.** The server answers after its index has them. Votes are the exception, as people expect those to react at once.
