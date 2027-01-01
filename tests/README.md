# Tests for both apps

Everything here starts a temporary network and both apps, uses them from the outside and compares. What only concerns one app is tested in that app.

| Command, from the root | What it does                                                                                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:parity`     | The same person finds the same things in both                                                                                                                                                   |
| `pnpm test:interop`    | One circle through both apps, told as a story                                                                                                                                                   |
| `pnpm test:elsewhere`  | Both apps with a second PDS: people from there sign in, write and move, and it can be off or never answer                                                                                       |
| `pnpm test:rules`      | One circle through both apps, in any order: people post, answer, vote, get let in and removed, the owner hides, locks and pins, and [a model of the rules](rules.ts) says what everyone may see |
| `pnpm test:browser`    | The production builds in Chromium: signing in through the PDS, writing, voting, losing access, every page on a small phone, and logs that name no private circle                                |

`pnpm test` runs the first three. CI runs them all. For the browser tests run `pnpm --filter @circles/tests exec playwright install chromium-headless-shell` once.

When changing a test parser, check that the test catches a fault in the raw response. For example, put private text in a 404 body and check that the test fails. A correct status alone won't catch the leak.

When silencing an expected error, match only that failure during the operation that causes it. Check what was captured and restore normal output even if an assertion fails.

## The rules

[rules.ts](rules.ts) is a third description of what the apps should do, and it judges both. Change it when [docs/comparison.md](../docs/comparison.md) changes, never because an app does something else. [play.mjs](play.mjs) turns its actions into clicks and requests.

[circle.oracle.test.ts](circle.oracle.test.ts) uses [TanStack Oracles](https://tanstack.com/oracles/latest) to make up the actions and to shrink a failure to the few that matter. It also plants wrong answers, to see that the test would notice them. When it fails, it prints a command that replays the same history.

The package is young and changes often, so its version is pinned. The apps run in processes of their own, so its `oracle-gaps`, which changes code to see whether a test notices, can't look into them. Break a rule in an app by hand instead.

[at-once.test.ts](at-once.test.ts) lets three things happen at the same moment, such as two answers and the owner locking the thread. It has to end as if they had happened one after the other, in any order, and in both apps the same. Who is first is luck, so a failure may take a few runs to come back. It says nothing about what someone sees while it happens.
