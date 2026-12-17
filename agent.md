# OpenDesign

When editing an existing design, read its pages with `GET /api/designs/{id}`. The editor in the browser picks up saved changes on its next refresh (within a minute). Keep each page's original `canvas_json`. Save the edited page with `PUT /api/pages/{pageId}`, sending the original as `base_canvas_json` and the new `canvas_json`, keeping layer IDs intact. To add a layer, append the new object with a fresh layer ID and carry the existing layers through exactly as read. Independent edits merge automatically. For a 428, supply the original canvas as the base. For a 409, inspect the returned current page and conflicting layer IDs before retrying. Present both changes for a choice before replacing someone's edit.

A design editor for creating professional social media graphics, especially LinkedIn posts.

## Features
- Fabric.js-based canvas editor with drag-and-drop
- Pre-built LinkedIn post templates (Quote Card, Stats Highlight, Announcement, Tips List, Profile Card, Minimal Text)
- Text editing with bundled fonts (Inter up to 900 for display headlines, Montserrat, Playfair Display and seven more), plus uploaded fonts
- Brand kits — palette, heading/body fonts and logos, applied to a design in one
  step and portable between installs as JSON (`/api/brand-kits`)
- Image uploads and placement
- Split an image into layers: the background and each element become separate, movable images
- Multiple canvas sizes (1080x1080 square, 1080x1350 carousel, 1200x627 landscape)
- Multi-page designs exported as one PDF, which is how a LinkedIn carousel is published
- 2x PNG export, one page or all of them
- Save and manage multiple designs
- Template fields — named slots you can fill from data over the API, and `{{variables}}` inside a text
- Your own designs offered as templates to start from

## Filling a design from data
Objects in a design can be given a field name in the editor, which turns the
design into a template you can drive without touching canvas JSON:

- `GET /api/designs/{id}/fields` — what this design can be filled with. Returns
  `name`, `type` (`text` or `image`), the current `value`, and the pages the
  field appears on.
- `POST /api/designs/{id}/fill` — `{"values": {"headline": "..."}}`. Returns the
  filled pages plus `filled` and `unmatched`; the stored design is unchanged.
  Add `"save": true` to write the result as a new design you can then open and
  export.

Prefer these over editing `canvas_json` by hand. Text fields take a string,
image fields take a URL, and one name may cover several objects or pages.

### Variables inside a text
Write `{{name}}` inside a text (`{{ name }}` and dotted names like
`{{client.name}}` work too) and `name` becomes a text field of its own. Use it
when a sentence keeps its fixed words and only one part varies:
"for {{to_label}} since {{since}}". A variable and a whole-object field may
share a name, and a fill writes both.

Style the variable the way the value should look. A value takes the style of
the first character of what it replaces, and every range after it moves with
the text, so a blue `{{to_label}}` fills as a blue destination and the grey
words around it stay grey. A whole-object field works the same way: the new
text takes the style of the old text's first character. A variable with no
value in the fill is left as written, so it shows instead of vanishing.

### Fitting a value on its lines
A text with `maxLines` set (the editor's "Shrink to fit") is drawn at the
largest size, up to the size it was designed at, that keeps it on that many
lines. Set it on every field whose value can run long. It shrinks from the
object's origin: from the top edge by default, around the middle when
`originY` is `"center"`. The fit is measured in the browser when the design is
opened or exported; the server has no canvas.

### Templates
`PUT /api/designs/{id}` with `{"is_template": true}` offers a design under
"Start from a template" (`GET /api/templates` lists it first, with its
`design_id`). Starting from it copies every page, which over the API is
`POST /api/designs/{id}/fill` with `{"values": {}, "save": true}`. The copy is a
design of its own and is not a template.

Uploaded fonts are stored under a generated family name (`Custom-…`); read
`GET /api/fonts` for which name is which before writing `fontFamily`.

`save: true` produces an editable design, not a rendered image. Use it for a handful of variants. Do not loop it over a
large list: every variant becomes a row that `GET /api/designs` returns in full,
and the user ends up with gallery entries rather than finished graphics.

## Real-estate carousels from an offer
An offer is one property: `POST /api/offers` with `kind` (`sale`/`rent`), `title`, `location`, `price`,
`currency`, `area_m2`, `rooms`, `floor`, `features`, `description`, `cta`, `contact`, `photos` (upload each
with `POST /api/uploads` first and pass the returned `/api/uploads/...` URLs in the order to offer them),
`languages` (any of `sk`, `ru`, `pl`, `en`), `theme_design_id` (from `GET /api/themes`) and `brand_kit_id`.

`POST /api/offers/{id}/generate` starts a generation in the background (202); poll
`GET /api/generations/{id}` until `status` is `done` or `failed`. Claude picks the cover, the gallery pairs and
the closing photo, drops weak shots and writes the texts; every language becomes its own design, listed by
`GET /api/offers/{id}/carousels` with its caption, hashtags, alt texts per slide and quality `warnings`
(numbers not in the offer, texts over their limit, text outside the 80 px side margin, dropped photos,
alt texts that do not match the slides).
Edit the slides through the carousel's `design_id` like any design; edit the caption, hashtags or approve with
`PUT /api/carousels/{id}` (`{"status": "approved"}`). It needs `ANTHROPIC_API_KEY` in the server's environment
(503 without it), at least one and at most 20 photos.

An approved carousel downloads ready to post with `GET /api/carousels/{id}/export`: a ZIP of `slide-01.jpg` …
in slide order (1080×1350 sRGB JPEG, quality 95, 4:4:4, each under Instagram's 8 MB), `caption.txt` (caption,
a blank line, hashtags) and `alt-texts.txt` (one `NN: text` line per slide). `GET /api/offers/{id}/export`
puts the newest carousel of each language, if it is approved, in folders `sk/`, `ru/`, `pl/`, `en/`. A draft
or nothing approved answers 409, an unavailable renderer 503.

To start from a property in the VIDORO CRM instead, find it with `GET /api/vidoro/objects?query=` (matches the
VIDORO id, title, location and property type; at most 60 items, `total` counts all matches) and
`POST /api/vidoro/objects/{id}/import` (optional `theme_design_id`, `languages`). The new offer gets the
object's fields, its first 20 photos as uploads, the given theme (default: «Estate», else the first theme) and
all four languages unless given; importing the same object again refreshes that offer's VIDORO fields and keeps
the user's texts, theme and languages. It needs `VIDORO_API_URL` in the server's environment (503 without it,
502 when VIDORO does not answer).

### Themes
A theme is a design marked as a template whose pages are titled `cover`, `gallery` and `cta` (case does not
matter; only `cover` is required). A carousel is the cover, then the theme's other pages unchanged, one gallery
page per photo pair, then the cta page. Name the objects with these fields:

- text: `headline`, `subline` (meta line: deal type · location · area · rooms), `price`, `cta_title`,
  `cta_button`, `contact`;
- image: `cover_photo`, `left_photo` and `right_photo` (gallery), `cta_photo`, `logo` (the brand kit's first
  logo; removed when the offer has none).

Photos are cropped to their slot like CSS `object-fit: cover`, so size an image slot to the area it should
fill. Give every text field `maxLines` and keep text at least 80 px from the left and right edges. The built-in
«Estate» theme (1080×1350) is seeded once and never overwritten, so it can be edited in place; for a theme of
your own, copy it with `POST /api/designs/{id}/fill` (`{"values": {}, "save": true}`) and mark the copy with
`PUT /api/designs/{id}` (`{"is_template": true}`).

## Splitting an image into layers
`POST /api/layers/split` with `{"url": "/api/uploads/{filename}"}` (or `{"image": "data:image/png;base64,..."}`)
returns `{"layers": [{"url", "background"}]}`, stored as uploads. The first layer is the background with every
element removed and filled in; each following layer holds one element on a full-size transparent PNG at its
original position, bottom to top. Stack them in that order at the original image's place and size to rebuild
it. It can take a minute or more, and needs `OPENROUTER_API_KEY` in the server's environment.

## When to use this template
Use this template when the user wants to:
- Create social media post images or graphics
- Design LinkedIn posts, quote cards, or announcement banners
- Build a LinkedIn or Instagram carousel and export it as a PDF
- Build a simple graphic design tool
- Create branded visual content
- Generate on-brand variants of one design by filling it with data
- Keep a team or client on-brand across every graphic (brand kit)

To inspect a saved design, call `GET /api/designs/{id}/render`: it returns a PNG rendered by headless Chromium on the server. For a specific page pass `page_id`. Use `max_size=1024` for a compact preview. Pass `download=1` for a PNG download at native size, or combine it with `scale=2` for a 2× export.
