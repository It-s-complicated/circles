# Private circles

The rules behind [the architecture](../docs/architecture.md#private-access), as a checklist for
any change that reads or writes circles.

- Get circles from `currentAccess()` only. Never query `circles`, `threads`, `posts`, `votes` or
  `memberships` for a page without a `ReadableCircle`.
- Never keep an access decision, or anything that depends on one, beyond the request. The one exception
  is `isKnownReader` in `updates.ts`, and it may only ever say yes.
- Use `Access.read` when an asynchronous lookup can read a newer index after the access check,
  including when finding a thread to write to. Retry the lookup, never the write.
- After writing to a space or changing its members, call `noteWrite`, so that the next request asks.
- Unknown and forbidden must be the same answer: same status, same text, same work.
- Resolve every target of a write (thread, parent comment, vote subject) inside a circle that this
  request may read. An address from the browser is not proof of anything.
- Write through a `CircleRepo`. A record about a private circle in a public repo is a leak that
  can't be taken back.
- Log failures with `logFailure`, never the error object: it carries the request.
- Keep names and addresses of private circles out of logs, page titles of error pages, and URLs
  to other sites.
- Add a case to `src/server/access.test.ts`, for the owner, a member, a removed member, an
  outsider and a signed-out visitor.
