import type { Accessor, ParentProps } from 'solid-js'
import {
  createContext,
  createEffect,
  createMemo,
  For,
  lazy,
  onSettled,
  Show,
  useContext,
} from 'solid-js'
import { revalidate, useBeforeLeave, useIsRouting, useLocation } from '@solidjs/router'
import Menu from '@lucide/solid/icons/menu'
import Plus from '@lucide/solid/icons/plus'

import { circlePath, signInPath } from '@/data/address.ts'
import { actions, getViewer } from '@/data/circles.ts'
import type { Viewer } from '@/data/circles.ts'

import { createLoaded } from './Loaded.tsx'
import { Emblem } from './Emblem.tsx'
import { displayName } from './Person.tsx'

// A build-time constant: production builds don't contain the switcher.
const AccountSwitcher = import.meta.env.DEV ? lazy(() => import('./AccountSwitcher.tsx')) : null

const REFRESH_INTERVAL = 60_000

// Share the shell's query so every vote button doesn't need its own refresh history.
const SignedIn = createContext<Accessor<boolean>>()

export function useSignedIn() {
  return useContext(SignedIn)
}

export function AppShell(props: ParentProps) {
  const viewer = createLoaded(getViewer, () => [])
  const account = createMemo(() => viewer()?.person.did ?? null)
  const signedIn = createMemo(() => account() !== null)
  const isRouting = useIsRouting()
  keepFresh()
  refreshAfterRefusal()
  createEffect(account, followAccount)
  sendFormsOnce()
  return (
    <div class="mx-auto flex min-h-dvh max-w-6xl flex-col px-4 sm:px-6">
      <Show when={isRouting()}>
        <div role="status" class="fixed inset-x-0 top-0 z-20 h-1 animate-pulse bg-accent">
          <span class="sr-only">Loading…</span>
        </div>
      </Show>
      {/* `external` leaves it to the browser, which moves the focus too. The router only scrolls. */}
      <a
        href="#content"
        rel="external"
        class="fixed top-2 left-2 z-10 button -translate-y-20 button-primary focus:translate-y-0"
      >
        Skip to content
      </a>
      <header class="flex min-h-16 items-center gap-3">
        <button
          type="button"
          popovertarget="menu"
          class="-ml-2 grid size-10 place-items-center rounded-full hover:bg-tint lg:hidden"
          aria-label="Menu"
        >
          <Menu class="size-5" aria-hidden="true" />
        </button>
        <a href="/" class="flex items-center gap-2 font-display text-xl font-extrabold">
          <Logo />
          Circles
        </a>
        <div class="ml-auto flex min-w-0 items-center gap-3">
          <Account viewer={viewer()} />
        </div>
      </header>
      <div class="flex grow items-start gap-8 pt-2 pb-12">
        <nav
          id="menu"
          popover
          aria-label="Circles"
          class="m-0 h-dvh w-72 max-w-[85vw] overflow-y-auto border-r border-line bg-page p-5 text-ink backdrop:bg-black/40 lg:sticky lg:top-4 lg:block lg:h-auto lg:max-h-[calc(100dvh-2rem)] lg:w-60 lg:shrink-0 lg:border-0 lg:bg-transparent lg:p-0"
        >
          <MenuLinks viewer={viewer()} />
        </nav>
        <main id="content" tabindex="-1" class="min-w-0 grow space-y-5 outline-none lg:max-w-3xl">
          <SignedIn value={signedIn}>{props.children}</SignedIn>
        </main>
      </div>
      {AccountSwitcher && <AccountSwitcher />}
    </div>
  )
}

/**
 * Someone may lose access to a private circle, or switch accounts, while pages
 * are open. Nothing that was loaded earlier is shown again without asking.
 */
function keepFresh() {
  // The router reuses data for a few seconds, and minutes when going back.
  useBeforeLeave(() => revalidate())
  onSettled(() => {
    const abort = new AbortController()
    document.addEventListener('visibilitychange', reloadData, abort)
    window.addEventListener('pageshow', reloadRestored, abort)
    const timer = setInterval(reloadData, REFRESH_INTERVAL)
    return () => {
      abort.abort()
      clearInterval(timer)
    }
  })
}

/** Nothing is loaded for a tab in the background. It catches up when someone returns to it. */
function reloadData() {
  if (document.visibilityState === 'visible') revalidate()
}

function reloadRestored(event: PageTransitionEvent) {
  if (event.persisted) window.location.reload()
}

/**
 * When something was refused, the page is out of date: the session ended, the
 * thread was locked, or the circle isn't there for the viewer any more.
 */
function refreshAfterRefusal() {
  for (const action of actions) {
    action.onSettled(({ error }) => {
      if (error) revalidate()
    })
  }
}

/** Starts over when the account changes, in every tab. Drafts and loaded pages belong to one person. */
function followAccount(did: string | null, previous?: string | null) {
  if (previous !== undefined && previous !== did) window.location.reload()
  const tabs = new BroadcastChannel('viewer')
  tabs.addEventListener('message', ({ data }) => {
    if (data !== did) window.location.reload()
  })
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- channels have none
  tabs.postMessage(did)
  return () => tabs.close()
}

/** The router marks a form while it is being sent. Pressing Enter again shouldn't send it twice. */
function sendFormsOnce() {
  onSettled(() => {
    document.addEventListener('submit', stopRepeated, true)
    return () => document.removeEventListener('submit', stopRepeated, true)
  })
}

function stopRepeated(event: SubmitEvent) {
  if (!(event.target instanceof Element) || event.target.ariaBusy !== 'true') return
  event.preventDefault()
  event.stopPropagation()
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" class="size-7 text-accent" fill="none" aria-hidden="true">
      <circle
        cx="16"
        cy="16"
        r="11"
        stroke="currentColor"
        stroke-width="5"
        stroke-linecap="round"
        stroke-dasharray="52 18"
        transform="rotate(-20 16 16)"
      />
      <circle cx="16" cy="16" r="3" fill="currentColor" />
    </svg>
  )
}

function Account(props: { viewer: Viewer | null }) {
  const location = useLocation()
  return (
    <Show
      when={props.viewer}
      fallback={
        <a class="button button-primary" href={signInPath(location.pathname)}>
          Sign in
        </a>
      }
    >
      {(viewer) => (
        <>
          <span class="truncate text-sm font-medium">{displayName(viewer().person)}</span>
          {/* A full page load, which also drops everything this page had loaded. */}
          <form method="post" action="/oauth/sign-out">
            <button class="button whitespace-nowrap">Sign out</button>
          </form>
        </>
      )}
    </Show>
  )
}

const menuLink =
  'flex min-h-10 items-center gap-3 rounded-xl px-3 font-medium hover:bg-tint aria-[current=page]:bg-tint aria-[current=page]:text-accent'

function MenuLinks(props: { viewer: Viewer | null }) {
  let list!: HTMLDivElement
  // Following a link keeps the page, so the menu has to close itself.
  const close = () => {
    const menu = list.closest<HTMLElement>('[popover]')
    if (menu?.matches(':popover-open')) menu.hidePopover()
  }
  return (
    <div ref={list} class="space-y-6" onClick={close}>
      <ul class="space-y-1">
        <li>
          <a class={menuLink} href="/">
            Home
          </a>
        </li>
        <li>
          <a class={menuLink} href="/circles">
            All circles
          </a>
        </li>
        <li>
          <a class={menuLink} href="/solid-and-effect">
            Solid and Effect
          </a>
        </li>
      </ul>
      <Show when={props.viewer}>
        {(viewer) => (
          <section>
            <h2 class="mb-1 px-3 text-sm text-soft">Your circles</h2>
            <ul class="space-y-1">
              <For
                each={viewer().circles}
                keyed={(circle) => circlePath(circle)}
                fallback={<li class="px-3 text-sm text-soft">You don't follow any yet.</li>}
              >
                {(circle) => (
                  <li>
                    <a class={menuLink} href={circlePath(circle())}>
                      <Emblem class="size-6" circleKey={circle().key} private={circle().private} />
                      <span class="min-w-0 truncate">{circle().name}</span>
                      <Show when={circle().private}>
                        <span class="sr-only">(private)</span>
                      </Show>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </section>
        )}
      </Show>
      <a class="button w-full" href="/circles/new">
        <Plus class="size-4" aria-hidden="true" />
        New circle
      </a>
    </div>
  )
}
