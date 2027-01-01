# Architecture

One Node process: Solid 2 server rendering, server functions, and a SQLite index. People's
records live in their own repos on their PDS. The index can be deleted at any time and
rebuilds itself.

```
browser ── pages, server functions ── app ── index (SQLite)
                                       ├── firehose + listRecords ── PDSes public circles
                                       ├── space credentials ────── PDS    private circles, per viewer
                                       └── notifySpaceUpdate ◄───── PDS    "this private circle changed"
```

| Path                               | Holds                                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `src/routes`, `src/components`     | Pages and UI                                                                                                                      |
| `src/data/api.ts`                  | Server functions: validate, check access, call `src/server`                                                                       |
| `src/data/circles.ts`              | The router's queries and actions over them                                                                                        |
| `src/server/access.ts`             | The only way to get a readable circle                                                                                             |
| `src/server/feeds.ts`, `thread.ts` | Reads. They take circles that `access.ts` returned                                                                                |
| `src/server/index`                 | Fills the index: `records.ts` (rules), `public.ts` (firehose), `space.ts` (spaces). `updates.ts` knows whether a space is current |
| `src/server/auth`                  | OAuth client, sessions, the development sign-in                                                                                   |
| `src/atproto`                      | Where a record gets written: a public repo or a space                                                                             |

## Data contract

Records are [`garden.msg.*`](../../../packages/lexicons/README.md): `group` is a circle, `thread` a title,
`post` the opening post, a comment or a reply, `recommend` a vote, `subscription` a follow and
`override` a moderation decision. The account that creates a circle is its authority.

- **Public circle.** A `garden.msg.group` in the creator's public repo. Everyone's threads,
  posts, votes and follows are in their own public repos.
- **Private circle.** A space `at:space/{creator}/de.einzelmensch.circles.circle/{tid}` with
  `com.atproto.memberspace.policy`. Every record about it, the group and votes included, is
  written into the space. Nothing about it is in a public repo.

Choices the lexicon leaves open:

| Question                                  | Here                                                                                                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What does `thread.group` hold in a space? | The group record's space URI. When reading, any thread in the space belongs to the circle, since a space is one circle                                           |
| What does a vote on a thread point at?    | The thread. When reading, votes on its opening post count too, once per person                                                                                   |
| `replyTo` on a comment                    | Always set, to the opening post for a top-level comment, so the opening post stays unambiguous. When reading, it may be absent: Effect and the seed leave it out |
| `group.url` (required)                    | The app's origin. For a private circle that says nothing about it                                                                                                |

## Private access

Spaces give access control, not encryption: PDS operators and this server can read the data.

1. **The space host decides.** For a private circle that a request touches, the app gets a delegation
   token with the _viewer's own_ session and exchanges it at the space host (`authorizeSpaceSync`).
   A space credential that was issued earlier keeps working for about ten minutes after a member is
   removed, so having one proves nothing.
   **Or the index knows** (`updates.ts`). The owner's PDS publishes the member list inside the space, and
   the same call asks it to tell this app about every change. The index only answers if all of this is true:
   the registration is alive, the index has the newest revision it heard of, this app wrote nothing since,
   the list names the viewer, and the viewer got a yes from a host with their own session in the last nine
   minutes. That last one is for people who sign this app out at their PDS. The index only ever says yes.
   Everyone else gets asked about, so an outsider can't tell a known circle from one that doesn't exist.
2. **It fails closed.** Once the host has to be asked, a refusal, a timeout or an unreachable host all mean
   "not found". A host that can't reach this app gets asked every time. Each host attempt waits three seconds
   at most (with one retry without registration when registration fails, and an eight-second cap for the
   whole check).
3. **The same call keeps the index fresh.** It returns the space's revision. If the index has another
   one, the app lists the space's writers, copies the repos that changed, drops the ones that are
   gone, and asks for access once more, since copying takes time. A permission only counts for the state
   the index was in when the host was asked: if another request changes it before the page's data is
   read, the read starts over (`Access.read`). There is no background sync: news from
   the host only makes the next request ask. One person's session is never used on behalf of another.
4. **Reads need proof.** `feeds.ts` and `thread.ts` take a `ReadableCircle`, which only `access.ts`
   can make.
5. **A list of possible circles is only a hint.** `space_hints` remembers which spaces to ask about
   for an account (from `listSpaces`, members added here, and visited links), and so does every member
   list in the index. Every one is checked as in 1, and a refused hint is deleted.
6. **Not found is one answer.** An unknown circle, a private one, a deleted one and a thread that isn't
   in the circle take the same path to the same 404. Pages wait for the answer before the first byte
   (`renderMode: 'async'`), so the status is right too.
7. **Writes resolve their targets.** The thread, parent comment or vote subject that a browser names is
   looked up inside the circle it may read. A record can't point from one circle into another. The
   address of a private circle has a `!` before its key (`/c/odessa.test/!3m…`), because an owner
   can have a public circle with the same key, and a post must not end up in that one.
8. **No mixing.** `records.ts` drops a public record that points at a space URI, and a space record that
   points outside its own space, so neither side can affect the other's threads or counts.
9. **No caching.** Every response is `Cache-Control: private, no-store`. Hovering a link loads code, never
   data. Following a link, going back and coming back to a tab load everything on the page again, the menu
   included. So do a change that was refused, and every minute while the tab is visible. When the account changes, every open tab starts
   over, which drops all it had loaded. If loading a page again fails, it keeps what it shows and says so,
   because that is no answer about access. A refusal is one, and removes it for good (`createLoaded`).
10. **Access is given to accounts, not names.** Adding a member looks up who has the handle at that
    moment, past every cache, and removing one names the account's DID.
11. **Logs say what failed, not where.** `log.ts` writes an operation and an error code. Error objects
    carry requests and sign-in state, which name circles.

Consequences to know about:

- When a member is removed, the space host drops their repo from the space. Their threads, posts
  and votes disappear from the circle, and replies to them show "Comment unavailable". If they are
  added again, those return once they write something new.
- A removed member who got a credential from their PDS outside this app can keep reading the space at
  its host until that runs out, about ten minutes. That is how the beta works.
- A page that is already open keeps showing what it loaded until the next request.
- A member added outside this app sees the circle after opening its link, or once another member has
  opened it here: atproto has no "spaces I was added to" call.
- When news from a space host gets lost, a removed member can read on here for up to nine minutes. If it
  arrives, that takes milliseconds.
- Circles whose owner's PDS doesn't publish the member list work, but their members get asked about on
  every request. That includes all circles made before December 25, 2026.
- Members can write to their own repo in a space even after they were removed. Nobody sees it, because
  the host no longer lists them.

## Public index

The app follows a list of PDSes: its own (`PDS_URL`) and the ones in `OTHER_PDS_URLS`. On an empty
index it lists every repo on each PDS and reads its `garden.msg.*` records, then follows
`subscribeRepos` from the saved cursor of that PDS. After a write the app waits for that commit to
arrive, so people see their own changes.

- **A PDS only speaks for its own accounts.** Before anything is indexed, the account's DID document
  has to name that PDS (`pdsOf`). So the old PDS of someone who moved can't delete their posts, and no
  PDS can write as somebody else's people.
- **A commit can contain several records.** Don't advance the cursor between a thread and its
  opening post: a restart would skip the rest. An event rejected from a former PDS must not
  advance the account's indexed revision either.
- **The app starts without the others.** It waits for its own PDS, and ten seconds at most for another one.
  One that is off joins when it's back, and until then the index keeps what it has of its people.
- **What failed is tried again.** An account whose repo couldn't be read is copied again every ten
  seconds. Until that works the cursor isn't saved, so a restart doesn't skip it.
- **People from any other PDS can't sign in**, because nobody would see what they write in public. Private
  circles do work with any PDS: an owner can add someone from there, who then needs another app.

To stop following a PDS, take it off the list and delete the index. Following the whole network would
need a relay or Tap in front of the same `records.ts`.

## Decisions

- **SolidStart is not used.** Its released version runs on Solid 1. Solid 2's documentation moves apps to
  [`@solidjs/vite-plugin` start mode](https://docs.solidjs.com/migration/from-solid-start), which
  this project uses with `ssr: true`: circles are public reading material and should show up before
  JavaScript does.
- **`eslint-plugin-solid` `v2-strict`**, plus Oxlint's `correctness` and `suspicious`.
- **No Jetstream for spaces.** The space host already says when something changed, and a second service
  would hold a copy of every private circle.
- **Accounts belong to the PDS.** Signing up uses its own OAuth screen (`prompt=create`). The app never
  sees a password, except the seeded one in development.
- **Moderation hides, it doesn't delete.** Of the owner's `override` records the app knows hide, lock and
  pin. `move` and `rename` are ignored. The newest decision of a kind counts until it lapses, and only
  the circle's owner makes any. `listThreads` and `readThread` leave out what is hidden, so readers learn
  that something was hidden, but not its text. A hidden comment doesn't say who wrote it either, which
  also means not its URI. The page of a hidden thread does, because its address names the author anyway.
  The owner still gets everything, to restore it. The record itself stays where its author wrote it, and
  other apps can still show it.
- **OAuth scopes list every collection.** A bare `space:` scope makes the PDS look up our unpublished
  lexicon, and fail.
