import { createSignal, For, Show } from 'solid-js'
import { useSubmissions } from '@solidjs/router'

import { isSameAddress } from '@/data/address.ts'
import type { ThreadAddress } from '@/data/address.ts'
import { createComment } from '@/data/circles.ts'
import { LIMITS } from '@/data/limits.ts'
import type { Comment } from '@/server/thread.ts'

import { clearSent, Field, FormMessage, issuesFrom } from './Form.tsx'
import { displayName, PersonName } from './Person.tsx'
import { TimeAgo } from './TimeAgo.tsx'
import { Votes } from './Votes.tsx'

type CommentsProps = {
  comments: Comment[]
  thread: ThreadAddress
  /** Signed in, and the thread isn't locked. */
  canReply: boolean
}

export function Comments(props: CommentsProps) {
  return (
    <ul class="space-y-4">
      <For each={props.comments} keyed={(comment) => comment.uri}>
        {(comment) => (
          <li>
            <CommentItem comment={comment()} thread={props.thread} canReply={props.canReply} />
          </li>
        )}
      </For>
    </ul>
  )
}

function CommentItem(props: { comment: Comment; thread: ThreadAddress; canReply: boolean }) {
  const [isReplying, setReplying] = createSignal(false)
  return (
    <article id={props.comment.key || undefined}>
      <Show
        when={props.comment.content}
        fallback={
          <p class="text-sm text-soft italic">
            {props.comment.status === 'hidden'
              ? "Removed by the circle's owner"
              : 'Comment unavailable'}
          </p>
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
            </p>
            <p class="mt-1 leading-relaxed text-pretty wrap-anywhere whitespace-pre-line">
              {content().text}
            </p>
            <div class="-ml-2 flex flex-wrap items-center gap-3">
              <Votes
                thread={props.thread}
                comment={props.comment.uri}
                score={content().score}
                vote={content().vote}
              />
              <Show when={props.canReply}>
                <button
                  type="button"
                  class="min-h-9 quiet-link px-1 text-sm"
                  aria-expanded={isReplying() ? 'true' : 'false'}
                  onClick={() => setReplying(!isReplying())}
                >
                  Reply
                  <span class="sr-only"> to {displayName(content().author)}</span>
                </button>
              </Show>
            </div>
            <Show when={props.canReply && isReplying()}>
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
        <div class="mt-3 border-l-2 border-line pl-3 sm:pl-5">
          <Comments
            comments={props.comment.replies}
            thread={props.thread}
            canReply={props.canReply}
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
        maxlength={LIMITS.text}
        required
        autofocus={props.autofocus}
        issue={issues()['text']}
      />
      <button class="button button-primary">Post</button>
    </form>
  )
}
