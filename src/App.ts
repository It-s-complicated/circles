import { Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Router, UiSchema } from 'effect/ui'
import { Html, HtmlHead } from 'effect/ui/html'
import type { Circle } from './domain/Circle.ts'
import { Reload, watchTabs } from './client/account.ts'
import { ApiClient } from './client/ApiClient.ts'
import { RefetchAll } from './client/commands.ts'
import { GetSession } from './client/queries.ts'
import { CircleMark, Icon, Wordmark } from './components/marks.ts'
import { Loading, NotFound } from './components/states.ts'
import { circleHref } from './components/threads.ts'
import { CirclePage } from './pages/CirclePage.ts'
import { CirclesPage } from './pages/CirclesPage.ts'
import { FeedPage } from './pages/FeedPage.ts'
import { MembersPage } from './pages/MembersPage.ts'
import { NewCirclePage } from './pages/NewCirclePage.ts'
import { NewThreadPage } from './pages/NewThreadPage.ts'
import { SignInPage } from './pages/SignInPage.ts'
import { ThreadPage } from './pages/ThreadPage.ts'
import { AppRoute } from './routes.ts'

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ToggledMenu: { open: Schema.Boolean },
  MissedPage: {},
  /** A fresh answer about who is signed in and which private circles they can see. */
  LoadedSession: { account: Schema.String, privateCircles: Schema.Array(Schema.String) },
  /** Another tab shows this account. */
  SawOtherTab: { account: Schema.String },
})

const AppNoDeps = Html.component({
  name: 'App',
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({
    route: AppRoute,
    isMenuOpen: Schema.Boolean,
    /** The server answers with 404 when this is set after its render. */
    isMissing: Schema.Boolean,
    /** What the page was loaded for, once known. */
    account: Schema.NullOr(Schema.String),
    privateCircles: Schema.Array(Schema.String),
  }),
  message: AppMessage,
  queries: {
    session: {
      query: GetSession,
      args: () => ({}),
      onChange: (result) =>
        AsyncResult.isSuccess(result)
          ? AppMessage.LoadedSession({
              account: result.value.viewer?.did ?? 'signed out',
              privateCircles: result.value.circles.flatMap((circle) =>
                circle.isPrivate ? [`${circle.owner}/${circle.key}`] : [],
              ),
            })
          : undefined,
    },
  },
}).make({
  init: ($) => ({
    route: $.props.route,
    isMenuOpen: false,
    isMissing: $.props.route._tag === 'NotFound',
    account: null,
    privateCircles: [],
  }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route, isMenuOpen: false, isMissing: false }),
    ToggledMenu: ($, { open }) => $.evolve({ isMenuOpen: open }),
    MissedPage: ($) => $.evolve({ isMissing: true }),
    LoadedSession: ($, { account, privateCircles }) => {
      if ($.model.account !== null && $.model.account !== account) {
        return $.run(Reload.make().pipe(Command.asNoop))
      }
      const next = $.evolve({ account, privateCircles })
      return $.model.privateCircles.every((circle) => privateCircles.includes(circle))
        ? next
        : next.run(RefetchAll.make().pipe(Command.asNoop))
    },
    SawOtherTab: ($, { account }) =>
      $.model.account === account ? $.model : $.run(Reload.make().pipe(Command.asNoop)),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    model.account !== null &&
      watchTabs(model.account, (account) => AppMessage.SawOtherTab({ account })),
  ],
  head: ({ model: { route } }) => [
    Head.titleTemplate((title) => `${title} · Circles`),
    // Pages with a name of their own replace this.
    Head.title(route._tag === 'NotFound' ? 'Nothing here · Circles' : 'Sign in · Circles'),
    HtmlHead.lang('en'),
    HtmlHead.meta({ name: 'robots', content: 'noindex' }),
  ],
  view: (h, { isMenuOpen, route }) => {
    const session = h.queries.session
    // Also when the latest refetch failed: that says nothing about the account,
    // and showing the page as signed out would throw away what someone is typing.
    const { circles, viewer } = Option.getOrElse(AsyncResult.value(session), () => ({
      circles: [],
      viewer: null,
    }))
    const isSignedIn = viewer !== null
    const key = AppRoute.printPath(route)
    const missed = { Missed: () => AppMessage.MissedPage() }

    const link = (href: string, label: string, isCurrent: boolean) =>
      h.li.key(href).children(
        h.a
          .attrs({ href, 'aria-current': isCurrent ? 'page' : undefined })
          .class('nav-link')
          .children(label),
      )
    const circleLink = (circle: Circle) => {
      const isCurrent =
        'params' in route &&
        'key' in route.params &&
        route.params.key === circle.key &&
        route.params.owner === circle.owner
      return h.li.key(`${circle.owner}/${circle.key}`).children(
        h.a
          .attrs({ href: circleHref(circle), 'aria-current': isCurrent ? 'page' : undefined })
          .class('nav-link')
          .children(
            CircleMark(h, circle),
            h.span.class('truncate').children(circle.name),
            circle.isPrivate && h.span.class('sr-only').children(' (private)'),
            !circle.isJoined && h.span.class('tag').children('New'),
          ),
      )
    }

    return h.div.class('app').children(
      h.a.attr('href', '#main').class('skip-link').children('Skip to the content'),
      h.header
        .class('app-header')
        .children(
          h.a
            .attrs({ href: AppRoute.Home.href(), 'aria-label': 'Circles, home' })
            .children(Wordmark(h)),
          h.button
            .attrs({ type: 'button', popovertarget: 'menu', 'aria-label': 'Menu' })
            .class('button lg:hidden')
            .children(Icon(h, 'menu')),
        ),
      // Below the lg breakpoint this is a popover the browser opens and closes.
      // Above it, the stylesheet keeps it in the page.
      h.div
        .attr('id', 'menu')
        .popover('auto', isMenuOpen)
        .on('toggle', ({ open }) => AppMessage.ToggledMenu({ open }))
        .class('app-menu')
        .children(
          h.nav
            .attr('aria-label', 'Main')
            .children(
              h.ul(
                link(AppRoute.Home.href(), 'Home', route._tag === 'Home'),
                link(AppRoute.Everything.href(), 'Everything', route._tag === 'Everything'),
                link(AppRoute.Circles.href(), 'Circles', route._tag === 'Circles'),
              ),
            ),
          isSignedIn &&
            h.nav
              .attr('aria-label', 'Your circles')
              .class('grid gap-1')
              .children(
                h.h2.class('px-3 text-sm font-semibold text-muted').children('Your circles'),
                circles.length === 0
                  ? h.p.class('px-3 text-sm text-muted').children('None yet')
                  : h.ul(circles.map(circleLink)),
                h.a
                  .attr('href', AppRoute.NewCircle.href())
                  .class('nav-link text-muted')
                  .children(Icon(h, 'plus'), 'Start a circle'),
              ),
          h.div.class('grid gap-2 border-t border-line pt-4').children(
            viewer === null
              ? !AsyncResult.isInitial(session) &&
                  h.a
                    .attr('href', AppRoute.SignIn.href())
                    .class('button button-primary')
                    .children('Sign in or create account')
              : [
                  h.p
                    .class('px-3 text-sm wrap-anywhere')
                    .children(
                      h.span.class('text-muted').children('Signed in as '),
                      h.strong(viewer.name),
                    ),
                  // A full page load, so nothing of this account stays in memory.
                  h.form
                    .attrs({ method: 'post', action: '/oauth/sign-out' })
                    .children(
                      h.button.attr('type', 'submit').class('button w-full').children('Sign out'),
                    ),
                ],
          ),
        ),
      h.main
        .attrs({ id: 'main', tabindex: '-1' })
        .class('app-main')
        .children(
          // What a page offers depends on who is looking, so it waits for that.
          AsyncResult.isInitial(session)
            ? Loading(h, 'Loading')
            : AppRoute.match(route, {
                Home: (route) =>
                  isSignedIn
                    ? FeedPage(h, { key, props: { route, isSignedIn } })
                    : h.div(
                        h.section
                          .class('intro')
                          .children(
                            h.h1
                              .class(
                                'text-4xl font-extrabold tracking-tight text-balance sm:text-5xl',
                              )
                              .children('Some circles are open. Some are just for you.'),
                            h.p
                              .class('max-w-prose text-lg')
                              .children(
                                'Talk in public circles anyone can walk into, or start a private one that nobody else can find.',
                              ),
                            h.a
                              .attr('href', AppRoute.SignIn.href())
                              .class('button button-primary w-fit')
                              .children('Sign in or create account'),
                          ),
                        FeedPage(h, {
                          key,
                          props: { route: { ...route, _tag: 'Everything' }, isSignedIn },
                        }),
                      ),
                Everything: (route) => FeedPage(h, { key, props: { route, isSignedIn } }),
                Circles: () => CirclesPage(h, { key, props: { isSignedIn } }),
                NewCircle: () =>
                  isSignedIn ? NewCirclePage(h, { key }) : SignInPage(h, { hasFailed: false }),
                SignIn: ({ search }) => SignInPage(h, { hasFailed: search.failed !== undefined }),
                Circle: (route) =>
                  CirclePage(h, { key, props: { route, isSignedIn }, onEmit: missed }),
                NewThread: (route) =>
                  isSignedIn
                    ? NewThreadPage(h, { key, props: { route }, onEmit: missed })
                    : SignInPage(h, { hasFailed: false }),
                Members: (route) =>
                  isSignedIn
                    ? MembersPage(h, { key, props: { route }, onEmit: missed })
                    : SignInPage(h, { hasFailed: false }),
                Thread: (route) =>
                  ThreadPage(h, { key, props: { route, isSignedIn }, onEmit: missed }),
                NotFound: () => NotFound(h),
              }),
        ),
    )
  },
})

export const App = AppNoDeps.pipe(
  Component.provide([GetSession.layer.pipe(Layer.provide(ApiClient.layer)), RefetchAll.layer]),
)
