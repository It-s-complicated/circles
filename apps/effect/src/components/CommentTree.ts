import { Order, Schema } from 'effect'
import type { HttpClient } from 'effect/http'
import { UiSchema, type View } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { Comment, CommentSort, RecordUri, ThreadRef } from '#domain/Circle'
import { AppRoute } from '#routes'
import { ModerationButtons } from './ModerationButtons.ts'
import { ReplyForm } from './ReplyForm.ts'
import { count, Prose } from './text.ts'
import { TimeAgo } from './TimeAgo.ts'
import { VoteControl } from './VoteControl.ts'

export const CommentTreeMessage = UiSchema.TaggedEnum({
  ClickedReply: { uri: RecordUri },
  ClosedReplyForm: {},
  ToggledReplies: { uri: RecordUri },
  /** Of the comments that answer the thread itself, which hides everything below them. */
  ClickedCollapseAll: { uris: Schema.Array(RecordUri) },
  ClickedExpandAll: {},
})

const oldest = Order.mapInput(
  Order.Number,
  (comment: Comment) => comment.createdAt.epochMilliseconds,
)
const orders = {
  // The older one first when they're equal.
  top: Order.combine(
    Order.mapInput(Order.flip(Order.Number), (comment: Comment) => comment.score),
    oldest,
  ),
  new: Order.flip(oldest),
  old: oldest,
}

/**
 * Every comment of a thread, nested under what it answers. Readers can fold away
 * what is below a comment. All of it is there on a new visit.
 */
export const CommentTree = Html.component({
  name: 'CommentTree',
  props: Schema.Struct({
    thread: ThreadRef,
    uri: RecordUri,
    comments: Schema.Array(Comment),
    isSignedIn: Schema.Boolean,
    /** Nobody can answer here, or only the owner and this isn't them. */
    isClosed: Schema.Boolean,
    /** Whether the viewer owns the circle. */
    isOwner: Schema.Boolean,
    sort: CommentSort,
  }),
  model: Schema.Struct({
    replyingTo: Schema.NullOr(RecordUri),
    /** The comments whose replies are hidden. */
    folded: Schema.Array(RecordUri),
  }),
  message: CommentTreeMessage,
}).make({
  init: () => ({ replyingTo: null, folded: [] }),
  update: {
    ClickedReply: ($, { uri }) =>
      $.evolve({
        replyingTo: (current) => (current === uri ? null : uri),
        // The answer will appear among the replies.
        folded: (folded) => folded.filter((other) => other !== uri),
      }),
    ClosedReplyForm: ($) => $.evolve({ replyingTo: null }),
    ToggledReplies: ($, { uri }) =>
      $.evolve({
        folded: (folded) =>
          folded.includes(uri) ? folded.filter((other) => other !== uri) : [...folded, uri],
      }),
    ClickedCollapseAll: ($, { uris }) =>
      $.evolve({ folded: (folded) => [...new Set([...folded, ...uris])] }),
    ClickedExpandAll: ($) => $.evolve({ folded: [] }),
  },
  view: (h, { folded, replyingTo }) => {
    const { comments, isClosed, isOwner, isSignedIn, sort, thread, uri } = h.props
    const answers = Map.groupBy(comments, ({ parent }) => parent)
    const countBelow = (parent: RecordUri): number =>
      (answers.get(parent) ?? []).reduce((sum, { uri }) => sum + 1 + countBelow(uri), 0)
    const branches = (answers.get(null) ?? []).filter(({ uri }) => answers.has(uri))

    const commentView = (
      comment: Comment,
    ): View.Content<typeof CommentTreeMessage.Type, HttpClient.HttpClient> => {
      const name = comment.author?.name ?? 'a hidden comment'
      return h.li
        .key(comment.uri)
        .class('pt-5')
        .children(
          h.article.children(
            h.p
              .class('flex flex-wrap items-center gap-x-2 text-sm text-muted')
              .children(
                comment.author === null
                  ? h.span.class('italic').children('Hidden by the circle’s owner')
                  : h.span.class('font-semibold text-ink').children(comment.author.name),
                TimeAgo(h, { key: comment.uri, props: { date: comment.createdAt } }),
                comment.isHidden &&
                  comment.author !== null &&
                  h.span.class('tag').children('Hidden'),
              ),
            h.div.class('grid gap-2 pt-1').children(
              comment.author !== null &&
                h.div
                  .class('max-w-prose', comment.isHidden && 'text-muted')
                  .children(Prose(h, comment.text)),
              h.div.class('flex flex-wrap items-center gap-3').children(
                !comment.isHidden &&
                  VoteControl(h, {
                    key: comment.uri,
                    props: {
                      circle: { owner: thread.owner, key: thread.key },
                      subject: comment.uri,
                      label: `comment by ${name}`,
                      score: comment.score,
                      vote: comment.vote,
                      isSignedIn,
                    },
                  }),
                !comment.isHidden &&
                  !isClosed &&
                  (isSignedIn
                    ? h.button
                        .attrs({
                          type: 'button',
                          'aria-expanded': replyingTo === comment.uri ? 'true' : 'false',
                          'aria-label': `Reply to ${name}`,
                        })
                        .class('text-sm font-semibold text-muted hover:underline')
                        .on('click', CommentTreeMessage.ClickedReply({ uri: comment.uri }))
                        .children('Reply')
                    : h.a
                        .attr('href', AppRoute.SignIn.href())
                        .class('text-sm font-semibold text-muted hover:underline')
                        .children('Sign in to reply')),
                answers.has(comment.uri) &&
                  h.button
                    .attrs({
                      type: 'button',
                      'aria-expanded': folded.includes(comment.uri) ? 'false' : 'true',
                    })
                    .class('text-sm font-semibold text-muted hover:underline')
                    .on('click', CommentTreeMessage.ToggledReplies({ uri: comment.uri }))
                    .children(
                      folded.includes(comment.uri)
                        ? `Show ${count(countBelow(comment.uri), 'reply', 'replies')}`
                        : 'Hide replies',
                      h.span.class('sr-only').children(` to ${name}`),
                    ),
                isOwner &&
                  ModerationButtons(h, {
                    key: `moderate ${comment.uri}`,
                    props: {
                      thread,
                      subject: comment.uri,
                      label: `the comment by ${name}`,
                      actions: [comment.isHidden ? 'unhide' : 'hide'],
                    },
                  }),
              ),
              replyingTo === comment.uri &&
                !comment.isHidden &&
                !isClosed &&
                ReplyForm(h, {
                  key: comment.uri,
                  props: {
                    thread,
                    uri,
                    replyTo: comment.uri,
                    label: `Your reply to ${name}`,
                  },
                  onEmit: { Closed: () => CommentTreeMessage.ClosedReplyForm() },
                }),
            ),
            commentList(comment.uri),
          ),
        )
    }
    const commentList = (parent: RecordUri | null) => {
      const replies = answers.get(parent)?.toSorted(orders[sort])
      return (
        replies !== undefined &&
        h.ul
          .class(parent !== null && 'mt-3 border-l-2 border-line pl-3 sm:pl-5')
          // Kept while it's folded, with whatever someone is typing in it.
          .attrs({ hidden: parent !== null && folded.includes(parent) ? '' : undefined })
          .children(replies.map(commentView))
      )
    }
    return h.div(
      comments.length === 0
        ? h.p.class('py-6 text-muted').children('No comments yet.')
        : [
            branches.length > 0 &&
              h.div.class('flex gap-4 pt-5 text-sm font-semibold text-muted').children(
                h.button
                  .attr('type', 'button')
                  .class('hover:underline')
                  .on(
                    'click',
                    CommentTreeMessage.ClickedCollapseAll({ uris: branches.map(({ uri }) => uri) }),
                  )
                  .children('Collapse all'),
                h.button
                  .attr('type', 'button')
                  .class('hover:underline')
                  .on('click', CommentTreeMessage.ClickedExpandAll())
                  .children('Expand all'),
              ),
            commentList(null),
          ],
    )
  },
})
