import { For, Show } from 'solid-js'
import { useLocation } from '@solidjs/router'
import EyeOff from '@lucide/solid/icons/eye-off'
import Lock from '@lucide/solid/icons/lock'
import MessageCircle from '@lucide/solid/icons/message-circle'
import Pin from '@lucide/solid/icons/pin'
import type { JSX } from '@solidjs/web'

import { addressKey, circlePath, threadPath } from '@/data/address.ts'
import type { ThreadPage, ThreadSummary } from '@/server/feeds.ts'

import { Emblem } from './Emblem.tsx'
import { PersonName } from './Person.tsx'
import { TimeAgo } from './TimeAgo.tsx'
import { Votes } from './Votes.tsx'

type ThreadsProps = {
  page: ThreadPage
  /** Leaves out which circle each thread is in. */
  inCircle?: boolean
  empty: JSX.Element
}

/** A page of threads, with links to the next and previous one. */
export function Threads(props: ThreadsProps) {
  const location = useLocation()
  const pageLink = (page: number) => withQuery(location.search, { page: String(page) })
  return (
    <>
      <Show when={props.page.threads.length > 0} fallback={props.empty}>
        <ul class="space-y-3">
          <For each={props.page.threads} keyed={(thread) => thread.uri}>
            {(thread) => (
              <li>
                <ThreadCard thread={thread()} inCircle={props.inCircle} />
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={props.page.number > 1 || props.page.hasMore}>
        <nav aria-label="Pages" class="flex justify-between gap-3">
          <Show when={props.page.number > 1} fallback={<span />}>
            <a class="button" rel="prev" href={pageLink(props.page.number - 1)}>
              Previous
            </a>
          </Show>
          <Show when={props.page.hasMore}>
            <a class="button" rel="next" href={pageLink(props.page.number + 1)}>
              More threads
            </a>
          </Show>
        </nav>
      </Show>
    </>
  )
}

function ThreadCard(props: { thread: ThreadSummary; inCircle: boolean | undefined }) {
  const address = () => ({
    owner: props.thread.circle.owner.did,
    key: addressKey(props.thread.circle),
    author: props.thread.author.did,
    thread: props.thread.key,
  })
  return (
    <article class="card p-4 sm:p-5">
      <Show when={!props.inCircle}>
        <a
          class="mb-2 inline-flex items-center gap-2 text-sm font-semibold hover:text-accent"
          href={circlePath(props.thread.circle)}
        >
          <Emblem
            class="size-5"
            circleKey={props.thread.circle.key}
            private={props.thread.circle.private}
          />
          {props.thread.circle.name}
          <Show when={props.thread.circle.private}>
            <PrivateTag />
          </Show>
        </a>
      </Show>
      <h2 class="text-lg leading-snug wrap-anywhere sm:text-xl">
        <a class="hover:text-accent" href={threadPath(props.thread)}>
          {titleOf(props.thread)}
        </a>
      </h2>
      <p class="mt-1 text-sm text-soft">
        <PersonName person={props.thread.author} /> · <TimeAgo date={props.thread.publishedAt} />
      </p>
      <Show when={props.thread.excerpt}>
        <p class="mt-2 line-clamp-3 text-pretty wrap-anywhere text-soft">{props.thread.excerpt}</p>
      </Show>
      <div class="mt-3 -mb-1 -ml-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <Show when={!props.thread.hidden}>
          <Votes
            thread={address()}
            comment={null}
            score={props.thread.score}
            vote={props.thread.vote}
          />
        </Show>
        <a
          class="inline-flex min-h-9 items-center gap-1.5 quiet-link text-sm"
          href={`${threadPath(props.thread)}#comments`}
        >
          <MessageCircle class="size-4" aria-hidden="true" />
          {countOf(props.thread.commentCount, 'comment')}
        </a>
        <ThreadFlags thread={props.thread} />
      </div>
    </article>
  )
}

/** Other apps can write threads without a title. */
export const titleOf = ({ hidden, title }: ThreadSummary) =>
  title || (hidden ? 'Hidden thread' : 'Untitled thread')

export function ThreadFlags(props: { thread: ThreadSummary }) {
  return (
    <>
      <Show when={props.thread.pinned}>
        <span class="inline-flex items-center gap-1.5 text-sm font-medium text-accent">
          <Pin class="size-4" aria-hidden="true" /> Pinned
        </span>
      </Show>
      <Show when={props.thread.locked}>
        <span class="inline-flex items-center gap-1.5 text-sm font-medium text-soft">
          <Lock class="size-4" aria-hidden="true" /> Locked
        </span>
      </Show>
      {/* Without a title the page already says so. */}
      <Show when={props.thread.hidden && props.thread.title}>
        <HiddenTag />
      </Show>
    </>
  )
}

/** On what the circle's owner hid. Nobody else gets to see more than that. */
export function HiddenTag() {
  return (
    <span class="inline-flex items-center gap-1.5 align-bottom text-sm font-medium text-soft">
      <EyeOff class="size-4" aria-hidden="true" /> Hidden
    </span>
  )
}

export function PrivateTag() {
  return (
    <span class="rounded-full bg-private-tint px-2 py-0.5 text-xs font-semibold text-private">
      Private
    </span>
  )
}

export function SortLinks() {
  const location = useLocation()
  const current = () => (location.query['sort'] === 'top' ? 'top' : 'new')
  return (
    <TabLinks
      label="Sort by"
      tabs={[
        {
          name: 'New',
          href: withQuery(location.search, { sort: '' }),
          current: current() === 'new',
        },
        {
          name: 'Top',
          href: withQuery(location.search, { sort: 'top' }),
          current: current() === 'top',
        },
      ]}
    />
  )
}

/** The order of a thread's comments. It leaves the page where it is, next to the comments. */
export function CommentSortLinks() {
  const location = useLocation()
  const current = () => location.query['sort']
  return (
    <TabLinks
      label="Sort comments by"
      noscroll
      tabs={[
        {
          name: 'Top',
          href: withQuery(location.search, { sort: '' }),
          current: current() !== 'new' && current() !== 'old',
        },
        {
          name: 'New',
          href: withQuery(location.search, { sort: 'new' }),
          current: current() === 'new',
        },
        {
          name: 'Old',
          href: withQuery(location.search, { sort: 'old' }),
          current: current() === 'old',
        },
      ]}
    />
  )
}

export type Tab = { name: string; href: string; current: boolean }

export function TabLinks(props: { label: string; tabs: Tab[]; noscroll?: boolean }) {
  return (
    <nav aria-label={props.label} class="inline-flex rounded-full border border-line bg-card p-1">
      <For each={props.tabs} keyed={(tab) => tab.name}>
        {(tab) => (
          <a
            class={[
              'inline-flex min-h-8 items-center rounded-full px-3.5 text-sm font-semibold',
              tab().current ? 'bg-tint text-accent' : 'text-soft hover:text-ink',
            ]}
            href={tab().href}
            noscroll={props.noscroll}
            aria-current={tab().current ? 'true' : undefined}
          >
            {tab().name}
          </a>
        )}
      </For>
    </nav>
  )
}

/** The current query with some values changed. Changing anything but the page goes back to page one. */
export function withQuery(search: string, changes: Record<string, string>): string {
  const query = new URLSearchParams(search)
  query.delete('page')
  for (const [name, value] of Object.entries(changes)) {
    if (value) query.set(name, value)
    else query.delete(name)
  }
  return `?${query.toString()}`
}

export function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}
