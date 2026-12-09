/** Sent after the owner moves, deletes or restores an item, so the sidebar's counts follow. */
export const CHANGED = "library:changed";

/** Tells the sidebar that the Library changed (a move, a delete, an undo). */
export function libraryChanged() {
  window.dispatchEvent(new Event(CHANGED));
}
