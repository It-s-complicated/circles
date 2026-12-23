import '@fontsource-variable/schibsted-grotesk'
import './style.css'
import { Effect, Layer, Schema } from 'effect'
import { FetchHttpClient } from 'effect/http'
import { Router } from 'effect/ui'
import { BrowserRouter, HtmlHydrate } from 'effect/ui/html'
import { App } from './App.ts'
import { AppRoute } from './routes.ts'

// The browser can bring back a whole page from memory, with what someone could
// read before they signed out or were removed from a circle.
addEventListener('pageshow', ({ persisted }) => {
  if (persisted) location.reload()
})

const element = (id: string) => {
  const found = document.querySelector<HTMLElement>(`#${id}`)
  if (found === null) throw new Error(`The page has no #${id}`)
  return found
}

// Effect UI checks each component's part of the state against its model.
const state = Schema.decodeSync(Schema.fromJsonString(Schema.Any))(element('state').textContent)

const Main = HtmlHydrate.hydrate(App, Router.props(AppRoute), element('app'), state).pipe(
  Layer.provide([
    // Without `restore`, private content isn't kept in the browser's history.
    BrowserRouter.layer({ routes: AppRoute, restore: false }),
    FetchHttpClient.layer,
  ]),
)

Layer.launch(Main).pipe(Effect.runFork)
