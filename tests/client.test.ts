import { assert, describe, it } from '@effect/vitest'
import { Effect } from 'effect'
import { Component } from 'effect/ui'
import { Story } from 'effect/ui/testing'
import { App, AppMessage } from '#/App'
import { Reload } from '#client/account'
import { CreateThread, RefetchAll, Vote } from '#client/commands'
import { VoteControl, VoteMessage } from '#components/VoteControl'
import {
  type Circle,
  CircleNotFound,
  PdsUnavailable,
  RecordKey,
  type RecordUri,
} from '#domain/Circle'
import { NewThreadMessage, NewThreadPage } from '#pages/NewThreadPage'
import { AppRoute } from '#routes'

const params = { owner: 'mara.test', key: RecordKey.make('3n4egb4x2222i') }

const circle = (isPrivate: boolean, key = params.key): Circle => ({
  owner: params.owner,
  key,
  name: 'Allotment 14',
  description: '',
  isPrivate,
  members: 2,
  threads: 1,
  isOwner: false,
  isJoined: true,
})

const session = (handle: string, ...keys: ReadonlyArray<string>) => ({
  viewer: { did: `did:plc:${handle}` as const, name: `${handle}.test` },
  circles: keys.map((key) => circle(true, RecordKey.make(key))),
})

describe('what a page keeps', () => {
  it.effect('a draft for a private circle is never sent as a public one', () =>
    Effect.gen(function* () {
      const page = yield* Story.make(NewThreadPage, { route: AppRoute.NewThread({ params }) })
      page.loaded('circle', circle(true))
      for (const name of ['title', 'text'] as const) {
        page.send(NewThreadMessage.UpdatedField({ name, value: 'Secret', isPrivate: true }))
      }
      // A public circle takes over the address.
      page.loaded('circle', circle(false))
      page.send(NewThreadMessage.UpdatedField({ name: 'text', value: 'More', isPrivate: false }))
      page.send(NewThreadMessage.SubmittedForm({ isPrivate: false })).expectExact(CreateThread)
      assert.deepNestedInclude(page.pending[0]?.command.args, { 'payload.isPrivate': true })
      page.fail(CreateThread, new CircleNotFound())
      assert.strictEqual(page.model.error, "This isn't available any more.")
    }),
  )

  it.effect('losing a private circle or the account clears what is on screen', () =>
    Effect.gen(function* () {
      const app = yield* Story.make(App, {
        route: AppRoute.Everything({ search: { sort: 'new', page: 1 } }),
      })
      app.loaded('session', session('mara', 'a', 'b'))
      app.loaded('session', session('mara', 'a', 'b', 'c'))
      assert.isEmpty(app.pending)
      app.loaded('session', session('mara', 'a', 'c')).expectExact(RefetchAll)
      app.resolve(RefetchAll, Component.noop)
      app.send(AppMessage.SawOtherTab({ account: 'did:plc:mara' }))
      assert.isEmpty(app.pending)
      app.send(AppMessage.SawOtherTab({ account: 'signed out' })).expectExact(Reload)
      app.resolve(Reload, undefined)
      app.loaded('session', session('theo')).expectExact(Reload).resolve(Reload, undefined)
    }),
  )

  it.effect('quick votes end on the last one the server took', () =>
    Effect.gen(function* () {
      const control = yield* Story.make(VoteControl, {
        circle: params,
        subject: 'at://did:plc:mara/garden.msg.thread/3n4gigbxs222i' as RecordUri,
        label: 'Winter rota',
        score: 1,
        vote: null,
        isSignedIn: true,
      })
      const click = (direction: 'up' | 'down') =>
        control.send(VoteMessage.ClickedVote({ direction }))
      click('up')
      click('down')
      click('up')
      control.fail(Vote, new PdsUnavailable()).resolve(Vote, undefined).resolve(Vote, undefined)
      assert.deepInclude(control.model, { vote: 'up', saved: 'up', error: null })
      click('down').fail(Vote, new PdsUnavailable())
      assert.deepInclude(control.model, { vote: 'up', saved: 'up' })
      assert.isNotNull(control.model.error)
    }),
  )
})
