import { Show } from 'solid-js'
import { useLocation } from '@solidjs/router'
import { Title } from '@solidjs/meta'

import { useSignedIn } from '@/components/AppShell.tsx'
import { PageTitle } from '@/components/Form.tsx'
import { createLoaded } from '@/components/Loaded.tsx'
import { Notice } from '@/components/Notice.tsx'
import { SortLinks, TabLinks, Threads, withQuery } from '@/components/Threads.tsx'
import { getFeed } from '@/data/circles.ts'

export default function Home() {
  const location = useLocation()
  const signedIn = useSignedIn()
  const scope = (): 'followed' | 'public' =>
    signedIn() && location.query['feed'] !== 'public' ? 'followed' : 'public'
  const feed = createLoaded(getFeed, () => [
    scope(),
    String(location.query['sort'] ?? ''),
    Number(location.query['page'] ?? 1),
  ])
  return (
    <>
      <Title>Circles</Title>
      <Show when={signedIn()} fallback={<Welcome />}>
        <PageTitle>
          {scope() === 'followed' ? 'From the circles you follow' : 'From every public circle'}
        </PageTitle>
      </Show>
      <div class="flex flex-wrap justify-between gap-3">
        <Show when={signedIn()} fallback={<h2 class="self-center text-xl">Public threads</h2>}>
          <TabLinks
            label="Feed"
            tabs={[
              {
                name: 'Home',
                href: withQuery(location.search, { feed: '' }),
                current: scope() === 'followed',
              },
              {
                name: 'Public',
                href: withQuery(location.search, { feed: 'public' }),
                current: scope() === 'public',
              },
            ]}
          />
        </Show>
        <SortLinks />
      </div>
      <Threads
        page={feed()}
        empty={
          <Show
            when={scope() === 'followed'}
            fallback={
              <Notice title="It's quiet in here">
                <p>No public circle has a thread yet.</p>
              </Notice>
            }
          >
            <Notice title="Your feed starts with a circle">
              <p>Threads from the circles you follow show up here.</p>
              <div class="flex flex-wrap justify-center gap-3">
                <a class="button button-primary" href="/circles">
                  Find a circle
                </a>
                <a class="button" href="/circles/new">
                  Start your own
                </a>
              </div>
            </Notice>
          </Show>
        }
      />
    </>
  )
}

function Welcome() {
  return (
    <section class="space-y-3 pt-4 pb-6">
      <h1 class="max-w-xl text-4xl leading-[1.05] font-extrabold tracking-tight sm:text-5xl">
        Talk in the open, or close the circle.
      </h1>
      <p class="max-w-lg text-lg text-pretty text-soft">
        Public circles are for anyone. Private ones stay between the people you let in, and nobody
        else can tell that they exist.
      </p>
    </section>
  )
}
