import { assert, describe, it, layer } from '@effect/vitest'
import { DateTime, Effect, Layer } from 'effect'
import { FetchHttpClient } from 'effect/http'
import { HtmlLocator, HtmlPlay, HtmlScene } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'
import { CommentTree } from '#components/CommentTree'
import { type Comment, type CommentSort, RecordKey, type RecordUri } from '#domain/Circle'

const mara = { did: 'did:plc:mara', name: 'mara.test' } as const
const uriOf = (name: string) => `at://did:plc:mara/garden.msg.post/${name}` as RecordUri

const comment = (name: string, minute: number, score: number, parent?: string): Comment => ({
  uri: uriOf(name),
  parent: parent === undefined ? null : uriOf(parent),
  // Each has its own, to tell their buttons apart.
  author: { did: 'did:plc:mara', name: `${name}.test` },
  text: `[${name}]`,
  createdAt: DateTime.makeUnsafe(`2026-12-01T10:0${minute}:00.000Z`),
  score,
  vote: null,
  isHidden: false,
})
const comments = [
  comment('first', 1, 1),
  comment('second', 2, 5),
  comment('third', 3, 1),
  comment('first-a', 4, 0, 'first'),
  comment('first-b', 5, 2, 'first'),
  comment('deep', 6, 0, 'first-b'),
]
const props = (sort: CommentSort, more: ReadonlyArray<Comment> = []) => ({
  thread: {
    owner: mara.name,
    key: RecordKey.make('3n4egb4x2222i'),
    author: mara.name,
    rkey: RecordKey.make('3n4gigbxs222i'),
  },
  uri: uriOf('thread'),
  comments: [...comments, ...more],
  isSignedIn: true,
  isClosed: false,
  isOwner: false,
  sort,
})

describe('the comments of a thread', () => {
  it.effect.each([
    ['top', '[second][first][first-b][deep][first-a][third]'],
    ['new', '[third][second][first][first-b][deep][first-a]'],
    ['old', '[first][first-a][first-b][deep][second][third]'],
  ] as const)('are in the same order at every level: %s', ([sort, order]) =>
    Effect.gen(function* () {
      const tree = yield* HtmlScene.make(CommentTree, props(sort))
      const shown = Locator.textOf(tree.root).match(/\[[^\]]+\]/g) ?? []
      assert.strictEqual(shown.join(''), order)
    }),
  )

  it.effect('fold away below a comment, and stay that way in another order', () =>
    Effect.gen(function* () {
      const tree = yield* HtmlScene.make(CommentTree, props('top'))
      const isHidden = (name: string, hidden: boolean) => {
        const branch = Locator.inside(Locator.attr('hidden'), Locator.text(`[${name}]`))
        const found = tree.expect(branch)
        if (hidden) found.toExist()
        else found.toBeAbsent()
      }
      isHidden('deep', false)
      tree.click('Hide replies to first.test')
      isHidden('first-a', true)
      isHidden('deep', true)
      isHidden('first', false)
      tree.props(props('old'))
      isHidden('deep', true)
      tree.click('Show 3 replies to first.test')
      isHidden('deep', false)
      tree.click('Collapse all')
      isHidden('deep', true)
      tree.click('Expand all')
      isHidden('deep', false)
    }),
  )
})

// A play also renders what is inside a component, here the form with the draft.
const Browser = Layer.merge(TestHost.layer(), FetchHttpClient.layer)

layer(Browser)('a draft among the comments', (it) => {
  it.effect('stays while they fold, change their order and refresh', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommentTree, props('top'))
      const field = HtmlLocator.label('Your reply to deep.test')
      const hasDraft = play.expect(field).toHaveValue('Half an answer')
      yield* play.click(HtmlLocator.role('button', { name: 'Reply to deep.test' }))
      yield* play.type(field, 'Half an answer')
      yield* play.click('Hide replies to first.test')
      play.root.setProps(props('old'))
      yield* hasDraft
      play.root.setProps(props('old', [comment('first-c', 7, 0, 'first')]))
      yield* hasDraft
      yield* play.click('Show 4 replies to first.test')
      yield* hasDraft
    }),
  )

  it.effect('has nowhere to go once the owner locks the thread', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CommentTree, props('top'))
      const field = HtmlLocator.label('Your reply to deep.test')
      yield* play.click(HtmlLocator.role('button', { name: 'Reply to deep.test' }))
      yield* play.expect(field).toExist()
      play.root.setProps({ ...props('top'), isClosed: true })
      yield* play.expect(field).toBeAbsent()
    }),
  )
})
