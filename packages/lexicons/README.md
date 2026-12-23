# Lexicons

Edit the JSON in [definitions](definitions). From the repository root, `pnpm lexicons` generates each app’s own `src/lexicons/` with its local CLI flags. Install runs the same generators. Effect keeps its output in Git. Solid regenerates it locally. [lexicons.json](lexicons.json) records the external resolutions.

| Files | Source | Pinned at |
| --- | --- | --- |
| `garden/msg/*` | [erlend-sh/thread-lexicon](https://github.com/erlend-sh/thread-lexicon), draft 9, public domain | commit `9958f3fa9300d814dbd00303a6004954ca2a5130` |
| `site/standard/theme/*` | `lex install`, referenced by `garden.msg.group` | `basic` `bafyreiabm6f64zosv5jcdmwd3qvekjhoi7enevg53rxj734ney4sd6lmku`, `color` `bafyreicps42z5maxdqwml7t3klsrrpk332jthyfgpeb4zjn3wlvp5vyjia` |
| `com/atproto/label/defs.json` | `lex install`, referenced by `garden.msg.*` | `bafyreidp2wpcbzl2qiob2uwoc7lhntojx3tjcr553mmahw2f5cumtm3wpm` |
| `de/einzelmensch/circles/circle.json` | This project, the only custom lexicon | Not published. Keep it off the real network. |
