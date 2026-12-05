// Where a place is drawn: the Equal Earth projection, and the great-circle arc between two places.
// No access to the document.
//
// Equal Earth: Šavrič, Patterson and Jenny, "The Equal Earth map projection", International Journal of
// Geographical Information Science, 2018. The formulas and the four constants are from that paper.

const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796;
const M = Math.sqrt(3) / 2;
const RAD = Math.PI / 180;

/** The projection's extent: x runs from -X_MAX to X_MAX, y from -Y_MAX to Y_MAX. */
export const X_MAX = Math.PI / (M * A1);
export const Y_MAX = (() => { const t = Math.asin(M); const t2 = t * t, t6 = t2 * t2 * t2; return t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)); })();

/** Longitude and latitude in degrees to [x, y]; y grows to the north. */
export function project(lon, lat) {
  const theta = Math.asin(M * Math.sin(lat * RAD));
  const t2 = theta * theta, t6 = t2 * t2 * t2;
  return [
    (lon * RAD) * Math.cos(theta) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))),
    theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)),
  ];
}

/** The angle between two places as seen from the Earth's centre, in degrees. */
export function angle(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h))) / RAD;
}

/** How many straight pieces an arc of this angle is drawn with: one for every 4 degrees, between 1 and 24. */
export const stepsFor = (degrees) => Math.max(1, Math.min(24, Math.ceil(degrees / 4)));

/**
 * The great-circle arc from one place to another as points [lon, lat] in degrees, in order.
 * It is returned as one piece, or as two when it crosses the 180th meridian: the first piece ends on the
 * meridian and the second starts on it, on the other side of the map.
 */
export function arc(lon1, lat1, lon2, lat2, steps = stepsFor(angle(lon1, lat1, lon2, lat2))) {
  const toVector = (lon, lat) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
  const a = toVector(lon1, lat1), b = toVector(lon2, lat2);
  const omega = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  const points = [[lon1, lat1]];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    let p;
    if (omega < 1e-9) p = a;
    else { const s = Math.sin(omega), ka = Math.sin((1 - t) * omega) / s, kb = Math.sin(t * omega) / s; p = [ka * a[0] + kb * b[0], ka * a[1] + kb * b[1], ka * a[2] + kb * b[2]]; }
    points.push([Math.atan2(p[1], p[0]) / RAD, Math.atan2(p[2], Math.hypot(p[0], p[1])) / RAD]);
  }
  points.push([lon2, lat2]);

  const pieces = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    const [prevLon, prevLat] = points[i - 1], [lon, lat] = points[i];
    if (Math.abs(lon - prevLon) > 180) {
      // The step crosses the 180th meridian: end this piece on it and start the next on the other side.
      const edge = prevLon > 0 ? 180 : -180;
      const span = (edge - prevLon) + (lon + (prevLon > 0 ? 360 : -360) - edge);
      const t = span === 0 ? 0 : (edge - prevLon) / span;
      const latAtEdge = prevLat + t * (lat - prevLat);
      pieces[pieces.length - 1].push([edge, latAtEdge]);
      pieces.push([[-edge, latAtEdge]]);
    }
    pieces[pieces.length - 1].push([lon, lat]);
  }
  return pieces;
}

/** The same arc, projected: each piece a flat list x0, y0, x1, y1, … */
export function projectedArc(lon1, lat1, lon2, lat2) {
  return arc(lon1, lat1, lon2, lat2).map((piece) => { const flat = new Float32Array(piece.length * 2); piece.forEach(([lon, lat], i) => { const [x, y] = project(lon, lat); flat[i * 2] = x; flat[i * 2 + 1] = y; }); return flat; });
}
