// The lens scanner and derivation, and the hop model.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hopModel } from '../docs/js/hops.js';
import { CAP, deriveLens, journeysOfRows, pathsOfRows, pathsOfValues, topLevelKeywords } from '../docs/js/lens.js';

const TAIL = (v) => `RETURN id(nodes(${v})[0]) AS start, [hop_r IN relationships(${v}) | id(hop_r)] AS rels LIMIT ${CAP + 1}`;
const words = (text) => topLevelKeywords(text).map((k) => k.word).join(' ');

test('keywords are found only at the top level', () => {
  assert.equal(words('MATCH (a) RETURN a'), 'MATCH RETURN');
  assert.equal(words('match (a) return a'), 'MATCH RETURN');
  assert.equal(words("MATCH (a {name: 'RETURN of the MATCH'}) RETURN a"), 'MATCH RETURN');
  assert.equal(words('MATCH (a {name: "UNION"}) RETURN a'), 'MATCH RETURN');
  assert.equal(words("MATCH (a {name: 'it\\'s a MATCH'}) RETURN a"), 'MATCH RETURN');
  assert.equal(words('MATCH (a) // RETURN nothing\nRETURN a'), 'MATCH RETURN');
  assert.equal(words('MATCH (a) /* UNION\n MATCH */ RETURN a'), 'MATCH RETURN');
  assert.equal(words('MATCH (`RETURN`) RETURN `RETURN`'), 'MATCH RETURN');
  assert.equal(words('MATCH (a) CALL (a) { MATCH (a)-->(b) RETURN count(b) AS n } RETURN a, n'), 'MATCH RETURN');
  assert.equal(words('MATCH (a) RETURN COUNT { MATCH (a)-->(b) RETURN b } AS n'), 'MATCH RETURN');
  assert.equal(words('MATCH (a) RETURN [x IN a.list WHERE x > 1 | x] AS xs'), 'MATCH RETURN');
  assert.equal(words('MATCH (a) OPTIONAL MATCH (a)-->(b) RETURN a, b'), 'MATCH OPTIONAL MATCH RETURN');
  assert.equal(words('MATCH (a) RETURN a UNION MATCH (b) RETURN b'), 'MATCH RETURN UNION MATCH RETURN');
  assert.equal(words('MATCH (a) RETURN a.match AS m, a.return AS r'), 'MATCH RETURN');
  assert.equal(words('MATCH (a:Return) RETURN a'), 'MATCH RETURN');
  assert.equal(words('MATCH (matchmaker) RETURN matchmaker AS returned'), 'MATCH RETURN');
});

test('a path the person named is used, and only the projection is replaced', () => {
  const r = deriveLens("MATCH p = ANY SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(x:Airport)\nRETURN length(p) AS flights, count(*) AS airports\nORDER BY flights");
  assert.deepEqual([r.ok, r.pathVariable, r.inserted], [true, 'p', false]);
  assert.equal(r.statement, `MATCH p = ANY SHORTEST (:Airport {iata: 'ZRH'})-[:ROUTE]->+(x:Airport)\n${TAIL('p')}`);
});

test('a pattern without a name is named by the page', () => {
  const r = deriveLens("MATCH (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport)\nRETURN count(DISTINCT x) AS airports");
  assert.deepEqual([r.ok, r.pathVariable, r.inserted], [true, 'hop_path', true]);
  assert.equal(r.statement, `MATCH hop_path = (:Airport {iata: 'ZRH'})-[:ROUTE]->{1,2}(x:Airport)\n${TAIL('hop_path')}`);
});

test('every clause and filter before the final RETURN is kept', () => {
  const r = deriveLens("MATCH p = (a:Airport)-[:ROUTE]->{1,2}(b:Airport) WHERE a.iata = 'ZRH' WITH p, b WHERE b.country = 'Japan' RETURN b.iata AS code ORDER BY code LIMIT 5");
  assert.equal(r.statement, `MATCH p = (a:Airport)-[:ROUTE]->{1,2}(b:Airport) WHERE a.iata = 'ZRH' WITH p, b WHERE b.country = 'Japan'\n${TAIL('p')}`);
});

test('forms of a path name', () => {
  assert.equal(deriveLens('MATCH p=(a)-->(b) RETURN p').pathVariable, 'p');
  assert.equal(deriveLens('match my_path = (a)-->(b) return my_path').pathVariable, 'my_path');
  assert.equal(deriveLens('MATCH `the path` = (a)-->(b) RETURN 1').pathVariable, '`the path`');
  assert.equal(deriveLens('MATCH p = shortestPath((a)-[*]-(b)) RETURN length(p)').pathVariable, 'p');
  assert.equal(deriveLens('MATCH (a:Airport {id: 1}) MATCH q = (a)-[:ROUTE]->(b) RETURN b').pathVariable, 'q');
  // An equality after MATCH's pattern is not a path name.
  const filtered = deriveLens("MATCH (a)-[:ROUTE]->(b) WHERE a.iata = 'ZRH' RETURN b");
  assert.deepEqual([filtered.pathVariable, filtered.inserted], ['hop_path', true]);
});

test('the name the page inserts does not collide, and avoids an OPTIONAL MATCH when it can', () => {
  assert.equal(deriveLens('MATCH (hop_path)-->(b) RETURN b').pathVariable, 'hop_path_2');
  const r = deriveLens('OPTIONAL MATCH (a:Airport {id: 1}) MATCH (a)-[:ROUTE]->(b) RETURN b');
  assert.equal(r.statement, `OPTIONAL MATCH (a:Airport {id: 1}) MATCH hop_path = (a)-[:ROUTE]->(b)\n${TAIL('hop_path')}`);
  assert.equal(deriveLens('OPTIONAL MATCH (a)-->(b) RETURN b').statement, `OPTIONAL MATCH hop_path = (a)-->(b)\n${TAIL('hop_path')}`);
});

test('a leading PROFILE or EXPLAIN and a trailing semicolon are dropped', () => {
  assert.equal(deriveLens('PROFILE MATCH p = (a)-->(b) RETURN p;').statement, `MATCH p = (a)-->(b)\n${TAIL('p')}`);
  assert.equal(deriveLens('explain match p = (a)-->(b) return p ; ').statement, `match p = (a)-->(b)\n${TAIL('p')}`);
});

test('a RETURN inside a subquery is not the one that is replaced', () => {
  const r = deriveLens('MATCH p = (a)-[:ROUTE]->(b) CALL (b) { MATCH (b)-[:ROUTE]->(c) RETURN count(c) AS onward } RETURN b.iata, onward');
  assert.equal(r.statement, `MATCH p = (a)-[:ROUTE]->(b) CALL (b) { MATCH (b)-[:ROUTE]->(c) RETURN count(c) AS onward }\n${TAIL('p')}`);
});

test('what the scanner cannot handle is refused with a reason', () => {
  assert.equal(deriveLens('   ').reason, 'empty');
  assert.equal(deriveLens('MATCH (a) RETURN a UNION MATCH (b) RETURN b').reason, 'union');
  assert.equal(deriveLens('RETURN 1 AS one').reason, 'no-match');
  assert.equal(deriveLens('UNWIND [1, 2] AS x RETURN x').reason, 'no-match');
  assert.equal(deriveLens('MATCH (a) DETACH DELETE a').reason, 'no-return');
  assert.equal(deriveLens('CREATE (a:Thing) RETURN a').reason, 'no-match');
  for (const r of [deriveLens(''), deriveLens('RETURN 1')]) assert.ok(r.why.length > 10);
});

test('the cap is one row more than is lit', () => {
  assert.match(deriveLens('MATCH p = (a)-->(b) RETURN p', { cap: 10 }).statement, /LIMIT 11$/);
  const rows = Array.from({ length: 11 }, (_, i) => ({ start: i, rels: [i] }));
  assert.deepEqual([pathsOfRows(rows, 10).paths.length, pathsOfRows(rows, 10).capped], [10, true]);
  assert.deepEqual([pathsOfRows(rows.slice(0, 10), 10).paths.length, pathsOfRows(rows.slice(0, 10), 10).capped], [10, false]);
  assert.equal(pathsOfRows([{ start: null, rels: null }, { start: 1, rels: [] }]).paths.length, 1);
});

test('paths in a result become start and relationship ids', () => {
  const node = (id) => ({ kind: 'node', id, labels: ['A'], properties: {} });
  const rel = (id, s, e) => ({ kind: 'relationship', id, type: 'R', start_node: s, end_node: e, properties: {} });
  const { paths } = pathsOfValues([[node(1), rel(10, 1, 2), node(2), rel(11, 2, 3), node(3)], [node(7)], null, 'text']);
  assert.deepEqual(paths, [{ start: 1, rels: [10, 11] }, { start: 7, rels: [] }]);
});

test('paths of one row that join end to start are one journey', () => {
  const node = (id) => ({ kind: 'node', id, labels: ['A'], properties: {} });
  const rel = (id, s, e) => ({ kind: 'relationship', id, type: 'R', start_node: s, end_node: e, properties: {} });
  const leg = (...ids) => ids.flatMap((id, i) => (i === 0 ? [node(id)] : [rel(100 * ids[i - 1] + id, ids[i - 1], id), node(id)]));
  // Three legs that join, as one row: 1 to 2, 2 to 3 to 4, 4 to 1.
  const joined = journeysOfRows([{ p1: leg(1, 2), p2: leg(2, 3, 4), p3: leg(4, 1) }], ['p1', 'p2', 'p3']);
  assert.deepEqual(joined.paths, [{ start: 1, rels: [102, 203, 304, 401] }]);
  // Legs that do not join stay separate paths; a null path is skipped; each row is its own journey.
  const apart = journeysOfRows([{ a: leg(1, 2), b: leg(5, 6) }, { a: leg(2, 3), b: null }], ['a', 'b']);
  assert.deepEqual(apart.paths, [{ start: 1, rels: [102] }, { start: 5, rels: [506] }, { start: 2, rels: [203] }]);
  assert.deepEqual(journeysOfRows([{ a: leg(1, 2) }, { a: leg(1, 3) }, { a: leg(1, 4) }], ['a'], 2), { paths: [{ start: 1, rels: [102] }, { start: 1, rels: [103] }], capped: true });
});

test('the hop model: what is lit at each hop', () => {
  const ends = new Map([[10, [1, 2]], [11, [1, 3]], [12, [2, 4]], [13, [3, 4]], [14, [4, 1]]]);
  const m = hopModel([{ start: 1, rels: [10] }, { start: 1, rels: [11] }, { start: 1, rels: [10, 12] }, { start: 1, rels: [11, 13] }, { start: 1, rels: [10, 12, 14] }, { start: 1, rels: [] }], ends);
  assert.deepEqual([m.paths, m.zeroLength, m.broken], [6, 1, 0]);
  assert.deepEqual(m.hops.map((h) => [h.hop, h.relationships, h.reached, h.newlyReached, h.pathsEnding]), [[1, 2, 2, 2, 2], [2, 2, 1, 1, 2], [3, 1, 1, 0, 1]]);
  assert.deepEqual(m.hops[0].steps.find((s) => s.rel === 10), { rel: 10, from: 1, to: 2, paths: 3 });
  assert.deepEqual([...m.firstReached], [[1, 0], [2, 1], [3, 1], [4, 2]]);
  assert.deepEqual([...m.starts], [1]);
});

test('the hop model walks in path order, whatever a relationship\'s own direction', () => {
  // The pattern (g)<-[:ROUTE]-(z): the path starts at g; the relationship is stored from z to g.
  const m = hopModel([{ start: 5, rels: [20] }], new Map([[20, [9, 5]]]));
  assert.deepEqual(m.hops[0].steps, [{ rel: 20, from: 5, to: 9, paths: 1 }]);
  // One relationship walked both ways at the same hop is two steps and one relationship.
  const both = hopModel([{ start: 1, rels: [30] }, { start: 2, rels: [30] }], new Map([[30, [1, 2]]]));
  assert.deepEqual([both.hops[0].steps.length, both.hops[0].relationships], [2, 1]);
  // A path that does not join up, or names a relationship the store does not hold, is left out and counted.
  const bad = hopModel([{ start: 1, rels: [40] }, { start: 1, rels: [99] }], new Map([[40, [7, 8]]]));
  assert.deepEqual([bad.paths, bad.broken, bad.hops.length], [0, 2, 0]);
});

test('the hop model on real paths: two flights out of Goroka', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/lens-goroka.json', import.meta.url), 'utf8'));
  const derived = deriveLens(fixture.statement);
  assert.equal(derived.statement, fixture.lens);
  const { paths, capped } = pathsOfRows(fixture.rows);
  const m = hopModel(paths, new Map(fixture.ends));
  assert.equal(capped, false);
  assert.deepEqual([m.paths, m.broken], [fixture.expected.paths, 0]);
  assert.deepEqual(m.hops.map((h) => [h.relationships, h.reached, h.pathsEnding]), fixture.expected.hops);
});
