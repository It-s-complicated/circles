import { createMemo, Show } from 'solid-js'
import type { RouteProps } from '@solidjs/router'
import { useLocation } from '@solidjs/router'
import { defineFileRoute } from '@solidjs/router/fs'

import { useSignedIn } from '@/components/AppShell.tsx'
import { BackToCircle } from '@/components/CirclePage.tsx'
import { CommentForm, Conversation } from '@/components/Comments.tsx'
import { PerAddress } from '@/components/Form.tsx'
import { createLoaded } from '@/components/Loaded.tsx'
import { ModerationButtons } from '@/components/Moderation.tsx'
import { NotFound } from '@/components/Notice.tsx'
import { PageName } from '@/components/PageName.tsx'
import { PersonName } from '@/components/Person.tsx'
import {
  CommentSortLinks,
  countOf,
  HiddenTag,
  ThreadFlags,
  titleOf,
} from '@/components/Threads.tsx'
import { TimeAgo } from '@/components/TimeAgo.tsx'
import { Votes } from '@/components/Votes.tsx'
import { signInPath } from '@/data/address.ts'
import type { ThreadAddress } from '@/data/address.ts'
import type { ThreadView } from '@/data/circles.ts'
import { getThread } from '@/data/circles.ts'

export const route = defineFileRoute('/c/:owner/:key/t/:author/:thread', {})

export default function ThreadPage(props: RouteProps<typeof route>) {
  const location = useLocation()
  const address = createMemo(() => ({
    owner: props.params.owner,
    key: props.params.key,
    author: props.params.author,
    thread: props.params.thread,
  }))
  const view = createLoaded(getThread, () => [address(), String(location.query['sort'] ?? '')])
  return (
    <Show when={view()} fallback={<NotFound />}>
      {(found) => (
        <>
          <PageName
            kind="Thread"
            circle={found().circle.circle}
            title={`${titleOf(found().thread)} · ${found().circle.circle.name}`}
            about={found().thread.excerpt}
          />
          <BackToCircle circle={found().circle.circle} />
          <OpeningPost view={found()} address={address()} />
          <Show when={!found().thread.hidden || found().circle.isOwner}>
            <Discussion view={found()} address={address()} />
          </Show>
        </>
      )}
    </Show>
  )
}

function OpeningPost(props: { view: ThreadView; address: ThreadAddress }) {
  const isTextHidden = () =>
    !props.view.circle.isOwner && (props.view.thread.hidden || props.view.opening?.hidden)
  return (
    <article class="card p-5 sm:p-6">
      <h1 class="text-2xl leading-tight tracking-tight wrap-anywhere sm:text-3xl">
        {titleOf(props.view.thread)}
      </h1>
      <p class="mt-2 text-sm text-soft">
        <PersonName person={props.view.thread.author} /> ·{' '}
        <TimeAgo date={props.view.thread.publishedAt} />
      </p>
      <Show when={props.view.opening?.text}>
        {(text) => (
          <p class="mt-4 text-lg leading-relaxed text-pretty wrap-anywhere whitespace-pre-line">
            {text()}
          </p>
        )}
      </Show>
      <Show when={isTextHidden()}>
        <p class="mt-4 text-soft italic">Hidden by the circle's owner</p>
      </Show>
      <Show when={props.view.circle.isOwner && props.view.opening?.hidden && props.view.opening}>
        {(opening) => (
          <div class="mt-2 flex items-center gap-3">
            <HiddenTag />
            <ModerationButtons
              thread={props.address}
              post={opening().uri}
              about="the opening post"
              actions={['unhide']}
            />
          </div>
        )}
      </Show>
      <div class="mt-4 -mb-1 -ml-2 flex flex-wrap items-center gap-4">
        <Show when={!props.view.thread.hidden}>
          <PerAddress address={props.address}>
            <Votes
              thread={props.address}
              comment={null}
              score={props.view.thread.score}
              vote={props.view.thread.vote}
            />
          </PerAddress>
        </Show>
        <ThreadFlags thread={props.view.thread} />
        <Show when={props.view.circle.isOwner}>
          <ModerationButtons
            thread={props.address}
            post={null}
            about="this thread"
            actions={[
              props.view.thread.pinned ? 'unpin' : 'pin',
              props.view.thread.locked ? 'unlock' : 'lock',
              props.view.thread.hidden ? 'unhide' : 'hide',
            ]}
          />
        </Show>
      </div>
    </article>
  )
}

function Discussion(props: { view: ThreadView; address: ThreadAddress }) {
  const signedIn = useSignedIn()
  const location = useLocation()
  const isOwner = () => props.view.circle.isOwner
  /** Nobody can write in a hidden thread, and only the owner in a locked one. */
  const isClosed = () => props.view.thread.hidden || (props.view.thread.locked && !isOwner())
  return (
    <section id="comments" class="space-y-5">
      <div class="flex items-center justify-between gap-3">
        <h2 class="text-xl">{countOf(props.view.thread.commentCount, 'comment')}</h2>
        <CommentSortLinks />
      </div>
      <Show when={props.view.thread.locked}>
        <p class="card p-4 text-soft">
          {isOwner()
            ? 'This thread is locked. Only you can still write in it.'
            : 'This thread is locked. You can read it, but not reply.'}
        </p>
      </Show>
      <Show when={!isClosed()}>
        <Show
          when={signedIn()}
          fallback={
            <a class="button" href={signInPath(location.pathname)}>
              Sign in to comment
            </a>
          }
        >
          <PerAddress address={props.address}>
            <CommentForm thread={props.address} replyTo={null} label="Your comment" />
          </PerAddress>
        </Show>
      </Show>
      <PerAddress address={props.address}>
        <Conversation
          comments={props.view.comments}
          thread={props.address}
          canReply={signedIn() && !isClosed()}
          canModerate={isOwner()}
        />
      </PerAddress>
    </section>
  )
}
