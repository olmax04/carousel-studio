# Anti-AI-slop skills and tells for static graphics and typography (checked 2026-12-22)

## 1. Which published anti-slop design skills or prompts exist?

### Takeaway
The most adopted, licence-clear sources are Anthropic `frontend-design` (Apache-2.0), `impeccable` (Apache-2.0), Hallmark (MIT) and `taste-skill` (MIT). All are written for web UI, not posters or social carousels, so only their typography, colour, composition and copy rules carry over.

### Cited Findings
- Anthropic `frontend-design`, path `skills/frontend-design/SKILL.md`, licence Apache-2.0 (LICENSE.txt in the folder). Names current AI clusters: cream + high-contrast serif + terracotta; near-black + one acid-green/vermilion accent; broadsheet hairlines with zero radius; identical rounded "SaaS cards" with soft grey shadow and gradient washes; template chrome (tracked all-caps eyebrows, middle-dot meta strings, spaced em-dash labels, tinted near-black, mono micro-labels, trailing arrows). Also: no single accented word in a headline, no all-caps labels, no unneeded labels above content, numbering only for real sequences, one or two clearly distinct families, lines under 80 characters, a plan with 4–6 hex colours reviewed against the brief, spend boldness in one place. The brief overrides all of it. — [SKILL.md](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)
- Repo anthropics/skills: 210,612 stars, pushed 2026-12-17 (GitHub API). — [repo](https://github.com/anthropics/skills)
- The same plugin ships in anthropics/claude-code (160,047 stars) at `plugins/frontend-design/skills/frontend-design/SKILL.md`; that repo's LICENSE.md is "All rights reserved" under Anthropic Commercial Terms, so copy from the Apache-2.0 copy instead. — [claude-code LICENSE](https://github.com/anthropics/claude-code/blob/main/LICENSE.md)
- Anthropic blog, 2025-11-12 (Rajasekaran, Wei, Bricken): attributes generic output to "distributional convergence"; names Inter/Roboto/Arial/system fonts, purple gradients on white, flat solid backgrounds, predictable layouts; recommends extreme weight contrast, dominant colour with sharp accent, and layered/textured backgrounds; notes the model then converges on Space Grotesk. — [blog](https://claude.com/blog/improving-frontend-design-through-skills)
- Anthropic's prompting best-practices page carries a sample `frontend_aesthetics` prompt with the same tells. — [docs](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)
- Anthropic `canvas-design` (`skills/canvas-design/SKILL.md`, licence "see LICENSE.txt", not opened) is the only Anthropic skill found for static PNG/PDF art: a design philosophy first, then a single highly visual page; minimal text; mostly thin fonts; nothing overlaps or runs off the page. It is art-oriented and does not list anti-slop tells beyond asking for work that looks labored over. — [SKILL.md](https://github.com/anthropics/skills/blob/main/skills/canvas-design/SKILL.md)
- `impeccable` (pbakaus), `plugin/skills/impeccable/SKILL.md`, v4.13.16, Apache-2.0, 129,336 stars, pushed 2026-12-22. `reference/craft-floor.md` lists: contrast 4.5:1 body / 3:1 large; no grey text on coloured surfaces; no zero-offset colour halos; no identical icon+heading+text card grids, nested cards, big-number hero template, eyebrows (banned outright), decorative 01/02/03, gradient text, decorative glass, one-sided accent bar, hard offset shadows, costume monospace, system display faces, emoji/Unicode as icons. — [craft-floor.md](https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/reference/craft-floor.md), [repo](https://github.com/pbakaus/impeccable)
- Hallmark (Nutlope, "Powered by Together AI"), `skills/hallmark/SKILL.md` v2.0.0, MIT, 71,933 stars, pushed 2026-11-11. `references/gates.md` is a numbered gate list with static/render/judgement markers: more concrete numeric rules than any other source read. — [SKILL.md](https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/SKILL.md), [gates.md](https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/references/gates.md)
- `taste-skill` (Leonxlnx), `skills/taste-skill/SKILL.md` "Taste Skill 2.6", MIT, 132,112 stars, pushed 2026-12-22. Skips decorative rules, eyebrows, uppercase mono labels, card trios, badges, glow, preset purple/neon; colour from material or light; serif only on request. Depends on bundled Node scripts and a Stop hook that runs `gate.mjs` (a side effect to review before any install). — [SKILL.md](https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/SKILL.md)
- `design-slop-cop` (Adrian Krebs), MIT, 25 stars: not a skill but 14 deterministic DOM/CSS detectors (display fonts Space Grotesk/Instrument Serif/Geist/Syne/Fraunces, hero font mix, violet accent, gradients, accent stripe, glassmorphism, colour glow, emoji nav, centred+Inter, permanent dark, numbered steps, stat banner, headline badge, FAQ). — [repo](https://github.com/AdrianKrebs/design-slop-cop)
- `stop-slop` (hardikpandya), MIT, 19,767 stars: metadata only checked; contents not read (it appears aimed at prose, unverified). — [repo](https://github.com/hardikpandya/stop-slop)
- `ui-ux-pro-max-skill`, MIT, 166,519 stars: metadata only; contents not read. — [repo](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)
- Small community skills, metadata only, contents not read: Vanszs/AntiSlopUI (58 stars, MIT), Ferousco-dev/anti-slop-design (24, MIT), wwewtech/anti-slop-design (6, MIT), Surajmaurya1/anti-slop-ui (3, MIT), hu553in/skills (1, MIT), carllosnc/anti-slop-design (0, no licence detected). — [Vanszs](https://github.com/Vanszs/AntiSlopUI), [Ferousco](https://github.com/Ferousco-dev/anti-slop-design)

### Inferences
- For a static-canvas generator the practical set is: `frontend-design` (planning + tell clusters), Hallmark `gates.md` and impeccable `craft-floor.md` (checkable floor), `canvas-design` (static composition). Rewriting the rules for the canvas is better than loading web skills whole, since much of each is CSS, motion, responsive and tooling.
- Star counts are adoption signals only, not quality evidence.

### Gaps
- No mature, adopted skill specifically for anti-slop social carousels or property/marketing flyers was found.
- OpenAI's frontend guide (used as an arm in design-bench) was not opened first-hand.

## 2. What visual tells are named, and which have independent support?

### Takeaway
Best supported (several independent authors plus one measurement): tracked all-caps eyebrows, badge/pill over the headline, gradients and gradient text, coloured glow, icon-card grids, one accented word in a headline, default fonts, accent stripe on cards. Contested or weak: purple on its own, glassmorphism, centred layout on its own, dark mode, numbered steps, cream+serif.

### Cited Findings
Measured (web landing pages only). design-bench Phase 0: 300 AI pages vs 132 ordinary and 123 Awwwards-winner sites, 17 DOM detectors. Odds ratio AI/ordinary; rates AI vs ordinary. — [REPORT-phase0](https://github.com/ombhojane/design-bench/blob/main/docs/REPORT-phase0.md)
- Tracked all-caps labels: 66% vs 6.8%, OR 25. Eyebrow pill above H1: OR 14. Coloured glows: OR 8.6. Serif-italic word in sans hero: OR 7.9. Icon card grid: OR 6.7. Gradients: OR 4.6. Accent stripe on cards: OR 3.8. Permanent dark: OR 2.8 (weak, 24% among award winners). FAQ accordion: OR 2.4 (not relevant to static).
- Not significant: purple accent (9.3% vs 3.8%, CI includes 1), stat banner row, glassmorphism (15.4% among award winners), centred hero + generic sans (OR 0.9), templated display fonts (0.3% of AI pages).
- Reversed (more common on human sites): numbered 1-2-3 steps, shadcn defaults.
- The report itself warns that validity depends on model, stack and genre, and that published tells are gameable.

Practitioner sources (independent of one another to the degree noted):
- Show HN study (Krebs, design-slop-cop): same web tells; 22% of sites High (4+ patterns), 32% Medium, 46% Low; self-reported 5–10% false positives; a single pattern does not prove AI. — [blog](https://www.adriankrebs.ch/blog/design-slop/). Note: design-bench reuses 14 of these detectors and its labels, so the two are not independent measurements.
- USA TODAY article (2026-10-01, via Yahoo), designers on AI posters: overcrowding with text and icons; weak hierarchy; the same few fonts/sizes/weights, sometimes 3–5 fonts on one poster; repeated generic design; misleading AI-generated food imagery. — [article](https://ca.news.yahoo.com/graphic-designers-want-stop-ai-130112995.html)
- Mika Reyes (2026-08-05, updated 2026-11-25; she is also quoted in the article above, so not independent of it): teal-orange gradient soup, too many colours, flat type, garbled text, every inch filled with no focal point, neon/glow/sparkles/gold 3D/plastic sheen, invented stats. Her remedies: one named style, a reference, 2–3 exact colours, 3 type levels, about 60% negative space, one focal element, 4:5 format. These are her own numbers, not tested. — [guide](https://mikareyes.com/ai/how-to-fix-ai-looking-graphic-design-and-posters)
- Cream + serif + terracotta as the replacement default: named by [Anthropic](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) and [Hallmark gate 65](https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/references/gates.md).

Agreement across skills read first-hand (A = Anthropic, I = impeccable, H = Hallmark, T = taste-skill):
- Eyebrow/kicker: A, I, H, T. Glow: I, H, T (+ measured). Card grids/nested cards: A, I, H, T. Gradient/gradient text: A, I, H. Purple specifically: blog, H, T (but weak in measurement). One accented word: A, H, T (+ measured). Arrows, middle dots, decorative 01/02: A, H, T (01/02 also I). Mono as costume: A, I, H, T. Emoji as icon: I, H. Invented numbers/claims: H, T, Reyes.
- Single-source / taste: tinted near-black as a tell (A; Hallmark says the opposite, requiring tinting instead of pure #000/#fff, gate 7a); accent area cap about 5% (H); serif only on request (T); all-caps banned entirely (A, H house rule) although caps are a normal poster display device; thin fonts "most of the time" (canvas-design), which cuts against legibility on phone screens.

### Inferences
- "Tinted vs pure black" is a direct contradiction between Anthropic and Hallmark: do not encode either.
- "Centred everything" is weakly supported: the measured detector found no signal, though Hallmark gate 6b objects to four or more elements stacked on one axis. Treat as a warning at most.
- For listing-style carousels, figures (price, area) and real sequences are legitimate content; rules on stat rows and numbering should not fire on them.
- Web evidence on tracked caps may transfer less to posters, where caps display type is long-standing practice.

### Gaps
- No measurement of tells on static social graphics or posters was found.
- "Rounded corners everywhere" and "uniform spacing" were named (A: one radius on everything) but no independent measurement of either was found. Uniform spacing as a tell has no verified primary source here.

## 3. A program-checkable rule per tell (static canvas)

### Takeaway
Most tells reduce to checks over object properties (font family, style runs, fills, shadows, bounding boxes, text strings). Originality, hierarchy quality, photo realism and "does it fit the subject" need a vision model or a human.

### Cited Findings
Thresholds with a source are marked [src]; the rest are [proposed] by the researcher and untested. Sources: A [SKILL.md](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md), I [craft-floor](https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/reference/craft-floor.md), H [gates](https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/references/gates.md), P [phase-0](https://github.com/ombhojane/design-bench/blob/main/docs/REPORT-phase0.md), R [Reyes](https://mikareyes.com/ai/how-to-fix-ai-looking-graphic-design-and-posters).

| # | Tell | Programmatic check | Remedy | Src |
|---|---|---|---|---|
| 1 | Default display font | Largest text uses Inter, Roboto, Open Sans, Poppins, Lato, Arial or a system face [src H1] | Brand/theme display face | A,H |
| 2 | Replacement-default font | Display face is Space Grotesk, Instrument Serif, Geist, Syne or Fraunces: warn only (not significant in P) | Choose per brief | blog, slop-cop |
| 3 | Font overload | Distinct families > 2 [proposed; H37 says > 3 fails; A says 1–2] | One or two clearly distinct | A,H |
| 4 | Flat hierarchy | Fewer than 3 size levels, or largest/second size ratio < 1.5 [ratio proposed; 3 levels src R] | Clear size/weight steps | R,I |
| 5 | One accented word | A headline text box has mixed italic, colour or family across runs [src H38i] | Set the whole head one way or break the line | A,H,P |
| 6 | Eyebrow label | Short (<= 4 words [proposed]) small text directly above a much larger text box, especially uppercase or tracked [src H54] | Delete, or merge the fact into the headline | A,I,H,P |
| 7 | Tracked caps micro-label | Text small on canvas (<= 1.4% of width [proposed; H uses 15px web]) and uppercase or letter spacing > 0.03em [src H67] | Sentence case, no tracking | A,H,P |
| 8 | Badge pill over headline | Rounded rect with radius >= half height containing short text, above the headline [proposed geometry] | Remove | P |
| 9 | Gradient text | Text fill is a gradient [src H2b] (guard: single-hue ramp within 40 deg) | Solid ink | I,H |
| 10 | Purple/cyan gradient | Gradient with stops in hue ~250–300 to blue/pink, or cyan on dark [hue range proposed; rule src H2a] | One anchor hue | blog,H |
| 11 | Coloured glow | Shadow with zero offset, blur > 0, chromatic colour [src H29, I] | Offset neutral shadow or none | I,H,P |
| 12 | Blurred orbs/blobs | Large soft-gradient or blurred circles behind text [proposed] | Solid or grained surface | H |
| 13 | Icon-card grid | >= 3 near-equal boxes in a row/grid each with icon + heading + text [proposed tolerance 5%] | Vary size, inline icons, or plain type | A,I,H,P |
| 14 | Nested cards | A filled rounded rect inside another filled rounded rect [src H4] | One containment layer | I,H |
| 15 | One-sided accent stripe | Thin bar flush with one edge of a card [src I] | Full border, tint or nothing | I,H,P |
| 16 | Same radius/shadow everywhere | All rects share one non-zero radius and one soft shadow (>= 3 objects) [proposed] | Radius by hierarchy | A |
| 17 | Cream/serif/terracotta | Background L >= 90, hue 55–105, serif display, accent hue 15–55 [src H65] unless brand asks | Change accent first | A,H |
| 18 | Near-black + acid accent | Very dark background + single high-chroma green/vermilion [thresholds proposed] | Brand palette | A |
| 19 | Too many colours | More than 3 chromatic hues outside photos [proposed; R: 2–3 colours] | 2–3 named colours | R,A |
| 20 | Accent overuse | Accent covers > 5–8% of canvas without being a declared surface [src H23] | Shrink accent | H |
| 21 | Emoji/Unicode icons | Emoji or pictographic code points in text [src H30a] | Consistent vector icons or words | I,H |
| 22 | Template punctuation | Text matches "A · B · C", trailing arrow, or "WORD — fragment" [src H63] | Rewrite | A,H |
| 23 | Decorative numbering | "01/02/03" or slide counters where content is not a sequence: program flags, human/model judges | Remove | A,I |
| 24 | Decoration text/shapes | Rotated text, fake version/"new" badges, rows of many identical marks (>= 24, src H82), sparkle glyphs | Delete | H,R |
| 25 | Overcrowding | Text+shape coverage > ~40% of canvas, i.e. under 60% free [src R, one author]; or too many text boxes (> 5 [proposed]) | One focal element | R, USA TODAY |
| 26 | Everything centred on one axis | >= 4 stacked elements all centre-aligned: warn [src H6b] | Break one alignment | H |
| 27 | Invented numbers/claims | Numbers in text absent from source data [src H46a] | Use only supplied facts | H,T,R |
| 28 | Low contrast | < 4.5:1 body, < 3:1 large, sampled against the actual photo behind [src I]; grey text on coloured fill [src H41] | Tinted or paired ink, scrim | I,H |
| 29 | Overlap/clipping | Text box intersects another or leaves canvas [src canvas-design] | Reflow | canvas-design,H73 |
| 30 | Empty gradient as picture | Large gradient block with no image or content [src H81] | Real photograph | H |

Judgment only (human or vision model): generic feel and fit to subject; whether hierarchy actually reads; AI-generated or plastic-looking imagery and matching photo lighting (T); misleading imagery (USA TODAY); garbled text baked into images (R); whether a label carries a fact (H54) or a number marks a real sequence (A); sameness across a set of designs (needs cross-design comparison).

### Inferences
- A cross-design distinctiveness metric (fonts, background colour, scheme, tell-set overlap) is needed as well as per-canvas checks; design-bench found tell detectors miss bland template output. — [REPORT-phase1](https://github.com/ombhojane/design-bench/blob/main/docs/REPORT-phase1.md)
- Rules should be weighted warnings, not hard failures, except contrast, clipping/overlap and invented facts. Brand kit and brief should override style rules, as A, I and H all state.

### Gaps
- No source gives validated numeric thresholds for static graphics; every [proposed] value needs calibration on real examples.
- Uniform-spacing detection has no sourced rule (H24b is about off-scale values, a CSS concern).

## 4. Is there evidence that such skills improve output? Criticism?

### Takeaway
Evidence is weak and mixed: no rigorous human-rated study was found. Skills can strip decorative tells or change the look, depending on the model, and several sources report that bans merely move the default.

### Cited Findings
- Anthropic's blog shows side-by-side examples only: no metrics, sample size or benchmark. — [blog](https://claude.com/blog/improving-frontend-design-through-skills)
- design-bench Phase 1 (2026-11-27), pilot, 480 pages: on gpt-oss-120b no skill (Anthropic, impeccable, Hallmark, OpenAI-guide) significantly reduced validated tells (minimum detectable effect 0.50). On gpt-5-mini, Hallmark cut weighted tells 4.93 to 2.18 (p = 0.008, 8 of 8 briefs), though results looked plain rather than bespoke. Blind judge: Anthropic skill beat no-skill 5–0 (p = 0.0625, not significant) and gave the most distinct pages; impeccable 0 wins, 1 loss, 4 ties. — [REPORT-phase1](https://github.com/ombhojane/design-bench/blob/main/docs/REPORT-phase1.md)
- Quality limits of that study: single LLM judge (Claude Opus 5.5) with no human labels, weak generators, mixed generators across cells, older impeccable version (2.3.2), repo has 0 stars and was created 2026-11-27. — same report; [repo](https://github.com/ombhojane/design-bench)
- Relocation effect in the same study: skills reduced Inter's lead but created new modes (Merriweather under the OpenAI guide, with lower font entropy than no skill; Playfair/Space Grotesk under Anthropic's). — [REPORT-phase1](https://github.com/ombhojane/design-bench/blob/main/docs/REPORT-phase1.md)
- One-author DEV test (one page, one run per arm, Claude Opus 5.5, self-written checklist): slop score 5 without skill, 0 with frontend-design, 5 with two review-oriented skills that were not meant to change style. — [post](https://dev.to/tabishhassan5121472/i-tested-3-anti-ai-slop-design-skills-on-the-same-page-only-one-changed-the-design-1klm)
- Contra Labs Frontier Design Benchmark (2026-11-18): classifier-based slop reading 0–100; human golden designs 0.9, models 1.2–66, Claude models 31–38. No skill comparison; vendor benchmark, web pages. — [page](https://contralabs.com/research/frontier-design-benchmark)
- Criticism: Better Design calls cream+serif the second-generation slop and reports r/ClaudeAI replies saying the cleaned page was just this year's slop (Reddit thread not opened first-hand). — [Better Design](https://better-design.com/blog/ai-slop-examples)
- Anthropic itself now lists looks that earlier anti-default advice could produce (cream/serif, mono labels, etc.) as defaults. — [SKILL.md](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)

### Inferences
- Ban lists alone are insufficient: pair them with a positive direction (brand fonts, palette, real photos, several distinct theme directions) and measure sameness across outputs.
- Re-validate the tell list periodically and per generator model; a 2025 list (purple gradients, Inter) is already partly stale.

### Gaps
- No peer-reviewed or human-rated controlled evaluation of anti-slop skills was found.
- No evaluation of any skill on static graphics or carousels was found.
- Not opened: OpenAI's guide, the Anthropic cookbook body, the Reddit thread, `canvas-design` licence text.
