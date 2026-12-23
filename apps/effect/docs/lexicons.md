# Lexicons

[Shared definitions](../../../packages/lexicons/definitions) hold the JSON. Effect generates TypeScript in `src/lexicons/`. Run `pnpm lexicons` after changing the JSON, and never edit the generated files.

| Lexicon                                           | Source                                                                                                                                                                                       |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `garden.msg.*`                                    | [erlend-sh/thread-lexicon](https://github.com/erlend-sh/thread-lexicon) at [`9958f3f`](https://github.com/erlend-sh/thread-lexicon/commit/9958f3fa9300d814dbd00303a6004954ca2a5130), draft 9 |
| `com.atproto.label.defs`, `site.standard.theme.*` | Referenced by `garden.msg`, installed with `lex install` and pinned in [lexicons.json](../../../packages/lexicons/lexicons.json)                                                             |
| `de.einzelmensch.circles.circle`                  | This project. The type of a private circle's space                                                                                                                                           |

`de.einzelmensch.circles.circle` exists only in this repo and on local networks. **Don't publish it to the real network.** The [local network](../../../packages/network/src/network.ts) publishes the files to an account on the local PDS, because the PDS has to look up the space type to know which collections an OAuth `space:` scope covers.

garden.msg is a draft, so it's vendored instead of fetched. To update, replace the files from a newer commit, change the hash above and run `pnpm lexicons`, `pnpm check` and `pnpm test`.
