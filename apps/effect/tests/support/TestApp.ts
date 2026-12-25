// oxlint-disable-next-line effecttsgo/node-builtin-import -- `NodeHttpServer` takes Node's own server
import { createServer } from 'node:http'
import { Client } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import { devPassword } from '@circles/network/world'
import { NodeHttpServer, NodeServices } from '@effect/platform-node'
import { Config, Context, Effect, Layer, Option, Schedule, Schema } from 'effect'
import { SecureRandom } from 'effect/crypto'
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from 'effect/http'
import { Circle, type Did, SignInRequired } from '#domain/Circle'
import * as garden from '#lexicons/garden/msg'
import { Agents } from '#server/Agents'
import { Atproto, spaceUri } from '#server/Atproto'
import { ApiRoutes } from '#server/ApiHandlers'
import * as Database from '#server/Database'
import { RequestLogs } from '#server/Logs'
import { SecurityHeaders } from '#server/Security'
import * as Services from '#server/Services'
import { Identities } from '#server/Identities'
import { Pages } from '#server/Pages'
import { Sessions } from '#server/Sessions'
import { Settings } from '#server/Settings'
import { SpaceUpdateRoutes } from '#server/SpaceUpdates'
import { LocalNetwork } from './LocalNetwork.ts'

/** One per test worker, as the PDS calls the app there. */
const publicPort = Config.Int('VITEST_POOL_ID').pipe(
  Config.withDefault(1),
  Config.map((worker) => 3290 + (worker % 8)),
)

export interface Person {
  readonly did: Did
  readonly name: string
  readonly client: Client
  /** Signed-in API calls, as this person's browser would make them. */
  readonly cookie: string
}

export interface Answer {
  readonly status: number
  readonly body: string
  readonly headers: Record<string, string>
}

const decodeCircles = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(Circle)))
const Named = Schema.Struct({ uri: Schema.String })
const decodeShown = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Union([Schema.Struct({ thread: Named }), Named])),
)
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))

const settings = Layer.effect(
  Settings,
  Effect.gen(function* () {
    const { pdsUrl, plcUrl } = yield* LocalNetwork
    const publicUrl = `http://127.0.0.1:${yield* publicPort}`
    return Settings.of({
      publicUrl,
      internalUrl: publicUrl,
      pds: { url: pdsUrl, internalUrl: pdsUrl },
      otherPdses: [],
      plcUrl,
    })
  }),
)

class Clients extends Context.Service<Clients, Map<Did, Client>>()(
  'circles-effect/tests/support/TestApp/Clients',
) {
  static readonly layer = Layer.sync(Clients, () => new Map())
}

/** Signs in with the password instead of a browser. The rest of the app is the real one. */
const agents = Layer.effect(
  Agents,
  Clients.pipe(
    Effect.map((clients) =>
      Agents.of({
        client: (did) => {
          const client = clients.get(did)
          return client === undefined ? Effect.fail(new SignInRequired()) : Effect.succeed(client)
        },
      }),
    ),
  ),
)

/**
 * The real server on a real PLC directory and PDS with Spaces, minus the
 * browser. Requests go through the same router as in production.
 */
export class TestApp extends Context.Service<
  TestApp,
  {
    /** Creates an account and signs it in. */
    person(name: string): Effect.Effect<Person>
    signIn(name: string): Effect.Effect<Person>
    /** Repeats a read until the firehose has caught up. */
    eventually(
      as: Person | null,
      path: string,
      condition: (answer: Answer) => boolean,
    ): Effect.Effect<Answer>
    findCircle(as: Person | null, name: string): Effect.Effect<Circle>
    /** The `uri` of what an API path shows, a circle or a thread, which writes have to name. */
    uriOf(as: Person | null, path: string): Effect.Effect<string>
    request(
      as: Person | null,
      method: 'GET' | 'POST' | 'PUT' | 'DELETE',
      path: string,
      body?: unknown,
      origin?: string,
    ): Effect.Effect<Answer>
    /** Writes a record into a private circle the way another app could. */
    writePrivateVote(
      person: Person,
      circlePath: string,
      vote: { readonly subject: string; readonly rkeyOfPublicVoteOn: string },
    ): Effect.Effect<void>
    /** Whether the PDS can tell the app about changes. It can from the start. */
    setReachable(isReachable: boolean): Effect.Effect<void>
    /** Every record a person has in their public repo, as the network sees it. */
    publicRecords(person: Person): Effect.Effect<string>
  }
>()('circles-effect/tests/support/TestApp') {
  static readonly layer = Layer.effect(
    TestApp,
    Effect.gen(function* () {
      const { pdsUrl } = yield* LocalNetwork
      const { publicUrl } = yield* Settings
      const clients = yield* Clients
      const sessions = yield* Sessions
      const identities = yield* Identities
      const atproto = yield* Atproto
      const http = yield* HttpClient.HttpClient
      const context =
        yield* Effect.context<
          Layer.Services<typeof ApiRoutes | typeof SpaceUpdateRoutes | typeof Pages> extends infer R
            ? Exclude<R, HttpRouter.HttpRouter>
            : never
        >()
      const { dispose, handler } = HttpRouter.toWebHandler(
        Layer.mergeAll(ApiRoutes, SpaceUpdateRoutes, Pages, SecurityHeaders, RequestLogs).pipe(
          // Pages read the API over HTTP. Here those requests stay in the process.
          Layer.provide(
            FetchHttpClient.layer.pipe(
              Layer.provide(
                Layer.succeed(FetchHttpClient.Fetch, (input, init): Promise<Response> =>
                  handler(new Request(input, init)),
                ),
              ),
            ),
          ),
          Layer.provide(Layer.succeedContext(context)),
        ),
      )
      yield* Effect.addFinalizer(() => Effect.promise(() => dispose()))

      // Only the PDS uses this. Requests of people stay in the process.
      let canBeReached = true
      yield* HttpServer.serveEffect(
        HttpServerRequest.HttpServerRequest.pipe(
          Effect.flatMap(HttpServerRequest.toWeb),
          Effect.flatMap((web) =>
            canBeReached
              ? Effect.promise(() => handler(web))
              : Effect.succeed(new Response(null, { status: 503 })),
          ),
          Effect.map(HttpServerResponse.fromWeb),
        ),
      )

      const startSession = Effect.fnUntraced(function* (name: string, session: PasswordSession) {
        const client = new Client(session)
        clients.set(session.did, client)
        yield* identities.remember([session.did])
        const response = yield* sessions.start(session.did, HttpServerResponse.empty())
        const [cookie] = Object.values(response.cookies.cookies)
        return {
          did: session.did,
          name: `${name}.test`,
          client,
          cookie: `${cookie?.name}=${cookie?.valueEncoded}`,
        }
      })

      const request: TestApp['Service']['request'] = Effect.fn('TestApp.request')(
        (as, method, path, body, origin = publicUrl) =>
          Effect.promise(async () => {
            const response = await handler(
              new Request(`${publicUrl}${path}`, {
                method,
                headers: {
                  host: new URL(publicUrl).host,
                  origin,
                  ...(as && { cookie: as.cookie }),
                  ...(body !== undefined && { 'content-type': 'application/json' }),
                },
                ...(body !== undefined && { body: encodeJson(body) }),
              }),
            )
            const { date: _date, ...headers } = Object.fromEntries(response.headers)
            return { status: response.status, body: await response.text(), headers }
          }),
      )

      return TestApp.of({
        person: Effect.fn('TestApp.person')((name) =>
          Effect.promise(() =>
            PasswordSession.createAccount(
              { handle: `${name}.test`, email: `${name}@example.test`, password: devPassword },
              { service: pdsUrl },
            ),
          ).pipe(Effect.flatMap((session) => startSession(name, session))),
        ),
        signIn: Effect.fn('TestApp.signIn')((name) =>
          Effect.promise(() =>
            PasswordSession.login({
              service: pdsUrl,
              identifier: `${name}.test`,
              password: devPassword,
            }),
          ).pipe(Effect.flatMap((session) => startSession(name, session))),
        ),
        request,
        eventually: Effect.fn('TestApp.eventually')((as, path, condition) =>
          request(as, 'GET', path).pipe(
            Effect.repeat({ until: condition, schedule: Schedule.spaced('100 millis') }),
            Effect.timeout('20 seconds'),
            Effect.orDie,
          ),
        ),
        uriOf: Effect.fn('TestApp.uriOf')((as, path) =>
          request(as, 'GET', path).pipe(
            Effect.flatMap(({ body }) => decodeShown(body)),
            Effect.map((shown) => ('thread' in shown ? shown.thread.uri : shown.uri)),
            Effect.orDie,
          ),
        ),
        findCircle: Effect.fn('TestApp.findCircle')((as, name) =>
          request(as, 'GET', '/api/circles').pipe(
            Effect.flatMap(({ body }) => decodeCircles(body)),
            Effect.map((circles) => {
              const circle = circles.find((candidate) => candidate.name === name)
              if (circle === undefined) throw new Error(`There is no circle called ${name}`)
              return circle
            }),
            Effect.orDie,
          ),
        ),
        writePrivateVote: Effect.fn('TestApp.writePrivateVote')(function* (
          person,
          circlePath,
          { rkeyOfPublicVoteOn, subject },
        ) {
          const [owner = '', key = ''] = circlePath.split('/').slice(-2)
          const did = yield* identities.find(owner).pipe(Effect.map(Option.getOrThrow))
          const { body } = yield* Effect.promise(() =>
            person.client.listRecords(garden.recommend.$type),
          )
          const record = body.records.find(({ value }) => value['subject'] === rkeyOfPublicVoteOn)
          yield* Effect.promise(() =>
            atproto.openSpace(person.client, spaceUri(did, key)).createRecord(
              {
                $type: garden.recommend.$type,
                subject,
                direction: 'up',
                createdAt: '2026-12-01T10:00:00.000Z',
              },
              record?.uri.split('/').at(-1),
            ),
          )
          yield* request(person, 'GET', circlePath)
        }, Effect.orDie),
        setReachable: (isReachable) =>
          Effect.sync(() => {
            canBeReached = isReachable
          }),
        publicRecords: Effect.fn('TestApp.publicRecords')(function* (person) {
          const get = (method: string, urlParams: Record<string, string>) =>
            http
              .execute(HttpClientRequest.get(`${pdsUrl}/xrpc/com.atproto.${method}`, { urlParams }))
              .pipe(Effect.flatMap((response) => response.json))
          const { collections } = yield* get('repo.describeRepo', { repo: person.did }).pipe(
            Effect.flatMap(
              Schema.decodeUnknownEffect(
                Schema.Struct({ collections: Schema.Array(Schema.String) }),
              ),
            ),
          )
          const lists = yield* Effect.forEach(
            collections,
            (collection) => get('repo.listRecords', { repo: person.did, collection, limit: '100' }),
            { concurrency: 1 },
          )
          return encodeJson(lists)
        }, Effect.orDie),
      })
    }),
  ).pipe(
    Layer.provideMerge(Services.layer),
    Layer.provideMerge(Sessions.layer),
    Layer.provideMerge(agents),
    Layer.provideMerge(settings),
    Layer.provideMerge(
      Layer.mergeAll(
        Clients.layer,
        Database.layerMemory,
        LocalNetwork.layer,
        FetchHttpClient.layer,
      ),
    ),
    Layer.provideMerge(
      Layer.unwrap(
        Effect.map(publicPort, (port) =>
          NodeHttpServer.layer(createServer, { port, host: '127.0.0.1' }),
        ),
      ),
    ),
    Layer.provideMerge(SecureRandom.layerWebCrypto),
    Layer.provide(NodeServices.layer),
    Layer.orDie,
  )
}
