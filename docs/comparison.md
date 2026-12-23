# Comparing the apps

## Shared behavior

Public visitors can browse circles and threads. Signed-in users can create public or private circles, join or leave their feeds, start threads, reply and vote. Both apps sort thread lists by New or Top. Private circle owners control who has access. Leaving a feed and losing access are separate operations.

[The first shared test](../tests/parity.test.mjs) checks the directory as a visitor, as a private circle's owner, then as a visitor again. Run it with `pnpm test:parity` while `pnpm dev` is running.

## Open choices

These describe the imported versions. Decide each one as it becomes relevant.

| Scenario | Solid | Effect |
| --- | --- | --- |
| Browse beyond joined circles | Public threads | All visible threads including accessible private circles |
| Read replies | New or Top at every level | By score, with collapsible branches |
| Create a circle | Explicit visibility choice | Public selected initially |
| Remove a member with a page open | Rechecks on navigation or return to the tab | Refreshes the open page every minute |
| Apply existing owner overrides | Honors hide, lock, pin and rename | Ignores them |
| Read timestamps | Relative | Calendar dates |
| Enter a circle name | 80 characters | 60 characters |
| Write a post or comment | 20,000 characters | 10,000 characters |

Neither app has controls to create moderation overrides.

## An experiment to try later

Run both indexes against one test network. Create a private circle in Solid and open it as a member in Effect. Reply in Effect, read the reply in Solid, then remove the member and observe both pages. Record what each app learns from the Space host, what its index retains and when its UI changes.

Today each app starts its own network. Sharing the same JSON definitions is only the first step toward that experiment.
