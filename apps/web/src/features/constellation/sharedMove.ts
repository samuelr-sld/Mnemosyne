// Carries a source card's position to the map, so the selected note's card can fly in from it.
// Not a View Transition: the destination only exists once the canvas layout settles, after the snapshot.
let origin: { x: number; y: number } | null = null;

export function setMoveOrigin(element: Element): void {
  const { x, y } = element.getBoundingClientRect();
  origin = { x, y };
}

/** Reads the position once. */
export function takeMoveOrigin(): { x: number; y: number } | null {
  const value = origin;
  origin = null;
  return value;
}
