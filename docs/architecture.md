# Architecture

circles-effect is one Node process: an Effect UI app rendered on the server, a typed HTTP API, and a small SQLite index of atproto records. Records live in their authors' repos on a PDS. The index is a cache that can be deleted at any time.

```text
browser ──HTTP──► src/entry.server.ts
                   ├─ pages (Effect UI, one render per request, reads the API below)
                   ├─ /api/* (HttpApi, src/domain/Api.ts)
                   └─ /oauth/* (atproto OAuth)
                        │
        writes          │ reads
   ┌────────────────────┼───────────────────────────┐
   ▼                    ▼                           ▼
 user's PDS ──firehose─► PublicSync ─► index ◄─ SpaceSync ◄─ space host
                                       (SQLite)    (as the viewer, per request)
```

## Data

Records are [`garden.msg.*`](https://github.com/erlend-sh/thread-lexicon), vendored in `lexicons/`. The only custom lexicon is the space type `de.einzelmensch.circles.circle`.

|                                      | Public circle                                   | Private circle                                                                               |
| ------------------------------------ | ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Circle                               | `garden.msg.group` in the creator's public repo | A space under the creator's DID, with one `garden.msg.group` in the creator's repo inside it |
| Identity                             | `at://{did}/garden.msg.group/{rkey}`            | `at:space/{did}/de.einzelmensch.circles.circle/{skey}`                                       |
| Threads, posts, votes, subscriptions | Each author's public repo                       | Each author's repo inside the space                                                          |
| Who can read                         | Everyone                                        | The authority and the members on the space host's member list                                |
| Synced from                          | The PDS firehose                                | The space sync API, with the credential of the viewer who is reading                         |

The index is one `record` table plus SQL views (`circle`, `thread`, `post`, `vote`, `subscription`) that give the JSON its meaning. A record in a space belongs to that space's circle, whatever its `group` field says, and a record can only refer to records in the same place (the public network, or the same space). So a public record can't attach itself to a private circle, and a private vote or reply can't change a public count.

## Access to private circles

The space host is the only authority on who may read. The app never decides from its own data.

1. `Access` works out, for one request, which private circles the viewer may read. It uses the viewer's own session to get a **new** space credential from the space host for each circle in question. Nothing is cached between requests, so a removed member is refused on their next request. If the host doesn't answer, the answer is no.
2. With that credential `SpaceSync` pulls what changed in the space since the last read. The app has no background job and no stored credential that can read a private circle while nobody entitled to it is asking.
3. The result is a `Visibility` value. Only `Access` can make one, and every read on `Index` requires one. The SQL for every read joins `circle` and filters on it.
4. A private circle the viewer can't read, and a circle that doesn't exist, take the same path and give the same response: `CircleNotFound`, status 404, no hint about which it was.

A viewer's candidate circles come from `space_candidate`, which is filled when an owner adds a member and when a viewer opens a link, and from the viewer's own `listSpaces`. A candidate only means "ask the host about this one".

Pages are rendered per request with a client that forwards only that request's cookie to the API, so server rendering has no read path of its own. Pages and API responses are `Cache-Control: private, no-store`. The router doesn't save page state in `history.state`, and signing in or out reloads the page, so nothing from one account is shown to the next.

Spaces are access control, not encryption. The operators of the members' PDSes and of this app can read private circles.

## Writes

Every write goes to the author's PDS through their session: `com.atproto.repo.*` for public circles, `com.atproto.space.*` for private ones. The app checks access first with the same `Access` call. After a public write it waits for the firehose to deliver that commit, so the next read shows it. A private write shows up in the next read because that read syncs first. There is one path into the index, so there is no local copy of a write to reconcile.

## Sessions

The browser holds a random id in an `HttpOnly`, `SameSite=Lax` cookie. OAuth tokens stay on the server. Requests that change something must come from the app's own origin.

In development the sign-in page also lists the seeded users for one-click sign-in. That code is behind `import.meta.env.DEV`, so a production build doesn't contain it, and `tests/build.test.ts` checks that.
