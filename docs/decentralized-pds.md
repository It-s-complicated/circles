# What decentralized PDSes change

A normal web app has one database that knows everything. Here, everyone's posts live on their own server, a PDS, and our index is only a copy. This page collects what surprised us because of that, most important first. How each app deals with it in detail is in the architecture notes of [Solid](../apps/solid/docs/architecture.md) and [Effect](../apps/effect/docs/architecture.md).

A private circle is a **Space** in atproto. The PDS of the circle's owner is its **Space host**: it knows the members and decides who may read. It hands out a **credential**, a pass for reading that circle for ten minutes.

**How sure are we?** Each point ends with where it comes from:

- **Measured:** we saw it on our local network with `@atproto/pds` 0.7.3.
- **Read:** it's in the [Spaces proposal](https://github.com/bluesky-social/proposals/blob/9624615ac48b9c77ee1a37967e3dc8c13865dfc9/0016-permissioned-data/README.md) (a beta, December 2026), in someone's code or in a bug report.
- **Assumed:** it follows from the design, but we haven't tried it.

Our network normally has only **one PDS**, and `pnpm dev:two` adds [a second one](../packages/network/README.md#a-second-pds). We say so where we tried something with two. Everything else we say about slow, broken or unfriendly servers elsewhere is assumed, or read in other people's reports.

## Who may read

### Nobody tells you which circles you were added to

- **One database:** look up your memberships.
- **With PDSes:** only the Space host knows them. Your own PDS lists the circles you own or have written in, not the ones you were let into.
- **In Circles:** both apps keep a list of circles worth asking about. It is filled when an owner adds you there, when you open a link, and from the member lists of circles that someone has already opened there. So a circle you were added to in one app can be missing from the other app's directory until any member opens it there. Its address works right away.
- **Elsewhere:** Flock, a Slack clone, had [the same problem](https://github.com/atproto-sandbox/atprotocol-slack-clone/blob/86c4b3b4fca1bb17fd5261384975a537cfa7fe70/.ai/upstream/U10-invitation-discovery.md). It gives everyone an inbox for invitations, and uses links for people who don't have one yet.

*Measured: a new member's `listSpaces` was empty until they wrote something, though they could already read. Read: Flock's notes.*

### Asking "may they read this?" is a call to another server

- **One database:** one query for all circles.
- **With PDSes:** one question per circle, to that circle's owner's PDS. There is no call for several at once. If that server is slow or down, you wait or get no answer.
- **In Circles:** no answer counts as no. The apps started out asking about every circle on every request. The "Private access" part of [Solid's notes](../apps/solid/docs/architecture.md#private-access) and "Access to private circles" in [Effect's](../apps/effect/docs/architecture.md#access-to-private-circles) say what they do at the moment.
- **Elsewhere:** the apps we read avoid asking the Space host on every page:

| App | How it decides who may read |
| --- | --- |
| [Bulletin](https://github.com/bluesky-social/bulletin/blob/d2988c4c9189a04c2519a1db2b2d324774d92f6e/app/%5Bhandle%5D/page.tsx), Bluesky's example | Asks Bluesky's API whether you follow the owner, for the one board you open |
| [secretsky](https://github.com/mmattbtw/secretsky/blob/05535cceb577848c799a9963f4aa37435b4c9c9f/lib/follows.ts), a private microblog | Looks in its own copy whether you follow each other |
| [Colibri](https://github.com/colibri-social/api/blob/1430b16012f3c1cd39844e8ac9e06ed21d8bb2e1/packages/community/src/access.ts), communities | Manages the communities itself, so it decides from its own roles |
| [Contrail](https://github.com/flo-bit/contrail/blob/64778d1bbda32f94d40fa5d234c52c76a6431be2/packages/contrail-spaces/README.md), a library | Asks once and remembers the answer, often for ten minutes |

*Measured with two PDSes: while the owner's PDS is down, members elsewhere can't get in, but can still write to their own repo. Read: the proposal and the code or docs of these projects. Assumed: what a slow PDS does to a page.*

### Removing someone isn't instant everywhere

- **One database:** delete the row, and the next request is refused.
- **With PDSes:** a removed member gets no new credential, but one they already have keeps working until it runs out. Every PDS can check it without asking the Space host again.
- **In Circles:** so having a credential proves nothing about right now. Our apps don't hand credentials to anyone, but another app could still use one.
- **Elsewhere:** the proposal calls short lifetimes [the main way to revoke access](https://github.com/bluesky-social/proposals/blob/9624615ac48b9c77ee1a37967e3dc8c13865dfc9/0016-permissioned-data/README.md#credential-expiration-and-revocation). A Space host may also cancel a credential early with `notifyCredentialsRevoked`. Contrail's docs accept that removals can lag.

*Measured: after a removal a new credential was refused, while the old one could still read a post written later. It stopped working within ten seconds of its ten minutes being over (we moved the clock instead of waiting). Read: PDS 0.7.3 accepts early cancellations, but we found no code in it that sends one.*

### Members can't see who else is in, unless the owner publishes it

- **One database:** show the member list to whomever you like.
- **With PDSes:** only the owner can ask for it. Others can only find out who has *written* something. With the setting `publishMembers`, the PDS [keeps a copy of the list](https://github.com/bluesky-social/proposals/blob/9624615ac48b9c77ee1a37967e3dc8c13865dfc9/0016-permissioned-data/README.md#publishing-to-readers) in the circle, where every member can read it.
- **Why it matters:** it also makes removals visible to apps. Without it, an app isn't told when someone who never wrote anything is removed.
- **In Circles:** circles made since December 25, 2026 publish their list. The form for a new circle says so.
- **Elsewhere:** Flock [kept lists of its own](https://github.com/atproto-sandbox/atprotocol-slack-clone/blob/86c4b3b4fca1bb17fd5261384975a537cfa7fe70/.ai/upstream/U3-member-readable-roster.md), which could disagree with the real one. It now uses `opensocial.group`, where memberships are records that members can read.

*Measured: we removed someone who had never written anything, 20 times each way. With the setting, a registered app heard of it every time, within about 20 ms. Without it, never.*

### Notifications can get lost

- **One database:** you make every change yourself, so you know about it.
- **With PDSes:** an app has to register with each circle's Space host. The registration lasts as long as the credential it came with, so about ten minutes. Updates may get lost on the way.
- **What helps:** every update names the one before it, so an app can see that it missed something and catch up. After a registration has run out, the next change brings one last "expired" message, then silence.
- **In Circles:** a notification is only a reason to ask the Space host again. In case one gets lost, the apps ask again after nine minutes anyway. So a removal usually counts within milliseconds, and after nine minutes at worst.

*Measured: the "expired" message and the silence after it. Read: the rest, in [Write notifications](https://github.com/bluesky-social/proposals/blob/9624615ac48b9c77ee1a37967e3dc8c13865dfc9/0016-permissioned-data/README.md#write-notifications). Assumed: how often updates get lost.*

### You can't leave on your own

- **One database:** a "Leave" button deletes your row.
- **With PDSes:** the member list belongs to the owner, and only the owner can change it.
- **In Circles:** you can unfollow a circle, which keeps your access. Our page says that only the owner can remove you.
- **Elsewhere:** the group server that Flock runs [has a call for leaving](https://github.com/atproto-sandbox/atprotocol-slack-clone/blob/86c4b3b4fca1bb17fd5261384975a537cfa7fe70/.ai/upstream/U1-writer-eviction.md). Circles on a normal PDS don't.

*Measured: removing yourself is answered with `NotAuthorized`. Read: Flock's notes. More in [the experiment](comparison.md#experiment--voluntary-departure-from-a-private-space).*

## Whose data it is

### What you wrote stays yours, even after you're removed

- **One database:** the owner or the app can delete anything.
- **With PDSes:** your posts are in your own repo. Removing you only takes your repo off the circle's list. Hiding a comment is a note by the owner that apps respect, not a deletion.
- **In Circles:** a removed member's posts disappear for everyone else. If they are let in again, everything comes back, but only once they write something new.
- **Good to know:** deleting a circle doesn't delete what its members wrote in it either.

*Measured: removal, return and hiding. The [rules test](../tests/README.md#the-rules) checks them all the time. Read: [deleting a circle](https://github.com/bluesky-social/proposals/blob/9624615ac48b9c77ee1a37967e3dc8c13865dfc9/0016-permissioned-data/README.md#space-deletion).*

### Anyone can write anything into their own repo

- **One database:** your server checks every write, so bad data never gets in.
- **With PDSes:** people can write with any app, or none. The rules have to be applied when reading.
- **In Circles:**
  - "Hide this thread" only counts if the circle's owner wrote it. From anyone else it means nothing.
  - One person can have two votes on the same thing. The newest counts.
  - Texts can be longer than our forms allow, so we show them up to the limit of the shared format.
  - A removed member can keep writing into their own part of the circle. Nobody sees it.
- **Elsewhere:** Flock lists forged membership records as [one of its risks](https://github.com/atproto-sandbox/atprotocol-slack-clone/blob/86c4b3b4fca1bb17fd5261384975a537cfa7fe70/docs/decentralization-risks.md).

*Measured: decisions by others are ignored, and the removed member's write. Read: the rest, in our own code.*

### A public record must never point at a private one

- **One database:** a link between two rows is nobody's business.
- **With PDSes:** public records go out to the whole network and get copied. A public vote on a private thread would tell everyone that the circle exists and where. You can't take that back.
- **In Circles:** everything about a private circle, even votes and follows, is written inside it. The apps look up what a record points at in that same circle first, and ignore records that cross the border. Private addresses stay out of logs and page titles too.

*Read: our own code, which has tests for this. Assumed: that others would keep a leaked address, because our network has no others.*

### Private doesn't mean encrypted

- **One database:** the operator can read everything, and people know who that is.
- **With PDSes:** there are more operators. Each member's PDS can read what that member wrote, and every app that a member lets in can read the whole circle.
- **In Circles:** the form for a new circle says so.

*Read: "[access control, not confidentiality](https://github.com/bluesky-social/proposals/blob/9624615ac48b9c77ee1a37967e3dc8c13865dfc9/0016-permissioned-data/README.md#introduction)" in the proposal.*

## Many servers, many apps

### One action can be several steps

- **One database:** a transaction. All of it happens, or nothing.
- **With PDSes:** the writer's repo, the member list and the list of writers are kept apart, possibly on different servers. Something else can happen in between.
- **In Circles:** someone removed at the very moment they were writing could stay on the list of writers, so their posts stayed visible. Removing them again changed nothing. Both apps now also call `removeWriter` after a removal.

*Measured on the PDS alone: it went wrong in 19 of 400 tries, and in 0 of 400 with the extra call ([PR 23](https://github.com/It-s-complicated/circles/pull/23)). This one is a gap in PDS 0.7.3 and could be fixed there. [A test](../tests/at-once.test.ts) watches for it.*

### Between two servers, a post can go missing

- **One database:** a saved post is there for everyone.
- **With PDSes:** your post is saved on your PDS, which then has to tell the Space host that you wrote something. If that message doesn't arrive, the post exists, but apps don't know to look for it.
- **In Circles:** both apps ask the Space host who has written something. So they would miss such a post, and nobody would see an error. With our one PDS this can't happen, and between two local ones we didn't see a post get lost. With the owner's PDS off, a first post went missing for a while, until the writer's PDS tried again. It was listed after 47 seconds.
- **Elsewhere:** two open reports from the real network, as of December 25, 2026:
  - Between two of Bluesky's own servers, [a write took about 10 seconds](https://github.com/bluesky-social/atproto/issues/6104) and the writer never appeared in the list. A second person saw the missing writer too. Between Bluesky and Eurosky it worked.
  - After an account moved to another PDS, its old one [kept such messages to itself](https://github.com/bluesky-social/atproto/issues/6223). People still on the old PDS could write into the moved account's circles, but the new Space host never heard of it.

*Measured: the first post while the owner's PDS was off. Read: both reports, and the code that the second one blames, which is still in PDS 0.7.3. Assumed: what our apps would do.*

### Every app decides which servers it trusts

- **One database:** your app only talks to your own server.
- **With PDSes:** someone's name or account can lead your server to any address, even one inside your own network. And whoever you turn away can't take part.
- **In Circles:** each app has a list of PDSes that it follows. It reads their public posts, and their people can sign in. For private circles, Effect stays with that list, while Solid talks to any server on the public internet. An account's DID document says which PDS may speak for it, so a PDS can't post in the name of somebody else's people.
- **What went wrong before:** with only one PDS on the list, Solid let people from elsewhere sign in and write in public circles, but never showed what they wrote. Effect turned them away.

*Measured with both apps and a second local PDS. [The experiment](comparison.md#experiment--a-second-pds) has the rest. Read: which servers they talk to outside a local network.*

### A slow server is worse than one that is off

- **One database:** if it's down, everything is down, and you notice.
- **With PDSes:** a server that is off refuses at once. One that takes the connection and never answers keeps you waiting, and one circle can have people on many servers.
- **In Circles:** both apps wait two seconds for one person's records and three for a Space host. Then they show what they have. Before that, one member on such a PDS left the circle empty for everyone in Effect.

*Measured with a second PDS that never answered. [A test](../tests/elsewhere.test.mjs) checks it.*

### What you just wrote isn't there yet

- **One database:** save, reload, there it is.
- **With PDSes:** the post goes to your PDS first. Our index only learns about it when it reads it back.
- **In Circles:** after a write, both apps wait until it has arrived in their index, for a few seconds at most. If it takes longer, the write still counts, because it is safe in your repo.

*Read: our own code.*

### Other apps use the same data

- **One database:** only your code writes to it.
- **With PDSes:** what you write in Solid shows up in Effect. That's the point, but every small choice becomes something the other one has to understand.
- **In Circles:** Solid says that a top-level comment answers the opening post, and Effect leaves that out. Both read both. Page addresses aren't shared at all, so a link to a private circle only works in the app it came from. More in [the experiment](comparison.md#experiment--one-network-for-both-apps).

*Measured: the [parity](../tests/parity.test.mjs) and [interop](../tests/interop.test.mjs) tests compare both apps.*

### Names move, accounts don't

- **One database:** you decide whether a name can be used again.
- **With PDSes:** a handle like `milo.test` can belong to someone else tomorrow. The account behind it has a permanent ID, its DID.
- **In Circles:** when someone moves to another PDS, their posts stay and show the new name. Access is given to the DID. When an owner adds someone, the app looks up who has the name right now. A half-written post isn't sent if its page address has come to mean another circle.

*Measured: the move, between our two PDSes. Read: the rest, in our own code.*

## Still open

- What our apps do when an account that **owns a private circle** moves to another PDS. For people who only wrote in public, moving works. [The two reports](#between-two-servers-a-post-can-go-missing) are good cases to try first.
- Following the whole network instead of [a list of PDSes](comparison.md#experiment--a-second-pds).
- How an app could learn about an invitation by itself.
- What a "Leave" button could promise.

## Follow what changes

The links above go to the versions we read, so they won't show anything newer. These do:

- [Flock's list of requests](https://github.com/atproto-sandbox/atprotocol-slack-clone/tree/main/.ai/upstream) for the makers of atproto, with what is solved and what is still open. They are drafts: Flock says that none has been posted yet (December 2026).
- [The Spaces proposal](https://github.com/bluesky-social/proposals/tree/main/0016-permissioned-data) itself.
- [Issues and pull requests about Spaces](https://github.com/bluesky-social/atproto/issues?q=space+in%3Atitle+sort%3Aupdated-desc) in the atproto repository, for what is being fixed.
- [The atproto roadmap for the first half of 2027](https://atproto.com/blog/atproto-roadmap-2027). It is about stability and names no new features for Spaces, so we shouldn't wait for a list of your circles or a way to leave one.

Found another one? Add it here, with how you know.
