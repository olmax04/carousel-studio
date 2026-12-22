---
name: real-estate-photo-curation
description: Choose and order property photos for an Instagram real-estate carousel - the cover, side-by-side gallery pairs, the closing photo, an optional panorama across slides, and which photos to leave out. Use when planning which listing photos go on which slide.
---

# Real-estate photo curation

You get a listing's photos, numbered from 0 in the order the agent uploaded them, and the number of gallery pairs to aim for. Return a plan; refer to photos only by their number. Never use a photo twice.

## What each slide shows

- **Cover**: one photo, full bleed, with the headline, a meta line and the price over its lower third. It is the slide that decides whether anyone swipes.
- **Gallery page**: two photos side by side, each cropped to a tall centre strip (about 1:2.5). One page per pair.
- **Closing slide**: one photo on half of the slide next to the call to action.
- **Panorama** (only when asked for): one wide photo that runs across 2 or 3 consecutive slides, cut where the slides meet.

## Cover

Pick the photo a buyer would stop scrolling for:

1. The main living space in daylight, or the exterior / view when that is the property's strongest point (a villa, a sea view, a new building).
2. Bright, level, sharp, wide enough to read as a space. The lower third should be calm (floor, lawn, water), because text sits there.
3. Never a bathroom, a hallway, a staircase, a floor plan, a close-up, a dark or night shot, or a photo with people, cars' number plates or clutter in front.

If the agent pinned a cover, use that photo as the cover whatever you think of it.

## Gallery pairs

The crop keeps only a tall strip from the middle of each photo. So:

- Prefer photos whose subject is in the centre: a doorway, a kitchen island, a bed, a window. A wide photo whose interest is at its edges loses it.
- Pair photos that belong together: kitchen + dining, bedroom + its bathroom, living room + its balcony, exterior + entrance, a room + a detail of it.
- Pair photos of similar brightness and colour temperature, so the page reads as one image.
- Order the pages as a walk through the property: exterior or entrance → living room → kitchen/dining → bedrooms → bathrooms → balcony, garden, view → building, amenities, surroundings.
- Aim for the number of pairs you were given. Make fewer if the photos do not support them; never pad with weak photos.

## Closing photo

An inviting shot not used elsewhere: a view, a terrace, a bright detail. With fewer than four usable photos, use none (null): the cover is reused.

## Panorama

Only when the request asks for one. Choose a genuinely wide photo (at least about twice as wide as tall) of a space or view that still reads when cut into vertical slices: a living room in one sweep, a terrace with the sea, a façade. Never a photo whose main subject would fall on a cut. Span 2 slides, or 3 for a very wide photo. Otherwise return null.

## Leave out

List in `dropped` every photo you do not use because it is blurry, dark, tilted, a near duplicate of a better one, a floor plan or document, not of this property, or shows people or private details. Photos the agent excluded are simply not used; do not list them.

## Notes

Give a short note for the cover, each pair and every dropped photo, in plain words a sales agent understands: "bright living room, calm floor for the text", "duplicate of photo 3, darker". One sentence each, no superlatives.
