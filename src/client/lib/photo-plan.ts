// The photo plan of an offer (the photos step): which photo is the cover, which
// ones go in pairs on the gallery slides, which one closes the carousel. The
// person can make it by hand, or change Claude's, with the edits below. Each
// returns a new plan that the server accepts (src/server/carousel/steps.ts,
// checkPhotoPlan): no photo twice, no excluded photo used, a pinned cover kept.

export interface PhotoPrefs {
  /** This photo must be the cover. */
  cover: number | null;
  /** These photos must not be used. */
  excluded: number[];
}

export interface PhotoPlan {
  cover: number;
  pairs: [number, number][];
  cta_photo: number | null;
  panorama: { photo: number; pages: number } | null;
  /** Photos the plan does not use (and that are not excluded). */
  dropped: number[];
  /** Why a photo was chosen, paired or left out. */
  notes: { photo: number; note: string }[];
  prefs: PhotoPrefs;
}

export const NO_PREFS: PhotoPrefs = { cover: null, excluded: [] };

export type PhotoRole =
  | { kind: "cover" }
  | { kind: "pair"; pair: number; side: 0 | 1 }
  | { kind: "cta" }
  | { kind: "panorama" }
  | { kind: "excluded" }
  | { kind: "unused" };

/** Gallery pairs for this many usable photos: the cover, a closing photo from four up, the rest in pairs, at most four. */
export function galleryPairsFor(usable: number) {
  const closing = usable >= 4 ? 1 : 0;
  return Math.min(4, Math.max(0, Math.floor((usable - 1 - closing) / 2)));
}

/** A plan in the offer's own photo order: the cover first (or the pinned one), then pairs, then the closing photo. */
export function defaultPhotoPlan(count: number, prefs: PhotoPrefs = NO_PREFS): PhotoPlan | null {
  const usable = Array.from({ length: count }, (_, i) => i).filter((i) => !prefs.excluded.includes(i));
  if (usable.length === 0) return null;
  const cover = prefs.cover !== null && usable.includes(prefs.cover) ? prefs.cover : usable[0];
  const rest = usable.filter((i) => i !== cover);
  const pairCount = galleryPairsFor(usable.length);
  const pairs = Array.from({ length: pairCount }, (_, n) => [rest[n * 2], rest[n * 2 + 1]] as [number, number]);
  const cta = usable.length >= 4 ? rest[pairCount * 2] ?? null : null;
  return normalize({ cover, pairs, cta_photo: cta, panorama: null, dropped: [], notes: [], prefs: { cover: prefs.cover, excluded: [...prefs.excluded] } }, count);
}

/** What a photo does in the plan. */
export function roleOf(plan: PhotoPlan, index: number): PhotoRole {
  if (plan.cover === index) return { kind: "cover" };
  for (const [n, pair] of plan.pairs.entries()) {
    const side = pair.indexOf(index);
    if (side !== -1) return { kind: "pair", pair: n, side: side as 0 | 1 };
  }
  if (plan.cta_photo === index) return { kind: "cta" };
  if (plan.panorama?.photo === index) return { kind: "panorama" };
  if (plan.prefs.excluded.includes(index)) return { kind: "excluded" };
  return { kind: "unused" };
}

/** The badge under a photo. */
export function roleLabel(role: PhotoRole): string {
  switch (role.kind) {
    case "cover": return "обложка";
    case "pair": return `пара ${role.pair + 1}`;
    case "cta": return "финал";
    case "panorama": return "панорама";
    case "excluded": return "исключено";
    case "unused": return "не используется";
  }
}

const used = (role: PhotoRole) => role.kind !== "unused" && role.kind !== "excluded";

/** Puts a photo into a role, replacing whoever held it. */
function place(plan: PhotoPlan, role: PhotoRole, index: number | null): PhotoPlan {
  switch (role.kind) {
    case "cover":
      return index === null ? plan : { ...plan, cover: index };
    case "pair": {
      if (index === null) return plan;
      const pairs = plan.pairs.map((pair, n) => {
        if (n !== role.pair) return pair;
        const next = [...pair] as [number, number];
        next[role.side] = index;
        return next;
      });
      return { ...plan, pairs };
    }
    case "cta":
      return { ...plan, cta_photo: index };
    case "panorama":
      return { ...plan, panorama: index === null || !plan.panorama ? null : { ...plan.panorama, photo: index } };
    default:
      return plan;
  }
}

/** Recomputes the unused photos and keeps a pinned cover pointing at the cover. */
function normalize(plan: PhotoPlan, count: number): PhotoPlan {
  const dropped: number[] = [];
  for (let i = 0; i < count; i++) {
    if (!used(roleOf(plan, i)) && !plan.prefs.excluded.includes(i)) dropped.push(i);
  }
  const prefs = plan.prefs.cover === null ? plan.prefs : { ...plan.prefs, cover: plan.cover };
  return { ...plan, dropped, prefs };
}

/** Swaps what two photos do: cover and a pair photo, two pair photos, a used photo and an unused one… */
export function swapPhotos(plan: PhotoPlan, a: number, b: number, count: number): PhotoPlan {
  if (a === b) return plan;
  const roleA = roleOf(plan, a);
  const roleB = roleOf(plan, b);
  if (roleA.kind === "excluded" || roleB.kind === "excluded") return plan;
  return normalize(place(place(plan, roleA, b), roleB, a), count);
}

/** Makes a photo the cover and pins it, so a new selection keeps it; the old cover takes the photo's place. */
export function makeCover(plan: PhotoPlan, index: number, count: number): PhotoPlan {
  const swapped = plan.cover === index ? plan : swapPhotos({ ...plan, prefs: { ...plan.prefs, excluded: plan.prefs.excluded.filter((i) => i !== index) } }, plan.cover, index, count);
  return normalize({ ...swapped, prefs: { ...swapped.prefs, cover: index } }, count);
}

/** Pins the current cover for a new selection, or lets it go. */
export const pinCover = (plan: PhotoPlan, pinned: boolean): PhotoPlan => ({ ...plan, prefs: { ...plan.prefs, cover: pinned ? plan.cover : null } });

/**
 * Leaves a photo out. Its place goes to the first unused photo; with none, its
 * pair goes (the partner becomes unused) or the closing slide keeps no photo.
 * The cover cannot be excluded: choose another cover first.
 */
export function excludePhoto(plan: PhotoPlan, index: number, count: number): PhotoPlan {
  const role = roleOf(plan, index);
  if (role.kind === "cover" || role.kind === "excluded") return plan;
  let next: PhotoPlan = { ...plan, prefs: { ...plan.prefs, excluded: [...plan.prefs.excluded, index].sort((x, y) => x - y) } };
  if (used(role)) {
    const spare = plan.dropped.find((i) => i !== index && !next.prefs.excluded.includes(i));
    if (spare !== undefined) next = place(next, role, spare);
    else if (role.kind === "pair") next = { ...next, pairs: next.pairs.filter((_, n) => n !== role.pair) };
    else next = place(next, role, null);
  }
  return normalize(next, count);
}

/** Lets an excluded photo back in, as unused. */
export function includePhoto(plan: PhotoPlan, index: number, count: number): PhotoPlan {
  return normalize({ ...plan, prefs: { ...plan.prefs, excluded: plan.prefs.excluded.filter((i) => i !== index) } }, count);
}

/** Claude's note about a photo, if any. */
export const noteOf = (plan: PhotoPlan, index: number) => plan.notes.filter((note) => note.photo === index).map((note) => note.note).join(" ");
