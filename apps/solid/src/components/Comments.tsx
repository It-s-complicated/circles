import { createSignal, For, Show } from 'solid-js'
import { useSubmissions } from '@solidjs/router'

import { isSameAddress } from '@/data/address.ts'
import type { ThreadAddress } from '@/data/address.ts'
import { createComment } from '@/data/circles.ts'
import { LIMITS } from '@/data/limits.ts'
import type { Comment } from '@/server/thread.ts'

import { clearSent, Field, FormMessage, issuesFrom } from './Form.tsx'
import { ModerationButtons } from './Moderation.tsx'
import { displayName, PersonName } from './Person.tsx'
import { HiddenTag } from './Threads.tsx'
import { TimeAgo } from './TimeAgo.tsx'
import { Votes } from './Votes.tsx'

type CommentsProps = {
  comments: Comment[]
  thread: ThreadAddress
  /** Signed in, and the thread isn't closed to them. */
  canReply: boolean
  /** Owns the circle. */
  canModerate: boolean
}

/** Which comments don't show their replies. */
type Folds = {
  has: (comment: Comment) => boolean
  set: (comments: Comment[], isFolded: boolean) => void
}

/** A thread's comments, where readers can fold branches away. All are open on a new visit. */
export function Conversation(props: CommentsProps) {
  const [folded, setFolded] = createSignal<ReadonlySet<string>>(new Set())
  const folds: Folds = {
    has: ({ uri }) => folded().has(uri),
    set: (comments, isFolded) => {
      const uris = new Set(comments.map(({ uri }) => uri))
      setFolded((current) => (isFolded ? current.union(uris) : current.difference(uris)))
    },
  }
  const branches = () => props.comments.filter(({ replies }) => replies.length > 0)
  return (
    <>
      <Show when={branches().length > 0}>
        <div class="flex gap-4 text-sm">
          <button type="button" class="quiet-link" onClick={() => folds.set(branches(), true)}>
            Collapse all
          </button>
          <button type="button" class="quiet-link" onClick={() => setFolded(new Set<string>())}>
            Expand all
          </button>
        </div>
      </Show>
      <Comments
        comments={props.comments}
        thread={props.thread}
        canReply={props.canReply}
        canModerate={props.canModerate}
        folds={folds}
      />
    </>
  )
}

const countReplies = ({ replies }: Comment): number =>
  replies.reduce((sum, reply) => sum + 1 + countReplies(reply), 0)

/** Shows or hides what is below a comment. */
function FoldButton(props: { comment: Comment; folds: Folds }) {
  const isFolded = () => props.folds.has(props.comment)
  const label = () => {
    if (!isFolded()) return 'Hide replies'
    const count = countReplies(props.comment)
    return count === 1 ? 'Show 1 reply' : `Show ${count} replies`
  }
  return (
    <Show when={props.comment.replies.length > 0}>
      <button
        type="button"
        class="min-h-9 quiet-link px-1 text-sm"
        aria-expanded={isFolded() ? 'false' : 'true'}
        onClick={() => props.folds.set([props.comment], !isFolded())}
      >
        {label()}
        <Show when={props.comment.content}>
          {(content) => <span class="sr-only"> to {displayName(content().author)}</span>}
        </Show>
      </button>
    </Show>
  )
}

function Comments(props: CommentsProps & { folds: Folds }) {
  return (
    <ul class="space-y-4">
      <For each={props.comments} keyed={(comment) => comment.uri}>
        {(comment) => (
          <li>
            <CommentItem
              comment={comment()}
              thread={props.thread}
              canReply={props.canReply}
              canModerate={props.canModerate}
              folds={props.folds}
            />
          </li>
        )}
      </For>
    </ul>
  )
}

type CommentItemProps = Omit<CommentsProps, 'comments'> & { comment: Comment; folds: Folds }

function CommentItem(props: CommentItemProps) {
  const [isReplying, setReplying] = createSignal(false)
  /** Only the owner still gets the content of a hidden one. */
  const isHidden = () => props.comment.status === 'hidden'
  const canReply = () => props.canReply && !isHidden()
  return (
    <article id={props.comment.key || undefined}>
      <Show
        when={props.comment.content}
        fallback={
          <div class="flex flex-wrap items-center gap-3 text-sm text-soft">
            <p class="italic">
              {props.comment.status === 'hidden'
                ? "Hidden by the circle's owner"
                : 'Comment unavailable'}
            </p>
            <FoldButton comment={props.comment} folds={props.folds} />
          </div>
        }
      >
        {(content) => (
          <>
            <p class="text-sm text-soft">
              <PersonName person={content().author} />
              <Show when={props.comment.replyingTo}>
                {(person) => <> to {displayName(person())}</>}
              </Show>{' '}
              · <TimeAgo date={content().createdAt} />
              <Show when={isHidden()}>
                {' '}
                <HiddenTag />
              </Show>
            </p>
            <p class="mt-1 leading-relaxed text-pretty wrap-anywhere whitespace-pre-line">
              {content().text}
            </p>
            <div class="-ml-2 flex flex-wrap items-center gap-3">
              <Show when={!isHidden()}>
                <Votes
                  thread={props.thread}
                  comment={props.comment.uri}
                  score={content().score}
                  vote={content().vote}
                />
              </Show>
              <Show when={canReply()}>
                <button
                  type="button"
                  class="min-h-9 quiet-link px-1 text-sm"
                  aria-expanded={isReplying() ? 'true' : 'false'}
                  onClick={() => {
                    const isOpening = !isReplying()
                    setReplying(isOpening)
                    // The answer will appear among the replies.
                    if (isOpening) props.folds.set([props.comment], false)
                  }}
                >
                  Reply
                  <span class="sr-only"> to {displayName(content().author)}</span>
                </button>
              </Show>
              <FoldButton comment={props.comment} folds={props.folds} />
              <Show when={props.canModerate}>
                <ModerationButtons
                  thread={props.thread}
                  comment={props.comment.uri}
                  about={`the comment by ${displayName(content().author)}`}
                  actions={[isHidden() ? 'unhide' : 'hide']}
                />
              </Show>
            </div>
            <Show when={canReply() && isReplying()}>
              <div class="mt-2">
                <CommentForm
                  thread={props.thread}
                  replyTo={props.comment.uri}
                  label={`Reply to ${displayName(content().author)}`}
                  autofocus
                  onDone={() => setReplying(false)}
                />
              </div>
            </Show>
          </>
        )}
      </Show>
      <Show when={props.comment.replies.length > 0}>
        {/* Kept while it's folded, with whatever someone is typing in it. */}
        <div
          class="mt-3 border-l-2 border-line pl-3 sm:pl-5"
          hidden={props.folds.has(props.comment)}
        >
          <Comments
            folds={props.folds}
            comments={props.comment.replies}
            thread={props.thread}
            canReply={props.canReply}
            canModerate={props.canModerate}
          />
        </div>
      </Show>
    </article>
  )
}

type CommentInput = Parameters<typeof createComment>

type CommentFormProps = {
  thread: ThreadAddress
  replyTo: string | null
  label: string
  autofocus?: boolean
  onDone?: () => void
}

export function CommentForm(props: CommentFormProps) {
  let form!: HTMLFormElement
  const isOurs = ([thread, replyTo]: CommentInput) =>
    replyTo === props.replyTo && isSameAddress(thread, props.thread)
  const submissions = useSubmissions(createComment, isOurs)
  const issues = () => issuesFrom(submissions.at(-1))
  createComment.onSubmit(() => {
    for (const submission of submissions) submission.clear()
  })
  createComment.onSettled(({ error, input }) => {
    if (error || !isOurs(input)) return
    if (clearSent(form, input[2])) props.onDone?.()
  })

  return (
    <form
      ref={form}
      class="space-y-3"
      method="post"
      action={createComment.with(props.thread, props.replyTo)}
    >
      <FormMessage message={issues()['form']} />
      <Field
        name="text"
        label={props.label}
        rows={3}
        limit={LIMITS.comment}
        required
        autofocus={props.autofocus}
        issue={issues()['text']}
      />
      <button class="button button-primary">Post</button>
    </form>
  )
}
