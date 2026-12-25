// oxlint-disable-next-line effecttsgo/node-builtin-import -- `NodeHttpServer` takes Node's own server
import { createServer } from 'node:http'
import { PasswordSession } from '@atproto/lex-password-session'
import { devPassword } from '@circles/network/world'
import { NodeHttpServer, NodeServices } from '@effect/platform-node'
import { assert, layer } from '@effect/vitest'
import { Context, Effect, Layer, Logger } from 'effect'
import { FetchHttpClient, HttpServer, HttpServerResponse } from 'effect/http'
import { Did } from '#domain/Circle'
import * as Database from '#server/Database'
import { Identities } from '#server/Identities'
import { PublicSync } from '#server/PublicSync'
import { Records } from '#server/Records'
import { Settings } from '#server/Settings'
import { LocalNetwork } from './support/LocalNetwork.ts'

/** The app's own PDS answers and has nobody. The one of the network is the other one, and off. */
const settings = Layer.effect(
  Settings,
  Effect.gen(function* () {
    const { pdsUrl, plcUrl } = yield* LocalNetwork
    const { address } = yield* HttpServer.HttpServer
    const own = new URL(HttpServer.formatAddress(address)).origin
    yield* HttpServer.serveEffect(HttpServerResponse.json({ repos: [] }).pipe(Effect.orDie))
    return Settings.of({
      publicUrl: own,
      internalUrl: own,
      pds: { url: own, internalUrl: own },
      otherPdses: [{ url: pdsUrl, internalUrl: 'http://127.0.0.1:1' }],
      plcUrl,
    })
  }),
)

class People extends Context.Service<People, { readonly away: Did; readonly gone: Did }>()(
  'circles-effect/tests/pds-off.test/People',
) {
  /** Both are in the index from an earlier run. */
  static readonly layer = Layer.effect(
    People,
    Effect.gen(function* () {
      const { pdsUrl } = yield* LocalNetwork
      const records = yield* Records
      const { did } = yield* Effect.promise(() =>
        PasswordSession.createAccount(
          { handle: 'dora.test', email: 'dora@example.test', password: devPassword },
          { service: pdsUrl },
        ),
      )
      const people = { away: Did.make(did), gone: Did.make('did:plc:aaaaaaaaaaaaaaaaaaaaaaaa') }
      for (const repo of [people.away, people.gone]) {
        yield* records.replaceRepo({ space: '', repo }, { rev: '3aaaaaaaaaaaa' }, [])
      }
      return People.of(people)
    }),
  )
}

/** What the app logs while it starts. */
const logged: string[] = []
const logger = Logger.make<unknown, void>(({ message }) => {
  logged.push(String(message))
})

const app = PublicSync.layer.pipe(
  Layer.provideMerge(People.layer),
  Layer.provideMerge(Layer.mergeAll(Records.layer, Identities.layer)),
  Layer.provide(settings),
  Layer.provide([
    Database.layerMemory,
    NodeHttpServer.layer(createServer, { port: 0, host: '127.0.0.1' }),
    LocalNetwork.layer,
    FetchHttpClient.layer,
  ]),
  Layer.provide([NodeServices.layer, Logger.layer([logger])]),
  Layer.orDie,
)

layer(app, { excludeTestServices: true, timeout: '30 seconds' })('while a PDS is off', (it) => {
  it.effect('its people stay, and those who are gone elsewhere go', () =>
    Effect.gen(function* () {
      const { away } = yield* People
      const records = yield* Records
      assert.deepStrictEqual([...(yield* records.heads('')).keys()], [away])
      assert.lengthOf(logged, 1)
      assert.match(
        logged[0] ?? '',
        /^Could not list the repos of http:\S+: HttpClientError TransportError/,
      )
    }),
  )
})
