import { Effect, Layer } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { Api, CrossOriginRequest, CurrentViewer, ViewerSession } from '#domain/Api'
import { Circles } from './Circles.ts'
import { Sessions } from './Sessions.ts'
import { Settings } from './Settings.ts'

/**
 * Works out who is asking. A request that can change something has to come from
 * this app's own pages: SameSite=Lax lets other subdomains send the cookie.
 */
const ViewerSessionLayer = Layer.effect(
  ViewerSession,
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const { publicUrl } = yield* Settings
    return ViewerSession.of(
      Effect.fn(function* (httpEffect) {
        const request = yield* HttpServerRequest.HttpServerRequest
        if (request.method !== 'GET' && request.headers['origin'] !== publicUrl) {
          return yield* new CrossOriginRequest()
        }
        return yield* Effect.provideService(httpEffect, CurrentViewer, yield* sessions.viewer)
      }),
    )
  }),
)

const CirclesHandlers = HttpApiBuilder.group(
  Api,
  'circles',
  Effect.fn(function* (handlers) {
    const circles = yield* Circles
    return handlers.handleAll({
      session: Effect.fn(function* () {
        const viewer = yield* CurrentViewer
        if (viewer === null) return { viewer, circles: [] }
        const visible = yield* circles.list(viewer)
        return {
          viewer,
          circles: visible.filter((circle) => circle.isFollowing || circle.isPrivate),
        }
      }),
      feed: ({ query }) =>
        CurrentViewer.pipe(Effect.flatMap((viewer) => circles.feed(viewer, query))),
      list: () => CurrentViewer.pipe(Effect.flatMap((viewer) => circles.list(viewer))),
      create: ({ payload }) =>
        CurrentViewer.pipe(Effect.flatMap((viewer) => circles.create(viewer, payload))),
      get: ({ params }) =>
        CurrentViewer.pipe(Effect.flatMap((viewer) => circles.get(viewer, params))),
      threads: ({ params, query }) =>
        CurrentViewer.pipe(Effect.flatMap((viewer) => circles.threads(viewer, params, query))),
      follow: ({ params, query }) =>
        CurrentViewer.pipe(
          Effect.flatMap((viewer) =>
            circles.setFollowing(viewer, params, { ...query, follow: true }),
          ),
        ),
      unfollow: ({ params, query }) =>
        CurrentViewer.pipe(
          Effect.flatMap((viewer) =>
            circles.setFollowing(viewer, params, { ...query, follow: false }),
          ),
        ),
      vote: ({ params, payload }) =>
        CurrentViewer.pipe(Effect.flatMap((viewer) => circles.vote(viewer, params, payload))),
      createThread: ({ params, payload }) =>
        CurrentViewer.pipe(
          Effect.flatMap((viewer) => circles.createThread(viewer, params, payload)),
        ),
      thread: ({ params }) =>
        CurrentViewer.pipe(Effect.flatMap((viewer) => circles.thread(viewer, params))),
      comment: ({ params, payload }) =>
        CurrentViewer.pipe(
          Effect.flatMap((viewer) => circles.comment(viewer, params, payload)),
          Effect.map((uri) => ({ uri })),
        ),
      moderate: ({ params, payload }) =>
        CurrentViewer.pipe(Effect.flatMap((viewer) => circles.moderate(viewer, params, payload))),
      members: ({ params }) =>
        CurrentViewer.pipe(Effect.flatMap((viewer) => circles.members(viewer, params))),
      addMember: ({ params }) =>
        CurrentViewer.pipe(
          Effect.flatMap((viewer) => circles.setMember(viewer, params, params.member, true)),
        ),
      removeMember: ({ params }) =>
        CurrentViewer.pipe(
          Effect.flatMap((viewer) => circles.setMember(viewer, params, params.member, false)),
        ),
    })
  }),
)

const SystemHandlers = HttpApiBuilder.group(Api, 'system', (handlers) =>
  Effect.succeed(
    handlers.handleAll({ health: () => Effect.succeed({ service: 'circles-effect' as const }) }),
  ),
)

export const ApiRoutes = HttpApiBuilder.layer(Api).pipe(
  Layer.provide([CirclesHandlers, SystemHandlers]),
  Layer.provide(ViewerSessionLayer),
)
