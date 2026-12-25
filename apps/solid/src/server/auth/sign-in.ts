import 'server-only'

import { randomBytes } from 'node:crypto'
import type { DidString } from '@atproto/lex'
import type { AccountAgent } from '@atproto/lex-client'
import type { AuthorizeOptions } from '@atproto/oauth-client'
import { parseCookieHeader, serializeCookie } from '@solidjs/web'
import * as v from 'valibot'
import { env } from 'virtual:solid-env/server'

import { discoverSpaces } from '../discover.ts'
import { logFailure } from '../log.ts'
import { ownPds, pdsOf } from '../network.ts'
import { clientMetadata, oauthClient } from './oauth.ts'
import type { Session } from './session.ts'
import { cookieOptions, createSession, endSession, SESSION_COOKIE } from './session.ts'

const STATE_COOKIE = 'circles_solid_sign_in'

const AppState = v.object({ browser: v.string(), returnTo: v.string() })

/** Sends the browser to the account's PDS to approve the sign-in. */
export async function startSignIn(handle: string, returnTo: string): Promise<Response> {
  if (await isFromElsewhere(handle)) {
    return signInAgain({ error: 'elsewhere', handle }, returnTo)
  }
  return startAuthorization(returnTo, { error: 'sign-in', handle }, (options) =>
    oauthClient.authorize(handle, options),
  )
}

/** Whether an account is on a PDS that isn't followed: nobody here would see what it writes. */
async function isFromElsewhere(handle: string): Promise<boolean> {
  try {
    const { did } = await oauthClient.identityResolver.resolve(handle)
    return (await pdsOf(did, { noCache: true })) === null
  } catch {
    // Starting the sign-in fails for the same reason, and says so.
    return false
  }
}

/** Sends the browser to the app's own PDS to create an account, and sign in with it. */
export function startSignUp(returnTo: string): Promise<Response> {
  return startAuthorization(returnTo, { error: 'sign-up' }, (options) =>
    oauthClient.authorize(ownPds.url, { ...options, prompt: 'create' }),
  )
}

/** Shows the sign-in page with a message. */
function signInAgain(problem: { error: string; handle?: string }, returnTo: string): Response {
  const query = new URLSearchParams({ ...problem, returnTo: safePath(returnTo) })
  return redirect(`/sign-in?${query.toString()}`)
}

async function startAuthorization(
  returnTo: string,
  onFailure: { error: string; handle?: string },
  authorize: (options: AuthorizeOptions) => Promise<URL>,
): Promise<Response> {
  // Ties the callback to this browser, so that nobody can sign someone else in
  // to their own account with a prepared link.
  const browser = randomBytes(16).toString('base64url')
  let url: URL
  try {
    url = await authorize({
      scope: clientMetadata.scope,
      state: JSON.stringify({ browser, returnTo: safePath(returnTo) }),
    })
  } catch (error) {
    logFailure('Sign-in could not start', error)
    return signInAgain(onFailure, returnTo)
  }
  return redirect(url.href, [
    serializeCookie(STATE_COOKIE, browser, { ...cookieOptions, maxAge: 3600 }),
  ])
}

/** Finishes a sign-in when the PDS sends the browser back. */
export async function finishSignIn(request: Request): Promise<Response> {
  const cookies = parseCookieHeader(request.headers.get('cookie'))
  try {
    const { session, state } = await oauthClient.callback(new URL(request.url).searchParams)
    const { browser, returnTo } = v.parse(AppState, JSON.parse(state ?? ''))
    if (browser !== cookies[STATE_COOKIE]) throw new Error('Started in another browser')
    return await signedIn(request, session, 'oauth', returnTo)
  } catch (error) {
    logFailure('Sign-in failed', error)
    return redirect('/sign-in?error=callback')
  }
}

/** Starts a session for the account and shows the page they came from. */
export async function signedIn(
  request: Request,
  agent: AccountAgent,
  kind: Session['kind'],
  returnTo: string | null,
): Promise<Response> {
  await endBrowserSession(request, agent.did)
  await discoverSpaces(agent).catch((error: unknown) => {
    logFailure('Private circles could not be looked up', error)
  })
  return redirect(safePath(returnTo), [
    createSession({ did: agent.did, kind }),
    serializeCookie(STATE_COOKIE, '', { ...cookieOptions, maxAge: 0 }),
  ])
}

/** Ends this browser's session, and the account's tokens if nothing else uses them. */
async function endBrowserSession(request: Request, signingIn?: DidString): Promise<void> {
  const token = parseCookieHeader(request.headers.get('cookie'))[SESSION_COOKIE]
  const ended = token ? endSession(token) : null
  if (ended?.kind !== 'oauth' || ended.signedInElsewhere || ended.did === signingIn) return
  await oauthClient.revoke(ended.did).catch((error: unknown) => {
    logFailure('Tokens could not be revoked', error)
  })
}

export async function signOut(request: Request): Promise<Response> {
  await endBrowserSession(request)
  return redirect('/', [serializeCookie(SESSION_COOKIE, '', { ...cookieOptions, maxAge: 0 })])
}

/** A text field of a form, or an empty string. */
export function textField(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === 'string' ? value : ''
}

/** Refuses form posts that another site sent. Server functions have this built in. */
export function isSameOrigin(request: Request): boolean {
  return request.headers.get('sec-fetch-site') === 'same-origin'
}

/** Only paths on this site, as a browser reads them: `//host`, `/\host` and `/<tab>/host` lead elsewhere. */
function safePath(path: string | null): string {
  if (!path?.startsWith('/') || !URL.canParse(path, env.APP_ORIGIN)) return '/'
  const url = new URL(path, env.APP_ORIGIN)
  return url.origin === env.APP_ORIGIN ? `${url.pathname}${url.search}${url.hash}` : '/'
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location })
  for (const cookie of cookies) headers.append('Set-Cookie', cookie)
  return new Response(null, { status: 303, headers })
}
