import { describe, it } from '@effect/vitest'
import { DateTime, Effect } from 'effect'
import { HttpApiClientError } from 'effect/http-api'
import { HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'
import {
  type Circle,
  CircleNotFound,
  PdsUnavailable,
  RecordKey,
  type RecordUri,
  type Thread,
  type ThreadDetail,
} from '#domain/Circle'
import { CirclePage } from '#pages/CirclePage'
import { PageEvents } from '#pages/events'
import { ThreadPage } from '#pages/ThreadPage'
import { AppRoute } from '#routes'

const params = { owner: 'mara.test', key: RecordKey.make('3n4egb4x2222i') }
const mara = { did: 'did:plc:mara', name: 'mara.test' } as const
const circle: Circle = {
  ...params,
  uri: 'at:space/did:plc:mara/circle/one',
  name: 'Allotment 14',
  description: '',
  isPrivate: true,
  followers: 2,
  threads: 1,
  isOwner: false,
  isFollowing: true,
}
const rkey = RecordKey.make('3n4gigbxs222i')
const thread: Thread = {
  uri: 'at://did:plc:mara/garden.msg.thread/3n4gigbxs222i' as RecordUri,
  rkey,
  circle,
  title: 'Winter rota',
  text: 'Who has the key?',
  author: mara,
  createdAt: DateTime.makeUnsafe('2026-12-01T10:00:00.000Z'),
  score: 1,
  vote: null,
  comments: 0,
  hiddenOpening: null,
  isHidden: false,
  isLocked: false,
  isPinned: false,
}
const detail: ThreadDetail = { circle, thread, comments: [] }

const content = Locator.text('Who has the key?')
const note = Locator.text("Couldn't refresh this page. It shows what was here before.")

/** What a proxy with nothing behind it makes of a request. */
const noServer = new HttpApiClientError.HttpApiClientError({ kind: 'StatusCodeError', status: 503 })

describe('a page that is refreshed', () => {
  it.effect('stays while the server is out of reach, and says so', () =>
    Effect.gen(function* () {
      const route = AppRoute.Thread({
        params: { ...params, author: mara.name, rkey },
        search: { sort: 'top' },
      })
      const page = yield* HtmlScene.make(ThreadPage, { route, isSignedIn: true })
      page.loaded('detail', detail).expect(content).toExist().expect(note).toBeAbsent()
      for (const error of [noServer, new PdsUnavailable()]) {
        page.loadFailed('detail', error).expect(content).toExist().expect(note).toExist()
      }
      page.loaded('detail', detail).expect(content).toExist().expect(note).toBeAbsent()
    }),
  )

  it.effect('never brings back what was refused', () =>
    Effect.gen(function* () {
      const route = AppRoute.Thread({
        params: { ...params, author: mara.name, rkey },
        search: { sort: 'top' },
      })
      const page = yield* HtmlScene.make(ThreadPage, { route, isSignedIn: true })
      page
        .loaded('detail', detail)
        .loadFailed('detail', new CircleNotFound())
        .emitted(PageEvents.Missed())
      page.expect(content).toBeAbsent()
      page.loadFailed('detail', new PdsUnavailable())
      page.expect(content).toBeAbsent().expect(note).toBeAbsent()
    }),
  )

  it.effect('never brings back the threads of a circle that refused them', () =>
    Effect.gen(function* () {
      const route = AppRoute.Circle({ params, search: { sort: 'new', page: 1 } })
      const page = yield* HtmlScene.make(CirclePage, { route, isSignedIn: true })
      page.loaded('circle', circle).loaded('threads', { threads: [thread], hasMore: false })
      page.expect(content).toExist()
      page.loadFailed('threads', new CircleNotFound()).expect(content).toBeAbsent()
      page.loadFailed('threads', new PdsUnavailable()).expect(content).toBeAbsent()
    }),
  )
})
