import { Errored, Loading } from 'solid-js'

import { AppShell } from './components/AppShell.tsx'
import { OutdatedNote } from './components/Loaded.tsx'
import { Trouble } from './components/Notice.tsx'
import { Router } from './router.ts'
import './style.css'

export default function App() {
  return (
    <Router>
      {(props) => (
        <Errored fallback={(error, reset) => <Trouble error={error()} retry={reset} />}>
          <Loading>
            <OutdatedNote>
              <AppShell>
                <Errored fallback={(error, reset) => <Trouble error={error()} retry={reset} />}>
                  <Loading fallback={<PageLoading />}>{props.children}</Loading>
                </Errored>
              </AppShell>
            </OutdatedNote>
          </Loading>
        </Errored>
      )}
    </Router>
  )
}

function PageLoading() {
  return (
    <p class="animate-pulse card p-8 text-center text-soft" role="status">
      Loading…
    </p>
  )
}
