# Architecture

circles-effect is one Node process: an Effect UI app rendered on the server, a typed HTTP API, and a small SQLite index of atproto records. Records live in their authors' repos on a PDS. The index is a cache that can be deleted at any time, which signs everyone out.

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
                                       (SQLite)    (as the viewer, when it changed)
```

## Data

Records are [`garden.msg.*`](https://github.com/erlend-sh/thread-lexicon), vendored in [the workspace](../../../packages/lexicons/README.md). The only custom lexicon is the space type `de.einzelmensch.circles.circle`.

|                                      | Public circle                                   | Private circle                                                                               |
| ------------------------------------ | ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Circle                               | `garden.msg.group` in the creator's public repo | A space under the creator's DID, with one `garden.msg.group` in the creator's repo inside it |
| Identity                             | `at://{did}/garden.msg.group/{rkey}`            | `at:space/{did}/de.einzelmensch.circles.circle/{skey}`                                       |
| Threads, posts, votes, subscriptions | Each author's public repo                       | Each author's repo inside the space                                                          |
| Who can read                         | Everyone                                        | The authority and the members on the space host's member list                                |
| Synced from                          | The PDS firehose                                | The space sync API, with the credential of the viewer who is reading                         |

The index stores records in one `record` table. SQL views (`circle`, `thread`, `comment`, `vote`, `subscription`, `override`, `member`) give the JSON its meaning. A record in a space belongs to that space's circle, whatever its `group` field says, and a record can only refer to records in the same place (the public network, or the same space). So a public record can't attach itself to a private circle, and a private vote or reply can't change a public count.

Public records come from the PDSes that this app follows: its own, set with `PDS_URL`, and the ones in `OTHER_PDS_URLS`, separated by commas. There is one way in: `PublicSync` fetches a whole repo as a CAR file, checks that it's complete and swaps it in, in one transaction. It fetches the repo named in each firehose event, which makes it quick, and every ten seconds each repo whose revision differs from the index, which makes it complete. What an event contains isn't used. So events may come late, twice or in part, or get lost in a reconnect, and a failed fetch needs no retry of its own. Repos that failed go last the next time, so one that never arrives can't hold up the others for good. Fetching whole repos is wasteful for big ones, and simple. When it gets too slow, `getRepo` takes a `since` revision.

A repo always comes from the PDS that the account's DID document names (`Identities.home`), whichever PDS spoke of it. So the old PDS of someone who moved can't delete their posts. Commit signatures aren't checked: the PDS that answers has the key, and after a move the last commit has the old key's signature until the next write. When a PDS other than the app's own is off, the app starts and goes on without it and keeps what the index has of its people.

An account on any other PDS can't sign in and isn't indexed. Names in URLs and forms, and DID documents, could lead to any host. So a name only counts when it belongs to an account on a followed PDS, `did:web` isn't resolved at all, and the `fetch` the atproto SDKs get refuses every origin except those PDSes and the PLC directory (`makeFetch` in `src/server/Atproto.ts`).

## Access to private circles

The space host is the only authority on who may read. The app asks it, or answers from a copy of its member list that it knows to be current.

1. `Access` works out, for one request, which private circles the viewer may read. It uses the viewer's own session to get a **new** space credential from the space host for each circle in question. If the host doesn't answer, the answer is no. Circles that `SpaceUpdates` knows to be current are the exception, see below.
2. With that credential `SpaceSync` pulls what changed in the space since the last read. The app has no background job and no stored credential that can read a private circle while nobody entitled to it is asking.
3. The result is a `Visibility` value. Only `Access` can make one, and every read on `Index` requires one. Queries for circles, threads and comments join `circle` and filter on it; own-vote and own-subscription lookups scope `record` directly by the circle's `space` (and `circle` id).
4. A private circle the viewer can't read, and a circle that doesn't exist, take the same path and give the same response: `CircleNotFound`, status 404, no hint about which it was. URLs have the same shape for both kinds of circle, and private keys are random enough to say nothing. The time a response takes depends on the space host and can't be made identical. The host also tells anyone who already knows a space's exact URI when it was deleted.

One lock per space covers the access check and the sync, in that order. A slow sync can't finish after a newer one and put back what it removed, and the check is never older than the data. After pulling something the credential is renewed before anything is released, because the viewer may have been removed meanwhile. The index can still change between the check and the read, when someone else's sync brings in something new. So a read runs inside `Access.all` or `Access.circle`, which compare the version of the circle afterwards and start over when it moved. Everything in a response was there when the space host said yes to this viewer.

The owner's PDS publishes the member list inside the space, where `SpaceSync` copies it like any other record. Each time the app asks for access, it also asks the space host to call `notifySpaceUpdate` when something changes. `SpaceUpdates` then lets the index answer, if all of this is true: the registration is alive, the index has the newest revision the host spoke of, this app wrote nothing since, the list names the viewer, and the viewer got a yes from a host with their own session in the last nine minutes. That last one is for people who sign this app out at their PDS. A notification copies nothing, because that takes someone who may read the circle. It only makes the next request ask. The index only ever says yes. Everyone else gets asked about, so an outsider can't tell a known circle from one that doesn't exist.

So a removal counts at once in this app, and within milliseconds when it was made in another one. If the news gets lost, it counts after nine minutes. A space host that can't reach this app, or that doesn't publish the list, is asked on every request. The latter includes all circles made before December 25, 2026. An open page follows within a minute, or once it reaches the server again. What someone copied can't be taken back.

The sync always reads the full list of writers when the space changed. Whoever is missing from it loses their records here, even when the host forgot the removal (it may after 72 hours). If one writer's PDS is down, their last known records stay and the space is synced again on the next read, so one broken PDS doesn't take the circle away from everyone.

For feeds and lists, `Access.all` checks up to 100 distinct private circles per attempt. It starts with the circles the viewer owns or has written to (`listSpaces`), then considers the member lists in the index and the hints in `candidate`. The app saves a hint when an owner adds a member or a viewer opens a link and is let in. A hint only means "ask about this one". The app drops it when the list check returns `SpaceNotFound`. After deleting the index, a member who never wrote anything may need to open a link or wait for another member to visit before the circle appears again.

Pages are rendered per request with a client that forwards only that request's cookie to the API, so server rendering has no read path of its own. Pages and API responses are `Cache-Control: private, no-store`. The router doesn't save page state in `history.state`. Signing in or out reloads the page, and tabs tell each other which account they show (`src/client/account.ts`), so every other tab reloads too. Private circles and threads have the page title of one that doesn't exist, because browsers keep titles in their history. Every query on an open page runs again each minute, so what someone may no longer read goes away. When there is no answer, because the server or a PDS can't be reached, the page keeps what it shows and says that it's out of date. A refusal is final until the server says yes again: a connection that drops after it brings nothing back (`lastAnswer` in `src/components/states.ts`).

**Logs never contain private addresses.** Whoever reads them would learn that the circle exists. So there is no log line per request, and a failure is logged with `src/server/Logs.ts`: what failed, the names and codes of the errors, and for a bug the place in the code. Never log an error object, because its message, request or response can hold the address. `PublicSync` still does, as it only handles public records. Effect UI turns on per-request logging in a build unless disabled, so `RequestLogs` disables it for all requests (including unmatched routes) and `tests/browser/logs.spec.ts` in the workspace checks what the builds print.

Spaces are access control, not encryption. The operators of the members' PDSes and of this app can read private circles.

## Writes

Every write goes to the author's PDS through their session: `com.atproto.repo.*` for public circles, `com.atproto.space.*` for private ones. The app checks access first with the same `Access` call.

Where a record goes is decided by the circle `Access` returned, never by the request. What it refers to (circle, thread, parent, subject) is looked up in that same circle first. Otherwise a public vote on a private thread would publish the private circle's URI, and hiding it in the index afterwards would be too late. `assertSamePlace` checks this once more on every record before it leaves.

An address can come to mean another circle: a handle moves to someone else, or an owner uses another app to make a public circle with the key of their private one, which then answers for that URL. So a new thread, following and unfollowing name the circle the viewer was looking at by its `uri`, and a comment names its thread. If that isn't what the address leads to now, the write is refused. A new thread's draft is tied to its circle in the same way and can't be continued or sent when the page shows another one.

After a write the app waits until its own sync has picked the record up, for up to four seconds, so the author sees it on the next read. There is one path into the index, so there is no local copy of a write to reconcile. If the sync is slower than that the write still counts as done, because it is: it's in the author's repo.

Following a circle takes a `garden.msg.subscription` record for the whole group. Subscriptions to a single thread don't count. Each account counts once per circle, even if it wrote several subscriptions. Membership of a private circle is a separate thing on the space host's list, which only the owner can change. So unfollowing a private circle takes it off the home page and keeps the access.

A circle's owner can hide and restore threads and comments, and lock and pin threads. Each decision is a `garden.msg.override` record in the owner's repo, and the newest one of a kind counts until it lapses. The same record from anyone else means nothing, so every read compares its author with the circle's owner. `Index` leaves out what is hidden before anything reaches a response: readers learn that something was hidden, but not its text. A hidden comment doesn't say who wrote it either, which also means not its URI. The page of a hidden thread does, because its address names the author anyway. Only the owner still gets it, to restore it. Nobody can answer or vote on what is hidden, and only the owner can write in a locked thread. The record stays public in its author's repo, or in the space, so other apps can still show it.

Threads and comments can be voted on. The vote goes on the `garden.msg.thread` for a thread and on the `garden.msg.post` for a comment. Votes on an opening post are ignored. When someone voted twice, the newest vote counts.

## Sessions

The browser holds a random id in an `HttpOnly`, `SameSite=Lax` cookie. OAuth tokens stay on the server. Requests that change something must come from the app's own origin.

In development the sign-in page also lists the seeded users for one-click sign-in. That code is behind `import.meta.env.QUICK_SWITCH`, which `vite.config.ts` sets to false for every build whatever the environment says. So a build doesn't contain it, and `tests/build.test.ts` checks that.

Vite's dev server serves files below the project root. `server.fs.allow` limits it to source files and packages, which keeps the index, the sessions and the PDS's keys in the repository's `.data` out of reach.
