// A pasted script split into statements; the parameters box; the circle layout and node names.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { circleLayout, labelSide, nodeName, PER_RING } from '../docs/js/layout.js';
import { paramsBrief, paramsText, parseParams } from '../docs/js/params.js';
import { splitScript } from '../docs/js/script.js';

test('a script is split at the semicolons that end a statement', () => {
  assert.deepEqual(splitScript('CREATE (:A {n: 1}); CREATE (:B {n: 2})'), ['CREATE (:A {n: 1})', 'CREATE (:B {n: 2})']);
  assert.deepEqual(splitScript('CREATE (:A);\n\nMATCH (a:A)\nRETURN a;\n'), ['CREATE (:A)', 'MATCH (a:A)\nRETURN a']);
  assert.deepEqual(splitScript('RETURN 1'), ['RETURN 1']);
});

test('a semicolon in a string, a backtick name or a comment ends nothing', () => {
  assert.deepEqual(splitScript("CREATE (:A {name: 'a; b'}); CREATE (:B {name: \"c;d\"})"), ["CREATE (:A {name: 'a; b'})", 'CREATE (:B {name: "c;d"})']);
  assert.deepEqual(splitScript("CREATE (:A {name: 'it\\'s; here'}); RETURN 1"), ["CREATE (:A {name: 'it\\'s; here'})", 'RETURN 1']);
  assert.deepEqual(splitScript('CREATE (:`odd; label`); RETURN 1'), ['CREATE (:`odd; label`)', 'RETURN 1']);
  assert.deepEqual(splitScript('CREATE (:A) // one; two\n; RETURN 1 /* three; four */; RETURN 2'), ['CREATE (:A) // one; two', 'RETURN 1 /* three; four */', 'RETURN 2']);
});

test('a piece with nothing but space and comments is not a statement', () => {
  assert.deepEqual(splitScript(''), []);
  assert.deepEqual(splitScript('  ;\n; ;'), []);
  assert.deepEqual(splitScript('// only a comment\n/* and another; */'), []);
  assert.deepEqual(splitScript('CREATE (:A);\n// the end;\n'), ['CREATE (:A)']);
  // A comment before a statement stays with it: Relate reads it as part of the statement.
  assert.deepEqual(splitScript('// first\nCREATE (:A);\n// second\nCREATE (:B)'), ['// first\nCREATE (:A)', '// second\nCREATE (:B)']);
});

test('the sample the page offers splits into its statements', () => {
  const sample = readFileSync(new URL('../docs/data/own.sample.cypher', import.meta.url), 'utf8');
  const statements = splitScript(sample);
  assert.ok(statements.length >= 2);
  for (const statement of statements) assert.match(statement, /\b(CREATE|MERGE)\b/);
  assert.ok(sample.length <= 4000, 'the sample fits in an address');
});

test('the parameters box: a JSON object, or nothing', () => {
  assert.deepEqual(parseParams(''), { ok: true, params: null });
  assert.deepEqual(parseParams('  \n'), { ok: true, params: null });
  assert.deepEqual(parseParams('{}'), { ok: true, params: null });
  assert.deepEqual(parseParams('{"from": "ZRH", "n": 3, "list": [1, 2]}'), { ok: true, params: { from: 'ZRH', n: 3, list: [1, 2] } });
  for (const text of ['[1, 2]', '"ZRH"', '3', 'null', 'true']) assert.deepEqual(parseParams(text), { ok: false, why: 'The parameters must be a JSON object, such as {"from": "ZRH"}.' });
  const broken = parseParams("{from: 'ZRH'}");
  assert.equal(broken.ok, false);
  assert.match(broken.why, /^The parameters are not JSON: /);
  assert.equal(paramsText({ from: 'ZRH' }), '{"from":"ZRH"}');
  assert.equal(paramsText(null), '');
  assert.equal(paramsText({}), '');
  assert.equal(paramsBrief({ from: 'ZRH' }), '{"from":"ZRH"}');
  assert.equal(paramsBrief({ text: 'x'.repeat(100) }, 20).length, 20);
});

test('nodes without a position go on a circle, in order, and on more circles when there are many', () => {
  assert.deepEqual(circleLayout(0), []);
  const four = circleLayout(4);
  // Clockwise from the top, y upwards: top, right, bottom, left.
  const near = (p, q) => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9;
  assert.ok(near(four[0], [0, 1]) && near(four[1], [1, 0]) && near(four[2], [0, -1]) && near(four[3], [-1, 0]));
  for (const count of [1, 12, PER_RING, PER_RING + 1, 3 * PER_RING, 2000]) {
    const places = circleLayout(count);
    assert.equal(places.length, count);
    // Every node is on a circle of whole radius; no two share a place.
    for (const [x, y] of places) assert.ok(Math.abs(Math.hypot(x, y) - Math.round(Math.hypot(x, y))) < 1e-9);
    assert.equal(new Set(places.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`)).size, count);
  }
  // One circle up to PER_RING; the next node starts a second circle, which fills before a third begins.
  assert.ok(circleLayout(PER_RING).every(([x, y]) => Math.abs(Math.hypot(x, y) - 1) < 1e-9));
  assert.ok(Math.abs(Math.hypot(...circleLayout(PER_RING + 1)[PER_RING]) - 2) < 1e-9);
  const radii = circleLayout(2000).map(([x, y]) => Math.round(Math.hypot(x, y)));
  assert.deepEqual(radii, [...radii].sort((a, b) => a - b));
  assert.equal(radii.filter((r) => r === 2).length, 2 * PER_RING);
  assert.equal(Math.max(...radii), 10);
});

test('a node is named by the first of name, title, id, key that is a text or a number', () => {
  assert.equal(nodeName({ properties: { name: 'web', title: 'Web', id: 3 } }), 'web');
  assert.equal(nodeName({ properties: { title: 'Web', id: 3 } }), 'Web');
  assert.equal(nodeName({ properties: { id: 3, key: 'k' } }), '3');
  assert.equal(nodeName({ properties: { key: 'D1' } }), 'D1');
  assert.equal(nodeName({ properties: { name: ['a'], title: null, id: 0 } }), '0');
  assert.equal(nodeName({ properties: { name: '', key: 'k' } }), 'k');
  assert.equal(nodeName({ properties: { other: 1 } }), null);
  assert.equal(nodeName(null), null);
});

test('a name is written on the side of its node that faces away from the middle', () => {
  assert.deepEqual(labelSide(10, 0), { x: 1, y: 0, align: 'left', baseline: 'middle' });
  assert.deepEqual(labelSide(-10, 0), { x: -1, y: 0, align: 'right', baseline: 'middle' });
  assert.deepEqual(labelSide(0, -5), { x: 0, y: -1, align: 'center', baseline: 'bottom' });
  assert.deepEqual(labelSide(0, 5), { x: 0, y: 1, align: 'center', baseline: 'top' });
  const corner = labelSide(3, 3);
  assert.deepEqual([corner.align, corner.baseline], ['left', 'top']);
  // A node in the very middle has no outside: its name goes under it.
  assert.deepEqual(labelSide(0, 0), { x: 0, y: 1, align: 'center', baseline: 'top' });
});
