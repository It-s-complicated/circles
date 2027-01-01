// oxlint-disable-next-line effecttsgo/node-builtin-import -- `NodeHttpServer` takes Node's own server
import { createServer } from 'node:http'
import { PasswordSession } from '@atproto/lex-password-session'
import { devPassword } from '@circles/network/world'
import { NodeHttpServer, NodeServices } from '@effect/platform-node'
import { assert, layer } from '@effect/vitest'
import { Effect, Layer, Schedule, Schema } from 'effect'
import {
  FetchHttpClient,
  HttpClient,
  HttpClientResponse,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from 'effect/http'
import { TestClock } from 'effect/testing'
import { Did } from '#domain/Circle'
import * as Database from '#server/Database'
import { Identities } from '#server/Identities'
import { PublicSync } from '#server/PublicSync'
import { Records } from '#server/Records'
import { Settings } from '#server/Settings'
import { LocalNetwork } from './support/LocalNetwork.ts'

const RepoList = Schema.Struct({ repos: Schema.Array(Schema.Struct({ did: Did })) })

/**
 * The app's own PDS is empty here. The one of the network is the other one, behind
 * a stand-in that never answers for its first two repos and has no firehose.
 */
const settings = Layer.effect(
  Settings,
  Effect.gen(function* () {
    const { pdsUrl, plcUrl } = yield* LocalNetwork
    const http = yield* HttpClient.HttpClient
    const { address } = yield* HttpServer.HttpServer
    const standIn = new URL(HttpServer.formatAddress(address)).origin
    const stuck = (yield* listRepos).slice(0, 2).map(encodeURIComponent)
    yield* HttpServer.serveEffect(
      Effect.gen(function* () {
        const { url } = yield* HttpServerRequest.HttpServerRequest
        if (url.startsWith('/own/')) return yield* HttpServerResponse.json({ repos: [] })
        if (url.includes('getRepo?') && stuck.some((did) => url.includes(did))) {
          // Handlers can't be interrupted otherwise, and the server would never close.
          return yield* Effect.interruptible(Effect.never)
        }
        const response = yield* http.get(`${pdsUrl}${url}`)
        return HttpServerResponse.uint8Array(new Uint8Array(yield* response.arrayBuffer), {
          status: response.status,
          contentType: response.headers['content-type'],
        })
      }).pipe(Effect.orDie),
    )
    return Settings.of({
      publicUrl: standIn,
      internalUrl: standIn,
      pds: { url: 'http://own.test', internalUrl: `${standIn}/own` },
      otherPdses: [{ url: pdsUrl, internalUrl: standIn }],
      plcUrl,
    })
  }),
)

const listRepos = Effect.gen(function* () {
  const { pdsUrl } = yield* LocalNetwork
  const response = yield* HttpClient.get(`${pdsUrl}/xrpc/com.atproto.sync.listRepos`)
  const { repos } = yield* HttpClientResponse.schemaBodyJson(RepoList)(response)
  return repos.map(({ did }) => did)
}).pipe(Effect.orDie)

/** Together with the account that has the lexicons, that's one more than two. */
const accounts = Layer.effectDiscard(
  Effect.gen(function* () {
    const { pdsUrl } = yield* LocalNetwork
    yield* Effect.forEach(
      ['dora', 'emil'],
      (name) =>
        Effect.promise(() =>
          PasswordSession.createAccount(
            { handle: `${name}.test`, email: `${name}@example.test`, password: devPassword },
            { service: pdsUrl },
          ),
        ),
      { concurrency: 1, discard: true },
    )
  }),
)

/** Twenty times as fast as real time, because all of this is about waiting. */
const fastClock = Layer.effectDiscard(
  TestClock.withLive(Effect.sleep('50 millis')).pipe(
    Effect.andThen(TestClock.adjust('1 second')),
    Effect.forever,
    Effect.forkScoped,
  ),
)

const app = PublicSync.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(Records.layer, Identities.layer)),
  Layer.provide(settings),
  Layer.provide([
    Database.layerMemory,
    NodeHttpServer.layer(createServer, { port: 0, host: '127.0.0.1' }),
  ]),
  Layer.provide(accounts),
  Layer.provide(fastClock),
  Layer.provideMerge(Layer.mergeAll(LocalNetwork.layer, FetchHttpClient.layer)),
  Layer.provide(NodeServices.layer),
  Layer.orDie,
)

layer(app, { timeout: '30 seconds' })('public sync of a PDS with bad repos', (it) => {
  it.effect('repos that never answer do not keep the ones behind them waiting', () =>
    Effect.gen(function* () {
      const behind = (yield* listRepos).slice(2)
      assert.isNotEmpty(behind)
      const records = yield* Records
      const heads = yield* records.heads('').pipe(
        Effect.repeat({
          until: (found) => behind.every((did) => found.has(did)),
          schedule: Schedule.spaced('1 second'),
        }),
        Effect.timeout('3 minutes'),
      )
      assert.deepStrictEqual(new Set(heads.keys()), new Set(behind))
    }),
  )
})
