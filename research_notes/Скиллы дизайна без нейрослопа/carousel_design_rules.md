# Design rules for Instagram carousels (premium real estate), as of December 2026

Reading marks used below:
- **[opened]** = the page was fetched. The fetch tool returns a small model's summary of the page, not raw text, so numbers should be re-checked before they are hard-coded as blocking rules.
- **[snippet]** = seen only in a search-result summary; not verified first-hand.
- **[documented]** = platform or standards body. **[opinion]** = practitioner, vendor or skill author.

## 1. Instagram aspect ratios, 4:5 and 3:4, grid cropping, safe zones

### Takeaway
1080×1350 (4:5) remains valid for both in-app and API publishing; the app has also accepted 3:4 (1080×1440) since May 2025, but the publishing API docs still list 4:5 to 1.91:1. The 3:4 profile grid trims a 4:5 cover by about 34 px per side, and I found no official safe-zone figures for feed carousels.

### Cited Findings
- [documented, opened] API image posts: JPEG only, max 8 MB, aspect ratio 4:5 to 1.91:1, width 320–1440 px (larger is scaled down), sRGB; carousels up to 20 items; `alt_text` is supported per image. Page undated. — [Meta: IG User Media reference](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media)
- [documented, opened] Instagram feed carousel **ads**: 4:5 for image-only carousels, at least 1080×1080, 2–10 cards, JPG/PNG up to 30 MB, 1% ratio tolerance. No safe zone given; page undated (© 2026 footer). Ad specs are not organic-post specs. — [Meta Ads Guide](https://www.facebook.com/business/ads-guide/update/carousel/instagram-feed)
- [press, snippet] 3:4 photo support was announced 29 May 2025 (Mosseri on Threads), for single photos and carousels; 1:1 and 4:5 still work; max width stays 1080 px. — [9to5Mac](https://9to5mac.com/2025/05/29/instagram-changes-standard-photo-aspect-ratio/), [PetaPixel](https://petapixel.com/2025/05/29/instagram-finally-adds-support-for-34-aspect-ratio-photos) (PetaPixel returned 403 on fetch)
- [press, snippet] The profile grid moved from 1:1 to taller tiles around January 2025, after tests from August 2024. — [PetaPixel](https://petapixel.com/2025/01/23/instagram-swaps-square-profile-grids-for-rectangles/), [Kapwing](https://www.kapwing.com/resources/instagrams-new-grid-layout-size-and-dimensions-2025/) (says 3:4, centre crop); [Buffer](https://buffer.com/resources/instagram-grid/) describes it as 4:5, a conflict
- [opinion, snippet] On the 3:4 grid a 4:5 slide loses about 34 px per side, a 1:1 about 135 px per side, a 1080×1440 slide is uncropped. — [CarouselMaker](https://carouselmaker.com/tools/instagram-carousel-size)
- [opinion, snippet] The first slide sets the ratio for the whole carousel. Also stated in the opened README of [social-media-skills/instagram-carousel-skill](https://github.com/social-media-skills/instagram-carousel-skill), which says the publishing API rejects 1080×1440.
- [opinion, snippet] Instagram publishes no official carousel safe zone. — [InstaCarousel guide](https://www.instacarousel.io/blog/instagram-carousel-size)

### Inferences
- Arithmetic check: a centred 3:4 crop of 1080×1350 keeps 1350×0.75 = 1012.5 px of width, so 33.75 px is lost per side. Rule: on the cover, no text, logo or price within 34 px of left/right edges (hard fail); with a side margin of 80 px or more this is already satisfied, leaving at least 46 px of visible margin on the grid tile.
- The grid crop matters for the cover only; inner slides are seen in the feed at full 4:5.
- Keep 1080×1350 as the template size. 3:4 would break API/scheduler publishing per the current API doc (which may lag behind the app).

### Gaps
- Instagram Help Center article 1631821640426723 returned only the heading "Help Center" on two fetches. Its widely repeated statement (original resolution kept for ratios 1.91:1 to 3:4, widths 320–1080) is therefore **not verified**.
- Whether the API's 4:5 limit is outdated relative to the app's 3:4 support could not be determined.
- No official feed/carousel safe-zone pixel values found, including for overlays such as the "1/N" counter or dots.

## 2. Text size, contrast, line length, margins, grid on a phone

### Takeaway
A 1080 px canvas shown at 360–430 pt is scaled by 3.0 to 2.5, so canvas sizes must be about 3× the intended on-screen size. WCAG AA (4.5:1; 3:1 for large text and for essential graphics) is the only hard, documented threshold; margins and grids are convention.

### Cited Findings
- [documented, opened] AA: text and images of text need at least 4.5:1; large text (18 pt, or 14 pt bold; 1 pt = 1.333 CSS px, so 24 px / about 18.5 px) needs 3:1; ratios are not rounded; thin fonts may need more; logotypes are exempt; contrast is judged against the background actually behind the text. — [WCAG 2.2 Understanding 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
- [documented, opened] Graphic parts needed to understand content need 3:1; decorative parts are exempt. — [Understanding 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
- [documented, opened] AAA 1.4.8: lines no wider than 80 characters; line spacing at least 1.5 within paragraphs (as a user-adjustable mechanism, not a fixed requirement). — [Understanding 1.4.8](https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html)
- [documented, opened] iOS/iPadOS default text 17 pt, minimum 11 pt; avoid tight leading for three or more lines. — [Apple HIG Typography](https://developer.apple.com/design/human-interface-guidelines/typography)
- [opinion, opened] Line length 45–90 characters; line spacing 120–145% of size; all caps tracked +5–12%. Written for documents, not social slides. — [Butterick, Summary of key rules](https://practicaltypography.com/summary-of-key-rules.html)
- [opinion, opened] social-media-skills carousel skill (1080×1350): body 54 px with a 40 px floor, headlines 96 px sans / 128 px serif, cover 130–200 px; headline ≤8 words, body ≤30 words; split the slide rather than shrink below the floor. No margin values. — [repo](https://github.com/social-media-skills/instagram-carousel-skill)
- [opinion, opened] Yupzao skill: converts Apple minimums at 1 pt ≈ 2.77 px, text at least 31 px; 4.5:1 body, 3:1 large. — [repo](https://github.com/Yupzao/instagram-carousel-skill)
- [opinion, opened] artemnovitckii skill check list: flag text closer than 88 px to an edge, slides over about 30 words, dangling one- or two-word lines, weak contrast. (Its canvas is 1080×1440.) — [SKILL.md](https://raw.githubusercontent.com/artemnovitckii/claude-carousel-skill/main/skills/carousel/SKILL.md)

### Inferences
Proposed values (my derivation, scale factor 3.0 for the worst case of 360 pt):
- Absolute floor for any text (legal line, handle): 33 px (= 11 pt at 360). Error below 31 px (11 pt at 390).
- Information text (location, facts, contact, CTA button): at least 40 px; comfortable 44–52 px (about 15–17 pt).
- Headline 72–130 px; price 64–96 px. One dominant size per slide, with adjacent levels differing by at least 1.4×.
- WCAG "large" in canvas px at 360 pt display: regular at least 72 px, bold at least 56 px. Simplest rule: require 4.5:1 for everything below 72 px; 3:1 allowed only for bigger text. (Mapping CSS px to displayed image points is an interpretation; WCAG does not define it for raster posts.)
- Line length: the 45–90 range does not fit slides. Use ≤32 characters per line and ≤2 lines for headlines, ≤45 characters per line and ≤3 lines for supporting text.
- Line height: headlines 1.05–1.2, supporting text 1.25–1.45 (see diacritics in section 5).
- Margins: 80 px minimum side margin (7.4% of width); 80 px top and bottom too; logo clear of edges by the same margin. Grid: one shared margin frame, 8 px spacing step, text left edges aligned to the same x on every slide (6 columns with 24 px gutters in an 920 px content width is a workable choice). These are conventions, not standards.

### Gaps
- No platform or standards document gives minimum text sizes, margins or grid systems for social raster graphics.
- Yupzao's `references/design.md` and artemnovitckii's `references/design.md` were not opened.

## 3. Layout practice: photo, price, location, logo, type, palette, text over photos, consistency

### Takeaway
The evidence supports protecting text with a local scrim or a solid panel, keeping photos clean, and restraining palette and type; I found no measured study that ranks real-estate carousel layouts, so hierarchy rules are practitioners' opinion.

### Cited Findings
- [research-based guidance, opened] Text over images: meet 4.5:1 (3:1 large); darken the image or use a semi-transparent gradient; blur/fade or a semi-opaque box behind text; lower part of a photo and near-edge placement work well; design for the lightest possible background; verify with a contrast tool. — [NN/g, Text Over Images](https://www.nngroup.com/articles/text-over-images/)
- [opinion, snippet] Target specific areas for protection and avoid over-scrimming the whole image. — [Material Design imagery (old, M1)](https://m1.material.io/style/imagery.html)
- [brand affiliate copies, snippet, dated] Sotheby's International Realty guidance: official logo files only with clear space; photos high-resolution, free of overlaid logos, graphics or text, not stretched; named brand faces Benton Sans and Mercury. Copies date from about 2013–2020 and may be superseded. — [affiliate branding page](https://highfallssir.com/branding-guidelines), [2018 affiliate document](https://peaktraining.org/Sales_Associates_Guidelines.pdf)
- [brand file, opened, partial] A SIR identity PDF (file metadata 2013) carries Pantone 289 C navy swatches; its text could not be extracted. — [PDF](https://peaktraining.org/Identity%20Standards.pdf)
- [opinion, opened] Palette: two base colours plus one accent covering no more than about 10%; contrast measured per palette; "remove one accessory" final review step. — [Yupzao skill](https://github.com/Yupzao/instagram-carousel-skill)
- [opinion, opened] No progress bars, slide numbers or logo on every slide; small name/handle; arrow on the cover. Warnings for text on a face, number without a source, missing alt text. — [social-media-skills](https://github.com/social-media-skills/instagram-carousel-skill)
- [opinion, snippet] Sources disagree on price placement: lead with best photo plus price and area ([Estatedit](https://estatedit.com/blog/real-estate-instagram-carousel-ideas-slide-structures) and similar) versus holding price/beds/area to a later slide ([Slidy Creator](https://slidycreator.com/blog/carousel-ideas-real-estate/)). The exact attribution of each position to these two pages was not verified. Neither reports measured results.

### Inferences (checkable rules for the three slide types)
General:
- At most 2 type families (e.g. one serif display + one sans), at most 3 sizes and 2 weights per slide. All caps only for short labels, tracked +5–12%.
- At most 2 neutrals plus 1 accent, the accent under about 10% of the area; same tokens on all slides.
- Text never on busy areas, faces or key architecture. Text on photo needs a scrim or panel; test contrast against the lightest pixel region under the text box, because photos in editable templates change.
- Keep the scrim local and gradual (no hard edge). A starting point: black 0→55–65% under the text zone. To guarantee 4.5:1 for white text over a pure-white photo area, a black overlay must be at least about 54% opaque at the text (computed with WCAG luminance formula in sRGB compositing), so lighter gradients cannot be assumed safe.
- Same margins, logo position and type styles across slides; layout may vary, the system may not.

Cover: one hero photo; hierarchy = 1 property type/hook, 2 location, 3 price (or a deliberate omission), 4 logo (smallest). No more than about 12 words. Logo width roughly 12–18% of canvas. Check the 3:4 grid crop.

Two-photo gallery: equal or deliberately unequal (e.g. 60/40) split with one consistent gutter (0 or 8–24 px); matched horizon/verticals and colour temperature; no repeated photo; ideally no text, at most one short caption outside the focal areas.

CTA: one action only, one contact line, button or action text at least 40 px; repeat price and location; logo may be larger here; if a photo is used, apply the same scrim rule.

### Gaps
- No studio case study with measured results for real-estate carousels was found.
- No current official brand manual from a premium real-estate or editorial brand was read in full.

## 4. Published skills and guidelines specifically for social carousels

### Takeaway
Several MIT-licensed carousel skills exist; the most useful for a review checklist are social-media-skills (numeric floors and warnings), Yupzao (contrast, palette, HIG-based review) and artemnovitckii (edge distance, word count, overflow checks). None is specific to premium real estate or editable template review.

### Cited Findings
- [opened] **social-media-skills/instagram-carousel-skill** — MIT; bundled Inter and Instrument Serif under SIL OFL. Rules as in sections 2–3. — https://github.com/social-media-skills/instagram-carousel-skill (README page read; SKILL.md not opened separately)
- [opened] **Yupzao/instagram-carousel-skill** — MIT; external assets keep own licences (Google Fonts OFL; GSAP under GreenSock's standard licence; mp4-muxer MIT). SKILL.md at `skills/instagram-carousel/SKILL.md` (path seen in the file tree; content not opened, only README). — https://github.com/Yupzao/instagram-carousel-skill
- [opened] **artemnovitckii/claude-carousel-skill** — MIT; SKILL.md opened; 1080×1440; numeric design system in `references/` not opened. — https://github.com/artemnovitckii/claude-carousel-skill
- [opened] **DecodeDebangi/instagram-carousel-skill** — MIT; 1080×1350, five styles, "overflow budget" without numbers; very small (1 star, 5 commits). — https://github.com/DecodeDebangi/instagram-carousel-skill
- [opened] **sergebulaev/instagram-skills** — has a carousel planning sub-skill but no visual design numbers on the page read; licence not visible. — https://github.com/sergebulaev/instagram-skills/blob/main/SKILL.md
- [snippet, unopened] **jeevanbavandla/instagram-carousel-skill** (MIT) and **imparvez/instagram-carousel-creator** (MIT). — https://github.com/jeevanbavandla/instagram-carousel-skill , https://github.com/imparvez/instagram-carousel-creator

### Inferences
- Reusing ideas (thresholds) is straightforward; copying MIT text requires keeping the copyright notice. Fonts and assets need their own licence check.
- A review skill for this use case would need to be written: take numeric checks from these, add real-estate hierarchy and SK/PL/RU typography.

### Gaps
- LICENSE files themselves were not opened; licences are as stated on repository pages.
- Maintenance state and quality of these repos were not assessed; nothing was installed or run.

## 5. Typography for Slovak, Polish, Russian

### Takeaway
Require fonts with real Latin Extended and Cyrillic glyphs, leave vertical room for accented capitals, bind short words and number+unit with U+00A0, and format prices per locale (decimal comma, space grouping, symbol after the number in sk/pl/ru per CLDR).

### Cited Findings
- [documented, opened] CLDR `sk`: decimal ",", group = space, currency pattern `#,##0.00 ¤`, minimumGroupingDigits 1. — [CLDR sk numbers](https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-numbers-full/main/sk/numbers.json)
- [documented, opened] CLDR `pl`: same symbols and pattern, **minimumGroupingDigits 2** (so 4-digit numbers are not grouped: 1500, but 12 500). — [CLDR pl numbers](https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-numbers-full/main/pl/numbers.json)
- [documented, opened] CLDR `ru`: same symbols and pattern, minimumGroupingDigits 1. — [CLDR ru numbers](https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-numbers-full/main/ru/numbers.json). The fetch tool displayed an ordinary space; CLDR data is expected to use U+00A0 as group separator and before ¤, which I could not confirm from the output.
- [documented, opened] Google Fonts vertical metrics: typo/hhea ascender should reach the tallest Ǎ-type stacked accent (Agrave minimum), ascender+descender+linegap about 120–130% of UPM, Win metrics at bounding box to avoid clipping. These are rules for font makers. — [GF Guide: metrics](https://googlefonts.github.io/gf-guide/metrics.html)
- [opinion, snippet] Polish "sierotki/wiszące spójniki": single-letter words (a, i, o, u, w, z) should not end a line; fix with a non-breaking space. — [zpe.gov.pl (government education portal)](https://zpe.gov.pl/a/przeczytaj/DG2whzY8q)
- [opinion, snippet] Slovak/Czech: bind k, s, v, z, o, u, i, a to the next word. — [NBSP Inserter CZ/SK extension](https://marketplace.visualstudio.com/items?itemName=antonin-simkanin.nbsp-inserter)
- [opinion, snippet] Russian: non-breaking space after short prepositions, between number and unit, and before a dash; numeric ranges use a dash without spaces. — [T—J](https://t-j.ru/nerazryvny-probel/), [checkroi](https://checkroi.ru/blog/nerazryvnyj-probel/) (exact attribution among search results not verified)
- [opinion, snippet] Cyrillic quality varies between Google Fonts families. — [type.today](https://type.today/en/journal/neo)

### Inferences
- Price examples: sk/ru "250 000 €", pl "250 000 €" (or "250 000 EUR"), all with U+00A0 as group separator and before the currency; omit ",00" for property prices. en: "€250,000".
- Also bind: number + m², number + rooms, "від/od/from" style prefixes + price, initials, phone number groups. For ru also bind "в, к, с, о, у, и, а, на, за, по" to the following word and the space before "—".
- Line height for headlines with Ľ, Ĺ, Ŕ, Ś, Ź, Ż, Ć, Ń, Ó, Й, Ё in capitals: start at 1.15 and never below 1.05; render a test string such as "ĽŠČŤŽÝÁ ŻÓŁĆĘŚĄŹŃ ЙЁЩЦ" and check for clipping and line collisions.
- Glyph check: every family and weight used must cover latin, latin-ext and cyrillic; a silent fallback font is a hard fail.
- Allow 20–30% width headroom for ru/pl strings versus English (assumption, not sourced); test all languages on the same template.
- Quotes: sk „…“, pl „…”, ru «…» (from general typographic knowledge, not verified in this research).

### Gaps
- No authoritative Slovak (JÚĽŠ / STN 01 6910), Polish (PWN) or Russian (Milchin, Lebedev) source was opened.
- No source was found on line-height values specific to diacritics or Cyrillic in display settings.
- Google Fonts Knowledge pages on line height and language support were not retrieved.
