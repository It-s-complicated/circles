// Runs in front of every page, server function and API route.
import { randomBytes } from 'node:crypto'
import type { StartMiddleware } from '@solidjs/vite-plugin'
import { parseCookieHeader } from '@solidjs/web'
import { createAPIHandler } from 'filesystem-routing/api'
import { env } from 'virtual:solid-env/server'
import routes from 'virtual:file-routes'

import { Access } from './server/access.ts'
import { findSession, SESSION_COOKIE } from './server/auth/session.ts'
import { publicIndexReady } from './server/index/public.ts'

/**
 * Sends browsers to the one origin that sign-in works on: atproto OAuth only
 * redirects to 127.0.0.1, and a cookie set there isn't sent to localhost.
 */
const canonicalOrigin: StartMiddleware = (event, next) => {
  const url = new URL(event.request.url)
  const isLocalAlias = url.hostname === 'localhost' && env.APP_ORIGIN.includes('//127.0.0.1')
  if (!isLocalAlias || event.request.method !== 'GET') return next()
  return Response.redirect(`${env.APP_ORIGIN}${url.pathname}${url.search}`, 307)
}

const responseHeaders: StartMiddleware = async (event, next) => {
  const nonce = randomBytes(16).toString('base64')
  event.nonce = nonce

  const response = await next()
  // Pages and data depend on who asks, and private circles on when they ask.
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('Vary', 'Cookie')
  // A private circle's address stays out of other sites' logs.
  response.headers.set('Referrer-Policy', 'same-origin')
  response.headers.set('X-Content-Type-Options', 'nosniff')
  if (import.meta.env.PROD) {
    response.headers.set(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
    )
  }
  return response
}

const viewer: StartMiddleware = async (event, next) => {
  await publicIndexReady
  const token = parseCookieHeader(event.request.headers.get('cookie'))[SESSION_COOKIE]
  event.locals.access = new Access(token ? findSession(token) : null)
  return next()
}

export default [
  canonicalOrigin,
  responseHeaders,
  viewer,
  createAPIHandler(routes),
] satisfies StartMiddleware[]
