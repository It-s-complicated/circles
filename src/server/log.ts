import 'server-only'

/**
 * Logs that something failed, and what kind of failure it was. Not the error
 * itself: those carry requests, responses and sign-in state, which can name a
 * private circle.
 */
export function logFailure(what: string, error: unknown): void {
  console.error(`${what}: ${describe(error)}`)
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return typeof error
  // XRPC errors have a code like `RepoNotFound`, and system errors one like `ECONNREFUSED`.
  const code = [Reflect.get(error, 'error'), Reflect.get(error, 'code')].find(isCode)
  const cause = error.cause ? ` < ${describe(error.cause)}` : ''
  return `${error.name}${code ? ` ${code}` : ''}${cause}`
}

const isCode = (value: unknown) => typeof value === 'string' && /^\w{1,64}$/.test(value)
