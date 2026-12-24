import { Order, Schema } from 'effect'
import type { HttpClient } from 'effect/http'
import { UiSchema, type View } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { Comment, RecordUri, ThreadRef } from '#domain/Circle'
import { AppRoute } from '#routes'
import { ReplyForm } from './ReplyForm.ts'
import { Prose } from './text.ts'
import { TimeAgo } from './TimeAgo.ts'
import { VoteControl } from './VoteControl.ts'

const CommentTreeMessage = UiSchema.TaggedEnum({
  ClickedReply: { uri: RecordUri },
  ClosedReplyForm: {},
})

/** The best answers first, and the older one when they're equal. */
const byScore = Order.combineAll<Comment>([
  Order.mapInput(Order.flip(Order.Number), (comment) => comment.score),
  Order.mapInput(Order.Number, (comment) => comment.createdAt.epochMilliseconds),
])

/** Every comment of a thread, nested under what it answers. */
export const CommentTree = Html.component({
  name: 'CommentTree',
  props: Schema.Struct({
    thread: ThreadRef,
    uri: RecordUri,
    comments: Schema.Array(Comment),
    isSignedIn: Schema.Boolean,
  }),
  model: Schema.Struct({ replyingTo: Schema.NullOr(RecordUri) }),
  message: CommentTreeMessage,
}).make({
  init: () => ({ replyingTo: null }),
  update: {
    ClickedReply: ($, { uri }) =>
      $.evolve({ replyingTo: (current) => (current === uri ? null : uri) }),
    ClosedReplyForm: ($) => $.evolve({ replyingTo: null }),
  },
  view: (h, { replyingTo }) => {
    const { comments, isSignedIn, thread, uri } = h.props
    const answers = Map.groupBy(comments, ({ parent }) => parent)

    const commentView = (
      comment: Comment,
    ): View.Content<typeof CommentTreeMessage.Type, HttpClient.HttpClient> =>
      h.li
        .key(comment.uri)
        .class('pt-5')
        .children(
          // The browser's own disclosure, so folding works without a script.
          h.details.attr('open', '').children(
            h.summary
              .class('comment-summary')
              .children(
                h.span.class('font-semibold text-ink').children(comment.author.name),
                TimeAgo(h, { key: comment.uri, props: { date: comment.createdAt } }),
              ),
            h.div.class('grid gap-2 pt-1').children(
              h.div.class('max-w-prose').children(Prose(h, comment.text)),
              h.div.class('flex flex-wrap items-center gap-3').children(
                VoteControl(h, {
                  key: comment.uri,
                  props: {
                    circle: { owner: thread.owner, key: thread.key },
                    subject: comment.uri,
                    label: `comment by ${comment.author.name}`,
                    score: comment.score,
                    vote: comment.vote,
                    isSignedIn,
                  },
                }),
                isSignedIn
                  ? h.button
                      .attrs({
                        type: 'button',
                        'aria-expanded': replyingTo === comment.uri ? 'true' : 'false',
                        'aria-label': `Reply to ${comment.author.name}`,
                      })
                      .class('text-sm font-semibold text-muted hover:underline')
                      .on('click', CommentTreeMessage.ClickedReply({ uri: comment.uri }))
                      .children('Reply')
                  : h.a
                      .attr('href', AppRoute.SignIn.href())
                      .class('text-sm font-semibold text-muted hover:underline')
                      .children('Sign in to reply'),
              ),
              replyingTo === comment.uri &&
                ReplyForm(h, {
                  key: comment.uri,
                  props: {
                    thread,
                    uri,
                    replyTo: comment.uri,
                    label: `Your reply to ${comment.author.name}`,
                  },
                  onEmit: { Closed: () => CommentTreeMessage.ClosedReplyForm() },
                }),
            ),
            commentList(comment.uri),
          ),
        )
    const commentList = (parent: RecordUri | null) => {
      const replies = answers.get(parent)?.toSorted(byScore)
      return (
        replies !== undefined &&
        h.ul
          .class(parent !== null && 'mt-3 border-l-2 border-line pl-3 sm:pl-5')
          .children(replies.map(commentView))
      )
    }
    return h.div(
      comments.length === 0
        ? h.p.class('py-6 text-muted').children('No comments yet.')
        : commentList(null),
    )
  },
})
