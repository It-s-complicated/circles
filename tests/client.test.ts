import { assert, describe, it } from '@effect/vitest'
import { Effect } from 'effect'
import { Story } from 'effect/ui/testing'
import { App, AppMessage } from '#/App'
import { Reload } from '#client/account'
import { CreateThread, Vote } from '#client/commands'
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

const circle = (isPrivate: boolean): Circle => ({
  ...params,
  name: 'Allotment 14',
  description: '',
  isPrivate,
  members: 2,
  threads: 1,
  isOwner: false,
  isJoined: true,
})

describe('what a page keeps', () => {
  it.effect('a draft never moves between a private circle and a public one', () =>
    Effect.gen(function* () {
      for (const started of [true, false]) {
        const page = yield* Story.make(NewThreadPage, { route: AppRoute.NewThread({ params }) })
        const type = (name: 'title' | 'text', isPrivate: boolean) =>
          page.send(NewThreadMessage.UpdatedField({ name, value: `${name} 1`, isPrivate }))
        page.loaded('circle', circle(started))
        type('title', started)
        type('text', started)
        const draft = page.model.form
        // The other kind of circle takes over the address.
        page.loaded('circle', circle(!started))
        type('text', !started)
        assert.strictEqual(page.model.form, draft)
        page.send(NewThreadMessage.SubmittedForm({ isPrivate: !started }))
        assert.isEmpty(page.pending)
        assert.include(page.model.error, 'different circle')
        page.loaded('circle', circle(started))
        page.send(NewThreadMessage.SubmittedForm({ isPrivate: started })).expectExact(CreateThread)
        page.fail(CreateThread, new CircleNotFound())
      }
    }),
  )

  it.effect('another account in this browser reloads the page', () =>
    Effect.gen(function* () {
      const app = yield* Story.make(App, {
        route: AppRoute.Everything({ search: { sort: 'new', page: 1 } }),
      })
      const session = (handle: string) => ({
        viewer: { did: `did:plc:${handle}` as const, name: `${handle}.test` },
        circles: [],
      })
      app.loaded('session', session('mara')).loaded('session', session('mara'))
      app.send(AppMessage.SawOtherTab({ account: 'did:plc:mara' }))
      assert.isEmpty(app.pending)
      app.send(AppMessage.SawOtherTab({ account: 'signed out' })).expectExact(Reload)
      app.resolve(Reload, undefined)
      app.loaded('session', session('theo')).expectExact(Reload).resolve(Reload, undefined)
    }),
  )

  it.effect('quick votes end on the last one the server took', () =>
    Effect.gen(function* () {
      const props = {
        circle: params,
        subject: 'at://did:plc:mara/garden.msg.thread/3n4gigbxs222i' as RecordUri,
        label: 'Winter rota',
        score: 1,
        vote: null,
        isSignedIn: true,
      }
      const control = yield* Story.make(VoteControl, props)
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
      // A refetch between two answers knows only the first vote.
      click('down')
      click('up')
      control.resolve(Vote, undefined)
      control.props({ ...props, vote: 'down' })
      control.resolve(Vote, undefined)
      assert.deepInclude(control.model, { vote: 'up', saved: 'up' })
    }),
  )
})
