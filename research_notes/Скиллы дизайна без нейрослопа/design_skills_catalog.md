# Agent Skills for visual/graphic design: catalog for AI-generated static graphics (1080×1350 real-estate Instagram carousels)

All repository metadata (stars, licence, push/commit dates) was read from the GitHub API on 2026-12-22. SKILL.md and reference texts were read from the default branch the same day. Install counts come from skills.sh, seen 2026-12-22. No skill was installed, cloned or run. Skill text is described as data.

## Which design skills exist, and what does each instruct?

### Takeaway
Ranked for fixed-canvas carousels: (1) social-media-skills/instagram-carousel-skill (closest numeric rules), (2) the slide rules in Anthropic's pptx skill, (3) impeccable's craft floor, (4) Anthropic frontend-design (anti-default list and two-pass process), (5) artemnovitckii/claude-carousel-skill, (6) MengTo no-ai-design-slop (removal test), (7) taste-skill photo rules, (8) Anthropic canvas-design (static, but art-poster oriented). This ranking is the researcher's judgement about fit; no comparative benchmark of these skills was found.

### Cited Findings

**Comparison table** (details and URLs below)

| Rank | Skill | Licence | Stars (repo) | Installs (skills.sh) | Last update |
|---|---|---|---|---|---|
| 1 | social-media-skills/instagram-carousel-skill | MIT | 33 | not seen | push 2026-11-11 |
| 2 | anthropics/skills pptx | Apache-2.0 | 210,612 | 283.5K | path commit 2026-11-16 |
| 3 | pbakaus/impeccable | Apache-2.0 | 129,336 | 504.6K | path commit 2026-12-14 |
| 4 | anthropics/skills frontend-design | Apache-2.0 | 210,612 | 1.3M | path commit 2026-09-03 |
| 5 | artemnovitckii/claude-carousel-skill | MIT (file text) | 11 | not seen | push 2026-11-18 |
| 6 | MengTo/Skills no-ai-design-slop | MIT | 12,550 | not seen | path commit 2026-08-28 |
| 7 | Leonxlnx/taste-skill | MIT | 132,112 | 925.2K | path commit 2026-12-17 |
| 8 | anthropics/skills canvas-design | Apache-2.0 (fonts OFL) | 210,612 | 158.4K | path commit 2026-04-20 |
| — | nextlevelbuilder/ui-ux-pro-max-skill (banner-design) | MIT | 166,520 | 527.6K (ui-ux-pro-max) | banner path 2026-08-31 |
| — | anthropics/skills theme-factory | Apache-2.0 | 210,612 | 117.7K | 2026-04-20 |
| — | anthropics/skills brand-guidelines | Apache-2.0 | 210,612 | 132.9K | 2026-04-20 |
| — | vercel-labs/agent-skills web-design-guidelines | MIT (README statement; no LICENSE detected by GitHub) | 36,206 | 1.0M | repo push 2026-12-11 |

Install counts: [skills.sh leaderboard](https://skills.sh), [skills.sh anthropics/skills](https://skills.sh/anthropics/skills). The pages do not state the counting period or method beyond "all time" on the leaderboard.

**1. instagram-carousel-skill** — [SKILL.md](https://github.com/social-media-skills/instagram-carousel-skill/blob/main/skills/instagram-carousel-skill/SKILL.md), [design-rules.md](https://github.com/social-media-skills/instagram-carousel-skill/blob/main/skills/instagram-carousel-skill/references/design-rules.md), licence MIT per front matter and repo.
- Canvas 1080×1350 JPEG; the file says the Instagram API accepts 4:5 to 1.91:1 and rejects 3:4; the profile grid crops 4:5 to 3:4, losing about 34 px per side.
- Margins: sides 88 px, top 100, bottom 120. Text starts at the same height (300 px) on every text slide. Keep important text out of the top-right (slide counter) and bottom-left (tag icon).
- Type (on 1080 px width): cover headline 150–200 px serif or 130–150 sans; slide headline 128 serif / 96 sans (floor 72/64); body 54 px, never below 40. If text does not fit at the floor, split the slide rather than shrink.
- Text amount: one idea per slide; headline ≤8 words and 2 lines; body ≤30 words (45 max); accent colour on 1–3 words; at most two font families; no emoji on slides.
- Template tells to avoid: progress bar, slide numbers or swipe arrow on every slide; logo on every slide; headline + subline + icon + button on one slide; stock photos from different shoots; floating phone mockups. (Its renderer itself puts a small arrow on the cover only.)
- Content: write 10 covers before choosing; cover names a result or tension, ≤8 words; slide 2 must work as a cover on its own; one ask on the last slide; alt text per slide; never invent numbers or reviews.
- Review: open every slide at full size, a contact sheet, and judge the cover from a grid-crop preview; reject a slide that could be swapped into another brand's carousel unchanged.
- It is oriented to educational/personal-brand carousels and includes posting through a third-party service (WoopSocial), which is irrelevant to a design-rules extraction.

**2. pptx (Anthropic), "Design Ideas" section** — [SKILL.md](https://github.com/anthropics/skills/blob/main/skills/pptx/SKILL.md); [README](https://github.com/anthropics/skills/blob/main/README.md) states docx/pdf/pptx/xlsx are open source (Apache 2.0), and `skills/pptx/LICENSE.txt` is Apache 2.0.
- Palette specific to the topic: if the colours would work for any other deck, they are not specific enough. One colour dominates (60–70%), 1–2 supporting tones, one sharp accent. Do not default to blue or to cream/beige backgrounds.
- Pick one visual motif and repeat it; left-align body text; same-type slides keep titles at the same position, font, size; consistent gaps; 0.5" minimum margins (slide units, not pixels).
- Explicit AI tells: never accent lines under titles; never decorative colour bars, header/footer bars, side stripes or single-side borders.
- Visual QA: render every slide to an image, check overflow first, then overlaps, uneven gaps, edge margins, alignment; a fresh-eyed subagent is suggested.
- Some of its advice conflicts with other skills here: it says every slide needs a visual element and suggests icons in coloured circles and italic accent text.

**3. impeccable** — [SKILL.md](https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/SKILL.md), [craft-floor.md](https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/reference/craft-floor.md), [typeset.md](https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/reference/typeset.md), licence Apache 2.0, with a [NOTICE.md](https://github.com/pbakaus/impeccable/blob/main/NOTICE.md). SKILL.md version 4.13.16.
- Scoped to frontend/UI (websites, apps, native screens), with ~23 sub-commands and a CLI "detect"/"shot" tool the skill runs locally.
- "Brief wins": pinned fonts/palettes are honoured over pattern warnings; refinement keeps identity, redesign replaces it; ask before adding claims or changing factual copy.
- Craft floor: contrast ≥4.5:1 body, ≥3:1 large; on coloured surfaces tint secondary text from the hue rather than grey; shadows need offset and blur (zero-offset halos are decoration); tight groups with generous separation; tracking floor −0.04em; clear size/weight steps; test real copy and fix overflow.
- Refused defaults: same-size icon+heading+text card grids; nested cards; big-number hero metric template; eyebrow/kicker above a heading (marked as a hard ban); 01/02/03 numbering without real sequence; gradient text; decorative glass/blur; one-sided accent bars on rounded boxes; hard offset shadows; system display faces (Impact, Arial Black) as display voice; unicode/emoji as icons; geometric masks faking photo cut-outs; choosing light/dark by category.
- Typography: fewest families and roles; combine size, weight, space, tone; light text on dark needs a bit more leading, tracking and weight; consider localisation expansion.

**4. frontend-design (Anthropic)** — [SKILL.md](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md), Apache 2.0 ([LICENSE.txt](https://github.com/anthropics/skills/blob/main/skills/frontend-design/LICENSE.txt)).
- Ground choices in the subject's industry, materials and vernacular; use real content.
- One family or two clearly distinct; deliberate type scale; avoid single-word headline highlighting, all-caps labels, unnecessary labels above content.
- Structure devices (borders, numbering, eyebrows, dividers) only when they carry information.
- Named AI-default looks: warm cream + high-contrast serif + terracotta; near-black + single acid-green or vermilion accent; broadsheet hairlines with zero radius; identical rounded SaaS cards with soft grey shadow and gradient washes; template chrome (tracked caps eyebrows, middle-dot meta strings, "WORD — fragment" labels, tinted near-blacks like #0B0B0B/#111, mono data labels, arrows appended to links). Allowed if the brief asks.
- Process: first a compact plan (4–6 hex colours, type roles, layout with ASCII wireframes), critique it against the brief and revise generic parts, then build; screenshot self-critique; one memorable element, the rest quiet.
- The Anthropic blog (2025-11-12) says the skill "dramatically improves" output, supported only by side-by-side screenshots, with no metrics or blind comparison. It also advises avoiding Inter/Roboto and purple-on-white gradients. — [Blog](https://claude.com/blog/improving-frontend-design-through-skills)
- A frontend-design plugin also exists in anthropics/claude-code, but that repo's licence is "All rights reserved" under Commercial Terms — [LICENSE.md](https://github.com/anthropics/claude-code/blob/main/LICENSE.md). Use the anthropics/skills copy.

**5. claude-carousel-skill** — [SKILL.md](https://github.com/artemnovitckii/claude-carousel-skill/blob/main/skills/carousel/SKILL.md), [design.md](https://github.com/artemnovitckii/claude-carousel-skill/blob/main/skills/carousel/references/design.md), [LICENSE](https://github.com/artemnovitckii/claude-carousel-skill/blob/main/LICENSE) is MIT text plus OFL fonts (GitHub API reports NOASSERTION, probably due to the appended font note).
- Default 1080×1440; 1080×1350 by flag. 88 px margins all sides; every element an absolutely positioned layer; one biggest thing per slide; left-align on the margin; if a slide feels full, split it; slide 1 gets the biggest type, the others share one heading size; ≤~30 words per slide; no 1–2-word dangling lines.
- Process: 2–3 reference carousels, 3 hook options and outline approved first, render, inspect contact sheet with overflow outlined in red, fix until clean.
- Its default look (warm cream, orange accent, serif, italic accent word, small uppercase kicker, footer with slide number) matches patterns that frontend-design, impeccable and the MIT carousel skill above flag as generic. Take the process, not the style.

**6. MengTo no-ai-design-slop** — [SKILL.md](https://github.com/MengTo/Skills/blob/main/agent-skills/ui/no-ai-design-slop/SKILL.md), [LICENSE](https://github.com/MengTo/Skills/blob/main/LICENSE) MIT. A companion `audit-ai-design-slop` skill and an ARTICLE.md catalog exist (not read).
- Slop is a reflex choice, not a specific colour or font; suspect it if it could be pasted into an unrelated product, communicates nothing, or competes with content.
- One focal point per view; proximity before containers; size/weight/placement before pills and eyebrows; art-directed imagery; no manufactured proof.
- Removal test: name the element, state its job, delete mentally; if nothing is lost, delete; do not compensate with a new effect.

**7. taste-skill** — [SKILL.md](https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/SKILL.md), MIT ([repo](https://github.com/Leonxlnx/taste-skill)). Version 2.6; sub-skills for print, photographic, type, image-direction and others.
- Web-focused (≥8 page sections for landing pages). Declares a Stop hook running a Node script, so installing it executes code.
- Transferable: one subject or typographic idea dominates the opening; at most one short paragraph; no decorative rules, routine arrows, accent italics, 01/02, eyebrows, uppercase mono labels, card trios, badges, glow, preset purple/neon; take colour from material or light; never invent claims.
- Photo rules ([image-direction](https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/subskills/image-direction/SKILL.md), [photographic](https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/subskills/photographic/SKILL.md)): read each photo first (subject, quiet area, what it proves); one photo leads, full-bleed or ≥60% of the area; crop subject onto a third and keep it whole; put words in the quiet area; no flat veil, only a local 120–160 px gradient at 50–60% under small text; grade a set into one light; never stretch; do not use library photos as the client's property or people.

**8. canvas-design (Anthropic)** — [SKILL.md](https://github.com/anthropics/skills/blob/main/skills/canvas-design/SKILL.md), Apache 2.0; `canvas-fonts` folder ships 27 OFL licence files.
- Two steps: write a 4–6 paragraph "design philosophy", then express it as one PDF/PNG.
- Minimal essential text, thin type mostly, limited palette, nothing overlapping or off-canvas, margins and breathing room; final pass refines without adding elements; multi-page sets must be distinct but related.
- It also asks for museum-style abstract art: repeating patterns, dense marks, pseudo-scientific reference labels, subtle hidden conceptual references. These conflict with a sales carousel where the property and price must be read instantly.

**Other Anthropic design-related skills**
- [theme-factory](https://github.com/anthropics/skills/blob/main/skills/theme-factory/SKILL.md): 10 preset colour/font themes (in `themes/`) applied to slides/docs/pages, or a new one generated; asks the user to choose first. No layout rules.
- [brand-guidelines](https://github.com/anthropics/skills/blob/main/skills/brand-guidelines/SKILL.md): Anthropic's own colours and Poppins/Lora. Not usable as another company's style; only its structure is a template for a brand file.
- The repo also has algorithmic-art, web-artifacts-builder and slack-gif-creator folders (not read) — [folder list](https://github.com/anthropics/skills/tree/main/skills).

**Other community skills**
- ui-ux-pro-max: searchable CSV/Python database of UI styles, palettes, font pairings and UX rules; priority list is web/app UI (touch targets, forms, navigation) — [SKILL.md](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/.claude/skills/ui-ux-pro-max/SKILL.md). Its [banner-design](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/.claude/skills/banner-design/SKILL.md) skill and [reference](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/.claude/skills/banner-design/references/banner-sizes-and-styles.md) say: critical content in central 70–80%, ≤2 typefaces, one CTA, contrast ≥4.5:1, ≤7 words per line and 3 lines for ads, three art-direction options. The reference has no 1080×1350 entry, and several of its figures (e.g. 16 px minimum body) are far too small for a phone-viewed 1080 px slide. A sibling `design` skill advertises "social photos" (that reference not read).
- vercel web-design-guidelines: a UI code-review checklist against a pinned snapshot; no static-graphic content — [SKILL.md](https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md).

**Seen but not opened (unverified)**: [vinimrdi/anti-slop-strict](https://github.com/vinimrdi/anti-slop-strict) (1 star, no licence), [Jumpsy/design-mastery, now resolving as Jumpsy/slopless](https://github.com/Jumpsy/design-mastery) (3 stars, MIT), [f42gh/anti-ai-slop-design](https://github.com/f42gh/anti-ai-slop-design) (0 stars, MIT), [Yupzao/instagram-carousel-skill](https://github.com/Yupzao/instagram-carousel-skill) (0 stars, MIT), [jeevanbavandla/instagram-carousel-skill](https://github.com/jeevanbavandla/instagram-carousel-skill) (17 stars, MIT), [ibelick/ui-skills](https://github.com/ibelick/ui-skills) (12,523 stars, MIT). [hardikpandya/stop-slop](https://github.com/hardikpandya/stop-slop) (19,767 stars, MIT) appears by name to target writing, not visuals; not read.

### Inferences
- No widely adopted skill found is specific to real-estate or property marketing graphics; the best result comes from a project-specific skill composed from the rules above.
- Star and install counts measure popularity, mostly for web UI use, not quality of static graphics. The most carousel-specific skills have very low adoption.
- Useful composite for 1080×1350: margins/type floors/word limits from skill 1; palette, consistency and no-stripes rules from pptx; refused-defaults list from impeccable and frontend-design; photo rules from taste image-direction; removal test from MengTo; render-and-inspect loop common to all.

### Gaps
- No controlled or blind evaluation showing any of these skills improves static social graphics was found (only Anthropic's screenshot comparison for web UI).
- No search for real-estate-specific design skills was run separately; none surfaced in the carousel search.
- openai/skills and large skill directories other than skills.sh were not surveyed.
- Star counts for several large community repos are very high; their authenticity was not assessed.
- The pptx SKILL.md first part (creation mechanics) was not reviewed in full.

## Which rules apply to fixed-canvas static graphics, and which only to web UI?

### Takeaway
Hierarchy, type, palette, spacing, contrast, copy honesty and most "AI tells" transfer; motion, hover/focus states, responsive breakpoints, semantic HTML, touch targets and web measure in ch do not.

### Cited Findings
- **Transfers to static**: subject-grounded palette and type, two families maximum, anti-default looks, one memorable element, plan-then-critique — [frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md).
- **Web only in frontend-design**: motion section, responsive layout, keyboard focus, reduced motion, CSS specificity, button/error/empty-state copy — [frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md).
- **Transfers from impeccable**: contrast ratios, tinted rather than grey secondary text, shadow rule, spacing rhythm, tracking floor, refused defaults. **Web only**: states, browser surfaces (selection, caret, scrollbars), breakpoints, 65–75ch measure, 6rem display cap (would be far too small on a 1080 px canvas) — [craft-floor.md](https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/reference/craft-floor.md).
- **Static-native**: margins, safe areas, px type scale, grid-crop check — [design-rules.md](https://github.com/social-media-skills/instagram-carousel-skill/blob/main/skills/instagram-carousel-skill/references/design-rules.md); overflow/overlap visual QA — [pptx](https://github.com/anthropics/skills/blob/main/skills/pptx/SKILL.md); single canvas, nothing overlapping — [canvas-design](https://github.com/anthropics/skills/blob/main/skills/canvas-design/SKILL.md).
- **Do not transfer**: 44×44 touch targets, navigation, forms, performance categories of [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/.claude/skills/ui-ux-pro-max/SKILL.md); web interface guidelines of [vercel](https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md).

### Inferences
- Pixel values from web skills (16 px body, 1rem floor, 96 px display cap) should not be copied to a 1080 px slide; use the 40 px body floor / 54 px default from the carousel skill (its stated reasoning: a 1080 px slide displays at about one third width).
- "Text starts at the same height on every slide" and "88 px side margins" are compatible with an 80 px minimum side margin rule.
- Conflicts to resolve explicitly when composing: kicker/eyebrow (artem uses it; impeccable bans it); icons in circles and italic accents (pptx suggests; impeccable/taste discourage); arrows/slide numbers (artem footer uses numbers; MIT carousel skill rejects).

### Gaps
- Safe-area and grid-crop figures come from a community skill's statements about Instagram; not checked against Meta documentation.

## Which licences permit copying or adapting the text into a private or commercial repository?

### Takeaway
All top-ranked sources are Apache-2.0 or MIT, which both allow private and commercial copying and adaptation with notices preserved. Avoid copying from anthropics/claude-code (all rights reserved) and from repos with no licence.

### Cited Findings
- Apache 2.0: anthropics/skills [frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/LICENSE.txt), [canvas-design](https://github.com/anthropics/skills/blob/main/skills/canvas-design/LICENSE.txt), [theme-factory](https://github.com/anthropics/skills/blob/main/skills/theme-factory/LICENSE.txt), [brand-guidelines](https://github.com/anthropics/skills/blob/main/skills/brand-guidelines/LICENSE.txt), [pptx](https://github.com/anthropics/skills/blob/main/skills/pptx/LICENSE.txt); [impeccable](https://github.com/pbakaus/impeccable/blob/main/LICENSE) (also has NOTICE.md).
- The anthropics/skills repo root has no licence detected by GitHub; licensing is per skill folder — [repo](https://github.com/anthropics/skills), [README](https://github.com/anthropics/skills/blob/main/README.md).
- MIT: [social-media-skills](https://github.com/social-media-skills/instagram-carousel-skill/blob/main/LICENSE), [artemnovitckii](https://github.com/artemnovitckii/claude-carousel-skill/blob/main/LICENSE), [MengTo/Skills](https://github.com/MengTo/Skills/blob/main/LICENSE), [taste-skill](https://github.com/Leonxlnx/taste-skill/blob/main/LICENSE), [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/LICENSE); vercel-labs/agent-skills says MIT in its [README](https://github.com/vercel-labs/agent-skills/blob/main/README.md) without a detected LICENSE file.
- Not permitted by default: [anthropics/claude-code](https://github.com/anthropics/claude-code/blob/main/LICENSE.md) ("All rights reserved", Commercial Terms).
- Fonts bundled with skills are under SIL OFL, a separate licence from the text — [canvas-fonts](https://github.com/anthropics/skills/tree/main/skills/canvas-design/canvas-fonts), [artem LICENSE](https://github.com/artemnovitckii/claude-carousel-skill/blob/main/LICENSE).

### Inferences
- When adapting Apache-2.0 text: keep the licence copy, mark modified files, carry over NOTICE content where one exists (impeccable). For MIT: keep the copyright and permission notice. An attribution file next to the composed skill would cover both. This is a general reading of the licences, not legal advice.
- brand-guidelines is licensed for its text, but Apache 2.0 does not grant trademark rights, so Anthropic's brand itself should not be applied to third-party marketing.

### Gaps
- LICENSE bodies of MIT repos other than MengTo and artemnovitckii were not read line by line; the licence type is taken from GitHub's detection.
- Apache LICENSE.txt files were checked by their header only.
