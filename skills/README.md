# Agent Skills for carousel generation

Each folder is one [Agent Skill](https://platform.claude.com/docs/en/build-with-claude/skills-guide): a `SKILL.md` with `name` and `description` in its front matter, plus reference files Claude reads when it needs them.

| Skill | Used by | What it does |
| --- | --- | --- |
| `real-estate-photo-curation` | photos step | Picks the cover, gallery pairs, the closing photo and a panorama, and drops weak shots |
| `listing-slide-copy` | texts step | Headline, meta line, price and call to action, with per-language norms in `reference/` |
| `instagram-caption` | caption step | Caption structure, hashtags and alt texts |
| `anti-slop-editor` | texts and caption steps | Bans stock phrases (`banned-phrases.json`) and invented numbers |
| `brand-voice` | texts and caption steps | The agency's voice; `reference/<brand>.md` is chosen by the offer's brand kit |

`pnpm skills:sync` uploads them to the Anthropic API and prints the `CAROUSEL_SKILLS` value to put in `.env`. Without `CAROUSEL_SKILLS` the server puts the same texts into the system prompt, so these folders are the single source either way.

`banned-phrases.json` is also read by the server: `slopWarnings` in `src/server/carousel/quality.ts` flags any banned phrase left in a text.
