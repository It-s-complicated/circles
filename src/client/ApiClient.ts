import { Context, Layer } from 'effect'
import { HttpApiClient } from 'effect/http-api'
import { Api } from '#domain/Api'

/**
 * The app's own API. URLs are relative: the browser resolves them against the
 * page, and a server render uses a client that belongs to that one request.
 */
export class ApiClient extends Context.Service<ApiClient, HttpApiClient.ForApi<typeof Api>>()(
  'circles-effect/client/ApiClient',
) {
  static readonly layer = Layer.effect(ApiClient, HttpApiClient.make(Api))
}
