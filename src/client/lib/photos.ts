// Offer photo list edits. Never mutate the input; out-of-range indexes change nothing.

/** The list with the item at `from` moved so that it ends up at index `to`. */
export function movePhoto<T>(list: readonly T[], from: number, to: number): T[] {
  throw new Error("Not implemented");
}

/** The list without the item at `index`. */
export function removePhoto<T>(list: readonly T[], index: number): T[] {
  throw new Error("Not implemented");
}
