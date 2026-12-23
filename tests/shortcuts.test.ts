import { NodeHttpServer } from '@effect/platform-node'
import { afterEach, assert, layer } from '@effect/vitest'
import { Cause, Effect, Layer } from 'effect'
import {
  FetchHttpClient,
  HttpBody,
  HttpClient,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from 'effect/http'
import { stayLocal } from '../local/shortcuts.ts'

const { fetch } = globalThis
const name = 'https://circles.invalid'

afterEach(() => {
  globalThis.fetch = fetch
})

/** Answers with what it was sent, and redirects `/away`. */
const echo = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  if (request.url === '/away') return HttpServerResponse.redirect('https://elsewhere.invalid')
  return HttpServerResponse.text(`${request.method} ${request.url} ${yield* request.text}`)
})

// The plain client on top, as the test server's own only knows that server.
layer(Layer.merge(NodeHttpServer.layerTest, FetchHttpClient.layer))('the local network', (it) => {
  it.effect('reaches its public names locally and nothing else', () =>
    Effect.gen(function* () {
      yield* HttpServer.serveEffect(echo)
      const address = yield* HttpServer.addressFormattedWith(Effect.succeed)
      const local = address.replace('0.0.0.0', '127.0.0.1')
      stayLocal({ [name]: local })
      const client = yield* HttpClient.HttpClient

      const answer = yield* client.post(`${name}/oauth/token?a=1`, {
        body: HttpBody.text('code'),
      })
      assert.strictEqual(yield* answer.text, 'POST /oauth/token?a=1 code')

      const refusals = {
        [`${name}/away`]: 'unexpected redirect',
        [`${local}/away`]: 'unexpected redirect',
        'https://elsewhere.invalid': 'not part of the local network',
        'http://192.0.2.1': 'not part of the local network',
      }
      for (const [url, reason] of Object.entries(refusals)) {
        const error = yield* Effect.flip(client.get(url))
        assert.include(Cause.pretty(Cause.fail(error)), reason, url)
      }
    }),
  )
})
