// Saving a carousel's caption and hashtags while the person keeps typing.

import { parseHashtags } from "./offer-labels";

/** What the inputs hold: hashtags as typed. */
export interface CarouselDraft {
  caption: string;
  hashtags: string;
}

export interface CarouselText {
  caption: string;
  hashtags: string[];
}

/** The fields of the draft that differ from the saved carousel. */
export function carouselEdits(draft: CarouselDraft, saved: CarouselText): Partial<CarouselText> {
  const hashtags = parseHashtags(draft.hashtags);
  return {
    ...(draft.caption !== saved.caption && { caption: draft.caption }),
    ...(hashtags.join(" ") !== saved.hashtags.join(" ") && { hashtags }),
  };
}

/** The draft after a save answered: a sent field still as sent takes the saved value, anything typed since stays. */
export function mergeSaved(draft: CarouselDraft, sent: Partial<CarouselText>, saved: CarouselText): CarouselDraft {
  return {
    caption: sent.caption !== undefined && draft.caption === sent.caption ? saved.caption : draft.caption,
    hashtags: sent.hashtags && parseHashtags(draft.hashtags).join(" ") === sent.hashtags.join(" ")
      ? saved.hashtags.join(" ")
      : draft.hashtags,
  };
}

/** Runs tasks one after another in the order queued; a failed task does not stop the next. */
export function createSaveQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task);
    tail = run.catch(() => {});
    return run;
  };
}
