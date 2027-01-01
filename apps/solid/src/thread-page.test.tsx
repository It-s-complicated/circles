import { fireEvent, screen, within } from '@solidjs/testing-library'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'

import type { ThreadView, Viewer } from './data/api.ts'
import type * as Api from './data/api.ts'

const api = vi.hoisted(() => ({
  viewer: null as Viewer | null,
  view: null as ThreadView | null,
  submitVote: vi.fn<typeof Api.submitVote>(),
  submitComment: vi.fn<typeof Api.submitComment>(),
  submitModeration: vi.fn<typeof Api.submitModeration>(),
  loadViewer: vi.fn<typeof Api.loadViewer>(),
  loadThread: vi.fn<typeof Api.loadThread>(),
}))

vi.mock('./data/api.ts', async (load) => ({
  ...(await load<typeof Api>()),
  loadViewer: api.loadViewer,
  loadThread: api.loadThread,
  submitVote: api.submitVote,
  submitComment: api.submitComment,
  submitModeration: api.submitModeration,
}))

const milo = { did: 'did:plc:milo', handle: 'milo.test' } as const
const wren = { did: 'did:plc:wren', handle: 'wren.test' } as const
const circle = { owner: milo, key: 'circle', name: 'Slow Trains', description: '', private: false }

function makeView(): ThreadView {
  return {
    circle: { circle, followers: 2, isOwner: false, isFollowing: true },
    thread: {
      uri: 'at://did:plc:milo/garden.msg.thread/thread',
      key: 'thread',
      title: 'Best station bakery?',
      excerpt: '',
      author: milo,
      circle,
      publishedAt: '2026-12-01T10:00:00.000Z',
      score: 4,
      vote: 0,
      commentCount: 1,
      pinned: false,
      locked: false,
      hidden: false,
    },
    opening: {
      uri: 'at://did:plc:milo/garden.msg.post/opening',
      text: 'I need to know.',
      hidden: false,
    },
    comments: [
      {
        uri: 'at://did:plc:wren/garden.msg.post/comment',
        key: 'comment',
        status: 'shown',
        content: {
          author: wren,
          text: 'The one with the blue awning.',
          createdAt: '2026-12-01T11:00:00.000Z',
          score: 1,
          vote: 0,
        },
        replyingTo: null,
        replies: [],
      },
    ],
  }
}

let dispose: (() => void) | undefined

async function openThread() {
  window.history.replaceState(null, '', '/c/milo.test/circle/t/milo.test/thread')
  // The router and its cache live as long as their modules. `render` has to come
  // from the same copy of Solid as the app.
  vi.resetModules()
  const [{ render }, { default: App }] = await Promise.all([
    import('@solidjs/web'),
    import('./App.tsx'),
  ])
  dispose = render(() => <App />, document.body)
  return within(await screen.findByRole('main'))
}

beforeEach(() => {
  api.viewer = { person: wren, circles: [circle] }
  api.view = makeView()
  api.loadViewer.mockReset().mockImplementation(async () => api.viewer)
  api.loadThread.mockReset().mockImplementation(async () => api.view)
  api.submitVote.mockReset().mockResolvedValue()
  api.submitComment.mockReset().mockResolvedValue()
  api.submitModeration.mockReset().mockResolvedValue()
})
afterEach(() => dispose?.())

it('shows a vote right away, and takes it back if it could not be saved', async () => {
  let fail!: (reason: Error) => void
  api.submitVote.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)))
  const main = await openThread()
  const [up] = await main.findAllByRole('button', { name: 'Vote up' })
  const [score] = main.getAllByLabelText('Score')

  fireEvent.click(up!)
  await vi.waitFor(() => expect(score).toHaveTextContent('5'))
  expect(up).toHaveAttribute('aria-pressed', 'true')

  fail(new Error('offline'))
  await vi.waitFor(() => expect(score).toHaveTextContent('4'))
  expect(main.getByRole('alert')).toHaveTextContent("Your vote wasn't saved")
})

it('says what is wrong with a comment, and keeps the text', async () => {
  // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- what the server function answers
  api.submitComment.mockImplementation(() => Promise.reject({ text: 'Write something first' }))
  const main = await openThread()
  const field = await main.findByLabelText('Your comment')
  fireEvent.input(field, { target: { value: ' ' } })
  fireEvent.click(main.getByRole('button', { name: 'Post' }))
  expect(await main.findByRole('alert')).toHaveTextContent('Write something first')
  expect(field).toHaveValue(' ')
  expect(field).toHaveAccessibleDescription('Write something first')
})

it("clears only the retried form's error, even when success returns nothing", async () => {
  // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- server validation response
  api.submitComment.mockRejectedValueOnce({ text: 'Write something first' })
  const main = await openThread()
  const comment = await main.findByLabelText('Your comment')
  fireEvent.submit(comment.closest('form')!)
  expect(await main.findByRole('alert')).toHaveTextContent('Write something first')

  fireEvent.click(main.getByRole('button', { name: /Reply/ }))
  const reply = await main.findByLabelText('Reply to @wren.test')
  fireEvent.input(reply, { target: { value: 'Agreed' } })
  fireEvent.submit(reply.closest('form')!)
  await vi.waitFor(() => expect(reply).not.toBeInTheDocument())
  expect(comment).toHaveAccessibleDescription('Write something first')

  fireEvent.input(comment, { target: { value: 'Another thought' } })
  fireEvent.submit(comment.closest('form')!)
  await vi.waitFor(() => expect(comment).toHaveValue(''))
  expect(main.queryByRole('alert')).toBeNull()
})

it('answers a comment from a form that opens focused and closes when it is done', async () => {
  const main = await openThread()
  fireEvent.click(await main.findByRole('button', { name: /Reply/ }))
  const field = await main.findByLabelText('Reply to @wren.test')
  await vi.waitFor(() => expect(field).toHaveFocus())
  fireEvent.input(field, { target: { value: 'Agreed' } })
  fireEvent.submit(field.closest('form')!)
  await vi.waitFor(() => expect(field).not.toBeInTheDocument())
  const [address, replyTo, form] = api.submitComment.mock.calls[0]!
  expect(address).toMatchObject({ owner: 'milo.test', thread: 'thread' })
  expect(replyTo).toBe('at://did:plc:wren/garden.msg.post/comment')
  expect(form.get('text')).toBe('Agreed')
})

it('sends a comment once, and keeps what was typed since', async () => {
  let finish!: () => void
  api.submitComment.mockReturnValue(new Promise((resolve) => (finish = resolve)))
  const main = await openThread()
  const field = await main.findByLabelText('Your comment')
  fireEvent.input(field, { target: { value: 'First' } })
  fireEvent.submit(field.closest('form')!)
  await vi.waitFor(() => expect(field.closest('form')).toHaveAttribute('aria-busy', 'true'))
  fireEvent.submit(field.closest('form')!)
  fireEvent.input(field, { target: { value: 'First, and second' } })
  finish()
  await vi.waitFor(() => expect(field.closest('form')).not.toHaveAttribute('aria-busy', 'true'))
  expect(api.submitComment).toHaveBeenCalledOnce()
  expect(field).toHaveValue('First, and second')
})

it('never carries a draft over to another circle', async () => {
  const main = await openThread()
  const field = await main.findByLabelText('Your comment')
  fireEvent.input(field, { target: { value: 'Between us' } })

  // Going back several pages at once can lead straight to the same kind of page.
  window.history.replaceState(null, '', '/c/milo.test/elsewhere/t/milo.test/thread')
  window.dispatchEvent(new PopStateEvent('popstate'))
  await vi.waitFor(() => expect(main.getByLabelText('Your comment')).toHaveValue(''))
  fireEvent.submit(main.getByLabelText('Your comment').closest('form')!)
  await vi.waitFor(() => expect(api.submitComment).toHaveBeenCalled())
  const [address, , form] = api.submitComment.mock.calls[0]!
  expect(address.key).toBe('elsewhere')
  expect(form.get('text')).toBe('')
})

it('ignores how a comment on another page turned out', async () => {
  let fail!: (reason: unknown) => void
  api.submitComment.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)))
  const main = await openThread()
  const field = await main.findByLabelText('Your comment')
  fireEvent.input(field, { target: { value: 'Same words' } })
  fireEvent.submit(field.closest('form')!)
  await vi.waitFor(() => expect(api.submitComment).toHaveBeenCalled())

  window.history.replaceState(null, '', '/c/milo.test/elsewhere/t/milo.test/thread')
  window.dispatchEvent(new PopStateEvent('popstate'))
  await vi.waitFor(() => expect(main.getByLabelText('Your comment')).toHaveValue(''))
  fail({ text: 'Too long' })
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(main.queryByRole('alert')).toBeNull()
})

it('shows that a thread was locked while someone was replying', async () => {
  const main = await openThread()
  fireEvent.click(await main.findByRole('button', { name: /Reply/ }))
  api.submitComment.mockImplementation(() => {
    api.view = makeView()
    api.view.thread.locked = true
    // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- what the server function answers
    return Promise.reject({ form: 'This thread is locked' })
  })
  const field = await main.findByLabelText('Reply to @wren.test')
  fireEvent.input(field, { target: { value: 'Too late' } })
  fireEvent.submit(field.closest('form')!)
  expect(await main.findByText(/You can read it, but not reply/)).toBeVisible()
  expect(main.queryByRole('textbox')).toBeNull()
})

it('drops a private circle everywhere once a page in it is refused', async () => {
  const main = await openThread()
  const menu = document.querySelector<HTMLElement>('#menu')!
  expect(await within(menu).findByText('Slow Trains')).toBeInTheDocument()
  await main.findByText('I need to know.')

  api.view = null
  api.viewer = { person: wren, circles: [] }
  fireEvent.click(main.getByRole('link', { name: 'New' }))
  expect(await main.findByRole('heading', { name: 'Nothing here for you' })).toBeVisible()
  expect(within(menu).queryByText('Slow Trains')).toBeNull()
})

it('offers no way to answer in a locked thread', async () => {
  api.view!.thread.locked = true
  const main = await openThread()
  expect(await main.findByText(/This thread is locked/)).toBeVisible()
  expect(main.queryByRole('button', { name: /Reply/ })).toBeNull()
  expect(main.queryByRole('textbox')).toBeNull()
})

it('lets the owner restore an opening post that is hidden by itself', async () => {
  api.view!.circle.isOwner = true
  api.view!.opening!.hidden = true
  const main = await openThread()
  expect(await main.findByText('I need to know.')).toBeVisible()
  fireEvent.click(main.getByRole('button', { name: /^Restore ?the opening post/ }))
  await vi.waitFor(() => expect(api.submitModeration).toHaveBeenCalled())
  expect(api.submitModeration.mock.calls[0]!.slice(1, 3)).toEqual([
    'at://did:plc:milo/garden.msg.post/opening',
    'unhide',
  ])
})

it('does not call a thread hidden because it has no title or text', async () => {
  api.view!.thread.title = ''
  api.view!.opening!.text = ''
  const main = await openThread()
  expect(await main.findByRole('heading', { name: 'Untitled thread' })).toBeVisible()
  expect(main.queryByText(/Hidden/)).toBeNull()
})

it('shows the not-found page when the thread is not there for the viewer', async () => {
  api.view = null
  const main = await openThread()
  expect(await main.findByRole('heading', { name: 'Nothing here for you' })).toBeVisible()
})

/** What coming back to the tab does. */
const comeBack = () => document.dispatchEvent(new Event('visibilitychange'))

it('keeps the page, a draft and the menu while the server is out of reach', async () => {
  const main = await openThread()
  const field = await main.findByLabelText('Your comment')
  fireEvent.input(field, { target: { value: 'Half a thought' } })

  api.loadThread.mockRejectedValue(new Error('offline'))
  api.loadViewer.mockRejectedValue(new Error('offline'))
  comeBack()
  const note = await screen.findByText(/Couldn't refresh this page/)
  expect(main.getByText('I need to know.')).toBeVisible()
  expect(field).toBeInTheDocument()
  expect(field).toHaveValue('Half a thought')
  expect(within(document.querySelector('#menu')!).getByText('Slow Trains')).toBeInTheDocument()

  api.view!.opening!.text = 'Found one since.'
  api.loadThread.mockImplementation(async () => structuredClone(api.view))
  api.loadViewer.mockImplementation(async () => api.viewer)
  fireEvent.click(within(note).getByRole('button', { name: 'Try again' }))
  expect(await main.findByText('Found one since.')).toBeVisible()
  await vi.waitFor(() => expect(note).not.toBeInTheDocument())
  expect(field).toHaveValue('Half a thought')
})

it('keeps the warning until the last stale query recovers or leaves the page', async () => {
  const main = await openThread()
  await main.findByText('I need to know.')
  api.loadThread.mockRejectedValue(new Error('offline'))
  api.loadViewer.mockRejectedValueOnce(new Error('offline'))
  comeBack()
  const note = await screen.findByText(/Couldn't refresh this page/)

  api.viewer = { person: wren, circles: [] }
  comeBack()
  const menu = within(document.querySelector('#menu')!)
  await vi.waitFor(() => expect(menu.queryByText('Slow Trains')).toBeNull())
  expect(note).toBeVisible()

  fireEvent.click(screen.getByRole('link', { name: 'New circle', hidden: true }))
  await main.findByRole('heading', { name: 'New circle' })
  await vi.waitFor(() => expect(note).not.toBeInTheDocument())
})

it('never brings back what was refused when the server is out of reach after that', async () => {
  const main = await openThread()
  await main.findByText('I need to know.')
  api.view = null
  comeBack()
  await main.findByRole('heading', { name: 'Nothing here for you' })

  api.loadThread.mockRejectedValue(new Error('offline'))
  comeBack()
  await screen.findByText(/Couldn't refresh this page/)
  expect(main.queryByText('I need to know.')).toBeNull()
  expect(main.getByRole('heading', { name: 'Nothing here for you' })).toBeVisible()
})

it('ignores an older successful refresh after a newer refusal', async () => {
  const main = await openThread()
  await main.findByText('I need to know.')
  const older = Promise.withResolvers<ThreadView | null>()
  api.loadThread.mockClear().mockReturnValueOnce(older.promise)
  comeBack()
  await vi.waitFor(() => expect(api.loadThread).toHaveBeenCalledOnce())

  api.view = null
  comeBack()
  await main.findByRole('heading', { name: 'Nothing here for you' })
  older.resolve(makeView())
  await older.promise
  api.loadThread.mockRejectedValue(new Error('offline'))
  comeBack()
  await screen.findByText(/Couldn't refresh this page/)
  expect(main.queryByText('I need to know.')).toBeNull()
  expect(main.getByRole('heading', { name: 'Nothing here for you' })).toBeVisible()
})

it('never shows one order of comments as another', async () => {
  const main = await openThread()
  await main.findByText('I need to know.')
  const offline = new Error('offline')
  api.loadThread.mockRejectedValue(offline)
  const logged = vi.spyOn(console, 'error').mockReturnValue()
  try {
    fireEvent.click(main.getByRole('link', { name: 'New' }))
    expect(await main.findByRole('heading', { name: "That didn't work" })).toBeVisible()
    expect(main.queryByText('I need to know.')).toBeNull()
    expect(logged).toHaveBeenCalled()
    for (const call of logged.mock.calls) expect(call).toEqual([offline])
  } finally {
    logged.mockRestore()
  }
})

it('says nothing about a page that was left before its refresh failed', async () => {
  const main = await openThread()
  await main.findByText('I need to know.')
  let fail!: (reason: Error) => void
  api.loadThread.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)))
  api.loadThread.mockClear()
  comeBack()
  await vi.waitFor(() => expect(api.loadThread).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('link', { name: 'New circle', hidden: true }))
  await main.findByRole('heading', { name: 'New circle' })

  fail(new Error('offline'))
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(screen.queryByText(/Couldn't refresh this page/)).toBeNull()
})

it('says how much room is left in a long comment, until it is sent', async () => {
  const main = await openThread()
  const field = await main.findByLabelText('Your comment')
  const type = (length: number) => fireEvent.input(field, { target: { value: 'a'.repeat(length) } })
  type(8_999)
  expect(field).not.toHaveAccessibleDescription()
  type(9_999)
  await vi.waitFor(() => expect(field).toHaveAccessibleDescription('1 character left'))
  type(10_002)
  await vi.waitFor(() => expect(field).toHaveAccessibleDescription('2 characters too many'))
  type(10_000)
  fireEvent.submit(field.closest('form')!)
  await vi.waitFor(() => expect(field).toHaveValue(''))
  await vi.waitFor(() => expect(field).not.toHaveAccessibleDescription())
})

it('folds branches away, and keeps them and a draft that way in another order', async () => {
  const [comment] = api.view!.comments
  const reply = (key: string, replies: ThreadView['comments'] = []) => ({
    ...comment!,
    uri: `at://did:plc:wren/garden.msg.post/${key}` as const,
    key,
    content: { ...comment!.content!, text: `Reply ${key}` },
    replies,
  })
  api.view!.comments = [{ ...comment!, replies: [reply('one', [reply('two')]), reply('three')] }]
  api.loadThread.mockImplementation(async () => structuredClone(api.view))
  const main = await openThread()
  const deepest = await main.findByText('Reply two')
  expect(deepest).toBeVisible()
  const branch = within(deepest.closest('article')!)
  fireEvent.click(branch.getByRole('button', { name: /^Reply/ }))
  const draft = await branch.findByRole('textbox')
  fireEvent.input(draft, { target: { value: 'Half an answer' } })

  fireEvent.click(main.getAllByRole('button', { name: /Hide replies/ })[0]!)
  const show = await main.findByRole('button', { name: /^Show 3 replies/ })
  expect(deepest).not.toBeVisible()
  expect(main.getByText('The one with the blue awning.')).toBeVisible()

  const [top] = api.view!.comments
  api.view!.comments = [reply('four'), { ...top!, replies: top!.replies.toReversed() }]
  fireEvent.click(main.getByRole('link', { name: 'Old' }))
  await main.findByText('Reply four')
  expect(api.loadThread).toHaveBeenLastCalledWith(expect.anything(), 'old')
  expect(main.getAllByText(/^Reply (?:one|three)$/).map((text) => text.textContent)).toEqual([
    'Reply three',
    'Reply one',
  ])
  expect(show).toBeInTheDocument()
  expect(deepest).toBeInTheDocument()
  expect(deepest).not.toBeVisible()
  expect(draft).toHaveValue('Half an answer')

  // The page also loads itself again.
  api.view!.comments[1]!.replies[1]!.replies = [reply('two'), reply('five')]
  comeBack()
  await main.findByText('Reply five')
  expect(deepest).not.toBeVisible()
  fireEvent.click(main.getByRole('button', { name: 'Expand all' }))
  await vi.waitFor(() => expect(deepest).toBeVisible())
  expect(draft).toBeVisible()
  expect(draft).toHaveValue('Half an answer')

  fireEvent.click(main.getByRole('button', { name: 'Collapse all' }))
  await vi.waitFor(() => expect(main.getByText('Reply three')).not.toBeVisible())
  // Answering opens the branch that the answer will be in.
  const first = within(main.getByText('The one with the blue awning.').closest('article')!)
  fireEvent.click(first.getAllByRole('button', { name: /^Reply/ })[0]!)
  await vi.waitFor(() => expect(main.getByText('Reply three')).toBeVisible())
})

it('looks for news every minute, but not in a background tab', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const visibility = vi.spyOn(document, 'visibilityState', 'get')
  try {
    const main = await openThread()
    const field = await main.findByLabelText('Your comment')
    fireEvent.input(field, { target: { value: 'Half a thought' } })
    api.view!.opening!.text = 'Found one since.'
    api.loadThread.mockClear().mockImplementation(async () => structuredClone(api.view))

    visibility.mockReturnValue('hidden')
    vi.advanceTimersByTime(180_000)
    expect(api.loadThread).not.toHaveBeenCalled()

    visibility.mockReturnValue('visible')
    vi.advanceTimersByTime(60_000)
    expect(await main.findByText('Found one since.')).toBeVisible()
    expect(field).toHaveValue('Half a thought')

    api.view = null
    vi.advanceTimersByTime(60_000)
    expect(await main.findByRole('heading', { name: 'Nothing here for you' })).toBeVisible()
    expect(main.queryByText('Found one since.')).toBeNull()
  } finally {
    visibility.mockRestore()
    vi.useRealTimers()
  }
})

it('lets only the owner of the circle hide something, and restore it', async () => {
  const readers = await openThread()
  await readers.findByText('I need to know.')
  expect(readers.queryByRole('button', { name: /^(?:Hide|Lock|Pin)/ })).toBeNull()
  dispose?.()

  api.view!.circle.isOwner = true
  const [comment] = api.view!.comments
  api.loadThread.mockImplementation(async () => structuredClone(api.view))
  api.submitModeration.mockImplementation(async () => {
    comment!.status = 'hidden'
  })
  const main = await openThread()
  fireEvent.click(await main.findByRole('button', { name: /^Hide ?the comment by/ }))
  const restore = await main.findByRole('button', { name: /^Restore ?the comment by/ })
  expect(api.submitModeration.mock.lastCall?.slice(1, 3)).toEqual([comment!.uri, 'hide'])
  expect(main.getByText('The one with the blue awning.')).toBeVisible()
  expect(main.getByText('Hidden')).toBeVisible()
  expect(main.queryByRole('button', { name: /^Reply/ })).toBeNull()

  api.submitModeration.mockRejectedValue(new Error('offline'))
  fireEvent.click(restore)
  expect(await main.findByRole('alert')).toBeVisible()
})

it('says that something was hidden, and that a thread is locked', async () => {
  api.view!.thread.locked = true
  api.view!.comments[0]!.status = 'hidden'
  api.view!.comments[0]!.content = null
  const main = await openThread()
  expect(await main.findByText("Hidden by the circle's owner")).toBeVisible()
  expect(main.getByText('This thread is locked. You can read it, but not reply.')).toBeVisible()
  expect(main.queryByRole('textbox')).toBeNull()
  dispose?.()

  api.view!.circle.isOwner = true
  const owners = await openThread()
  expect(await owners.findByLabelText('Your comment')).toBeVisible()
})
