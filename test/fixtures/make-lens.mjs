// Captures a small real lens result for the unit tests: test/fixtures/lens-goroka.json.
//
//   node test/fixtures/make-lens.mjs
//
// The statement, the lens derived from it, the lens's rows as Relate returned them, the two ends of every
// relationship those rows name, and the hop numbers Relate itself gives for the same paths.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { deriveLens } from '../../docs/js/lens.js';
import { engine, loadFlights, must, root } from '../../spike/lib.mjs';

const db = engine();
loadFlights(db);
const statement = "MATCH (:Airport {iata: 'GKA'})-[:ROUTE]->{1,2}(x:Airport)\nRETURN count(DISTINCT x) AS airports";
const lens = deriveLens(statement).statement;
const rows = must(db, lens).rows;
const ids = [...new Set(rows.flatMap((r) => r.rels))];
const ends = must(db, 'MATCH (a)-[r]->(b) WHERE id(r) IN $ids RETURN id(r) AS id, id(a) AS s, id(b) AS e', { ids }).rows.map((r) => [r.id, [r.s, r.e]]);
// What Relate says about the same paths, hop by hop: distinct relationships, distinct nodes arrived at, paths of that length.
const byHop = must(db, "MATCH p = (:Airport {iata: 'GKA'})-[:ROUTE]->{1,2}(x:Airport) UNWIND range(0, length(p) - 1) AS i WITH i, relationships(p)[i] AS r, nodes(p)[i + 1] AS n RETURN i + 1 AS hop, count(DISTINCT r) AS rels, count(DISTINCT n) AS nodes ORDER BY hop").rows;
const byLength = must(db, "MATCH p = (:Airport {iata: 'GKA'})-[:ROUTE]->{1,2}(x:Airport) RETURN length(p) AS hop, count(*) AS paths ORDER BY hop").rows;
const expected = { paths: rows.length, hops: byHop.map((h) => [h.rels, h.nodes, byLength.find((l) => l.hop === h.hop)?.paths ?? 0]) };
const file = path.join(root, 'test/fixtures/lens-goroka.json');
writeFileSync(file, JSON.stringify({ statement, lens, expected, rows, ends }) + '\n');
console.log(`wrote ${path.relative(root, file)}: ${rows.length} paths, ${ids.length} relationships, hops ${JSON.stringify(expected.hops)}`);
