// oxlint-disable-next-line effecttsgo/node-builtin-import -- `NodeHttpServer` takes Node's own server
import { createServer } from 'node:http'
import { NodeHttpServer, NodeRuntime } from '@effect/platform-node'
import { Config, Effect, Layer } from 'effect'
import { HttpRouter, HttpServerRequest, HttpServerResponse, HttpStaticServer } from 'effect/http'
import { dispose, handler } from './dist/server/index.js'

/** `pnpm start`: serves what `pnpm build` made. */
const Assets = HttpStaticServer.layer({
  root: 'dist/client/assets',
  prefix: '/assets',
  // Their names change with their content.
  cacheControl: 'public, max-age=31536000, immutable',
})

const App = HttpRouter.addAll([
  HttpRouter.route('GET', '/favicon.svg', HttpServerResponse.file('dist/client/favicon.svg')),
  HttpRouter.route('*', '/*', (request) =>
    HttpServerRequest.toWeb(request).pipe(
      Effect.flatMap((web) => Effect.promise(() => handler(web))),
      Effect.map(HttpServerResponse.fromWeb),
    ),
  ),
])

const Server = Layer.unwrap(
  Effect.gen(function* () {
    const port = yield* Config.Port('PORT').pipe(Config.withDefault(3200))
    const host = yield* Config.String('HOST').pipe(Config.withDefault('127.0.0.1'))
    return NodeHttpServer.layer(createServer, { port, host })
  }),
)

const Main = HttpRouter.serve(Layer.mergeAll(Assets, App), { disableLogger: true }).pipe(
  Layer.provide(Server),
  Layer.provide(Layer.effectDiscard(Effect.addFinalizer(() => Effect.promise(dispose)))),
)

Layer.launch(Main).pipe(NodeRuntime.runMain)
