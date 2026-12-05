// Equal Earth and great-circle arcs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { angle, arc, project, projectedArc, stepsFor, X_MAX, Y_MAX } from '../docs/js/projection.js';

const near = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} is not near ${b}`);

test('Equal Earth: the centre, the edges and the poles', () => {
  assert.deepEqual(project(0, 0), [0, 0]);
  near(project(180, 0)[0], 2.70663);
  near(project(-180, 0)[0], -2.70663);
  near(project(0, 90)[1], 1.31736);
  near(project(0, -90)[1], -1.31736);
  near(X_MAX, 2.70663); near(Y_MAX, 1.31736);
  // North is up and east is right; the map is symmetric.
  const [x, y] = project(8.54917, 47.464699);   // Zurich
  assert.ok(x > 0 && y > 0);
  const [mx, my] = project(-8.54917, -47.464699);
  near(mx, -x, 1e-12); near(my, -y, 1e-12);
  // At the pole the parallel still has length: the map's top edge is not a point.
  assert.ok(project(180, 90)[0] > 1);
});

test('the angle between two places', () => {
  near(angle(0, 0, 90, 0), 90, 1e-9);
  near(angle(0, 0, 0, 0), 0, 1e-9);
  near(angle(8.54917, 47.464699, 6.10895, 46.238098) * 111.195, 230, 1);   // Zurich to Geneva, about 230 km
  assert.deepEqual([stepsFor(0.5), stepsFor(4), stepsFor(41), stepsFor(170)], [1, 1, 11, 24]);
});

test('an arc starts and ends at its two places and bows towards the pole', () => {
  const pieces = arc(8.54917, 47.464699, -73.7789, 40.639801);   // Zurich to New York
  assert.equal(pieces.length, 1);
  const points = pieces[0];
  assert.deepEqual(points[0], [8.54917, 47.464699]);
  assert.deepEqual(points.at(-1), [-73.7789, 40.639801]);
  assert.ok(Math.max(...points.map((p) => p[1])) > 50, 'a great circle across the North Atlantic goes north of both ends');
  // Every point lies on the great circle: the angles to the two ends add up to the whole.
  const whole = angle(8.54917, 47.464699, -73.7789, 40.639801);
  for (const [lon, lat] of points) near(angle(8.54917, 47.464699, lon, lat) + angle(lon, lat, -73.7789, 40.639801), whole, 1e-6);
});

test('an arc across the 180th meridian is two pieces that meet on it', () => {
  const pieces = arc(139.781, 35.5523, -118.407997, 33.942501);   // Tokyo to Los Angeles
  assert.equal(pieces.length, 2);
  assert.equal(pieces[0].at(-1)[0], 180);
  assert.equal(pieces[1][0][0], -180);
  assert.equal(pieces[0].at(-1)[1], pieces[1][0][1]);
  for (const piece of pieces) for (let i = 1; i < piece.length; i++) assert.ok(Math.abs(piece[i][0] - piece[i - 1][0]) < 180);
  const back = arc(-118.407997, 33.942501, 139.781, 35.5523);
  assert.deepEqual([back.length, back[0].at(-1)[0], back[1][0][0]], [2, -180, 180]);
});

test('a short hop is one straight piece; the projected arc is flat x, y pairs', () => {
  const pieces = projectedArc(8.54917, 47.464699, 6.10895, 46.238098);
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].length, 4);
  near(pieces[0][0], project(8.54917, 47.464699)[0], 1e-6);
  near(pieces[0][3], project(6.10895, 46.238098)[1], 1e-6);
  assert.equal(arc(10, 10, 10, 10)[0].length, 2);
});
