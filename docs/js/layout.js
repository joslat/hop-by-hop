// Where the nodes of a graph go when the store says nothing about it, and what a node is called on a diagram.
// No access to the document.

/** How many nodes the innermost circle holds; the k-th circle holds k times as many, so that the spacing stays the same. */
export const PER_RING = 40;

/**
 * Places `count` nodes on a circle of radius 1, in order, clockwise from the top; when there are more than one
 * circle holds, on circles of radius 2, 3, … around it. The positions carry no meaning: they only keep the
 * nodes apart. Returns [[x, y], …] with y growing upwards.
 */
export function circleLayout(count, perRing = PER_RING) {
  const places = [];
  for (let ring = 1, done = 0; done < count; ring++) {
    const here = Math.min(count - done, ring * perRing);
    for (let i = 0; i < here; i++) {
      const angle = 2 * Math.PI * i / here;
      places.push([ring * Math.sin(angle), ring * Math.cos(angle)]);
    }
    done += here;
  }
  return places;
}

/**
 * What a node is called: the first of its properties name, title, id, key that is a text or a number, as text;
 * null if it has none of them.
 */
export function nodeName(node) {
  for (const key of ['name', 'title', 'id', 'key']) {
    const value = node?.properties?.[key];
    if ((typeof value === 'string' && value !== '') || typeof value === 'number') return String(value);
  }
  return null;
}

/**
 * Where a node's name is written so that it does not sit on the node's lines: on the side of the node that
 * faces away from the middle of the diagram. `dx`, `dy`: from the middle to the node, on the screen (y down).
 * Returns the unit direction and how the text is aligned there: { x, y, align, baseline }.
 */
export function labelSide(dx, dy) {
  const length = Math.hypot(dx, dy);
  // A node in the very middle has no outside: its name goes under it, as names did before.
  const x = length < 1e-9 ? 0 : dx / length, y = length < 1e-9 ? 1 : dy / length;
  return { x, y, align: x > 0.38 ? 'left' : x < -0.38 ? 'right' : 'center', baseline: y > 0.38 ? 'top' : y < -0.38 ? 'bottom' : 'middle' };
}
