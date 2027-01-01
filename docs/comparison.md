# Comparing the apps

## Shared behavior

Public visitors can browse circles and threads. Signed-in users can create public or private circles, follow and unfollow them, start threads, reply and vote. Home has the threads of the circles they follow, and Public those of every public one. Both apps sort thread lists by New or Top. Owners hide and restore threads and comments, and lock and pin threads. Private circle owners control who has access. Unfollowing a circle and losing access are separate operations.

Threads, replies and votes carry over between apps. Changing a vote in the other app replaces the previous vote. When the owner removes a member, their contributions and votes disappear from the circle in both apps. If the owner adds them back, their earlier contributions reappear once they write in the circle again.

Both apps run on one [local network](../packages/network/README.md) with one seed. The [parity test](../tests/parity.test.mjs) checks that the same person finds the same circles, comments and scores in both. The [interop test](../tests/interop.test.mjs) uses one circle through both. The [rules test](../tests/rules.ts) lets several people use one circle in any order, or at the same moment, and checks what each of them sees. None of them needs `pnpm dev`.

[What decentralized PDSes change](decentralized-pds.md) explains how the apps discover invitations and handle membership changes.

## Agreed behavior

These decisions apply to both apps. [Implementation status](https://github.com/It-s-complicated/circles/issues/8) tracks which features are still pending.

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

## Implementation differences

- **Private circle links.** Solid prefixes the circle key with `!`. Effect uses the key alone. Open a private circle link in the app that created the link.
- **Top-level comments.** Solid sets `replyTo` to the opening post. Effect omits it. Both apps read either form.
- **Votes on opening posts.** Both apps vote on the thread. When another app votes on the opening post instead, Solid counts it toward the thread score and Effect ignores it.
- **Private circles on other PDSes.** Effect only contacts PDSes it follows. Solid can also contact other public servers for private circles. [Which servers to trust](https://github.com/It-s-complicated/circles/issues/31) is still open.
- **Public records.** Solid resumes each PDS firehose from a saved cursor. Effect follows the firehose and also checks repository revisions every ten seconds.
