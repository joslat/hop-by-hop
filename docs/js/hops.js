// From the paths a query matched to what is lit at each hop.
//
// A path is { start, rels }: the id of its first node and the ids of its relationships in path order. A
// relationship is lit only if a path contains it, and its hop is its position in that path. Nothing here is
// estimated or sampled. No access to the document.

/**
 * @param paths  [{ start, rels: [id, …] }]
 * @param ends   Map: relationship id → [start node id, end node id], as the store holds them
 * @returns {
 *   paths, zeroLength, broken,        counts of paths: all, with no relationship, and not walkable (left out)
 *   starts: Set of node ids,          the first node of every path
 *   hops: [{ hop, steps: [{ rel, from, to, paths }], relationships, arrivals: Set, reached, newlyReached, pathsEnding }]
 *   firstReached: Map node id → hop   0 for a start node
 * }
 * A step is one relationship walked in one direction at one hop; `paths` is how many paths walk it there.
 * `relationships` counts distinct relationships at the hop; `reached` distinct nodes arrived at;
 * `newlyReached` those not seen at an earlier hop or as a start; `pathsEnding` the paths whose length is the hop.
 */
export function hopModel(paths, ends) {
  const hops = [];
  const starts = new Set();
  const firstReached = new Map();
  let zeroLength = 0, broken = 0, kept = 0;

  for (const path of paths) {
    // Walk the path once to see that each relationship joins on to the node before it.
    let at = path.start, walkable = true;
    const walk = [];
    for (const rel of path.rels) {
      const pair = ends.get(rel);
      if (!pair) { walkable = false; break; }
      const to = pair[0] === at ? pair[1] : pair[1] === at ? pair[0] : null;
      if (to === null) { walkable = false; break; }
      walk.push([rel, at, to]);
      at = to;
    }
    if (!walkable) { broken++; continue; }
    kept++;
    starts.add(path.start);
    if (!firstReached.has(path.start)) firstReached.set(path.start, 0);
    if (walk.length === 0) { zeroLength++; continue; }
    walk.forEach(([rel, from, to], i) => {
      const hop = (hops[i] ??= { hop: i + 1, byStep: new Map(), rels: new Set(), arrivals: new Set(), pathsEnding: 0 });
      const key = `${rel}>${to}`;
      const step = hop.byStep.get(key);
      if (step) step.paths++; else hop.byStep.set(key, { rel, from, to, paths: 1 });
      hop.rels.add(rel);
      hop.arrivals.add(to);
    });
    hops[walk.length - 1].pathsEnding++;
  }

  const result = [];
  for (const hop of hops) {
    let newlyReached = 0;
    for (const node of hop.arrivals) if (!firstReached.has(node)) { firstReached.set(node, hop.hop); newlyReached++; }
    result.push({ hop: hop.hop, steps: [...hop.byStep.values()], relationships: hop.rels.size, arrivals: hop.arrivals, reached: hop.arrivals.size, newlyReached, pathsEnding: hop.pathsEnding });
  }
  return { paths: kept, zeroLength, broken, starts, hops: result, firstReached };
}
