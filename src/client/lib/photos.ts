// Offer photo list edits. Never mutate the input; out-of-range indexes change nothing.

/** The list with the item at `from` moved so that it ends up at index `to`. */
export function movePhoto<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (!(from in next) || !(to in next)) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** The list without the item at `index`. */
export function removePhoto<T>(list: readonly T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}
