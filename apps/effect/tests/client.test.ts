import { assert, describe, it } from '@effect/vitest'
import { Effect } from 'effect'
import { Story } from 'effect/ui/testing'
import { App, AppMessage } from '#/App'
import { Reload } from '#client/account'
import { CreateCircle, CreateThread, Vote } from '#client/commands'
import { VoteControl, VoteMessage } from '#components/VoteControl'
import {
  type Circle,
  CircleNotFound,
  PdsUnavailable,
  RecordKey,
  type RecordUri,
} from '#domain/Circle'
import { NewCircleMessage, NewCirclePage } from '#pages/NewCirclePage'
import { NewThreadMessage, NewThreadPage } from '#pages/NewThreadPage'
import { AppRoute } from '#routes'

const params = { owner: 'mara.test', key: RecordKey.make('3n4egb4x2222i') }

const circle = (uri: string): Circle => ({
  ...params,
  uri,
  name: 'Allotment 14',
  description: '',
  isPrivate: true,
  followers: 2,
  threads: 1,
  isOwner: false,
  isFollowing: true,
})

describe('what a page keeps', () => {
  it.effect('a draft never moves to another circle at the same address', () =>
    Effect.gen(function* () {
      const page = yield* Story.make(NewThreadPage, { route: AppRoute.NewThread({ params }) })
      const type = (name: 'title' | 'text', circle: string) =>
        page.send(NewThreadMessage.UpdatedField({ name, value: `${name} 1`, circle }))
      page.loaded('circle', circle('one'))
      type('title', 'one')
      type('text', 'one')
      const draft = page.model.form
      page.loaded('circle', circle('other'))
      type('text', 'other')
      assert.strictEqual(page.model.form, draft)
      page.send(NewThreadMessage.SubmittedForm({ circle: 'other' }))
      assert.isEmpty(page.pending)
      assert.include(page.model.error, 'different circle')
      page.loaded('circle', circle('one'))
      page.send(NewThreadMessage.SubmittedForm({ circle: 'one' })).expectExact(CreateThread)
      page.fail(CreateThread, new CircleNotFound())
    }),
  )

  it.effect('a circle is only created once someone chose who can see it', () =>
    Effect.gen(function* () {
      const page = yield* Story.make(NewCirclePage, {})
      page.send(NewCircleMessage.UpdatedField({ name: 'name', value: 'Night swimmers' }))
      page.send(NewCircleMessage.SubmittedForm())
      assert.isEmpty(page.pending)
      assert.isTrue(page.model.isChoiceMissing)
      page.send(NewCircleMessage.SelectedVisibility({ isPrivate: true }))
      assert.isFalse(page.model.isChoiceMissing)
      page.send(NewCircleMessage.SubmittedForm())
      page.expectExact(CreateCircle)
      page.fail(CreateCircle, new PdsUnavailable())
    }),
  )

  it.effect('another account in this browser reloads the page', () =>
    Effect.gen(function* () {
      const app = yield* Story.make(App, {
        route: AppRoute.Public({ search: { sort: 'new', page: 1 } }),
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
      // What another tab voted meanwhile is what a failure goes back to.
      click('down')
      control.props({ ...props, vote: null }).fail(Vote, new PdsUnavailable())
      assert.deepInclude(control.model, { vote: null, saved: null })
    }),
  )
})
