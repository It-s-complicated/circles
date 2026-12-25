# Comparing the apps

## Shared behavior

Public visitors can browse circles and threads. Signed-in users can create public or private circles, follow and unfollow them, start threads, reply and vote. Home has the threads of the circles they follow, and Public those of every public one. Both apps sort thread lists by New or Top. Owners hide and restore threads and comments, and lock and pin threads. Private circle owners control who has access. Unfollowing a circle and losing access are separate operations.

Both apps run on one [local network](../packages/network/README.md) with one seed. The [parity test](../tests/parity.test.mjs) checks that the same person finds the same circles, comments and scores in both. The [interop test](../tests/interop.test.mjs) uses one circle through both. The [rules test](../tests/rules.ts) lets several people use one circle in any order, or at the same moment, and checks what each of them sees. None of them needs `pnpm dev`.

[What decentralized PDSes change](decentralized-pds.md) explains the surprises behind many of these decisions.

## Agreed behavior

These are decisions for both apps. [What to build next](https://github.com/It-s-complicated/circles/issues/8) says which of them are still to do.

1. **Feeds.** Home shows threads from joined circles. Public shows all public threads. A private circle you can access but haven't joined remains discoverable in the directory.
2. **Comment sorting.** Offer New, Top and Old at every level of the conversation. Default to Top, with older comments first when scores tie.
3. **Collapsible comments.** Start expanded. Let readers collapse individual branches or expand and collapse all. Show how many replies are hidden. Keep collapsed branches when sorting within the thread and reset them on a new visit.
4. **Circle visibility.** Require an explicit choice between public and private. Explain public indexing and the limits of Space access controls, including server operators' access. Members of a private circle can find out who else is in it, because its PDS publishes the member list to them. Keep visibility fixed after creation.
5. **Refresh and access revocation.** Refresh on navigation, when returning to a tab and every 60 seconds while the tab is visible. Pause polling in background tabs. Preserve scroll position, drafts and collapsed comments during ordinary refreshes. If a check denies access, immediately clear the affected private content from view. Check access on every server request. The app may answer from its own copy of the member list, as long as the circle's PDS tells it about changes and let the same person in within the last ten minutes. So a removal usually counts within milliseconds in every app, and after ten minutes at most if the news gets lost.
6. **Owner moderation.** Only circle owners can hide and restore threads and comments, lock and unlock threads, and pin and unpin threads. Give owners these controls in both apps. Show readers when content has been moderated without exposing hidden text. Leave title overrides out of the shared feature set.
7. **Timestamps.** Show “Just now” for the first minute, then relative minutes up to one hour, hours up to 24 hours and days up to seven days. From seven days onward, show the calendar date and include the year only for dates outside the current year. Use the viewer's locale and time zone. Show the exact date and time on hover, keyboard focus or tap. Update relative timestamps during periodic refreshes.
8. **Circle names.** Allow up to 80 graphemes when creating a circle. Accept existing names that satisfy the [group lexicon](../packages/lexicons/definitions/garden/msg/group.json), up to 500 graphemes. Truncate names only where space is limited and always show the full name on the circle page.
9. **Thread titles, posts and comments.** When writing, allow 200 graphemes for a thread title, 40,000 for an opening post and 10,000 for a comment or reply. Show the remaining count as each field approaches its limit. When reading, accept valid records up to the shared lexicon limits of 500 graphemes for [titles](../packages/lexicons/definitions/garden/msg/thread.json) and 100,000 for [opening posts, comments and replies](../packages/lexicons/definitions/garden/msg/post.json).
10. **Private page titles and link previews.** Use generic, branded browser titles such as “Thread · Circles” and “Members · Circles” on private pages, even for signed-in members. Keep private circle names and thread titles out of URLs. Use generic metadata and link previews that reveal neither private content nor whether the resource exists. Keep public page titles descriptive.
11. **Following and leaving.** Use Follow and Unfollow for Home feed subscriptions in both public and private circles. Explain that unfollowing preserves access. Reserve membership for private Space access. The goal is a separate Leave circle action for non-owner members, even when they already unfollowed. Ask for confirmation and explain what happens to their contributions and that only the owner can grant access again. Until the Space host supports voluntary departure, offer Follow and Unfollow only and explain that the owner can remove members.
12. **People from other PDSes.** Each app has a list of the PDSes that it follows, its own first. People from all of them can sign in, and their public posts and circles are there for everyone. Someone from any other PDS can't sign in, because nobody would see what they write. A PDS that is off or slow only holds back what its own people write. The [test](../tests/elsewhere.test.mjs) uses both apps with two PDSes.

## Next experiment — real-time updates

Try this soon after establishing the 60-second polling baseline. Explore which changes each app can observe through atproto synchronization for public repositories and permissioned Spaces. Try server-sent events to tell the browser when to refresh, keeping polling as a fallback.

In each app, open a thread as a member. From another session, add a reply, then revoke the member's access to the private circle. Compare how quickly the reply appears and private content disappears. Repeat with the event stream disconnected. Check that events reveal nothing about private circles to unauthorized viewers.

## Experiment — voluntary departure from a private Space

On a temporary local network with `@atproto/pds` 0.7.3, a member calling `com.atproto.memberspace.removeMembers` with their own DID received `NotAuthorized` and remained a member. The owner could remove the same DID. The [Effect access test](../apps/effect/tests/access.test.ts) verifies that a removed member’s contributions and votes disappear from the circle. Disappearance does not guarantee permanent deletion.

Someone the owner adds again can open the circle at once, but what they wrote before stays gone from both apps until they write something new. Then all of it comes back. Their records were in their own repo the whole time, and the Space host only lists a repo again when it changes. So leaving isn't deleting, and the confirmation message has to say so.

Revisit self-removal when the local PDS supports it. Test with a member who has posted, replied, voted and unfollowed. Verify access from a fresh session, what other members see, and whether the same records reappear when the owner adds the member again. Use the results to write the confirmation message.

Removing someone while they are writing can go wrong. `@atproto/pds` 0.7.3 checks that they are a member and lists them as a writer in two steps. When the removal comes in between, they are no longer a member but still a writer, so what they wrote stays in the circle, and removing them again changes nothing. On the PDS alone this happened in 19 of 400 tries. Both apps therefore also call `com.atproto.space.removeWriter` after a removal, and then it didn't happen in 400. The [test](../tests/at-once.test.ts) that found this still watches for it.

## Experiment — one network for both apps

Done. Both indexes follow one PDS, and `pnpm dev` runs them that way.

- **Conversations carry over.** Threads, replies and votes made in either app show up in the other, in public and private circles. Changing a vote in the other app replaces it instead of adding one.
- **Removal works across apps.** An owner removed a member in Effect who had been let in through Solid. Solid refused the member as well, and their thread was gone from both. The Space host tells both apps that the circle changed, which took 8 to 16 ms on the local network.
- **Invitations carry over once someone opens the circle.** Only the owner's PDS knows the member list, and it tells nobody that they were added. Members can read the list, though. So as soon as any member opens the circle in an app, that app knows everyone in it and lists the circle for them. Before that, someone who was added elsewhere has to open its address. Circles made before December 25, 2026 don't publish their list, so there only the address helps.
- **Addresses differ.** Solid puts a `!` before a private circle's key and Effect doesn't, so a link to a private circle only works in the app it came from.
- **Top-level comments are written differently.** Solid points them at the opening post, and Effect leaves `replyTo` out as the lexicon says. Both read both.

Still open: how an app could learn about an invitation when no member has opened the circle there, and whether the two should agree on one address format.

## Experiment — a second PDS

`pnpm dev:two` starts [a second PDS](../packages/network/README.md#a-second-pds) with two people on it, Zoe and Ines. Both apps knew only one PDS at first. On December 25, 2026 we tried what happens with two, and then made both apps follow a list of them:

| | Solid before | Effect before | Both now |
| --- | --- | --- | --- |
| Zoe signs in | works | refused | works |
| Her thread in a private circle on the first PDS | shown | missing. The page said "Nothing here yet" | shown |
| A private circle that she owns, opened by a member from the first PDS | works | "The server that stores this didn't answer" | works |
| A public circle on the second PDS | missing | missing | shown |
| She writes in a public circle on the first PDS | saved in her repo, but never shown | can't sign in | shown |
| The owner adds her by name | works | refused | works |

**Between the PDSes themselves everything worked from the start**, and [a test](../packages/network/tests/second-pds.test.ts) checks it: finding names, reading, writing and removing. While the owner's PDS is off, nobody gets new access to a circle, but members elsewhere can still write. Someone's first post in a circle then stays out of sight until their PDS tells the owner's again. It does so by itself: when we tried, the post was listed 47 seconds after it was written.

What we learned while building it:

- **Slow is worse than off.** A PDS that is off refuses at once. One that takes the connection and never answers makes everyone wait. In Effect, one member on such a PDS left the whole circle and Home empty for everybody in it. Both apps now wait two seconds for one person's records and three for a Space host. After that they show what they have.
- **It still costs time.** While a PDS hangs, pages with a private circle that one of its people just wrote in took about 2 seconds in Solid and 4 to 6 in Effect, whose pages ask several times. Public pages stayed as fast as ever.
- **Several PDSes can speak of one account.** After a move the old PDS says that the account is switched off, and an app that believes it deletes everything the person wrote. So both apps ask the PLC directory where an account lives and only listen to that PDS.
- **A moved repo has an old signature.** The new PDS can't sign the last commit again, so it stays signed with the old key until the person writes something. Effect checked signatures and refused such a repo. It no longer does, since it reads each repo from the PDS that has the key anyway.
- **The two still notice changes differently.** Solid follows the firehose of each PDS and remembers how far it got. Effect also compares all repos every ten seconds, so it needs no memory. When a PDS comes back, both catch up by themselves.

Still open: following the whole network instead of a list. That needs a relay, which passes on the events of every PDS, and then Effect couldn't compare all repos any more.
